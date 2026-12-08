import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Plus,
  Repeat,
  Sparkles,
  Star,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import {
  addDaysLocal,
  dayOfWeekLocal,
  daysInMonth,
  expandWorkItemOccurrences,
  formatLocalDate,
  todayLocalDate,
  upsertOccurrenceException,
  type ExpandedOccurrence,
} from '../../domain/recurrence';
import { useUiStore } from '../../store/uiStore';
import { maybeEnqueueException, maybeEnqueueWorkItem } from '../../lib/plannerOutboxHook';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import {
  formatDayHeading,
  formatMonthChip,
  formatMonthSubLabel,
  formatMonthTitle,
  localizeDefaultName,
  useI18n,
} from '../../lib/i18n';
import type {
  AccountPreferences,
  CompletedDisplayMode,
  DeviceSettings,
  TaskGroup,
  WorkItem,
  WorkItemException,
} from '../../types/models';
import { OceanShelf } from './OceanShelf';
import { WorkItemModal } from './WorkItemModal';
import { PlanningReviewModal } from './PlanningReviewModal';
import { FloatingMenuPortal } from '../../components/ui/FloatingMenuPortal';

const WEEKDAY_SHORT_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAY_SHORT_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface PlannerPageProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
  exceptions: WorkItemException[];
}

