import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

type GroupKey = 'personal' | 'work' | 'study';

interface PreviewGroupMeta {
  labelVi: string;
  labelEn: string;
  dotLight: string;
  dotNight: string;
  pillBgLight: string;
  pillBgNight: string;
  pillInkLight: string;
  pillInkNight: string;
}

const GROUP_STYLES: Record<GroupKey, PreviewGroupMeta> = {
  personal: {
    labelVi: 'Cá nhân',
    labelEn: 'Personal',
    dotLight: '#4f46e5',
    dotNight: '#818cf8',
    pillBgLight: 'rgb(79 70 229 / 0.11)',
    pillBgNight: 'rgb(129 140 248 / 0.18)',
    pillInkLight: '#3730a3',
    pillInkNight: '#c7d2fe',
  },
  work: {
    labelVi: 'Công việc',
    labelEn: 'Work',
    dotLight: '#0e7490',
    dotNight: '#2dd4bf',
    pillBgLight: 'rgb(14 116 144 / 0.11)',
    pillBgNight: 'rgb(45 212 191 / 0.16)',
    pillInkLight: '#0f5c70',
    pillInkNight: '#99f6e4',
  },
  study: {
    labelVi: 'Học tập',
    labelEn: 'Study',
    dotLight: '#7c3aed',
    dotNight: '#a78bfa',
    pillBgLight: 'rgb(124 58 237 / 0.11)',
    pillBgNight: 'rgb(167 139 250 / 0.18)',
    pillInkLight: '#5b21b6',
    pillInkNight: '#ddd6fe',
  },
};

interface HeroTaskSample {
  id: string;
  titleVi: string;
  titleEn: string;
  group: GroupKey;
}

const HERO_SAMPLE_TASKS: HeroTaskSample[] = [
  {
    id: 'team-draft',
    titleVi: 'Gửi bản nháp lịch nhóm',
    titleEn: 'Send team schedule draft',
    group: 'personal',
  },
  {
    id: 'report-outline',
    titleVi: 'Hoàn thiện đề cương báo cáo',
    titleEn: 'Finish report outline',
    group: 'work',
  },
  {
    id: 'prob-chapters',
    titleVi: 'Ôn 2 chương xác suất',
    titleEn: 'Review 2 probability chapters',
    group: 'study',
  },
];

interface WeekTaskSample {
  id: string;
  titleVi: string;
  titleEn: string;
  group: GroupKey;
  time?: string;
}

interface WeekDaySample {
  id: string;
  shortVi: string;
  shortEn: string;
  fullDateVi: string;
  fullDateEn: string;
  dayNum: string;
  isToday?: boolean;
  tasks: WeekTaskSample[];
}

