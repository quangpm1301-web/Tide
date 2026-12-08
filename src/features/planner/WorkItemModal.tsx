import { useEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, Repeat, SlidersHorizontal, Star, Trash2, X } from 'lucide-react';
import { createUuid, getDefaultTaskGroupId, type TideDatabase } from '../../db/dexie';
import {
  addDaysLocal,
  clearFutureNotificationDispatches,
  endRecurringSeriesFromDate,
  splitRecurringSeries,
  todayLocalDate,
  upsertOccurrenceException,
} from '../../domain/recurrence';
import { softDeleteWorkItemWithUndo } from '../../domain/trash';
import { handleTabListKeyDown } from '../../lib/a11y';
import { localizeDefaultName, useI18n } from '../../lib/i18n';
import { maybeEnqueueException, maybeEnqueueWorkItem } from '../../lib/plannerOutboxHook';
import { useUiStore } from '../../store/uiStore';
import type {
  AdvanceAlertOffset,
  RecurrenceFreq,
  RecurrenceRule,
  TaskGroup,
  WorkItem,
  WorkItemException,
  WorkItemKind,
} from '../../types/models';
import { ModalDialog } from '../../components/ui/ModalDialog';

const ADVANCE_ALERT_OPTIONS: { id: AdvanceAlertOffset; vi: string; en: string }[] = [
  { id: '1d', vi: '1 ngày', en: '1 day' },
  { id: '2d', vi: '2 ngày', en: '2 days' },
  { id: '3d', vi: '3 ngày', en: '3 days' },
  { id: '1w', vi: '1 tuần', en: '1 week' },
];

const WEEKDAY_CHIPS: { day: number; vi: string; en: string }[] = [
  { day: 1, vi: 'T2', en: 'Mo' },
  { day: 2, vi: 'T3', en: 'Tu' },
  { day: 3, vi: 'T4', en: 'We' },
  { day: 4, vi: 'T5', en: 'Th' },
  { day: 5, vi: 'T6', en: 'Fr' },
  { day: 6, vi: 'T7', en: 'Sa' },
  { day: 0, vi: 'CN', en: 'Su' },
];

interface WorkItemModalProps {
  db: TideDatabase;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
  exceptions: WorkItemException[];
}