export function PlannerPage({
  db,
  preferences,
  deviceSettings,
  taskGroups,
  workItems,
  exceptions,
}: PlannerPageProps) {
  const {
    shelfTab,
    selectedTaskGroupId,
    setSelectedTaskGroupId,
    selectedReminderBucket,
    calendarMode,
    setCalendarMode,
    showCompleted,
    setShowCompleted,
    viewYear,
    viewMonth,
    setViewYearMonth,
    stepMonth,
    jumpToday,
    openWorkItemModal,
    openReviewModal,
  } = useUiStore();
  const { lang, pick } = useI18n();

  const today = todayLocalDate();
  const tomorrow = addDaysLocal(today, 1);

  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const monthPickerPresence = useAnimatedPresence(monthPickerOpen, 160);
  const displayMenuPresence = useAnimatedPresence(displayMenuOpen, 160);
  const [showFullMonthTimeline, setShowFullMonthTimeline] = useState(false);
  const [hideEmptyDays, setHideEmptyDays] = useState(false);
  const [selectedMobileDate, setSelectedMobileDate] = useState<string>(today);
  const monthPickerBtnRef = useRef<HTMLButtonElement>(null);
  const displayMenuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setShowFullMonthTimeline(false);
    const todayYear = Number(today.slice(0, 4));
    const todayMonth = Number(today.slice(5, 7));
    setSelectedMobileDate(
      viewYear === todayYear && viewMonth === todayMonth ? today : formatLocalDate(viewYear, viewMonth, 1)
    );
  }, [viewYear, viewMonth, today]);

  // Clear orphaned selectedTaskGroupId when that group is deleted or disappears after sync/import
  useEffect(() => {
    if (selectedTaskGroupId === null || taskGroups.length === 0) return;
    const stillActive = taskGroups.some((g) => g.id === selectedTaskGroupId && g.deletedAt === null);
    if (!stillActive) {
      setSelectedTaskGroupId(null);
    }
  }, [selectedTaskGroupId, taskGroups, setSelectedTaskGroupId]);

  const groupMap = useMemo(
    () => new Map(taskGroups.map((g) => [g.id, g])),
    [taskGroups]
  );

  // Month grid cells (Monday-first 7-column grid)
  const monthGridCells = useMemo(() => {
    const firstDate = formatLocalDate(viewYear, viewMonth, 1);
    const firstDow = dayOfWeekLocal(firstDate); // 0=Sun..6=Sat
    const mondayOffset = (firstDow + 6) % 7;
    const gridStart = addDaysLocal(firstDate, -mondayOffset);
    const totalDays = daysInMonth(viewYear, viewMonth);
    const totalCells = Math.ceil((mondayOffset + totalDays) / 7) * 7;

    return Array.from({ length: totalCells }, (_, i) => {
      const dateStr = addDaysLocal(gridStart, i);
      const inCurrentMonth = Number(dateStr.slice(5, 7)) === viewMonth;
      return { dateStr, dayNum: Number(dateStr.slice(8, 10)), inCurrentMonth };
    });
  }, [viewYear, viewMonth]);

  // Expand all active workItems (including recurring series) across visible range + generous overdue lookback
  const expandedAllInView = useMemo(() => {
    const gridFirst = monthGridCells[0]?.dateStr ?? formatLocalDate(viewYear, viewMonth, 1);
    const gridLast =
      monthGridCells[monthGridCells.length - 1]?.dateStr ??
      formatLocalDate(viewYear, viewMonth, daysInMonth(viewYear, viewMonth));
    const overdueLookback = addDaysLocal(today, -180);
    const rangeStart = gridFirst < overdueLookback ? gridFirst : overdueLookback;
    const rangeEnd = gridLast;

    const list: ExpandedOccurrence[] = [];
    for (const item of workItems) {
      if (item.deletedAt !== null) continue;
      if (!item.recurrenceRule && !item.completed && item.dueDate && item.dueDate < rangeStart) {
        list.push({
          workItemId: item.id,
          sourceItem: item,
          occurrenceDate: item.dueDate,
          effectiveDueDate: item.dueDate,
          effectiveDueTime: item.dueTime,
          title: item.title,
          notes: item.notes,
          completed: false,
          completedAt: null,
          isImportant: item.isImportant,
          isRecurring: false,
          hasException: false,
        });
        continue;
      }
      const occs = expandWorkItemOccurrences(item, exceptions, rangeStart, rangeEnd);
      list.push(...occs);
    }
    return list;
  }, [workItems, exceptions, monthGridCells, viewYear, viewMonth, today]);

  const filteredOccurrences = useMemo(() => {
    return expandedAllInView.filter((occ) => {
      const item = occ.sourceItem;

      if (shelfTab === 'tasks') {
        if (selectedTaskGroupId !== null) {
          if (item.kind !== 'task' || item.groupId !== selectedTaskGroupId) return false;
        }
      } else {
        if (item.kind !== 'reminder') return false;
        if (selectedReminderBucket === 'overdue') {
          if (occ.completed || occ.effectiveDueDate >= today) return false;
        } else if (selectedReminderBucket === 'today') {
          if (occ.completed || occ.effectiveDueDate !== today) return false;
        } else if (selectedReminderBucket === 'important') {
          if (occ.completed || !occ.isImportant) return false;
        } else if (selectedReminderBucket === 'upcoming') {
          if (occ.completed || occ.effectiveDueDate <= today) return false;
        } else if (selectedReminderBucket === 'completed') {
          if (!occ.completed) return false;
        }
      }

      if (occ.completed) {
        if (shelfTab === 'reminders' && selectedReminderBucket === 'completed') return true;
        if (!showCompleted || preferences.completedDisplay === 'hide') return false;
      }

      return true;
    });
  }, [
    expandedAllInView,
    shelfTab,
    selectedTaskGroupId,
    selectedReminderBucket,
    showCompleted,
    preferences.completedDisplay,
    today,
  ]);

  const monthPrefix = `${String(viewYear).padStart(4, '0')}-${String(viewMonth).padStart(2, '0')}`;
  const completedInMonthCount = expandedAllInView.filter(
    (occ) => occ.completed && occ.effectiveDueDate.startsWith(monthPrefix)
  ).length;

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, ExpandedOccurrence[]>();
    for (const occ of filteredOccurrences) {
      const list = map.get(occ.effectiveDueDate) ?? [];
      list.push(occ);
      map.set(occ.effectiveDueDate, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (a.effectiveDueTime ?? '99:99').localeCompare(b.effectiveDueTime ?? '99:99');
      });
    }
    return map;
  }, [filteredOccurrences]);

  const toggleOccurrenceCompleted = async (occ: ExpandedOccurrence) => {
    const now = new Date().toISOString();
    const nextCompleted = !occ.completed;

    if (occ.isRecurring) {
      const existingEx = exceptions.find(
        (ex) => ex.workItemId === occ.workItemId && ex.occurrenceDate === occ.occurrenceDate
      );
      const savedEx = await upsertOccurrenceException(db, occ.workItemId, occ.occurrenceDate, {
        completed: nextCompleted,
        completedAt: nextCompleted ? now : null,
      });
      await maybeEnqueueException(db, savedEx, !existingEx);
      return;
    }

    const item = occ.sourceItem;
    const updated: WorkItem = {
      ...item,
      completed: nextCompleted,
      completedAt: nextCompleted ? now : null,
      localRev: item.localRev + 1,
      updatedAt: now,
    };
    await db.workItems.put(updated);
    await maybeEnqueueWorkItem(db, updated, false);
  };

  const completedVisible = showCompleted && preferences.completedDisplay !== 'hide';

  const setCompletedDisplayMode = async (mode: CompletedDisplayMode) => {
    setShowCompleted(mode !== 'hide');
    const meta = await db.accountMeta.get('account');
    if (!meta) return;
    await db.accountMeta.put({
      ...meta,
      preferences: { ...meta.preferences, completedDisplay: mode },
      localRev: meta.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
    setDisplayMenuOpen(false);
  };

  const handleToggleCompletedVisible = async () => {
    if (completedVisible) {
      setShowCompleted(false);
      return;
    }
    setShowCompleted(true);
    if (preferences.completedDisplay === 'hide') {
      const meta = await db.accountMeta.get('account');
      if (meta) {
        await db.accountMeta.put({
          ...meta,
          preferences: { ...meta.preferences, completedDisplay: 'strike' },
          localRev: meta.localRev + 1,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  };

  // Timeline dates for viewed month — starts cleanly at Today (plus any earlier dates with incomplete/overdue items)
  const allMonthTimelineDates = useMemo(() => {
    const totalDays = daysInMonth(viewYear, viewMonth);
    const todayYear = Number(today.slice(0, 4));
    const todayMonth = Number(today.slice(5, 7));
    const todayDay = Number(today.slice(8, 10));
    const isCurrentMonth = viewYear === todayYear && viewMonth === todayMonth;
    const startDay = isCurrentMonth ? todayDay : 1;
    const firstShown = formatLocalDate(viewYear, viewMonth, startDay);

    const dates: string[] = [];
    if (isCurrentMonth) {
      const earlierDates = [...occurrencesByDate.keys()]
        .filter((d) => d < firstShown && (occurrencesByDate.get(d)?.some((occ) => !occ.completed) ?? false))
        .sort();
      dates.push(...earlierDates);
    }
    for (let d = startDay; d <= totalDays; d++) {
      dates.push(formatLocalDate(viewYear, viewMonth, d));
    }
    return { dates, isCurrentMonth, firstShown };
  }, [viewYear, viewMonth, today, occurrencesByDate]);

  // Compact default window: Today + next 7 days (8 days) or all dates with items; expandable to full month
  const { timelineDates, hiddenRemainingDays, hiddenRemainingItemCount, totalVisibleMonthItems } = useMemo(() => {
    const { dates, isCurrentMonth, firstShown } = allMonthTimelineDates;
    const totalItems = dates.reduce((sum, d) => sum + (occurrencesByDate.get(d)?.length ?? 0), 0);

    if (hideEmptyDays) {
      const populated = dates.filter((d) => (occurrencesByDate.get(d)?.length ?? 0) > 0);
      const result = populated.length > 0 ? populated : isCurrentMonth ? [today] : dates.slice(0, 1);
      return {
        timelineDates: result,
        hiddenRemainingDays: 0,
        hiddenRemainingItemCount: 0,
        totalVisibleMonthItems: totalItems,
      };
    }

    if (showFullMonthTimeline) {
      return {
        timelineDates: dates,
        hiddenRemainingDays: 0,
        hiddenRemainingItemCount: 0,
        totalVisibleMonthItems: totalItems,
      };
    }

    const windowEnd = addDaysLocal(firstShown, 7);
    const compactDates = dates.filter(
      (d) => d <= windowEnd || (occurrencesByDate.get(d)?.length ?? 0) > 0
    );
    const hiddenDates = dates.filter((d) => !compactDates.includes(d));
    const hiddenItems = hiddenDates.reduce((sum, d) => sum + (occurrencesByDate.get(d)?.length ?? 0), 0);

    return {
      timelineDates: compactDates,
      hiddenRemainingDays: hiddenDates.length,
      hiddenRemainingItemCount: hiddenItems,
      totalVisibleMonthItems: totalItems,
    };
  }, [allMonthTimelineDates, occurrencesByDate, hideEmptyDays, showFullMonthTimeline, today]);

  const formatDayHeader = (dateStr: string) => {
    return formatDayHeading(dateStr, today, tomorrow, lang);
  };

  const formatShortDate = (dateStr: string) => {
    return `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}/${dateStr.slice(0, 4)}`;
  };

  const renderOccurrenceCard = (occ: ExpandedOccurrence) => {
    const item = occ.sourceItem;
    const group = item.groupId ? groupMap.get(item.groupId) : undefined;
    const isOverdue = !occ.completed && occ.effectiveDueDate < today;
    const isToday = occ.effectiveDueDate === today;
    const dotColor = group?.color ?? (isOverdue ? '#e05a47' : '#1d8a99');

    return (
      <div
        key={`${occ.workItemId}-${occ.occurrenceDate}`}
        className={`flex items-center gap-3.5 px-4 py-3.5 rounded-2xl border transition-colors bg-white/85 dark:bg-slate-900/75 shadow-2xs ${
          occ.completed ? 'opacity-65' : ''
        }`}
        style={{ borderColor: 'var(--line)' }}
      >
        <button
          type="button"
          onClick={() => void toggleOccurrenceCompleted(occ)}
          aria-label={
            occ.completed
              ? `Đánh dấu chưa xong: ${occ.title}`
              : `Đánh dấu hoàn thành: ${occ.title}`
          }
          className="w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          style={{
            borderColor: occ.completed ? '#10b981' : dotColor,
            backgroundColor: occ.completed ? '#10b981' : 'transparent',
            color: '#fff',
          }}
        >
          {occ.completed && <Check className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={() =>
            openWorkItemModal({
              editingId: occ.workItemId,
              editingOccurrenceDate: occ.isRecurring ? occ.occurrenceDate : null,
            })
          }
          className="flex-1 text-left min-w-0 cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`text-[1.0625rem] font-semibold leading-snug break-words ${
                occ.completed && preferences.completedDisplay === 'strike'
                  ? 'line-through'
                  : ''
              }`}
            >
              {occ.title}
            </span>
            {occ.isRecurring && (
              <Repeat
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--muted)' }}
                aria-label="Lặp lại định kỳ"
              />
            )}
          </div>
          <div
            className="flex flex-wrap items-center gap-2 text-[0.875rem] mt-1 font-medium"
            style={{ color: 'var(--muted)' }}
          >
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[0.8125rem] font-semibold"
              style={{
                background: `${dotColor}1f`,
                color: 'var(--ink)',
              }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: dotColor }}
              />
              {group ? localizeDefaultName(group.name, lang) : isToday ? pick('Hôm nay', 'Today') : pick('Lời nhắc', 'Reminder')}
            </span>
            <span className="tabular-nums">
              {formatShortDate(occ.effectiveDueDate)}
              {occ.effectiveDueTime ? ` ${occ.effectiveDueTime}` : ''}
            </span>
            {item.originalGroupName && group?.isDefault && (
              <span>{pick(`chuyển từ ${item.originalGroupName}`, `moved from ${item.originalGroupName}`)}</span>
            )}
          </div>
        </button>

        {occ.isImportant && (
          <Star
            className="w-4 h-4 fill-amber-400 text-amber-500 shrink-0"
            aria-label={pick('Quan trọng', 'Important')}
          />
        )}
      </div>
    );
  };

  const selectedMobileItems = occurrencesByDate.get(selectedMobileDate) ?? [];

  return (
    <div>
      {/* Page Title & Immediate Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="tide-page-title">{pick('Kế hoạch', 'Planner')}</h1>

        <button
          type="button"
          onClick={() =>
            openWorkItemModal({
              defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
              defaultGroupId: selectedTaskGroupId,
              defaultDate: today,
            })
          }
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[1rem] font-semibold shadow-sm cursor-pointer transition-transform hover:scale-[1.02]"
          style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
        >
          <Plus className="w-[18px] h-[18px]" />
          {shelfTab === 'reminders' ? pick('Thêm lời nhắc', 'Add Reminder') : pick('Thêm công việc', 'Add Task')}
        </button>
      </div>

      {/* Balanced Desktop Layout: uses side-by-side from 1024px+ now that the floating rail is compact */}
      <div className="grid grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)] xl:grid-cols-[296px_minmax(0,1fr)] 2xl:grid-cols-[324px_minmax(0,1fr)] gap-5 lg:gap-6 items-start">
        <OceanShelf
          db={db}
          preferences={preferences}
          deviceSettings={deviceSettings}
          taskGroups={taskGroups}
          workItems={workItems}
          exceptions={exceptions}
        />

        {/* Frosted Calendar & Timeline Container */}
        <section
          aria-label={pick('Lịch trình theo ngày và tháng', 'Daily and monthly schedule')}
          className="rounded-[24px] p-4 sm:p-6 glass-panel shadow-sm min-w-0"
        >
          {/* Compact Editorial Toolbar (2 clean rows max on 390px mobile) */}
          <div
            className="space-y-3 pb-4 border-b"
            style={{ borderColor: 'var(--line)' }}
          >
            {/* Row 1: Month Title + Compact Stepper + Nhìn lại */}
            <div className="flex flex-wrap items-center justify-between gap-2 relative">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => stepMonth(-1)}
                  aria-label={pick('Tháng trước', 'Previous month')}
                  className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  ref={monthPickerBtnRef}
                  type="button"
                  onClick={() => {
                    setDisplayMenuOpen(false);
                    setMonthPickerOpen((v) => !v);
                  }}
                  aria-expanded={monthPickerOpen}
                  className="tide-section-title px-2 py-1 rounded-xl hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer tabular-nums"
                >
                  {formatMonthTitle(viewYear, viewMonth, lang)}
                </button>
                <button
                  type="button"
                  onClick={() => stepMonth(1)}
                  aria-label={pick('Tháng sau', 'Next month')}
                  className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    jumpToday();
                    setSelectedMobileDate(today);
                  }}
                  className="px-3.5 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
                >
                  {pick('Hôm nay', 'Today')}
                </button>
                <button
                  type="button"
                  onClick={openReviewModal}
                  aria-label={pick('Mở tổng kết Nhìn lại', 'Open Review summary')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
                >
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>{pick('Nhìn lại', 'Review')}</span>
                </button>
              </div>

              <FloatingMenuPortal
                anchorEl={monthPickerBtnRef.current}
                mounted={monthPickerPresence.mounted}
                closing={monthPickerPresence.closing}
                onClose={() => setMonthPickerOpen(false)}
                align="left"
                offsetY={8}
                role="dialog"
                ariaLabel={pick('Chọn tháng và năm', 'Select month and year')}
                className="w-64 p-3.5 rounded-2xl"
              >
                <div className="flex items-center justify-between mb-3">
                  <button
                    type="button"
                    onClick={() => setViewYearMonth(viewYear - 1, viewMonth)}
                    className="px-2.5 py-1 rounded-lg hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer font-semibold"
                  >
                    −
                  </button>
                  <span className="font-title font-bold text-[1rem] tabular-nums">{viewYear}</span>
                  <button
                    type="button"
                    onClick={() => setViewYearMonth(viewYear + 1, viewMonth)}
                    className="px-2.5 py-1 rounded-lg hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer font-semibold"
                  >
                    +
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setViewYearMonth(viewYear, m);
                        setMonthPickerOpen(false);
                      }}
                      className="py-2 rounded-xl text-[0.875rem] font-semibold cursor-pointer tabular-nums"
                      style={
                        m === viewMonth
                          ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                          : undefined
                      }
                    >
                      {formatMonthChip(m, lang)}
                    </button>
                  ))}
                </div>
              </FloatingMenuPortal>
            </div>

            {/* Row 2: Dòng thời gian | Lịch tháng + Compact Completed Display Popover */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label={pick('Chế độ xem lịch', 'Calendar view mode')}
                onKeyDown={(e) =>
                  handleTabListKeyDown(e, ['timeline', 'month'] as const, calendarMode, setCalendarMode)
                }
                className="inline-flex p-1 rounded-full border"
                style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={calendarMode === 'timeline'}
                  tabIndex={calendarMode === 'timeline' ? 0 : -1}
                  onClick={() => setCalendarMode('timeline')}
                  className="px-4 py-1.5 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
                  style={
                    calendarMode === 'timeline'
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                      : { color: 'var(--muted)' }
                  }
                >
                  {pick('Dòng thời gian', 'Timeline')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={calendarMode === 'month'}
                  tabIndex={calendarMode === 'month' ? 0 : -1}
                  onClick={() => setCalendarMode('month')}
                  className="px-4 py-1.5 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
                  style={
                    calendarMode === 'month'
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                      : { color: 'var(--muted)' }
                  }
                >
                  {pick('Lịch tháng', 'Month')}
                </button>
              </div>

              {/* Compact Timeline Empty-Days Toggle + Completed Filter Menu */}
              <div className="flex flex-wrap items-center gap-1.5">
                {calendarMode === 'timeline' && (
                  <button
                    type="button"
                    aria-pressed={hideEmptyDays}
                    onClick={() => setHideEmptyDays((v) => !v)}
                    className="px-3.5 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer transition-colors whitespace-nowrap hover:bg-black/5 dark:hover:bg-white/10"
                    style={
                      hideEmptyDays
                        ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                        : { background: 'var(--soft)', borderColor: 'var(--line)' }
                    }
                  >
                    {hideEmptyDays
                      ? pick('Đang ẩn ngày trống', 'Empty days hidden')
                      : pick('Ẩn ngày trống', 'Hide empty days')}
                  </button>
                )}

                <div className="relative">
                  <button
                    ref={displayMenuBtnRef}
                    type="button"
                    onClick={() => {
                      setMonthPickerOpen(false);
                      setDisplayMenuOpen((v) => !v);
                    }}
                    aria-expanded={displayMenuOpen}
                    aria-label={pick('Tùy chọn việc đã xong', 'Completed items options')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer tabular-nums whitespace-nowrap hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
                  >
                    <Eye className="w-4 h-4 opacity-75" />
                    <span>{pick('Đã xong', 'Done')} ({completedInMonthCount})</span>
                  </button>

                  <FloatingMenuPortal
                    anchorEl={displayMenuBtnRef.current}
                    mounted={displayMenuPresence.mounted}
                    closing={displayMenuPresence.closing}
                    onClose={() => setDisplayMenuOpen(false)}
                    align="right"
                    offsetY={8}
                    role="menu"
                    ariaLabel={pick('Tùy chọn hiển thị việc đã xong', 'Completed items display options')}
                    className="w-56 p-2 rounded-2xl space-y-1"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleToggleCompletedVisible()}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <span>
                        {completedVisible
                          ? pick('Ẩn việc đã xong', 'Hide completed')
                          : pick('Hiện việc đã xong', 'Show completed')}
                      </span>
                      {completedVisible && <Check className="w-4 h-4" />}
                    </button>
                    <div className="border-t my-1" style={{ borderColor: 'var(--line)' }} />
                    <div
                      className="px-3 py-1 text-[0.75rem] font-semibold uppercase tracking-[0.08em]"
                      style={{ color: 'var(--muted)' }}
                    >
                      {pick('Kiểu hiển thị', 'Display Style')}
                    </div>
                    {(
                      [
                        { id: 'strike', label: pick('Gạch ngang', 'Strikethrough') },
                        { id: 'flexible', label: pick('Làm mờ nhẹ', 'Subtle dim') },
                        { id: 'hide', label: pick('Ẩn hoàn toàn', 'Hide completely') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        onClick={() => void setCompletedDisplayMode(opt.id)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <span>{opt.label}</span>
                        {preferences.completedDisplay === opt.id && <Check className="w-4 h-4" />}
                      </button>
                    ))}
                  </FloatingMenuPortal>
                </div>
              </div>
            </div>
          </div>

          {/* View 1: Editorial Timeline */}
          {calendarMode === 'timeline' ? (
            <div key={`view-timeline-${viewYear}-${viewMonth}`} className="tide-fade-soft">
              {/* Guiding Empty State Prompt when current filter/month has 0 items */}
              {totalVisibleMonthItems === 0 && (
                <div
                  className="mt-4 mb-2 rounded-2xl p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 tide-expand-panel"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                >
                  <div className="space-y-1">
                    <div className="font-title font-bold text-[1.0625rem]">
                      {shelfTab === 'reminders'
                        ? pick('Có lịch hẹn hay hạn chót nào cần nhớ không?', 'Anything important you want to remember?')
                        : pick('Hôm nay bạn muốn hoàn thành điều gì?', 'What would you like to finish today?')}
                    </div>
                    <p className="text-[0.875rem]" style={{ color: 'var(--muted)' }}>
                      {shelfTab === 'reminders'
                        ? pick(
                            'Tạo lời nhắc đầu tiên để Tide báo ngay khi đến ngày hẹn.',
                            'Create your first reminder so Tide keeps upcoming dates in view.'
                          )
                        : pick(
                            'Bắt đầu bằng một công việc nhỏ cho hôm nay, hoặc chọn nhanh một ngày trong 7 ngày tới bên dưới.',
                            'Start with one clear task for today, or pick any day in the next 7 days below.'
                          )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openWorkItemModal({
                        defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
                        defaultGroupId: selectedTaskGroupId,
                        defaultDate: today,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold cursor-pointer shrink-0 shadow-xs"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <Plus className="w-4 h-4" />
                    {shelfTab === 'reminders'
                      ? pick('Tạo lời nhắc đầu tiên', 'Create first reminder')
                      : pick('Tạo công việc đầu tiên', 'Create first task')}
                  </button>
                </div>
              )}

              <div
                key={`days-${hideEmptyDays}-${showFullMonthTimeline}`}
                className="divide-y tide-fade-soft"
                style={{ borderColor: 'var(--line)' }}
              >
              {timelineDates.map((dateStr) => {
                const dayItems = occurrencesByDate.get(dateStr) ?? [];
                const dayNum = Number(dateStr.slice(8, 10));
                const monthNum = Number(dateStr.slice(5, 7));
                const yearNum = Number(dateStr.slice(0, 4));
                const isPast = dateStr < today;

                return (
                  <div
                    key={dateStr}
                    className={`${dayItems.length === 0 ? 'py-3.5 sm:py-4' : 'py-5 sm:py-6'} flex flex-col sm:flex-row gap-3 sm:gap-6 items-start`}
                  >
                    {/* Editorial Date Column */}
                    <div className="w-full sm:w-32 shrink-0 flex sm:flex-col items-baseline sm:items-start justify-between sm:justify-start gap-2 sm:gap-0">
                      <div>
                        <div
                          className={`text-[1rem] font-bold ${
                            isPast && dateStr !== today ? 'text-red-700 dark:text-red-400' : ''
                          }`}
                          style={dateStr === today ? { color: 'var(--accent-teal)' } : undefined}
                        >
                          {formatDayHeader(dateStr)}
                        </div>
                        <div className="tide-day-number mt-0.5">{dayNum}</div>
                      </div>
                      <div className="text-right sm:text-left sm:mt-1">
                        <div
                          className="text-[0.875rem] font-medium tabular-nums"
                          style={{ color: 'var(--muted)' }}
                        >
                          {formatMonthSubLabel(yearNum, monthNum, lang)}
                        </div>
                        {dayItems.length > 0 && (
                          <div
                            className="text-[0.875rem] font-medium mt-0.5 tabular-nums"
                            style={{ color: 'var(--muted)' }}
                          >
                            {dayItems.length}{' '}
                            {shelfTab === 'reminders'
                              ? pick('lời nhắc', dayItems.length === 1 ? 'reminder' : 'reminders')
                              : pick('công việc', dayItems.length === 1 ? 'task' : 'tasks')}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Day Items Stream */}
                    <div className="flex-1 min-w-0 w-full space-y-2.5">
                      {dayItems.length === 0 ? (
                        <div className="flex items-center justify-between gap-3 py-1.5">
                          <span
                            className="text-[0.9375rem] font-medium whitespace-nowrap"
                            style={{ color: 'var(--muted)' }}
                          >
                            {shelfTab === 'reminders'
                              ? pick('Chưa có lời nhắc', 'No reminders')
                              : pick('Chưa có công việc', 'No tasks')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openWorkItemModal({
                                defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
                                defaultGroupId: selectedTaskGroupId,
                                defaultDate: dateStr,
                              })
                            }
                            className="inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold px-3.5 py-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            <Plus className="w-4 h-4" />
                            {pick('Thêm', 'Add')}
                          </button>
                        </div>
                      ) : (
                        <>
                          {dayItems.map(renderOccurrenceCard)}

                          <button
                            type="button"
                            onClick={() =>
                              openWorkItemModal({
                                defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
                                defaultGroupId: selectedTaskGroupId,
                                defaultDate: dateStr,
                              })
                            }
                            className={`inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold px-3.5 py-1.5 rounded-full cursor-pointer transition-colors ${
                              dateStr === today
                                ? 'shadow-xs'
                                : 'hover:bg-black/8 dark:hover:bg-white/12'
                            }`}
                            style={
                              dateStr === today
                                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                                : undefined
                            }
                          >
                            <Plus className="w-4 h-4" />
                            {dateStr === today
                              ? shelfTab === 'reminders'
                                ? pick('Thêm lời nhắc', 'Add Reminder')
                                : pick('Thêm công việc', 'Add Task')
                              : pick(`Thêm mục ngày ${dayNum}/${monthNum}`, `Add item for ${monthNum}/${dayNum}`)}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
              </div>

              {/* Compact 7-day -> Full-month expand/collapse bar */}
              {!hideEmptyDays && (hiddenRemainingDays > 0 || showFullMonthTimeline) && (
                <div className="pt-4 mt-2 border-t flex flex-wrap items-center justify-center gap-2" style={{ borderColor: 'var(--line)' }}>
                  {hiddenRemainingDays > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowFullMonthTimeline(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ background: 'var(--soft)', borderColor: 'var(--line-strong)' }}
                    >
                      {pick(
                        `Xem hết tháng (còn ${hiddenRemainingDays} ngày trống${hiddenRemainingItemCount > 0 ? `, ${hiddenRemainingItemCount} mục` : ''})`,
                        `Show rest of month (${hiddenRemainingDays} more days)`
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowFullMonthTimeline(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ background: 'var(--soft)', borderColor: 'var(--line-strong)' }}
                    >
                      {pick('Thu gọn về hôm nay & 7 ngày tới', 'Show today & next 7 days')}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* View 2: 7-Column Month Grid */
            <div key={`view-month-${viewYear}-${viewMonth}`} className="mt-4 tide-fade-soft">
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-2">
                {(lang === 'en' ? WEEKDAY_SHORT_EN : WEEKDAY_SHORT_VI).map((wd) => (
                  <div
                    key={wd}
                    className="text-center text-[0.8125rem] font-bold uppercase tracking-[0.06em] py-1"
                    style={{ color: 'var(--muted)' }}
                  >
                    {wd}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {monthGridCells.map((cell) => {
                  const cellItems = occurrencesByDate.get(cell.dateStr) ?? [];
                  const isToday = cell.dateStr === today;
                  const isSelectedMobile = cell.dateStr === selectedMobileDate;

                  return (
                    <div
                      key={cell.dateStr}
                      className={`rounded-xl sm:rounded-2xl border transition-colors ${
                        cell.inCurrentMonth
                          ? 'bg-white/75 dark:bg-slate-900/60'
                          : 'bg-white/30 dark:bg-slate-900/25 opacity-55'
                      }`}
                      style={{
                        borderColor: isSelectedMobile ? 'var(--ink)' : 'var(--line)',
                      }}
                    >
                      {/* Mobile Compact Dot Cell (< 640px) */}
                      <button
                        type="button"
                        onClick={() => setSelectedMobileDate(cell.dateStr)}
                        aria-label={pick(
                          `Chọn ngày ${cell.dateStr} (${cellItems.length} mục)`,
                          `Select ${cell.dateStr} (${cellItems.length} items)`
                        )}
                        aria-pressed={isSelectedMobile}
                        className="sm:hidden w-full min-h-[54px] py-1.5 px-0.5 flex flex-col items-center justify-between cursor-pointer"
                      >
                        <span
                          className="text-[0.875rem] font-bold tabular-nums w-6 h-6 rounded-full flex items-center justify-center"
                          style={
                            isToday
                              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                              : undefined
                          }
                        >
                          {cell.dayNum}
                        </span>
                        <span className="flex items-center gap-0.5 h-2 mt-1">
                          {cellItems.slice(0, 3).map((occ) => {
                            const grp = occ.sourceItem.groupId
                              ? groupMap.get(occ.sourceItem.groupId)
                              : undefined;
                            return (
                              <span
                                key={`${occ.workItemId}-${occ.occurrenceDate}`}
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: grp?.color ?? '#1d8a99' }}
                              />
                            );
                          })}
                          {cellItems.length > 3 && (
                            <span className="text-[0.6875rem] font-bold leading-none">+</span>
                          )}
                        </span>
                      </button>

                      {/* Desktop Roomy Cell (>= 640px) */}
                      <div className="hidden sm:flex min-h-[108px] p-2 flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="text-[0.875rem] font-bold tabular-nums w-7 h-7 rounded-full flex items-center justify-center"
                            style={
                              isToday
                                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                                : undefined
                            }
                          >
                            {cell.dayNum}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openWorkItemModal({
                                defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
                                defaultGroupId: selectedTaskGroupId,
                                defaultDate: cell.dateStr,
                              })
                            }
                            aria-label={pick(`Thêm mục ngày ${cell.dateStr}`, `Add item for ${cell.dateStr}`)}
                            className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1 overflow-hidden">
                          {cellItems.slice(0, 3).map((occ) => {
                            const grp = occ.sourceItem.groupId
                              ? groupMap.get(occ.sourceItem.groupId)
                              : undefined;
                            return (
                              <button
                                key={`${occ.workItemId}-${occ.occurrenceDate}`}
                                type="button"
                                onClick={() =>
                                  openWorkItemModal({
                                    editingId: occ.workItemId,
                                    editingOccurrenceDate: occ.isRecurring ? occ.occurrenceDate : null,
                                  })
                                }
                                className={`w-full text-left text-[0.8125rem] font-medium px-2 py-1 rounded-lg truncate cursor-pointer flex items-center gap-1.5 bg-white/90 dark:bg-slate-900/85 ${
                                  occ.completed
                                    ? preferences.completedDisplay === 'strike'
                                      ? 'line-through opacity-60'
                                      : 'opacity-60'
                                    : ''
                                }`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: grp?.color ?? '#1d8a99' }}
                                />
                                <span className="truncate">{occ.title}</span>
                              </button>
                            );
                          })}
                          {cellItems.length > 3 && (
                            <div
                              className="text-[0.75rem] px-1 font-medium tabular-nums"
                              style={{ color: 'var(--muted)' }}
                            >
                              {pick(`+${cellItems.length - 3} mục nữa`, `+${cellItems.length - 3} more`)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Mobile Selected Day Detail Panel (< 640px) */}
              <div
                key={selectedMobileDate}
                className="sm:hidden mt-4 p-4 rounded-2xl border space-y-3 bg-white/85 dark:bg-slate-900/80 tide-fade-soft"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-title font-bold text-[1.0625rem]">
                      {formatDayHeader(selectedMobileDate)}{' '}
                      <span className="tabular-nums opacity-75">
                        {Number(selectedMobileDate.slice(8, 10))}/{Number(selectedMobileDate.slice(5, 7))}
                      </span>
                    </div>
                    {selectedMobileItems.length > 0 && (
                      <div className="text-[0.875rem] font-medium" style={{ color: 'var(--muted)' }}>
                        {selectedMobileItems.length}{' '}
                        {shelfTab === 'reminders'
                          ? pick('lời nhắc', selectedMobileItems.length === 1 ? 'reminder' : 'reminders')
                          : pick('công việc', selectedMobileItems.length === 1 ? 'task' : 'tasks')}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openWorkItemModal({
                        defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
                        defaultGroupId: selectedTaskGroupId,
                        defaultDate: selectedMobileDate,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <Plus className="w-4 h-4" />
                    {pick('Thêm mục', 'Add Item')}
                  </button>
                </div>

                {selectedMobileItems.length === 0 ? (
                  <div className="text-[0.9375rem] py-2" style={{ color: 'var(--muted)' }}>
                    {pick('Chưa có công việc hay lời nhắc trong ngày này.', 'No tasks or reminders for this day yet.')}
                  </div>
                ) : (
                  <div className="space-y-2">{selectedMobileItems.map(renderOccurrenceCard)}</div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <WorkItemModal
        db={db}
        taskGroups={taskGroups}
        workItems={workItems}
        exceptions={exceptions}
      />

      <PlanningReviewModal
        db={db}
        preferences={preferences}
        taskGroups={taskGroups}
        workItems={workItems}
        exceptions={exceptions}
      />
    </div>
  );
}