const WEEK_SAMPLE_DAYS: WeekDaySample[] = [
  {
    id: 'mon',
    shortVi: 'T2',
    shortEn: 'Mon',
    fullDateVi: 'Thứ Hai, 30/11',
    fullDateEn: 'Mon, Nov 30',
    dayNum: '30',
    tasks: [
      {
        id: 'mon-1',
        titleVi: 'Chốt mục tiêu tuần mới',
        titleEn: 'Set priorities for the week',
        group: 'work',
        time: '09:00',
      },
    ],
  },
  {
    id: 'tue',
    shortVi: 'T3',
    shortEn: 'Tue',
    fullDateVi: 'Thứ Ba, 1/12',
    fullDateEn: 'Tue, Dec 1',
    dayNum: '1',
    tasks: [
      {
        id: 'tue-1',
        titleVi: 'Rà soát bố cục giao diện mới',
        titleEn: 'Review new layout spacing',
        group: 'work',
        time: '10:30',
      },
      {
        id: 'tue-2',
        titleVi: 'Đọc ghi chú về chữ dễ đọc trên mobile',
        titleEn: 'Read mobile typography notes',
        group: 'study',
        time: '20:00',
      },
    ],
  },
  {
    id: 'wed',
    shortVi: 'T4',
    shortEn: 'Wed',
    fullDateVi: 'Thứ Tư, 2/12',
    fullDateEn: 'Wed, Dec 2',
    dayNum: '2',
    tasks: [
      {
        id: 'wed-1',
        titleVi: 'Chạy bộ nhẹ 30 phút buổi chiều',
        titleEn: '30-minute afternoon jog',
        group: 'personal',
        time: '17:30',
      },
    ],
  },
  {
    id: 'thu',
    shortVi: 'T5',
    shortEn: 'Thu',
    fullDateVi: 'Thứ Năm, 3/12',
    fullDateEn: 'Thu, Dec 3',
    dayNum: '3',
    tasks: [],
  },
  {
    id: 'fri',
    shortVi: 'T6',
    shortEn: 'Fri',
    fullDateVi: 'Thứ Sáu, 4/12',
    fullDateEn: 'Fri, Dec 4',
    dayNum: '4',
    tasks: [
      {
        id: 'fri-1',
        titleVi: 'Gửi tổng hợp công việc trong tuần',
        titleEn: 'Share weekly progress summary',
        group: 'work',
        time: '15:00',
      },
      {
        id: 'fri-2',
        titleVi: 'Mua cà phê rang cho tuần tới',
        titleEn: 'Pick up coffee beans',
        group: 'personal',
        time: '18:00',
      },
    ],
  },
  {
    id: 'sat',
    shortVi: 'T7',
    shortEn: 'Sat',
    fullDateVi: 'Thứ Bảy, 5/12',
    fullDateEn: 'Sat, Dec 5',
    dayNum: '5',
    isToday: true,
    tasks: [
      {
        id: 'sat-1',
        titleVi: 'Gửi bản nháp lịch nhóm',
        titleEn: 'Send team schedule draft',
        group: 'personal',
        time: '09:30',
      },
      {
        id: 'sat-2',
        titleVi: 'Ôn 2 chương xác suất',
        titleEn: 'Review 2 probability chapters',
        group: 'study',
        time: '14:00',
      },
    ],
  },
  {
    id: 'sun',
    shortVi: 'CN',
    shortEn: 'Sun',
    fullDateVi: 'Chủ Nhật, 6/12',
    fullDateEn: 'Sun, Dec 6',
    dayNum: '6',
    tasks: [
      {
        id: 'sun-1',
        titleVi: 'Tổng kết chi tiêu đầu tháng',
        titleEn: 'Review early-month spending',
        group: 'personal',
        time: '10:00',
      },
    ],
  },
];

function GroupPill({ group, oceanNight }: { group: GroupKey; oceanNight: boolean }) {
  const { pick } = useI18n();
  const meta = GROUP_STYLES[group];
  const dotColor = oceanNight ? meta.dotNight : meta.dotLight;
  const pillBg = oceanNight ? meta.pillBgNight : meta.pillBgLight;
  const pillInk = oceanNight ? meta.pillInkNight : meta.pillInkLight;

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[0.78125rem] font-semibold leading-tight"
      style={{ background: pillBg, color: pillInk }}
    >
      <span
        aria-hidden="true"
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ background: dotColor }}
      />
      <span>{pick(meta.labelVi, meta.labelEn)}</span>
    </span>
  );
}

/**
 * Hero "Hôm nay" live HTML/CSS preview:
 * - Zero raster blur, crisp Tide typography & tokens, Biển Sáng/Biển Đêm & VIE/ENG synced.
 * - Sample task check-off lives strictly in local component state (never writes to Tide storage).
 */
