import { useMemo, useState } from 'react';
import { BarChart3, PieChart, TrendingUp } from 'lucide-react';
import { computeMonthlyFinanceSummary, formatVnd } from '../../domain/finance';
import { handleTabListKeyDown } from '../../lib/a11y';
import { formatYearMonthLabel, localizeDefaultName, useI18n } from '../../lib/i18n';
import type { FinanceTransaction } from '../../types/models';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';

export type FinanceChartType = 'line' | 'pie' | 'bar';

const CHART_TYPES: readonly FinanceChartType[] = ['line', 'pie', 'bar'];

const CATEGORY_PALETTE = [
  '#0ea5e9',
  '#14b8a6',
  '#f59e0b',
  '#f43f5e',
  '#8b5cf6',
  '#10b981',
  '#ec4899',
  '#3b82f6',
  '#eab308',
  '#64748b',
];

function shiftYm(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

function shortMonthLabel(ym: string, isEn: boolean): string {
  const m = Number(ym.slice(5, 7));
  const enShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (isEn) return enShort[m - 1] ?? ym.slice(5, 7);
  return `T${m}`;
}

interface SparklineData {
  linePath: string;
  areaPath: string;
  zeroY: number;
  lastPoint: { x: number; y: number } | null;
  minVal: bigint;
  maxVal: bigint;
  width: number;
  height: number;
}

interface FinanceChartsPanelProps {
  yearMonth: string;
  transactions: FinanceTransaction[];
  sparkline: SparklineData;
  onSelectYearMonth: (ym: string) => void;
}

export function FinanceChartsPanel({
  yearMonth,
  transactions,
  sparkline,
  onSelectYearMonth,
}: FinanceChartsPanelProps) {
  const { lang, isEn, pick } = useI18n();
  const [chartType, setChartType] = useState<FinanceChartType>('line');
  const [pieKind, setPieKind] = useState<'expense' | 'income'>('expense');
  const [hoveredPieIdx, setHoveredPieIdx] = useState<number | null>(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  // Pie / Donut breakdown for selected month
  const pieSlices = useMemo(() => {
    const active = transactions.filter(
      (t) => t.deletedAt === null && t.txDate.startsWith(`${yearMonth}-`)
    );
    const byCat = new Map<string, bigint>();

    if (pieKind === 'expense') {
      for (const t of active) {
        if (t.kind === 'expense') {
          byCat.set(t.category, (byCat.get(t.category) ?? 0n) + BigInt(t.amountVnd));
        } else if (t.kind === 'refund') {
          const prev = byCat.get(t.category) ?? 0n;
          const next = prev - BigInt(t.amountVnd);
          byCat.set(t.category, next > 0n ? next : 0n);
        }
      }
    } else {
      for (const t of active) {
        if (t.kind === 'income') {
          byCat.set(t.category, (byCat.get(t.category) ?? 0n) + BigInt(t.amountVnd));
        }
      }
    }

    const entries = [...byCat.entries()]
      .filter(([, amt]) => amt > 0n)
      .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));

    const total = entries.reduce((acc, [, amt]) => acc + amt, 0n);
    if (total <= 0n) return { total: 0n, items: [] as { category: string; amount: bigint; pct: number; color: string }[] };

    const items = entries.map(([category, amount], i) => ({
      category,
      amount,
      pct: Number((amount * 1000n) / total) / 10,
      color: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length] ?? '#0ea5e9',
    }));

    return { total, items };
  }, [transactions, yearMonth, pieKind]);

  // Bar Chart: 6-month rolling Income vs Net Expense comparison ending at yearMonth
  const barMonths = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => shiftYm(yearMonth, i - 5));
    const rows = months.map((ym) => {
      const s = computeMonthlyFinanceSummary(ym, transactions);
      return {
        ym,
        label: shortMonthLabel(ym, isEn),
        income: s.totalIncomeVnd,
        expense: s.netExpenseVnd,
        savings: s.netSavingsVnd,
      };
    });
    let maxVal = 0n;
    for (const r of rows) {
      if (r.income > maxVal) maxVal = r.income;
      if (r.expense > maxVal) maxVal = r.expense;
    }
    return { rows, maxVal };
  }, [transactions, yearMonth, isEn]);

  const activePieSlice =
    hoveredPieIdx !== null && pieSlices.items[hoveredPieIdx]
      ? pieSlices.items[hoveredPieIdx]
      : null;

  const activeBarRow =
    hoveredBarIdx !== null && barMonths.rows[hoveredBarIdx]
      ? barMonths.rows[hoveredBarIdx]
      : barMonths.rows[barMonths.rows.length - 1] ?? null;

  return (
    <div className="rounded-3xl p-5 glass-panel-strong space-y-4">
      {/* Header + Animated Chart Type Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-teal-500" />
          </span>
          <h2 className="font-title font-bold text-[1rem] truncate">
            {chartType === 'line'
              ? pick('Nhịp dòng tiền tích lũy', 'Cumulative Cashflow')
              : chartType === 'pie'
              ? pick('Cơ cấu theo danh mục', 'Category Breakdown')
              : pick('So sánh Thu & Chi 6 tháng', '6-Month Income vs Expense')}{' '}
            ({formatYearMonthLabel(yearMonth, lang)})
          </h2>
        </div>

        {/* Chart Switcher Pill */}
        <div
          role="tablist"
          aria-label={pick('Chọn loại biểu đồ tài chính', 'Select finance chart type')}
          onKeyDown={(e) => handleTabListKeyDown(e, CHART_TYPES, chartType, setChartType)}
          className="inline-flex p-1 rounded-full border gap-0.5"
          style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
        >
          {(
            [
              { id: 'line', label: pick('Dòng tiền', 'Cashflow'), icon: TrendingUp },
              { id: 'pie', label: pick('Biểu đồ tròn', 'Pie Chart'), icon: PieChart },
              { id: 'bar', label: pick('Biểu đồ cột', 'Bar Chart'), icon: BarChart3 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = chartType === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setChartType(item.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold cursor-pointer transition-all"
                style={
                  active
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { color: 'var(--muted)' }
                }
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* VIEW 1: LINE / CUMULATIVE SPARKLINE */}
      {chartType === 'line' && (
        <div key="chart-line" className="space-y-3 tide-view-enter">
          {sparkline.minVal === 0n && sparkline.maxVal === 0n ? (
            <div className="py-10 text-center text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
              {pick(
                'Tháng này chưa có khoản thu hoặc chi nào — hãy ghi giao dịch hoặc chuyển sang Biểu đồ cột để xem 6 tháng gần đây.',
                'No income or expense recorded in this month yet — add an entry or switch to Bar Chart for the 6-month trend.'
              )}
            </div>
          ) : (
            <>
              <div className="flex justify-end text-[0.8125rem] tabular-nums" style={{ color: 'var(--muted)' }}>
                <span>
                  {pick('Thấp nhất:', 'Min:')} <strong>{formatVnd(sparkline.minVal)}</strong>,{' '}
                  {pick('cao nhất:', 'max:')} <strong>{formatVnd(sparkline.maxVal)}</strong>
                </span>
              </div>

              <svg
                viewBox={`0 0 ${sparkline.width} ${sparkline.height}`}
                className="w-full h-32 overflow-visible"
                role="img"
                aria-label={`${pick('Biểu đồ dòng tiền tích lũy', 'Cumulative cashflow chart')} ${formatYearMonthLabel(yearMonth, lang)}`}
              >
                <defs>
                  <linearGradient id="tide-cashflow-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1d8a99" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#1d8a99" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <line
                  x1={0}
                  y1={sparkline.zeroY}
                  x2={sparkline.width}
                  y2={sparkline.zeroY}
                  stroke="currentColor"
                  strokeOpacity="0.16"
                  strokeDasharray="4 4"
                />
                {sparkline.areaPath && <path d={sparkline.areaPath} fill="url(#tide-cashflow-grad)" />}
                {sparkline.linePath && (
                  <path
                    d={sparkline.linePath}
                    fill="none"
                    stroke="#1d8a99"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {sparkline.lastPoint && (
                  <circle
                    cx={sparkline.lastPoint.x}
                    cy={sparkline.lastPoint.y}
                    r="4.2"
                    fill="#1d8a99"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                )}
              </svg>
            </>
          )}
        </div>
      )}

      {/* VIEW 2: PIE / DONUT CHART */}
      {chartType === 'pie' && (
        <div key="chart-pie" className="space-y-4 tide-view-enter">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div
              className="inline-flex p-0.5 rounded-full border"
              style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setPieKind('expense');
                  setHoveredPieIdx(null);
                }}
                className="px-3 py-1 rounded-full text-[0.8125rem] font-semibold cursor-pointer transition-colors"
                style={
                  pieKind === 'expense'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { color: 'var(--muted)' }
                }
              >
                {pick('Chi tiêu', 'Expenses')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPieKind('income');
                  setHoveredPieIdx(null);
                }}
                className="px-3 py-1 rounded-full text-[0.8125rem] font-semibold cursor-pointer transition-colors"
                style={
                  pieKind === 'income'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { color: 'var(--muted)' }
                }
              >
                {pick('Thu nhập', 'Income')}
              </button>
            </div>
            <span className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
              {pick('Di chuột vào từng phần để xem chi tiết', 'Hover any slice to inspect details')}
            </span>
          </div>

          {pieSlices.items.length === 0 ? (
            <div className="py-10 text-center text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
              {pieKind === 'expense'
                ? pick(
                    'Chưa có khoản chi tiêu nào trong tháng này để vẽ biểu đồ tròn.',
                    'No expenses recorded this month yet for the pie chart.'
                  )
                : pick(
                    'Chưa có khoản thu nhập nào trong tháng này để vẽ biểu đồ tròn.',
                    'No income recorded this month yet for the pie chart.'
                  )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[230px_1fr] gap-6 items-center py-1">
              {/* SVG Donut Chart */}
              <div className="relative mx-auto w-[210px] h-[210px] flex items-center justify-center">
                <svg
                  viewBox="0 0 200 200"
                  className="w-full h-full -rotate-90"
                  role="img"
                  aria-label={pick('Biểu đồ tròn phân bổ danh mục', 'Category breakdown pie chart')}
                >
                  <circle
                    cx="100"
                    cy="100"
                    r="72"
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.08"
                    strokeWidth="26"
                  />
                  {(() => {
                    const radius = 72;
                    const circumference = 2 * Math.PI * radius;
                    let cumulativePct = 0;
                    return pieSlices.items.map((slice, idx) => {
                      const frac = slice.pct / 100;
                      const dashLen = Math.max(2, frac * circumference - 2);
                      const dashOffset = -cumulativePct * circumference;
                      cumulativePct += frac;
                      const isActive = hoveredPieIdx === idx;
                      return (
                        <circle
                          key={slice.category}
                          cx="100"
                          cy="100"
                          r={radius}
                          fill="none"
                          stroke={slice.color}
                          strokeWidth={isActive ? 31 : 25}
                          strokeDasharray={`${dashLen} ${circumference}`}
                          strokeDashoffset={dashOffset}
                          className="cursor-pointer transition-all duration-200"
                          style={{ opacity: hoveredPieIdx !== null && !isActive ? 0.45 : 1 }}
                          onMouseEnter={() => setHoveredPieIdx(idx)}
                          onMouseLeave={() => setHoveredPieIdx(null)}
                        />
                      );
                    });
                  })()}
                </svg>

                {/* Center Readout */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pointer-events-none">
                  <span className="text-[0.75rem] font-semibold truncate max-w-full" style={{ color: 'var(--muted)' }}>
                    {activePieSlice
                      ? localizeDefaultName(activePieSlice.category, lang)
                      : pieKind === 'expense'
                      ? pick('Tổng chi ròng', 'Total Expense')
                      : pick('Tổng thu', 'Total Income')}
                  </span>
                  <span className="font-title font-extrabold text-[1rem] tabular-nums mt-0.5 leading-tight">
                    <AnimatedNumber value={formatVnd(activePieSlice ? activePieSlice.amount : pieSlices.total)} />
                  </span>
                  {activePieSlice && (
                    <span className="text-[0.75rem] font-bold tabular-nums mt-0.5" style={{ color: activePieSlice.color }}>
                      {activePieSlice.pct.toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>

              {/* Interactive Legend */}
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {pieSlices.items.map((slice, idx) => {
                  const isActive = hoveredPieIdx === idx;
                  return (
                    <button
                      key={slice.category}
                      type="button"
                      onMouseEnter={() => setHoveredPieIdx(idx)}
                      onMouseLeave={() => setHoveredPieIdx(null)}
                      onFocus={() => setHoveredPieIdx(idx)}
                      onBlur={() => setHoveredPieIdx(null)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                        isActive ? 'bg-black/6 dark:bg-white/10' : 'hover:bg-black/4 dark:hover:bg-white/6'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="text-[0.9375rem] font-semibold truncate">
                          {localizeDefaultName(slice.category, lang)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <span className="text-[0.8125rem] font-semibold" style={{ color: 'var(--muted)' }}>
                          {slice.pct.toFixed(1)}%
                        </span>
                        <span className="text-[0.875rem] font-bold">{formatVnd(slice.amount)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: 6-MONTH GROUPED BAR CHART */}
      {chartType === 'bar' && (
        <div key="chart-bar" className="space-y-4 tide-view-enter">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-2.5 h-2.5 rounded-sm bg-teal-600 inline-block" />
                {pick('Thu nhập', 'Income')}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
                {pick('Chi ròng', 'Net Expense')}
              </span>
            </div>
            {activeBarRow && (
              <div className="tabular-nums font-medium" style={{ color: 'var(--muted)' }}>
                <strong style={{ color: 'var(--ink)' }}>{formatYearMonthLabel(activeBarRow.ym, lang)}</strong>:{' '}
                <span className="text-teal-700 dark:text-teal-300 font-semibold">
                  +{formatVnd(activeBarRow.income)}
                </span>{' '}
                /{' '}
                <span className="text-amber-700 dark:text-amber-300 font-semibold">
                  −{formatVnd(activeBarRow.expense)}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-6 gap-2 sm:gap-4 items-end h-44 pt-4 pb-1 px-1">
            {barMonths.rows.map((row, idx) => {
              const incPct =
                barMonths.maxVal > 0n ? Math.max(row.income > 0n ? 6 : 0, Number((row.income * 100n) / barMonths.maxVal)) : 0;
              const expPct =
                barMonths.maxVal > 0n ? Math.max(row.expense > 0n ? 6 : 0, Number((row.expense * 100n) / barMonths.maxVal)) : 0;
              const isSelectedMonth = row.ym === yearMonth;
              const isHovered = hoveredBarIdx === idx;

              return (
                <button
                  key={row.ym}
                  type="button"
                  onClick={() => onSelectYearMonth(row.ym)}
                  onMouseEnter={() => setHoveredBarIdx(idx)}
                  onMouseLeave={() => setHoveredBarIdx(null)}
                  onFocus={() => setHoveredBarIdx(idx)}
                  onBlur={() => setHoveredBarIdx(null)}
                  aria-label={`${formatYearMonthLabel(row.ym, lang)}: ${pick('Thu', 'Income')} ${formatVnd(row.income)}, ${pick('Chi', 'Expense')} ${formatVnd(row.expense)}`}
                  className={`flex flex-col items-center gap-2 h-full rounded-2xl px-1.5 py-2 transition-colors cursor-pointer ${
                    isHovered || isSelectedMonth
                      ? 'bg-black/[0.05] dark:bg-white/[0.08]'
                      : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex-1 w-full flex items-end justify-center gap-1.5 min-h-[104px]">
                    <div
                      className="w-3.5 sm:w-5 rounded-t-lg bg-gradient-to-t from-teal-700 to-teal-400 tide-bar-grow"
                      style={{
                        height: `${incPct}%`,
                        minHeight: row.income > 0n ? '6px' : '3px',
                        opacity: row.income > 0n ? 1 : 0.2,
                      }}
                    />
                    <div
                      className="w-3.5 sm:w-5 rounded-t-lg bg-gradient-to-t from-amber-600 to-amber-400 tide-bar-grow"
                      style={{
                        height: `${expPct}%`,
                        minHeight: row.expense > 0n ? '6px' : '3px',
                        opacity: row.expense > 0n ? 1 : 0.2,
                      }}
                    />
                  </div>
                  <span
                    className={`text-[0.8125rem] tabular-nums ${
                      isSelectedMonth ? 'font-extrabold' : 'font-semibold opacity-75'
                    }`}
                  >
                    {row.label}
                  </span>
                </button>
              );
            })}
          </div>

          {barMonths.maxVal === 0n && (
            <div className="text-center text-[0.875rem]" style={{ color: 'var(--muted)' }}>
              {pick(
                'Chưa có giao dịch thu chi trong 6 tháng gần đây — bấm "Ghi giao dịch" để biểu đồ bắt đầu hiển thị.',
                'No income or expense entries in the last 6 months yet — add an entry to populate the bar chart.'
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