export function WorkItemModal({
  db,
  taskGroups,
  workItems,
  exceptions,
}: WorkItemModalProps) {
  const { workItemModal, closeWorkItemModal, setActiveUndo, showNotice } = useUiStore();
  const { lang, pick } = useI18n();
  const { open, editingId, editingOccurrenceDate, defaultKind, defaultGroupId, defaultDate } =
    workItemModal;

  const activeGroups = taskGroups
    .filter((g) => g.deletedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const defGroupId =
    activeGroups.find((g) => g.isDefault)?.id ??
    activeGroups[0]?.id ??
    getDefaultTaskGroupId(db.namespace);
  const editingItem = editingId ? workItems.find((w) => w.id === editingId) ?? null : null;
  const editingException =
    editingItem && editingOccurrenceDate
      ? exceptions.find(
          (ex) =>
            ex.workItemId === editingItem.id && ex.occurrenceDate === editingOccurrenceDate
        ) ?? null
      : null;

  const isEditingRecurringInstance = Boolean(
    editingItem && editingItem.recurrenceRule && editingOccurrenceDate
  );

  const [kind, setKind] = useState<WorkItemKind>('task');
  const [title, setTitle] = useState('');
  const [groupId, setGroupId] = useState<string>(defGroupId);
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [notes, setNotes] = useState('');
  const [advanceAlerts, setAdvanceAlerts] = useState<AdvanceAlertOffset[]>([]);
  const [freq, setFreq] = useState<'none' | RecurrenceFreq>('none');
  const [interval, setInterval] = useState(1);
  const [byWeekday, setByWeekday] = useState<number[]>([]);
  const [seriesEndDate, setSeriesEndDate] = useState('');
  const [isImportant, setIsImportant] = useState(false);
  const [completed, setCompleted] = useState(false);

  // Scope selector for recurring edits/deletes ("Chỉ lần này" vs "Lần này và các lần sau")
  const [editScope, setEditScope] = useState<'this' | 'following'>('this');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const initializedSessionRef = useRef<string | null>(null);

  const today = todayLocalDate();
  const tomorrow = addDaysLocal(today, 1);
  const dayAfter = addDaysLocal(today, 2);

  useEffect(() => {
    if (!open) {
      initializedSessionRef.current = null;
      return;
    }
    if (editingId && !editingItem) return;

    const sessionKey = `${editingId ?? '__new__'}|${editingOccurrenceDate ?? ''}|${defaultKind}|${defaultGroupId ?? ''}|${defaultDate ?? ''}`;
    if (initializedSessionRef.current === sessionKey) return;
    initializedSessionRef.current = sessionKey;

    setError(null);
    setEditScope('this');

    if (editingItem) {
      const initTime =
        editingException?.overrideDueTime === ''
          ? ''
          : (editingException?.overrideDueTime ?? editingItem.dueTime ?? '');
      const initNotes = editingException?.overrideNotes ?? editingItem.notes;
      const initAlerts = editingItem.advanceAlerts ?? [];
      const initFreq = editingItem.recurrenceRule?.freq ?? 'none';
      const initImportant = editingException?.overrideIsImportant ?? editingItem.isImportant;
      const initCompleted = isEditingRecurringInstance
        ? (editingException?.completed ?? false)
        : editingItem.completed;

      setKind(editingItem.kind);
      setTitle(editingException?.overrideTitle ?? editingItem.title);
      setGroupId(editingItem.groupId ?? defGroupId);
      setDueDate(
        editingException?.overrideDueDate ?? editingOccurrenceDate ?? editingItem.dueDate ?? ''
      );
      setDueTime(initTime);
      setNotes(initNotes);
      setAdvanceAlerts(initAlerts);
      setFreq(initFreq);
      setInterval(editingItem.recurrenceRule?.interval ?? 1);
      setByWeekday(editingItem.recurrenceRule?.byWeekday ?? []);
      setSeriesEndDate(editingItem.seriesEndDate ?? '');
      setIsImportant(initImportant);
      setCompleted(initCompleted);
      setAdvancedOpen(
        Boolean(
          initTime ||
            initNotes.trim() ||
            initAlerts.length > 0 ||
            initFreq !== 'none' ||
            initImportant ||
            initCompleted
        )
      );
    } else {
      setKind(defaultKind);
      setTitle('');
      setGroupId(defaultGroupId ?? defGroupId);
      setDueDate(defaultDate ?? (defaultKind === 'reminder' ? today : ''));
      setDueTime('');
      setNotes('');
      setAdvanceAlerts([]);
      setFreq('none');
      setInterval(1);
      setByWeekday([]);
      setSeriesEndDate('');
      setIsImportant(false);
      setCompleted(false);
      setAdvancedOpen(false);
    }
  }, [
    open,
    editingId,
    editingItem,
    editingException,
    editingOccurrenceDate,
    isEditingRecurringInstance,
    defaultKind,
    defaultGroupId,
    defaultDate,
    defGroupId,
    today,
  ]);

  const toggleAdvanceAlert = (offset: AdvanceAlertOffset) => {
    setAdvanceAlerts((prev) =>
      prev.includes(offset) ? prev.filter((o) => o !== offset) : [...prev, offset]
    );
  };

  const toggleWeekday = (day: number) => {
    setByWeekday((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const buildRecurrenceRule = (): RecurrenceRule | null => {
    if (freq === 'none') return null;
    const safeInterval = Math.max(1, Math.min(99, Math.floor(interval || 1)));
    return freq === 'weekly' && byWeekday.length > 0
      ? { freq, interval: safeInterval, byWeekday: [...byWeekday].sort((a, b) => a - b) }
      : { freq, interval: safeInterval };
  };

  const handleSave = async () => {
    if (submitting) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError(pick('Vui lòng nhập tiêu đề.', 'Please enter a title.'));
      return;
    }
    const targetRecurrence = buildRecurrenceRule();
    if ((kind === 'reminder' || targetRecurrence !== null) && !dueDate) {
      setError(
        pick(
          'Lời nhắc hoặc mục lặp lại bắt buộc phải chọn ngày đến hạn.',
          'Reminders and recurring items require a due date.'
        )
      );
      return;
    }
    if (
      targetRecurrence !== null &&
      (!isEditingRecurringInstance || editScope === 'following') &&
      seriesEndDate &&
      dueDate &&
      seriesEndDate < dueDate
    ) {
      setError(
        pick(
          'Ngày kết thúc chuỗi phải lớn hơn hoặc bằng ngày bắt đầu.',
          'Series end date must be on or after the start date.'
        )
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      const targetDueDate = dueDate || null;
      const targetDueTime = dueTime || null;

      // Case A: Editing a recurring occurrence
      if (isEditingRecurringInstance && editingItem && editingOccurrenceDate) {
        if (editScope === 'this') {
          const isNewEx = !editingException;
          const overrideDueTimeVal =
            targetDueTime === editingItem.dueTime
              ? null
              : targetDueTime === null
              ? ''
              : targetDueTime;
          const savedEx = await upsertOccurrenceException(db, editingItem.id, editingOccurrenceDate, {
            completed,
            completedAt: completed ? now : null,
            overrideTitle: trimmed !== editingItem.title ? trimmed : null,
            overrideNotes: notes !== editingItem.notes ? notes : null,
            overrideDueDate:
              targetDueDate && targetDueDate !== editingOccurrenceDate ? targetDueDate : null,
            overrideDueTime: overrideDueTimeVal,
            overrideIsImportant: isImportant !== editingItem.isImportant ? isImportant : null,
          });
          await maybeEnqueueException(db, savedEx, isNewEx);
          if (targetDueDate !== editingOccurrenceDate || targetDueTime !== editingItem.dueTime) {
            await clearFutureNotificationDispatches(db, editingItem.id, editingOccurrenceDate);
          }
          showNotice(
            'success',
            pick(
              `Đã cập nhật riêng lần ngày ${editingOccurrenceDate}.`,
              `Updated only the ${editingOccurrenceDate} occurrence.`
            )
          );
          closeWorkItemModal();
          return;
        }

        // Scope: "Lần này và các lần sau"
        const itemAnchor = editingItem.anchorDate ?? editingItem.dueDate ?? editingOccurrenceDate;
        const hasPriorHistory = editingOccurrenceDate > itemAnchor;

        if (hasPriorHistory) {
          const splitRes = await splitRecurringSeries(db, editingItem.id, editingOccurrenceDate, {
            groupId: kind === 'task' ? groupId || defGroupId : null,
            title: trimmed,
            notes,
            dueTime: targetDueTime,
            seriesEndDate: targetRecurrence ? (seriesEndDate || null) : null,
            advanceAlerts,
            isImportant,
            recurrenceRule: targetRecurrence,
            newAnchorDate: targetDueDate ?? editingOccurrenceDate,
          });
          await maybeEnqueueWorkItem(db, splitRes.oldSeries, false);
          await maybeEnqueueWorkItem(db, splitRes.newSeries, true);
          for (const exRow of splitRes.migratedExceptionRows) {
            await maybeEnqueueException(db, exRow, false);
          }
          await clearFutureNotificationDispatches(db, editingItem.id, editingOccurrenceDate);
          showNotice(
            'success',
            pick(
              'Đã tách chuỗi từ lần này trở đi và bảo toàn lịch sử cũ.',
              'Split the series from this date forward while preserving history.'
            )
          );
          closeWorkItemModal();
          return;
        }
        // If splitting right on the very first occurrence, update the series row directly
      }

      // Case B: Create new OR update non-recurring / first-occurrence series
      const anchorDay = targetDueDate ? Number(targetDueDate.slice(8, 10)) : null;
      const rescheduled =
        editingItem &&
        (editingItem.dueDate !== targetDueDate || editingItem.dueTime !== targetDueTime);

      const record: WorkItem = editingItem
        ? {
            ...editingItem,
            kind,
            groupId: kind === 'task' ? groupId || defGroupId : null,
            title: trimmed,
            notes,
            dueDate: targetDueDate,
            dueTime: targetDueTime,
            anchorDate: targetDueDate,
            anchorDay: targetDueDate ? (editingItem.dueDate === targetDueDate ? (editingItem.anchorDay ?? anchorDay) : anchorDay) : null,
            seriesEndDate: targetRecurrence ? (seriesEndDate || null) : null,
            advanceAlerts,
            recurrenceRule: targetRecurrence,
            isImportant,
            completed: targetRecurrence ? false : completed,
            completedAt: !targetRecurrence && completed ? (editingItem.completedAt ?? now) : null,
            localRev: editingItem.localRev + 1,
            updatedAt: now,
          }
        : {
            id: createUuid(),
            kind,
            groupId: kind === 'task' ? groupId || defGroupId : null,
            originalGroupName: null,
            title: trimmed,
            notes,
            anchorDate: targetDueDate,
            anchorDay,
            dueDate: targetDueDate,
            dueTime: targetDueTime,
            seriesEndDate: targetRecurrence ? (seriesEndDate || null) : null,
            seriesRootId: null,
            splitFromId: null,
            advanceAlerts,
            recurrenceRule: targetRecurrence,
            isImportant,
            completed: targetRecurrence ? false : completed,
            completedAt: !targetRecurrence && completed ? now : null,
            serverVersion: 0,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
            deletedAt: null,
            deleteBatchId: null,
            updatedAt: now,
          };

      await db.workItems.put(record);
      await maybeEnqueueWorkItem(db, record, !editingItem);
      if (rescheduled && editingItem) {
        await clearFutureNotificationDispatches(db, editingItem.id, today);
      }
      closeWorkItemModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : pick('Không thể lưu mục.', 'Could not save item.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingItem || submitting) return;
    setSubmitting(true);
    try {
      if (isEditingRecurringInstance && editingOccurrenceDate) {
        if (editScope === 'this') {
          const isNewEx = !editingException;
          const savedEx = await upsertOccurrenceException(db, editingItem.id, editingOccurrenceDate, {
            isSkipped: true,
          });
          await maybeEnqueueException(db, savedEx, isNewEx);
          closeWorkItemModal();
          showNotice(
            'info',
            pick(
              `Đã bỏ qua riêng lần ngày ${editingOccurrenceDate}.`,
              `Skipped only the ${editingOccurrenceDate} occurrence.`
            )
          );
          return;
        }
        const itemAnchor = editingItem.anchorDate ?? editingItem.dueDate ?? editingOccurrenceDate;
        if (editingOccurrenceDate > itemAnchor) {
          const ended = await endRecurringSeriesFromDate(db, editingItem.id, editingOccurrenceDate);
          await maybeEnqueueWorkItem(db, ended, false);
          closeWorkItemModal();
          showNotice(
            'info',
            pick(
              'Đã kết thúc chuỗi lặp từ lần này trở đi (giữ lịch sử trước đó).',
              'Ended the recurring series from this date forward (history kept).'
            )
          );
          return;
        }
      }

      const undo = await softDeleteWorkItemWithUndo(db, editingItem.id);
      const deletedItem = await db.workItems.get(editingItem.id);
      if (deletedItem) {
        await maybeEnqueueWorkItem(db, deletedItem, false);
      }
      closeWorkItemModal();
      setActiveUndo(undo);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa mục.', 'Could not delete item.'));
    } finally {
      setSubmitting(false);
    }
  };

  const advancedSummaryParts: string[] = [];
  if (dueTime) advancedSummaryParts.push(dueTime);
  if (freq !== 'none') {
    const freqLabels: Record<RecurrenceFreq, string> = {
      daily: pick('Hằng ngày', 'Daily'),
      weekly: pick('Hằng tuần', 'Weekly'),
      monthly: pick('Hằng tháng', 'Monthly'),
      yearly: pick('Hằng năm', 'Yearly'),
    };
    advancedSummaryParts.push(freqLabels[freq]);
  }
  if (advanceAlerts.length > 0) {
    advancedSummaryParts.push(pick(`Báo trước (${advanceAlerts.length})`, `Alerts (${advanceAlerts.length})`));
  }
  if (notes.trim()) advancedSummaryParts.push(pick('Có ghi chú', 'Notes'));
  if (isImportant) advancedSummaryParts.push(pick('Quan trọng', 'Important'));
  if (completed) advancedSummaryParts.push(pick('Đã xong', 'Done'));

  const modalFooter = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {editingItem ? (
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleDelete()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[0.8125rem] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-4 h-4 shrink-0" />
          <span>
            {isEditingRecurringInstance
              ? editScope === 'this'
                ? pick('Bỏ qua lần này', 'Skip this occurrence')
                : pick('Xóa từ lần này trở đi', 'Delete this & following')
              : pick('Chuyển vào Thùng rác', 'Move to Trash')}
          </span>
        </button>
      ) : (
        <div />
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={closeWorkItemModal}
          className="px-4 py-2 rounded-full text-[0.875rem] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          {pick('Hủy', 'Cancel')}
        </button>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={submitting}
          className="px-5 py-2 rounded-full text-[0.875rem] font-semibold shadow-sm cursor-pointer disabled:opacity-50"
          style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
        >
          {editingItem ? pick('Cập nhật', 'Update') : pick('Lưu', 'Save')}
        </button>
      </div>
    </div>
  );

  return (
    <ModalDialog open={open} onClose={closeWorkItemModal} titleId="work-item-modal-title" footer={modalFooter}>
      <div className="flex items-center justify-between mb-4">
        <h2 id="work-item-modal-title" className="font-title font-bold text-[1.375rem] tracking-[-0.02em]">
          {editingItem
            ? pick('Chỉnh sửa mục', 'Edit Item')
            : kind === 'reminder'
            ? pick('Lời nhắc mới', 'New Reminder')
            : pick('Công việc mới', 'New Task')}
        </h2>
        <button
          type="button"
          onClick={closeWorkItemModal}
          aria-label={pick('Đóng cửa sổ', 'Close dialog')}
          className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scope Banner when editing a recurring occurrence */}
      {isEditingRecurringInstance && (
        <div
          className="mb-4 p-3 rounded-2xl border space-y-2"
          style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
        >
          <div className="flex items-center gap-1.5 text-[12px] font-semibold">
            <Repeat className="w-3.5 h-3.5" />
            {pick(
              `Phạm vi áp dụng cho chuỗi lặp (ngày ${editingOccurrenceDate})`,
              `Recurring series scope (${editingOccurrenceDate})`
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setEditScope('this')}
              className="py-1.5 px-2.5 rounded-xl text-[12px] font-semibold border cursor-pointer"
              style={
                editScope === 'this'
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                  : { borderColor: 'var(--line-strong)' }
              }
            >
              {pick('Chỉ lần này', 'This occurrence only')}
            </button>
            <button
              type="button"
              onClick={() => setEditScope('following')}
              className="py-1.5 px-2.5 rounded-xl text-[12px] font-semibold border cursor-pointer"
              style={
                editScope === 'following'
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                  : { borderColor: 'var(--line-strong)' }
              }
            >
              {pick('Lần này và các lần sau', 'This and following')}
            </button>
          </div>
        </div>
      )}

      {/* Mode Switch: Công việc vs Lời nhắc */}
      {!isEditingRecurringInstance && (
        <div
          role="tablist"
          aria-label={pick('Loại mục Kế hoạch', 'Planner item type')}
          onKeyDown={(e) =>
            handleTabListKeyDown(e, ['task', 'reminder'] as const, kind, (next) => {
              setKind(next);
              if (next === 'reminder' && !dueDate) setDueDate(today);
            })
          }
          className="grid grid-cols-2 p-1 rounded-full border mb-4"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'task'}
            tabIndex={kind === 'task' ? 0 : -1}
            onClick={() => setKind('task')}
            className="py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
            style={
              kind === 'task'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {pick('Công việc', 'Task')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'reminder'}
            tabIndex={kind === 'reminder' ? 0 : -1}
            onClick={() => {
              setKind('reminder');
              if (!dueDate) setDueDate(today);
            }}
            className="py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
            style={
              kind === 'reminder'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {pick('Lời nhắc', 'Reminder')}
          </button>
        </div>
      )}

      <div className="space-y-4">
        <div>
          <label htmlFor="wi-title" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
            {pick('Tiêu đề', 'Title')}
          </label>
          <input
            id="wi-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSave();
              }
            }}
            placeholder={
              kind === 'reminder'
                ? pick('Ví dụ: Đóng tiền điện tháng này...', 'e.g. Pay monthly electricity bill...')
                : pick('Ví dụ: Hoàn thiện giao diện Tide...', 'e.g. Polish Tide workspace...')
            }
            autoFocus
            className="w-full rounded-xl px-4 py-2.5 text-[1rem] border bg-white/85 dark:bg-slate-900/75"
            style={{ borderColor: 'var(--line-strong)' }}
          />
        </div>

        {kind === 'task' && (!isEditingRecurringInstance || editScope === 'following') && (
          <div className="tide-expand-panel">
            <label htmlFor="wi-group" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
              {pick('Nhóm công việc', 'Task Group')}
            </label>
            <select
              id="wi-group"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2.5 text-[1rem] border bg-white/85 dark:bg-slate-900/75"
              style={{ borderColor: 'var(--line-strong)' }}
            >
              {activeGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {localizeDefaultName(g.name, lang)}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Core Date Field + Clear Quick Chips */}
        <div className="space-y-2">
          <div>
            <label htmlFor="wi-date" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
              {pick('Ngày đến hạn', 'Due Date')}{' '}
              {kind === 'reminder' || freq !== 'none'
                ? pick('(bắt buộc)', '(required)')
                : pick('(tùy chọn)', '(optional)')}
            </label>
            <input
              id="wi-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2.5 text-[1rem] border bg-white/85 dark:bg-slate-900/75 tabular-nums"
              style={{ borderColor: 'var(--line-strong)' }}
            />
          </div>

          {/* Quick Date Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: pick('Hôm nay', 'Today'), val: today },
              { label: pick('Ngày mai', 'Tomorrow'), val: tomorrow },
              { label: pick('Ngày mốt', 'In 2 days'), val: dayAfter },
            ].map((chip) => (
              <button
                key={chip.val}
                type="button"
                onClick={() => setDueDate(chip.val)}
                className={`px-3 py-1.5 rounded-full text-[0.8125rem] font-medium border cursor-pointer transition-colors ${
                  dueDate === chip.val
                    ? 'border-transparent font-semibold'
                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                style={
                  dueDate === chip.val
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { borderColor: 'var(--line-strong)' }
                }
              >
                {chip.label}
              </button>
            ))}
            {kind === 'task' && freq === 'none' && (
              <button
                type="button"
                onClick={() => {
                  setDueDate('');
                  setDueTime('');
                }}
                className={`px-3 py-1.5 rounded-full text-[0.8125rem] font-medium border cursor-pointer transition-colors ${
                  !dueDate ? 'border-transparent font-semibold' : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                style={
                  !dueDate
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { borderColor: 'var(--line-strong)', color: 'var(--muted)' }
                }
              >
                {pick('Không đặt hạn', 'No due date')}
              </button>
            )}
          </div>

          {kind === 'task' && freq === 'none' && (
            <p className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
              {dueDate
                ? pick(
                    `Đang đặt hạn ${dueDate === today ? 'hôm nay' : dueDate}. Chọn "Không đặt hạn" nếu muốn lưu chưa xếp ngày.`,
                    `Scheduled for ${dueDate === today ? 'today' : dueDate}. Choose "No due date" to keep unscheduled.`
                  )
                : pick(
                    'Không đặt hạn — mục này sẽ nằm gọn trong danh sách "Chưa xếp ngày".',
                    'No due date — this task will stay in your "Unscheduled" backlog.'
                  )}
            </p>
          )}
        </div>

        {/* Progressive Disclosure: Advanced Options */}
        <div className="rounded-2xl border overflow-hidden" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            aria-controls="wi-advanced-options"
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors"
          >
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 text-[0.875rem] font-semibold">
                <SlidersHorizontal className="w-4 h-4 shrink-0 opacity-75" />
                <span>{pick('Tùy chọn nâng cao', 'Advanced options')}</span>
              </div>
              <div className="text-[0.8125rem] truncate mt-0.5" style={{ color: 'var(--muted)' }}>
                {advancedSummaryParts.length > 0
                  ? advancedSummaryParts.join(' · ')
                  : pick('Giờ, lặp lại định kỳ, báo trước, ghi chú, quan trọng', 'Time, recurrence, alerts, notes, priority')}
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 shrink-0 transition-transform duration-150 ${advancedOpen ? 'rotate-180' : ''}`}
            />
          </button>

          <div
            id="wi-advanced-options"
            className="tide-collapse-grid"
            data-open={advancedOpen ? 'true' : 'false'}
            aria-hidden={!advancedOpen}
          >
            <div className="tide-collapse-inner">
              <div className="px-4 pb-4 pt-3 space-y-4 border-t" style={{ borderColor: 'var(--line)' }}>
              {/* Due Time */}
              <div>
                <label htmlFor="wi-time" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
                  {pick('Giờ đến hạn (tùy chọn)', 'Due Time (optional)')}
                </label>
                <input
                  id="wi-time"
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="w-full sm:w-52 rounded-xl px-3.5 py-2 text-[0.9375rem] border bg-white/85 dark:bg-slate-900/75 tabular-nums"
                  style={{ borderColor: 'var(--line-strong)' }}
                />
              </div>

              {/* Recurrence Controls (hidden when editing ONLY "this" occurrence) */}
              {(!isEditingRecurringInstance || editScope === 'following') && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="wi-freq" className="flex items-center gap-1.5 text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
                        <Repeat className="w-3.5 h-3.5" />
                        {pick('Lặp lại định kỳ', 'Repeat schedule')}
                      </label>
                      <select
                        id="wi-freq"
                        value={freq}
                        onChange={(e) => {
                          const next = e.target.value as 'none' | RecurrenceFreq;
                          setFreq(next);
                          if (next === 'none') setSeriesEndDate('');
                          if (next !== 'none' && !dueDate) setDueDate(today);
                        }}
                        className="w-full rounded-xl px-3 py-2 text-[0.875rem] border bg-white/85 dark:bg-slate-900/75"
                        style={{ borderColor: 'var(--line-strong)' }}
                      >
                        <option value="none">{pick('Không lặp lại', 'Does not repeat')}</option>
                        <option value="daily">{pick('Hằng ngày', 'Daily')}</option>
                        <option value="weekly">{pick('Hằng tuần', 'Weekly')}</option>
                        <option value="monthly">{pick('Hằng tháng (theo ngày đã chọn)', 'Monthly (same calendar day)')}</option>
                        <option value="yearly">{pick('Hằng năm', 'Yearly')}</option>
                      </select>
                    </div>

                    {freq !== 'none' && (
                      <div className="tide-expand-panel">
                        <label htmlFor="wi-interval" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
                          {pick('Lặp mỗi (kỳ)', 'Repeat every')}
                        </label>
                        <input
                          id="wi-interval"
                          type="number"
                          min={1}
                          max={99}
                          value={interval}
                          onChange={(e) => setInterval(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full rounded-xl px-3 py-2 text-[0.875rem] border bg-white/85 dark:bg-slate-900/75 tabular-nums"
                          style={{ borderColor: 'var(--line-strong)' }}
                        />
                      </div>
                    )}
                  </div>

                  {freq === 'monthly' && (
                    <p className="text-[0.8125rem] tide-expand-panel" style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Ví dụ: nếu chọn ngày 31 hằng tháng, những tháng ít ngày hơn sẽ tự lấy ngày cuối tháng (28, 29 hoặc 30).',
                        'Example: a 31st monthly schedule automatically lands on the last day of shorter months (28/29/30).'
                      )}
                    </p>
                  )}

                  {freq === 'weekly' && (
                    <div className="tide-expand-panel">
                      <div className="text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
                        {pick('Các thứ trong tuần', 'Days of Week')}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {WEEKDAY_CHIPS.map((wd) => {
                          const active = byWeekday.includes(wd.day);
                          return (
                            <button
                              key={wd.day}
                              type="button"
                              aria-pressed={active}
                              onClick={() => toggleWeekday(wd.day)}
                              className="w-8 h-8 rounded-full text-[0.8125rem] font-semibold border cursor-pointer"
                              style={
                                active
                                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                                  : { borderColor: 'var(--line-strong)' }
                              }
                            >
                              {pick(wd.vi, wd.en)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {freq !== 'none' && (
                    <div className="tide-expand-panel">
                      <label htmlFor="wi-end-date" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
                        {pick('Ngày kết thúc lặp (tùy chọn)', 'End repeat date (optional)')}
                      </label>
                      <input
                        id="wi-end-date"
                        type="date"
                        value={seriesEndDate}
                        onChange={(e) => setSeriesEndDate(e.target.value)}
                        className="w-full sm:w-56 rounded-xl px-3 py-2 text-[0.875rem] border bg-white/85 dark:bg-slate-900/75 tabular-nums"
                        style={{ borderColor: 'var(--line-strong)' }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Advance Alerts Multi-Chips */}
              {(!isEditingRecurringInstance || editScope === 'following') && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[0.8125rem] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--muted)' }}>
                    <Bell className="w-3.5 h-3.5" />
                    {pick('Báo trước hạn', 'Advance reminders')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ADVANCE_ALERT_OPTIONS.map((opt) => {
                      const active = advanceAlerts.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleAdvanceAlert(opt.id)}
                          className="px-3 py-1.5 rounded-full text-[0.8125rem] font-medium border cursor-pointer"
                          style={
                            active
                              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                              : { borderColor: 'var(--line-strong)' }
                          }
                        >
                          {pick(opt.vi, opt.en)}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                    {pick(
                      'Lưu ý: thông báo nhắc chỉ hiển thị khi bạn đang mở Tide.',
                      'Note: reminder alerts only appear while Tide is open in your browser.'
                    )}
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="wi-notes" className="block text-[0.8125rem] font-semibold uppercase tracking-[0.06em] mb-1.5" style={{ color: 'var(--muted)' }}>
                  {pick('Ghi chú', 'Notes')}
                </label>
                <textarea
                  id="wi-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={pick('Chi tiết cần nhớ...', 'Additional details...')}
                  className="w-full rounded-xl px-3.5 py-2 text-[0.875rem] border bg-white/85 dark:bg-slate-900/75 resize-y"
                  style={{ borderColor: 'var(--line-strong)' }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-0.5">
                <label className="inline-flex items-center gap-2 text-[0.875rem] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isImportant}
                    onChange={(e) => setIsImportant(e.target.checked)}
                    className="w-4 h-4 accent-amber-500"
                  />
                  <Star className={`w-4 h-4 ${isImportant ? 'fill-amber-400 text-amber-500' : 'opacity-65'}`} />
                  <span>{pick('Quan trọng', 'Important')}</span>
                </label>

                {(!isEditingRecurringInstance || editScope === 'this') && (
                  <label className="inline-flex items-center gap-2 text-[0.875rem] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={completed}
                      onChange={(e) => setCompleted(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>{pick('Đã hoàn thành', 'Completed')}</span>
                  </label>
                )}
              </div>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl px-3.5 py-2.5 text-[0.875rem] font-medium tide-expand-panel"
            style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
          >
            {error}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
