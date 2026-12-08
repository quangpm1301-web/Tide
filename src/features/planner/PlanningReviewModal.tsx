import { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Flame, Repeat, X } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { computePlanningReview } from '../../domain/planningReview';
import {
  addDaysLocal,
  dayOfWeekLocal,
  daysInMonth,
  formatLocalDate,
  todayLocalDate,
} from '../../domain/recurrence';
import { handleTabListKeyDown } from '../../lib/a11y';
import { formatMonthTitle, localizeDefaultName, useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import type {
  AccountPreferences,
  TaskGroup,
  WorkItem,
  WorkItemException,
} from '../../types/models';
import { ModalDialog } from '../../components/ui/ModalDialog';

type ReviewTab = 'plan' | 'habits' | 'select';
type ReviewPeriod = 'week' | 'month';

interface PlanningReviewModalProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
  exceptions: WorkItemException[];
}

function getMondayOfWeek(dateStr: string): string {
  const dow = dayOfWeekLocal(dateStr); // 0=Sun..6=Sat
  const offset = (dow + 6) % 7;
  return addDaysLocal(dateStr, -offset);
}

function formatShortVi(dateStr: string): string {
  const d = Number(dateStr.slice(8, 10));
  const m = Number(dateStr.slice(5, 7));
  return `${d}/${m}`;
}

