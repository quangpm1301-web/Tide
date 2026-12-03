import { useMemo, useState } from 'react';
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

const WEEKDAY_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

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
    selectedReminderBucket,
    calendarMode,
    setCalendarMode,
    showCompleted,
    toggleShowCompleted,
    viewYear,
    viewMonth,
    setViewYearMonth,
    stepMonth,
    jumpToday,
    openWorkItemModal,
    openReviewModal,
  } = useUiStore();

  const today = todayLocalDate();
  const tomorrow = addDaysLocal(today, 1);

  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [selectedMobileDate, setSelectedMobileDate] = useState<string>(today);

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

  // Expand all active workItems (including recurring series!) across visible range + overdue window
  const expandedAllInView = useMemo(() => {
    const gridFirst = monthGridCells[0]?.dateStr ?? formatLocalDate(viewYear, viewMonth, 1);
    const gridLast =
      monthGridCells[monthGridCells.length - 1]?.dateStr ??
      formatLocalDate(viewYear, viewMonth, daysInMonth(viewYear, viewMonth));
    // Include up to 31 days prior for overdue visibility in current month
    const rangeStart = gridFirst < addDaysLocal(today, -31) ? gridFirst : addDaysLocal(gridFirst, -31);
    const rangeEnd = gridLast;

    const list: ExpandedOccurrence[] = [];
    for (const item of workItems) {
      if (item.deletedAt !== null) continue;
      const occs = expandWorkItemOccurrences(item, exceptions, rangeStart, rangeEnd);
      list.push(...occs);
    }
    return list;
  }, [workItems, exceptions, monthGridCells, viewYear, viewMonth, today]);

  const filteredOccurrences = useMemo(() => {
    return expandedAllInView.filter((occ) => {
      const item = occ.sourceItem;
      if (!showCompleted && occ.completed) return false;
      if (preferences.completedDisplay === 'hide' && occ.completed) return false;

      if (shelfTab === 'tasks' && selectedTaskGroupId) {
        if (item.kind !== 'task' || item.groupId !== selectedTaskGroupId) return false;
      }

      if (shelfTab === 'reminders' && selectedReminderBucket !== 'all') {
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

      return true;
    });
  }, [
    expandedAllInView,
    showCompleted,
    preferences.completedDisplay,
    shelfTab,
    selectedTaskGroupId,
    selectedReminderBucket,
    today,
  ]);

  const completedInMonthCount = useMemo(() => {
    const prefix = `${String(viewYear).padStart(4, '0')}-${String(viewMonth).padStart(2, '0')}`;
    return expandedAllInView.filter(
      (o) => o.completed && o.effectiveDueDate.startsWith(prefix)
    ).length;
  }, [expandedAllInView, viewYear, viewMonth]);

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
        (e) => e.workItemId === occ.workItemId && e.occurrenceDate === occ.occurrenceDate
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

  const setCompletedDisplayMode = async (mode: CompletedDisplayMode) => {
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

  // Timeline dates for viewed month
  const timelineDates = useMemo(() => {
    const totalDays = daysInMonth(viewYear, viewMonth);
    const todayYear = Number(today.slice(0, 4));
    const todayMonth = Number(today.slice(5, 7));
    const todayDay = Number(today.slice(8, 10));
    const startDay = viewYear === todayYear && viewMonth === todayMonth ? Math.max(1, todayDay - 1) : 1;
    const firstShown = formatLocalDate(viewYear, viewMonth, startDay);

    const dates: string[] = [];
    if (viewYear === todayYear && viewMonth === todayMonth) {
      const earlierDates = [...occurrencesByDate.keys()]
        .filter((d) => d < firstShown)
        .sort();
      dates.push(...earlierDates);
    }
    for (let d = startDay; d <= totalDays; d++) {
      dates.push(formatLocalDate(viewYear, viewMonth, d));
    }
    return dates;
  }, [viewYear, viewMonth, today, occurrencesByDate]);

  const formatDayHeader = (dateStr: string) => {
    if (dateStr === today) return 'Hôm Nay';
    if (dateStr === tomorrow) return 'Ngày Mai';
    return WEEKDAY_VI[dayOfWeekLocal(dateStr)] ?? '';
  };

  const renderOccurrenceCard = (occ: ExpandedOccurrence) => {
    const item = occ.sourceItem;
    const group = item.groupId ? groupMap.get(item.groupId) : undefined;
    const isOverdue = !occ.completed && occ.effectiveDueDate < today;
    const dotColor = group?.color ?? (isOverdue ? '#e05a47' : '#1d8a99');

    return (
      <div
        key={`${occ.workItemId}-${occ.occurrenceDate}`}
        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-2xl border transition-all bg-white/75 dark:bg-slate-900/65 ${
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
          className="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          style={{
            borderColor: occ.completed ? '#10b981' : dotColor,
            backgroundColor: occ.completed ? '#10b981' : 'transparent',
            color: '#fff',
          }}
        >
          {occ.completed && <Check className="w-3 h-3" />}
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
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[14px] font-medium truncate ${
                occ.completed && preferences.completedDisplay === 'strike'
                  ? 'line-through'
                  : ''
              }`}
            >
              {occ.title}
            </span>
            {occ.isRecurring && (
              <Repeat
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--muted)' }}
                aria-label="Lặp lại định kỳ"
              />
            )}
          </div>
          <div
            className="flex flex-wrap items-center gap-2 text-[12px] mt-0.5 font-medium"
            style={{ color: 'var(--muted)' }}
          >
            <span>{group ? group.name : 'Lời nhắc'}</span>
            {occ.effectiveDueTime && (
              <span className="tabular-nums">· {occ.effectiveDueTime}</span>
            )}
            {item.originalGroupName && group?.isDefault && (
              <span>· từ nhóm đã xóa: {item.originalGroupName}</span>
            )}
          </div>
        </button>

        {occ.isImportant && (
          <Star
            className="w-4 h-4 fill-amber-400 text-amber-500 shrink-0"
            aria-label="Quan trọng"
          />
        )}
      </div>
    );
  };

  const selectedMobileItems = occurrencesByDate.get(selectedMobileDate) ?? [];

  return (
    <div>
      <h1 className="font-title font-extrabold text-[32px] md:text-[36px] tracking-[-0.045em] mb-4">
        Kế hoạch
      </h1>

      <OceanShelf
        db={db}
        preferences={preferences}
        deviceSettings={deviceSettings}
        taskGroups={taskGroups}
        workItems={workItems}
      />

      {/* Frosted Calendar & Timeline Container (ensures crisp legibility on bright Day Ocean!) */}
      <section
        aria-label="Lịch trình theo ngày và tháng"
        className="rounded-[24px] p-4 sm:p-6 glass-panel shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="font-title font-extrabold text-[22px] md:text-[24px] tracking-[-0.035em] tabular-nums">
            Tháng {viewMonth}, {viewYear}
          </h2>
        </div>

        {/* Single-Row Editorial Toolbar */}
        <div
          className="flex flex-wrap items-center gap-2 pb-4 border-b"
          style={{ borderColor: 'var(--line)' }}
        >
          {/* Timeline / Month Switch */}
          <div
            className="inline-flex p-0.5 rounded-full border"
            style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
          >
            <button
              type="button"
              onClick={() => setCalendarMode('timeline')}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors"
              style={
                calendarMode === 'timeline'
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                  : { color: 'var(--muted)' }
              }
            >
              Dòng thời gian
            </button>
            <button
              type="button"
              onClick={() => setCalendarMode('month')}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors"
              style={
                calendarMode === 'month'
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                  : { color: 'var(--muted)' }
              }
            >
              Lịch tháng
            </button>
          </div>

          {/* Completed Toggle Pill */}
          <button
            type="button"
            onClick={toggleShowCompleted}
            aria-pressed={showCompleted}
            className="px-3.5 py-1.5 rounded-full text-[12.5px] font-medium border cursor-pointer tabular-nums"
            style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
          >
            {showCompleted
              ? `Hiện việc đã xong (${completedInMonthCount})`
              : `Đang ẩn việc đã xong (${completedInMonthCount})`}
          </button>

          {/* Month Stepper, Completed Mode & Review Modal Trigger */}
          <div className="relative flex flex-wrap items-center gap-1 sm:ml-auto">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Tháng trước"
              className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setMonthPickerOpen((v) => !v)}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer tabular-nums"
              style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
            >
              Tháng {viewMonth}
            </button>

            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Tháng sau"
              className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={jumpToday}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer ml-1"
              style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
            >
              Hôm nay
            </button>

            {/* Completed Display Mode Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setDisplayMenuOpen((v) => !v)}
                aria-label="Kiểu hiển thị việc đã xong"
                title="Kiểu hiển thị việc đã xong"
                className="p-2 rounded-full border cursor-pointer"
                style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
              >
                <Eye className="w-4 h-4" />
              </button>

              {displayMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 p-2 rounded-2xl glass-panel-strong z-30 space-y-1">
                  <div
                    className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.1em]"
                    style={{ color: 'var(--muted)' }}
                  >
                    Việc đã xong
                  </div>
                  {(
                    [
                      { id: 'strike', label: 'Gạch ngang' },
                      { id: 'flexible', label: 'Làm mờ nhẹ' },
                      { id: 'hide', label: 'Ẩn hoàn toàn' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void setCompletedDisplayMode(opt.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[12.5px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <span>{opt.label}</span>
                      {preferences.completedDisplay === opt.id && <Check className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Planning Review ("Nhìn lại") Trigger */}
            <button
              type="button"
              onClick={openReviewModal}
              aria-label="Mở tổng kết Nhìn lại"
              title="Nhìn lại (Thống kê tuần / tháng)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Nhìn lại</span>
            </button>

            {monthPickerOpen && (
              <div className="absolute right-0 top-11 w-64 p-3 rounded-2xl glass-panel-strong z-30">
                <div className="flex items-center justify-between mb-2.5">
                  <button
                    type="button"
                    onClick={() => setViewYearMonth(viewYear - 1, viewMonth)}
                    className="px-2 py-1 rounded-lg hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="font-title font-bold text-sm tabular-nums">{viewYear}</span>
                  <button
                    type="button"
                    onClick={() => setViewYearMonth(viewYear + 1, viewMonth)}
                    className="px-2 py-1 rounded-lg hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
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
                      className="py-1.5 rounded-xl text-[12.5px] font-medium cursor-pointer tabular-nums"
                      style={
                        m === viewMonth
                          ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                          : undefined
                      }
                    >
                      Tháng {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* View 1: Editorial Timeline (high-contrast secondary text over frosted panel!) */}
        {calendarMode === 'timeline' ? (
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {timelineDates.map((dateStr) => {
              const dayItems = occurrencesByDate.get(dateStr) ?? [];
              const dayNum = Number(dateStr.slice(8, 10));
              const monthNum = Number(dateStr.slice(5, 7));
              const yearNum = Number(dateStr.slice(0, 4));
              const isPast = dateStr < today;

              return (
                <div
                  key={dateStr}
                  className="py-5 flex flex-col sm:flex-row gap-3.5 sm:gap-8 items-start"
                >
                  {/* Editorial Date Column */}
                  <div className="w-36 shrink-0">
                    <div
                      className={`text-[12.5px] font-bold ${
                        dateStr === today
                          ? 'text-blue-700 dark:text-sky-300'
                          : isPast
                          ? 'text-red-700 dark:text-red-400'
                          : ''
                      }`}
                    >
                      {formatDayHeader(dateStr)}
                    </div>
                    <div className="font-title font-extrabold text-[34px] leading-tight tabular-nums">
                      {dayNum}
                    </div>
                    <div
                      className="text-[12.5px] font-medium tabular-nums"
                      style={{ color: 'var(--muted)' }}
                    >
                      tháng {monthNum} · {yearNum}
                    </div>
                    <div
                      className="text-[12px] font-medium mt-0.5 tabular-nums"
                      style={{ color: 'var(--muted)' }}
                    >
                      {dayItems.length} mục
                    </div>
                  </div>

                  {/* Day Items Stream */}
                  <div className="flex-1 min-w-0 w-full space-y-2">
                    {dayItems.length === 0 ? (
                      <div className="flex items-center justify-between py-2">
                        <span className="text-[13.5px] font-medium" style={{ color: 'var(--muted)' }}>
                          Không có công việc hay lời nhắc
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
                          className="inline-flex items-center gap-1 text-[12.5px] font-semibold px-3 py-1 rounded-full hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Thêm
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
                          className="inline-flex items-center gap-1 text-[12.5px] font-semibold px-3 py-1 rounded-full hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Thêm mục ngày {dayNum}/{monthNum}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* View 2: 7-Column Month Grid (Clean Mobile Dot Cells + Selected Day Panel; Roomy Desktop Cells) */
          <div className="mt-4">
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
              {WEEKDAY_SHORT.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[11px] font-bold uppercase tracking-[0.08em] py-1"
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
                      cell.inCurrentMonth ? 'bg-white/70 dark:bg-slate-900/55' : 'bg-white/30 dark:bg-slate-900/25 opacity-55'
                    }`}
                    style={{
                      borderColor: isSelectedMobile ? 'var(--ink)' : 'var(--line)',
                    }}
                  >
                    {/* Mobile Compact Cell (< 640px): NO crammed '+' button! Tap to select day */}
                    <button
                      type="button"
                      onClick={() => setSelectedMobileDate(cell.dateStr)}
                      aria-label={`Chọn ngày ${cell.dateStr} (${cellItems.length} mục)`}
                      aria-pressed={isSelectedMobile}
                      className="sm:hidden w-full min-h-[54px] py-2 px-1 flex flex-col items-center justify-between cursor-pointer"
                    >
                      <span
                        className="text-[13px] font-bold tabular-nums w-7 h-7 rounded-full flex items-center justify-center"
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
                          <span className="text-[9px] font-bold leading-none">+</span>
                        )}
                      </span>
                    </button>

                    {/* Desktop Roomy Cell (>= 640px) */}
                    <div className="hidden sm:flex min-h-[104px] p-2 flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span
                          className="text-[12px] font-bold tabular-nums w-6 h-6 rounded-full flex items-center justify-center"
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
                          aria-label={`Thêm mục ngày ${cell.dateStr}`}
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
                              className={`w-full text-left text-[11px] px-1.5 py-0.5 rounded-md truncate cursor-pointer flex items-center gap-1 bg-white/85 dark:bg-slate-900/80 ${
                                occ.completed ? 'line-through opacity-60' : ''
                              }`}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: grp?.color ?? '#1d8a99' }}
                              />
                              <span className="truncate">{occ.title}</span>
                            </button>
                          );
                        })}
                        {cellItems.length > 3 && (
                          <div
                            className="text-[10.5px] px-1 font-medium tabular-nums"
                            style={{ color: 'var(--muted)' }}
                          >
                            +{cellItems.length - 3} mục nữa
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
              className="sm:hidden mt-4 p-4 rounded-2xl border space-y-3 bg-white/80 dark:bg-slate-900/75"
              style={{ borderColor: 'var(--line-strong)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-title font-bold text-[15px]">
                    {formatDayHeader(selectedMobileDate)} ·{' '}
                    <span className="tabular-nums">
                      {Number(selectedMobileDate.slice(8, 10))}/{Number(selectedMobileDate.slice(5, 7))}
                    </span>
                  </div>
                  <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
                    {selectedMobileItems.length} mục
                  </div>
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm mục
                </button>
              </div>

              {selectedMobileItems.length === 0 ? (
                <div className="text-[13px] py-2" style={{ color: 'var(--muted)' }}>
                  Chưa có công việc hay lời nhắc trong ngày này.
                </div>
              ) : (
                <div className="space-y-2">{selectedMobileItems.map(renderOccurrenceCard)}</div>
              )}
            </div>
          </div>
        )}
      </section>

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