export function HeroTodayPreview({ oceanNight }: { oceanNight: boolean }) {
  const { pick } = useI18n();
  const headingId = useId();
  const [completedIds, setCompletedIds] = useState<Record<string, boolean>>({});

  const completedCount = HERO_SAMPLE_TASKS.reduce(
    (acc, task) => acc + (completedIds[task.id] ? 1 : 0),
    0
  );

  const toggleSampleTask = (id: string) => {
    setCompletedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      className="tide-preview-card rounded-[22px] p-4 sm:p-5 space-y-4"
      data-testid="hero-today-preview"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2
            id={headingId}
            className="font-title font-extrabold text-[1.25rem] sm:text-[1.375rem] tracking-[-0.025em] leading-tight m-0"
          >
            {pick('Hôm nay', 'Today')}
          </h2>
          <span className="text-[0.875rem] font-medium" style={{ color: 'var(--muted)' }}>
            {pick('Thứ Bảy, 5/12', 'Sat, Dec 5')}
          </span>
        </div>

        <span
          className="inline-flex items-center px-2.5 py-1 rounded-full text-[0.8125rem] font-semibold tabular-nums border"
          style={{
            background: 'var(--soft)',
            borderColor: 'var(--line)',
            color: 'var(--muted)',
          }}
        >
          {completedCount === 0
            ? pick('3 công việc', '3 tasks')
            : pick(`${completedCount}/3 xong`, `${completedCount}/3 done`)}
        </span>
      </div>

      <div
        role="group"
        aria-labelledby={headingId}
        className="space-y-2.5"
      >
        {HERO_SAMPLE_TASKS.map((task) => {
          const done = Boolean(completedIds[task.id]);
          const meta = GROUP_STYLES[task.group];
          const ringColor = oceanNight ? meta.dotNight : meta.dotLight;
          const title = pick(task.titleVi, task.titleEn);

          return (
            <button
              key={task.id}
              type="button"
              role="checkbox"
              aria-checked={done}
              onClick={() => toggleSampleTask(task.id)}
              className="tide-preview-item w-full text-left rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-start gap-3 cursor-pointer"
              data-checked={done ? 'true' : 'false'}
            >
              <span
                aria-hidden="true"
                className="w-[22px] h-[22px] mt-0.5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors duration-150"
                style={
                  done
                    ? { background: ringColor, borderColor: ringColor, color: oceanNight ? '#091522' : '#ffffff' }
                    : { borderColor: ringColor, background: 'transparent' }
                }
              >
                {done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </span>

              <span className="min-w-0 flex-1 space-y-1.5">
                <span
                  className={`block text-[0.96875rem] sm:text-[1rem] font-semibold leading-snug break-words transition-opacity duration-150 ${
                    done ? 'line-through opacity-55' : ''
                  }`}
                >
                  {title}
                </span>
                <span className="inline-flex flex-wrap items-center gap-2">
                  <GroupPill group={task.group} oceanNight={oceanNight} />
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-[0.8125rem] m-0 pt-0.5" style={{ color: 'var(--muted)' }}>
        {pick(
          'Bấm vào việc mẫu để đánh dấu thử — không lưu vào dữ liệu của bạn.',
          'Click any sample task to try checking off — preview only.'
        )}
      </p>
    </div>
  );
}

/**
 * "Kế hoạch" expanded detail: real HTML/CSS 7-day interactive calendar preview.
 * - Roving-tabindex keyboard navigation (ArrowLeft/Right/Home/End) + touch-friendly cells.
 * - Uses identical tokens and visual hierarchy to HeroTodayPreview (no CSS scale shrinking).
 */
export function PlannerWeekPreview({ oceanNight }: { oceanNight: boolean }) {
  const { pick } = useI18n();
  const baseId = useId();
  const [selectedIndex, setSelectedIndex] = useState<number>(5); // Default: Sat 5/12 ("Hôm nay")
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectedDay = WEEK_SAMPLE_DAYS[selectedIndex] ?? WEEK_SAMPLE_DAYS[5]!;
  const selectedTabId = `${baseId}-day-${selectedDay.id}`;

  const selectAndFocus = (nextIdx: number) => {
    const normalized = (nextIdx + WEEK_SAMPLE_DAYS.length) % WEEK_SAMPLE_DAYS.length;
    setSelectedIndex(normalized);
    tabRefs.current[normalized]?.focus();
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectAndFocus(idx + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectAndFocus(idx - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectAndFocus(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectAndFocus(WEEK_SAMPLE_DAYS.length - 1);
    }
  };

  return (
    <div
      className="tide-preview-card rounded-[22px] p-4 sm:p-5 space-y-4 w-full"
      data-testid="planner-week-preview"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="font-title font-extrabold text-[1.125rem] sm:text-[1.25rem] tracking-[-0.02em] leading-tight">
          {pick('Lịch tuần mẫu', 'Sample week')}
        </div>
        <div
          className="text-[0.875rem] font-semibold"
          style={{ color: selectedDay.isToday ? 'var(--accent-teal)' : 'var(--muted)' }}
        >
          {pick(selectedDay.fullDateVi, selectedDay.fullDateEn)}
          {selectedDay.isToday ? ` · ${pick('Hôm nay', 'Today')}` : ''}
        </div>
      </div>

      {/* 7-day interactive row (accessible tablist with roving tabindex & generous tap height) */}
      <div
        role="tablist"
        aria-label={pick('Chọn ngày trong tuần', 'Select a day of the week')}
        className="grid grid-cols-7 gap-1 sm:gap-1.5"
      >
        {WEEK_SAMPLE_DAYS.map((day, idx) => {
          const isSelected = idx === selectedIndex;
          const shortLabel = pick(day.shortVi, day.shortEn);
          const fullDate = pick(day.fullDateVi, day.fullDateEn);
          const countLabel =
            day.tasks.length === 0
              ? pick('không có việc', 'no tasks')
              : pick(`${day.tasks.length} công việc`, `${day.tasks.length} ${day.tasks.length === 1 ? 'task' : 'tasks'}`);

          return (
            <button
              key={day.id}
              ref={(node) => {
                tabRefs.current[idx] = node;
              }}
              id={`${baseId}-day-${day.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              aria-label={`${shortLabel} ${day.dayNum}, ${fullDate}, ${countLabel}`}
              onClick={() => setSelectedIndex(idx)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className="tide-week-day min-h-[58px] sm:min-h-[62px] rounded-2xl px-0.5 py-1.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
            >
              <span className="text-[0.6875rem] sm:text-[0.75rem] font-semibold leading-none opacity-80">
                {shortLabel}
              </span>
              <span className="font-title font-bold text-[0.9375rem] sm:text-[1rem] leading-tight tabular-nums">
                {day.dayNum}
              </span>
              <span aria-hidden="true" className="h-2 flex items-center justify-center gap-1">
                {day.tasks.slice(0, 2).map((t) => {
                  const meta = GROUP_STYLES[t.group];
                  const dotColor = isSelected
                    ? oceanNight
                      ? '#0f5c70'
                      : '#7dd3fc'
                    : oceanNight
                      ? meta.dotNight
                      : meta.dotLight;
                  return (
                    <span
                      key={t.id}
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: dotColor }}
                    />
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected day task panel (consistent height so switching days stays calm without layout jump) */}
      <div
        key={selectedDay.id}
        role="tabpanel"
        aria-labelledby={selectedTabId}
        className="pt-3.5 border-t min-h-[152px] space-y-2.5 tide-fade-soft"
        style={{ borderColor: 'var(--line)' }}
      >
        {selectedDay.tasks.length === 0 ? (
          <div
            className="rounded-2xl px-4 py-5 border border-dashed text-[0.9375rem] leading-relaxed"
            style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
          >
            {pick(
              'Không có việc nào trong ngày này — giữ một nhịp nghỉ nhẹ nhàng.',
              'No tasks scheduled for this day — keep an unhurried pace.'
            )}
          </div>
        ) : (
          selectedDay.tasks.map((task) => {
            const meta = GROUP_STYLES[task.group];
            const dotColor = oceanNight ? meta.dotNight : meta.dotLight;
            return (
              <div
                key={task.id}
                className="tide-preview-item rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3 flex items-start gap-3"
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 mt-1.5 rounded-full shrink-0"
                  style={{ background: dotColor }}
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="text-[0.9375rem] sm:text-[0.96875rem] font-semibold leading-snug break-words">
                    {pick(task.titleVi, task.titleEn)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <GroupPill group={task.group} oceanNight={oceanNight} />
                    {task.time && (
                      <span
                        className="text-[0.8125rem] font-medium tabular-nums"
                        style={{ color: 'var(--muted)' }}
                      >
                        {task.time}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