export function PlanningReviewModal({
  db,
  preferences,
  taskGroups,
  workItems,
  exceptions,
}: PlanningReviewModalProps) {
  const { reviewModalOpen, closeReviewModal } = useUiStore();
  const { lang, pick } = useI18n();
  const today = todayLocalDate();

  const [tab, setTab] = useState<ReviewTab>('plan');
  const [period, setPeriod] = useState<ReviewPeriod>('week');
  const [offsetSteps, setOffsetSteps] = useState(0);

  const { rangeStart, rangeEnd, periodLabel } = useMemo(() => {
    if (period === 'week') {
      const baseMon = getMondayOfWeek(today);
      const start = addDaysLocal(baseMon, offsetSteps * 7);
      const end = addDaysLocal(start, 6);
      return {
        rangeStart: start,
        rangeEnd: end,
        periodLabel: `${formatShortVi(start)} – ${formatShortVi(end)}/${end.slice(0, 4)}`,
      };
    }

    const nowY = Number(today.slice(0, 4));
    const nowM = Number(today.slice(5, 7));
    const totalM = nowY * 12 + (nowM - 1) + offsetSteps;
    const y = Math.floor(totalM / 12);
    const m = ((totalM % 12) + 12) % 12 + 1;
    const start = formatLocalDate(y, m, 1);
    const end = formatLocalDate(y, m, daysInMonth(y, m));
    return {
      rangeStart: start,
      rangeEnd: end,
      periodLabel: formatMonthTitle(y, m, lang),
    };
  }, [period, offsetSteps, today, lang]);

  const report = useMemo(
    () =>
      computePlanningReview(
        workItems,
        exceptions,
        taskGroups,
        preferences.excludedReportIds,
        rangeStart,
        rangeEnd,
        today
      ),
    [workItems, exceptions, taskGroups, preferences.excludedReportIds, rangeStart, rangeEnd, today]
  );

  const toggleExcludedId = async (workItemId: string) => {
    await db.transaction('rw', db.accountMeta, async () => {
      const meta = await db.accountMeta.get('account');
      if (!meta) return;
      const current = new Set(meta.preferences.excludedReportIds);
      if (current.has(workItemId)) current.delete(workItemId);
      else current.add(workItemId);

      await db.accountMeta.put({
        ...meta,
        preferences: { ...meta.preferences, excludedReportIds: [...current] },
        localRev: meta.localRev + 1,
        updatedAt: new Date().toISOString(),
      });
    });
  };

  const setAllSelectable = async (includeAll: boolean) => {
    const ids = report.selectableItems.map((s) => s.workItemId);
    await db.transaction('rw', db.accountMeta, async () => {
      const meta = await db.accountMeta.get('account');
      if (!meta) return;
      const current = new Set(meta.preferences.excludedReportIds);
      for (const id of ids) {
        if (includeAll) current.delete(id);
        else current.add(id);
      }
      await db.accountMeta.put({
        ...meta,
        preferences: { ...meta.preferences, excludedReportIds: [...current] },
        localRev: meta.localRev + 1,
        updatedAt: new Date().toISOString(),
      });
    });
  };

  // SVG Donut geometry
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - report.overall.percent / 100);
  const includedCount = report.selectableItems.filter((s) => !s.excluded).length;

  return (
    <ModalDialog open={reviewModalOpen} onClose={closeReviewModal} titleId="review-modal-title" wide>
      <div className="flex items-center justify-between mb-4">
        <h2 id="review-modal-title" className="font-title font-bold text-[20px] tracking-[-0.03em]">
          {pick('Nhìn lại', 'Planning Review')}
        </h2>
        <button
          type="button"
          onClick={closeReviewModal}
          aria-label={pick('Đóng cửa sổ Nhìn lại', 'Close review dialog')}
          className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Period Granularity & Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div
          className="inline-flex p-0.5 rounded-full border"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          <button
            type="button"
            onClick={() => {
              setPeriod('week');
              setOffsetSteps(0);
            }}
            className="px-3.5 py-1 rounded-full text-[12.5px] font-semibold cursor-pointer"
            style={
              period === 'week'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {pick('Tuần', 'Week')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPeriod('month');
              setOffsetSteps(0);
            }}
            className="px-3.5 py-1 rounded-full text-[12.5px] font-semibold cursor-pointer"
            style={
              period === 'month'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {pick('Tháng', 'Month')}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOffsetSteps((s) => s - 1)}
            aria-label={pick('Kỳ trước', 'Previous period')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-[13px] font-semibold tabular-nums min-w-[140px] text-center">
            {periodLabel}
          </span>
          <button
            type="button"
            onClick={() => setOffsetSteps((s) => s + 1)}
            aria-label={pick('Kỳ sau', 'Next period')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3 Sub-Tabs */}
      <div
        role="tablist"
        aria-label={pick('Các góc nhìn thống kê', 'Review tabs')}
        onKeyDown={(e) => handleTabListKeyDown(e, ['plan', 'habits', 'select'] as const, tab, setTab)}
        className="grid grid-cols-3 p-1 rounded-full border mb-5"
        style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
      >
        {(
          [
            { id: 'plan', label: pick('Kế hoạch', 'Plan') },
            { id: 'habits', label: pick('Thói quen lặp lại', 'Habits') },
            {
              id: 'select',
              label: pick(
                `Chọn đầu việc (${includedCount}/${report.selectableItems.length})`,
                `Select items (${includedCount}/${report.selectableItems.length})`
              ),
            },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            className="py-1.5 px-2 rounded-full text-[12px] sm:text-[12.5px] font-semibold truncate cursor-pointer"
            style={
              tab === t.id
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Kế hoạch (Donut + Group Breakdown) */}
      {tab === 'plan' && (
        <div key={`review-plan-${period}-${offsetSteps}`} className="space-y-5 tide-fade-soft">
          {report.overall.total === 0 ? (
            <div className="py-10 text-center">
              <div className="font-semibold text-[15px]">
                {pick('Chưa có đầu việc được tính trong kỳ này', 'No tracked items in this period')}
              </div>
              <div className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Hãy thêm công việc hoặc kiểm tra tab Chọn đầu việc để xem thống kê.',
                  'Add tasks or check the Select items tab to view completion metrics.'
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-6 items-center">
              {/* SVG Donut Chart */}
              <div className="relative w-[156px] h-[156px] mx-auto">
                <svg viewBox="0 0 156 156" className="w-full h-full -rotate-90" aria-hidden="true">
                  <circle
                    cx="78"
                    cy="78"
                    r={radius}
                    fill="none"
                    stroke="var(--line-strong)"
                    strokeWidth="14"
                  />
                  <circle
                    cx="78"
                    cy="78"
                    r={radius}
                    fill="none"
                    stroke="var(--accent-teal)"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    style={{ transition: 'stroke-dashoffset 450ms var(--ease-tide)' }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-title font-extrabold text-[28px] tabular-nums leading-none">
                    {report.overall.percent}%
                  </span>
                  <span className="text-[11.5px] mt-1 tabular-nums" style={{ color: 'var(--muted)' }}>
                    {report.overall.completed}/{report.overall.total} {pick('xong', 'done')}
                  </span>
                </div>
              </div>

              {/* Group Breakdown */}
              <div className="space-y-2.5">
                {report.byGroup.map((g) => {
                  const pct = g.total > 0 ? Math.round((g.completed / g.total) * 100) : 0;
                  return (
                    <div key={g.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="inline-flex items-center gap-2 font-medium">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: g.color }}
                          />
                          {localizeDefaultName(g.name, lang)}
                        </span>
                        <span className="tabular-nums text-[12px]" style={{ color: 'var(--muted)' }}>
                          {g.completed}/{g.total} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--line)' }}>
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: g.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Thói quen lặp lại */}
      {tab === 'habits' && (
        <div key={`review-habits-${period}-${offsetSteps}`} className="space-y-3 tide-fade-soft">
          {report.recurringHabits.length === 0 ? (
            <div className="py-10 text-center">
              <Repeat className="w-7 h-7 mx-auto mb-2 opacity-40" />
              <div className="font-semibold text-[15px]">
                {pick('Chưa có chuỗi lặp nào trong kỳ này', 'No recurring habits in this period')}
              </div>
              <div className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Tạo công việc hoặc lời nhắc có chế độ lặp lại để theo dõi nhịp duy trì tại đây.',
                  'Create a recurring task or reminder to track streaks and consistency here.'
                )}
              </div>
            </div>
          ) : (
            report.recurringHabits.map((h) => (
              <div
                key={h.workItemId}
                className="p-3.5 rounded-2xl border space-y-2"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[14px] truncate">{h.title}</div>
                  <div className="flex items-center gap-2 shrink-0">
                    {h.streak > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 tabular-nums">
                        <Flame className="w-3 h-3" />
                        {pick(`Chuỗi ${h.streak}`, `Streak ${h.streak}`)}
                      </span>
                    )}
                    <span className="text-[12.5px] font-bold tabular-nums">
                      {h.completed}/{h.total} ({h.percent}%)
                    </span>
                  </div>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--line)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${h.percent}%`, background: 'var(--accent-teal)' }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 3: Chọn đầu việc được tính */}
      {tab === 'select' && (
        <div key={`review-select-${period}-${offsetSteps}`} className="space-y-3 tide-fade-soft">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span style={{ color: 'var(--muted)' }}>
              {pick(
                <>Đang tính <strong>{includedCount}/{report.selectableItems.length}</strong> đầu việc (loại trừ không làm xóa việc).</>,
                <>Tracking <strong>{includedCount}/{report.selectableItems.length}</strong> item(s) (excluding does not delete tasks).</>
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void setAllSelectable(true)}
                className="font-semibold hover:underline cursor-pointer"
              >
                {pick('Chọn tất cả', 'Select all')}
              </button>
              <button
                type="button"
                onClick={() => void setAllSelectable(false)}
                className="font-semibold hover:underline cursor-pointer"
                style={{ color: 'var(--muted)' }}
              >
                {pick('Bỏ tất cả', 'Deselect all')}
              </button>
            </div>
          </div>

          {report.selectableItems.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
              {pick('Không có đầu việc nào xuất hiện trong kỳ này.', 'No items appear in this period.')}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
              {report.selectableItems.map((s) => {
                const included = !s.excluded;
                return (
                  <button
                    key={s.workItemId}
                    type="button"
                    onClick={() => void toggleExcludedId(s.workItemId)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-left cursor-pointer hover:bg-black/4 dark:hover:bg-white/6"
                    style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-4 h-4 rounded flex items-center justify-center border shrink-0"
                        style={
                          included
                            ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                            : { borderColor: 'var(--line-strong)' }
                        }
                      >
                        {included && <Check className="w-3 h-3" />}
                      </span>
                      <span className="text-[13.5px] font-medium truncate">{s.title}</span>
                      {s.isRecurring && <Repeat className="w-3 h-3 opacity-65 shrink-0" />}
                    </div>
                    <span className="text-[12px] tabular-nums shrink-0" style={{ color: 'var(--muted)' }}>
                      {s.completedCount}/{s.occurrenceCount}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
