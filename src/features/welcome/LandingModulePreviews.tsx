import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, CloudDrizzle, Sun } from 'lucide-react';
import { OceanCanvas } from '../../components/background/OceanCanvas';
import { useI18n } from '../../lib/i18n';

/* ============================================================================
   1. GHI CHÚ — Mini Kanban Preview (2 columns: Ý tưởng & Ghi chú họp)
   - Stacks cleanly on narrow mobile (< sm) instead of scaling down.
   - Single clear demo action: move one sample note between columns.
   ============================================================================ */

type KanbanColumnId = 'ideas' | 'meeting';

export function NotesKanbanPreview({ oceanNight }: { oceanNight: boolean }) {
  const { pick } = useI18n();
  const [movableCol, setMovableCol] = useState<KanbanColumnId>('ideas');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const moveBtnRef = useRef<HTMLButtonElement>(null);
  const shouldRefocusRef = useRef<boolean>(false);

  const ideasCount = movableCol === 'ideas' ? 2 : 1;
  const meetingCount = movableCol === 'meeting' ? 2 : 1;

  useEffect(() => {
    if (!shouldRefocusRef.current) return;
    shouldRefocusRef.current = false;
    moveBtnRef.current?.focus();
  }, [movableCol]);

  const handleMoveNote = () => {
    shouldRefocusRef.current = true;
    setMovableCol((curr) => {
      const next: KanbanColumnId = curr === 'ideas' ? 'meeting' : 'ideas';
      setStatusMessage(
        next === 'meeting'
          ? pick('Đã chuyển ghi chú mẫu sang cột Ghi chú họp.', 'Moved sample note to Meeting notes.')
          : pick('Đã chuyển ghi chú mẫu về cột Ý tưởng.', 'Moved sample note back to Ideas.')
      );
      return next;
    });
  };

  const ideasDot = oceanNight ? '#2dd4bf' : '#0e7490';
  const meetingDot = oceanNight ? '#fbbf24' : '#d97706';

  const renderMovableNote = () => (
    <div
      key={`movable-${movableCol}`}
      className="tide-preview-item rounded-2xl p-3 space-y-2.5 tide-fade-soft"
      data-testid="notes-movable-card"
      data-column={movableCol}
    >
      <p className="text-[0.9375rem] font-semibold leading-snug m-0 break-words">
        {pick(
          'Rút gọn trang giới thiệu xuống 4 phần dễ đọc',
          'Keep the welcome page to 4 focused sections'
        )}
      </p>
      <button
        ref={moveBtnRef}
        type="button"
        onClick={handleMoveNote}
        data-testid="notes-move-btn"
        className="tide-preview-action inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold cursor-pointer"
      >
        {movableCol === 'ideas' ? (
          <>
            <span>{pick('Chuyển sang Ghi chú họp', 'Move to Meeting notes')}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </>
        ) : (
          <>
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{pick('Trả về Ý tưởng', 'Move back to Ideas')}</span>
          </>
        )}
      </button>
    </div>
  );

  return (
    <div
      className="tide-preview-card rounded-[22px] p-4 sm:p-5 space-y-3.5 w-full"
      data-testid="notes-kanban-preview"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-title font-extrabold text-[1.125rem] sm:text-[1.25rem] tracking-[-0.02em] leading-tight">
          {pick('Bảng ghi chú mẫu', 'Sample notes board')}
        </div>
        <span className="text-[0.8125rem] font-medium" style={{ color: 'var(--muted)' }}>
          {pick('2 cột', '2 columns')}
        </span>
      </div>

      {/* Visually-hidden polite announcement when user moves the sample note */}
      <span className="sr-only" role="status" aria-live="polite">
        {statusMessage}
      </span>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
        {/* Column 1: Ý tưởng */}
        <div
          className="rounded-2xl p-3 border space-y-2.5"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          data-testid="notes-col-ideas"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: ideasDot }}
              />
              <span>{pick('Ý tưởng', 'Ideas')}</span>
            </div>
            <span
              className="text-[0.8125rem] font-semibold tabular-nums"
              style={{ color: 'var(--muted)' }}
              data-testid="notes-count-ideas"
            >
              {ideasCount}
            </span>
          </div>

          <div className="space-y-2">
            {movableCol === 'ideas' && renderMovableNote()}
            <div className="tide-preview-item rounded-2xl p-3">
              <p className="text-[0.9375rem] font-medium leading-snug m-0 break-words">
                {pick(
                  'Thử nền mưa nhẹ khi viết tài liệu buổi tối',
                  'Try light rain mode for evening writing'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Column 2: Ghi chú họp */}
        <div
          className="rounded-2xl p-3 border space-y-2.5"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          data-testid="notes-col-meeting"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: meetingDot }}
              />
              <span>{pick('Ghi chú họp', 'Meeting notes')}</span>
            </div>
            <span
              className="text-[0.8125rem] font-semibold tabular-nums"
              style={{ color: 'var(--muted)' }}
              data-testid="notes-count-meeting"
            >
              {meetingCount}
            </span>
          </div>

          <div className="space-y-2">
            {movableCol === 'meeting' && renderMovableNote()}
            <div className="tide-preview-item rounded-2xl p-3">
              <p className="text-[0.9375rem] font-medium leading-snug m-0 break-words">
                {pick(
                  'Chốt lịch kiểm thử bản mới vào chiều thứ Sáu',
                  'Confirm Friday afternoon QA checkpoint'
                )}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   2. DỰ ÁN — Mini Branch Mind-Map Preview (SVG + HTML)
   - Root: "Ra mắt website cá nhân"
   - 3 clickable branches: "Nội dung", "Thiết kế", "Kiểm thử"
   - Keyboard roving tabindex (ArrowLeft/Right/Home/End) + crisp connectors.
   ============================================================================ */

interface MindmapBranch {
  id: 'content' | 'design' | 'testing';
  labelVi: string;
  labelEn: string;
  summaryVi: string;
  summaryEn: string;
  itemsVi: [string, string];
  itemsEn: [string, string];
  dotLight: string;
  dotNight: string;
  anchorX: number;
}

const MINDMAP_BRANCHES: MindmapBranch[] = [
  {
    id: 'content',
    labelVi: 'Nội dung',
    labelEn: 'Content',
    summaryVi: 'Hoàn thiện lời giới thiệu và chọn dự án tiêu biểu.',
    summaryEn: 'Finalize core bio copy and featured project stories.',
    itemsVi: ['Viết trang Giới thiệu ngắn gọn', 'Chọn 3 dự án mẫu kèm ảnh rõ chữ'],
    itemsEn: ['Write concise About section', 'Pick 3 featured projects with crisp visuals'],
    dotLight: '#4f46e5',
    dotNight: '#818cf8',
    anchorX: 50,
  },
  {
    id: 'design',
    labelVi: 'Thiết kế',
    labelEn: 'Design',
    summaryVi: 'Đồng bộ bảng màu sáng/tối và khoảng thở trên di động.',
    summaryEn: 'Align day/night palettes and clean mobile spacing.',
    itemsVi: ['Chốt cỡ chữ tiêu đề và đoạn phụ', 'Kiểm tra độ tương phản trên nền biển'],
    itemsEn: ['Finalize heading and body type scale', 'Verify contrast over ocean layers'],
    dotLight: '#0e7490',
    dotNight: '#2dd4bf',
    anchorX: 150,
  },
  {
    id: 'testing',
    labelVi: 'Kiểm thử',
    labelEn: 'Testing',
    summaryVi: 'Rà soát hiển thị, liên kết và bàn phím trước khi đăng.',
    summaryEn: 'Check responsive layout, links, and keyboard flow before launch.',
    itemsVi: ['Kiểm tra giao diện ở màn hình 390 px', 'Thử toàn bộ liên kết và phím Tab'],
    itemsEn: ['Verify layout on 390 px screens', 'Walk through links and Tab focus'],
    dotLight: '#059669',
    dotNight: '#34d399',
    anchorX: 250,
  },
];

export function ProjectsMindmapPreview({ oceanNight }: { oceanNight: boolean }) {
  const { pick } = useI18n();
  const baseId = useId();
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectedBranch = MINDMAP_BRANCHES[selectedIndex] ?? MINDMAP_BRANCHES[0]!;
  const selectedTabId = `${baseId}-branch-${selectedBranch.id}`;

  const selectAndFocus = (nextIdx: number) => {
    const normalized = (nextIdx + MINDMAP_BRANCHES.length) % MINDMAP_BRANCHES.length;
    setSelectedIndex(normalized);
    tabRefs.current[normalized]?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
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
      selectAndFocus(MINDMAP_BRANCHES.length - 1);
    }
  };

  return (
    <div
      className="tide-preview-card rounded-[22px] p-4 sm:p-5 space-y-3.5 w-full"
      data-testid="projects-mindmap-preview"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-title font-extrabold text-[1.125rem] sm:text-[1.25rem] tracking-[-0.02em] leading-tight">
          {pick('Sơ đồ nhánh mẫu', 'Sample mind-map')}
        </div>
        <span className="text-[0.8125rem] font-medium" style={{ color: 'var(--muted)' }}>
          {pick('3 nhánh', '3 branches')}
        </span>
      </div>

      {/* Top-down minimalist branch diagram: Root -> SVG connectors -> 3 clickable branch pills */}
      <div className="flex flex-col items-center">
        <div
          className="inline-flex items-center px-4 py-2 rounded-full font-title font-bold text-[0.9375rem] sm:text-[1rem] text-center shadow-sm"
          style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
        >
          {pick('Ra mắt website cá nhân', 'Launch personal website')}
        </div>

        {/* Clean SVG branch connectors matching the 3 columns below */}
        <svg
          viewBox="0 0 300 32"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="w-full h-8 block overflow-visible"
        >
          {MINDMAP_BRANCHES.map((branch, idx) => {
            const isSelected = idx === selectedIndex;
            const activeStroke = oceanNight ? branch.dotNight : branch.dotLight;
            const pathD =
              branch.anchorX === 150
                ? 'M 150 0 L 150 32'
                : `M 150 0 C 150 18, ${branch.anchorX} 14, ${branch.anchorX} 32`;
            return (
              <path
                key={branch.id}
                d={pathD}
                fill="none"
                stroke={isSelected ? activeStroke : 'var(--line-strong)'}
                strokeWidth={isSelected ? 2.4 : 1.5}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>

        <div
          role="tablist"
          aria-label={pick('Các nhánh dự án mẫu', 'Sample project branches')}
          className="grid grid-cols-3 gap-1.5 sm:gap-2.5 w-full"
        >
          {MINDMAP_BRANCHES.map((branch, idx) => {
            const isSelected = idx === selectedIndex;
            const dotColor = isSelected
              ? oceanNight
                ? '#0f5c70'
                : '#7dd3fc'
              : oceanNight
                ? branch.dotNight
                : branch.dotLight;
            return (
              <button
                key={branch.id}
                ref={(node) => {
                  tabRefs.current[idx] = node;
                }}
                id={`${baseId}-branch-${branch.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setSelectedIndex(idx)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className="tide-week-day min-h-[46px] rounded-2xl px-2 py-2 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: dotColor }}
                />
                <span className="font-title font-bold text-[0.84375rem] sm:text-[0.9375rem] leading-tight">
                  {pick(branch.labelVi, branch.labelEn)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected branch tasks panel */}
      <div
        key={selectedBranch.id}
        role="tabpanel"
        aria-labelledby={selectedTabId}
        className="pt-3.5 border-t min-h-[126px] space-y-2.5 tide-fade-soft"
        style={{ borderColor: 'var(--line)' }}
        data-testid="projects-branch-panel"
      >
        <p className="text-[0.875rem] font-medium m-0 leading-snug" style={{ color: 'var(--muted)' }}>
          {pick(selectedBranch.summaryVi, selectedBranch.summaryEn)}
        </p>

        <div className="space-y-2">
          {(pick(selectedBranch.itemsVi, selectedBranch.itemsEn) as [string, string]).map((item) => (
            <div
              key={item}
              className="tide-preview-item rounded-xl px-3.5 py-2.5 flex items-center gap-2.5"
            >
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: oceanNight ? selectedBranch.dotNight : selectedBranch.dotLight }}
              />
              <span className="text-[0.9375rem] font-semibold leading-snug break-words">{item}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   3. TÀI CHÍNH — Two-Fund Balance Preview (Total 2.000.000 ₫)
   - Cash: 800.000 ₫ | Bank: 1.200.000 ₫
   - Click either fund to view 2 sample transactions; clear "Dữ liệu mẫu" tag.
   ============================================================================ */

interface FundTransactionSample {
  id: string;
  titleVi: string;
  titleEn: string;
  categoryVi: string;
  categoryEn: string;
  amount: string;
  income?: boolean;
}

interface FundSample {
  id: 'cash' | 'bank';
  nameVi: string;
  nameEn: string;
  balance: string;
  dotLight: string;
  dotNight: string;
  transactions: [FundTransactionSample, FundTransactionSample];
}

const FUND_SAMPLES: FundSample[] = [
  {
    id: 'cash',
    nameVi: 'Ví tiền mặt',
    nameEn: 'Cash wallet',
    balance: '800.000 ₫',
    dotLight: '#0e7490',
    dotNight: '#2dd4bf',
    transactions: [
      {
        id: 'cash-1',
        titleVi: 'Cà phê & ăn trưa',
        titleEn: 'Coffee & lunch',
        categoryVi: 'Ăn uống',
        categoryEn: 'Dining',
        amount: '-85.000 ₫',
      },
      {
        id: 'cash-2',
        titleVi: 'Mua sổ tay ghi chép',
        titleEn: 'Pocket notebook',
        categoryVi: 'Học tập',
        categoryEn: 'Study',
        amount: '-115.000 ₫',
      },
    ],
  },
  {
    id: 'bank',
    nameVi: 'Ngân hàng',
    nameEn: 'Bank account',
    balance: '1.200.000 ₫',
    dotLight: '#4f46e5',
    dotNight: '#818cf8',
    transactions: [
      {
        id: 'bank-1',
        titleVi: 'Khoản thu dự án thiết kế',
        titleEn: 'Design project payout',
        categoryVi: 'Thu nhập',
        categoryEn: 'Income',
        amount: '+1.500.000 ₫',
        income: true,
      },
      {
        id: 'bank-2',
        titleVi: 'Thanh toán cước internet',
        titleEn: 'Monthly internet bill',
        categoryVi: 'Hóa đơn',
        categoryEn: 'Bills',
        amount: '-300.000 ₫',
      },
    ],
  },
];

export function FinanceFundsPreview({ oceanNight }: { oceanNight: boolean }) {
  const { pick } = useI18n();
  const baseId = useId();
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectedFund = FUND_SAMPLES[selectedIndex] ?? FUND_SAMPLES[0]!;
  const selectedTabId = `${baseId}-fund-${selectedFund.id}`;

  const selectAndFocus = (nextIdx: number) => {
    const normalized = (nextIdx + FUND_SAMPLES.length) % FUND_SAMPLES.length;
    setSelectedIndex(normalized);
    tabRefs.current[normalized]?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectAndFocus(idx + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      selectAndFocus(idx - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectAndFocus(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectAndFocus(FUND_SAMPLES.length - 1);
    }
  };

  return (
    <div
      className="tide-preview-card rounded-[22px] p-4 sm:p-5 space-y-4 w-full"
      data-testid="finance-funds-preview"
    >
      {/* Prominent total balance + explicit sample data tag */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[0.8125rem] font-bold uppercase tracking-[0.06em]"
            style={{ color: 'var(--muted)' }}
          >
            {pick('Tổng tài sản', 'Total balance')}
          </span>
          <span
            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[0.75rem] font-semibold border"
            style={{
              background: 'var(--soft)',
              borderColor: 'var(--line)',
              color: 'var(--muted)',
            }}
          >
            {pick('Dữ liệu mẫu', 'Sample data')}
          </span>
        </div>
        <div className="font-title font-extrabold text-[1.75rem] sm:text-[2rem] tracking-[-0.03em] leading-tight tabular-nums">
          2.000.000 ₫
        </div>
      </div>

      {/* Two selectable fund cards (stacks to 1 column on narrow mobile so long VND amounts never clip) */}
      <div
        role="tablist"
        aria-label={pick('Chọn quỹ mẫu để xem giao dịch', 'Select a sample fund to inspect transactions')}
        className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
      >
        {FUND_SAMPLES.map((fund, idx) => {
          const isSelected = idx === selectedIndex;
          const dotColor = isSelected
            ? oceanNight
              ? '#0f5c70'
              : '#7dd3fc'
            : oceanNight
              ? fund.dotNight
              : fund.dotLight;
          return (
            <button
              key={fund.id}
              ref={(node) => {
                tabRefs.current[idx] = node;
              }}
              id={`${baseId}-fund-${fund.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelectedIndex(idx)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className="tide-week-day rounded-2xl px-4 py-3 text-left flex flex-col gap-1 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-[0.875rem] font-semibold opacity-90">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: dotColor }}
                />
                <span>{pick(fund.nameVi, fund.nameEn)}</span>
              </span>
              <span className="font-title font-extrabold text-[1.1875rem] sm:text-[1.25rem] tracking-[-0.02em] tabular-nums whitespace-nowrap">
                {fund.balance}
              </span>
            </button>
          );
        })}
      </div>

      {/* 2 sample transactions for the selected fund */}
      <div
        key={selectedFund.id}
        role="tabpanel"
        aria-labelledby={selectedTabId}
        className="pt-3.5 border-t min-h-[132px] space-y-2 tide-fade-soft"
        style={{ borderColor: 'var(--line)' }}
        data-testid="finance-fund-panel"
      >
        <div className="text-[0.8125rem] font-semibold" style={{ color: 'var(--muted)' }}>
          {pick(
            `Giao dịch mẫu · ${selectedFund.nameVi}`,
            `Sample activity · ${selectedFund.nameEn}`
          )}
        </div>

        {selectedFund.transactions.map((tx) => {
          const amountColor = tx.income
            ? oceanNight
              ? '#34d399'
              : '#047857'
            : oceanNight
              ? '#fca5a5'
              : '#b91c1c';
          return (
            <div
              key={tx.id}
              className="tide-preview-item rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-[0.9375rem] font-semibold leading-snug break-words">
                  {pick(tx.titleVi, tx.titleEn)}
                </div>
                <div className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                  {pick(tx.categoryVi, tx.categoryEn)}
                </div>
              </div>
              <span
                className="text-[0.9375rem] font-bold tabular-nums whitespace-nowrap shrink-0 pt-0.5"
                style={{ color: amountColor }}
              >
                {tx.amount}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
   4. THƯ GIÃN — Live Ocean Corner Preview ("Tạnh" / "Mưa nhẹ")
   - Reuses Tide's lightweight procedural OceanCanvas (no Spotify / full screen).
   - Animates ONLY when open AND intersecting viewport AND motionActive === true.
   - Zero unsolicited audio; respects reduced motion gracefully.
   ============================================================================ */

type WeatherPreviewMode = 'clear' | 'rain';

export function RelaxOceanPreview({
  oceanNight,
  motionActive,
}: {
  oceanNight: boolean;
  motionActive: boolean;
}) {
  const { pick } = useI18n();
  const [weather, setWeather] = useState<WeatherPreviewMode>('clear');
  const [inView, setInView] = useState<boolean>(true);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInView(entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const canvasMotion = motionActive && inView;

  return (
    <div
      className="tide-preview-card rounded-[22px] p-4 sm:p-5 space-y-3.5 w-full"
      data-testid="relax-ocean-preview"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="font-title font-extrabold text-[1.125rem] sm:text-[1.25rem] tracking-[-0.02em] leading-tight">
          {pick('Góc biển thư giãn', 'Ocean corner')}
        </div>

        <div
          role="group"
          aria-label={pick('Chọn thời tiết mặt biển', 'Select ocean weather')}
          className="inline-flex items-center p-1 rounded-full border gap-1"
          style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
        >
          <button
            type="button"
            aria-pressed={weather === 'clear'}
            onClick={() => setWeather('clear')}
            data-testid="relax-btn-clear"
            className="tide-weather-btn inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full text-[0.8125rem] font-semibold cursor-pointer"
          >
            <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{pick('Tạnh', 'Clear')}</span>
          </button>
          <button
            type="button"
            aria-pressed={weather === 'rain'}
            onClick={() => setWeather('rain')}
            data-testid="relax-btn-rain"
            className="tide-weather-btn inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full text-[0.8125rem] font-semibold cursor-pointer"
          >
            <CloudDrizzle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{pick('Mưa nhẹ', 'Light rain')}</span>
          </button>
        </div>
      </div>

      {/* Compact Tide seascape window — viewport-gated motion & reduced-motion safe */}
      <div
        ref={stageRef}
        data-weather={weather}
        data-canvas-motion={canvasMotion ? 'active' : 'paused'}
        className="relative aspect-[16/9] min-h-[190px] w-full rounded-2xl overflow-hidden border"
        style={{ borderColor: 'var(--line-strong)' }}
      >
        <OceanCanvas
          night={oceanNight}
          motionEnabled={canvasMotion}
          dprCap={1.25}
          variant="relax"
          rainMode={weather === 'rain' ? 'moderate' : 'off'}
          wind={weather === 'rain' ? 34 : 18}
        />

        {/* Crisp calm status badge over seascape (non-interactive) */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold border backdrop-blur-md"
            style={{
              background: oceanNight ? 'rgb(10 24 40 / 0.78)' : 'rgb(244 249 252 / 0.84)',
              borderColor: oceanNight ? 'rgb(206 232 246 / 0.22)' : 'rgb(14 38 54 / 0.14)',
              color: 'var(--ink)',
            }}
            data-testid="relax-weather-status"
          >
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                background:
                  weather === 'rain'
                    ? oceanNight
                      ? '#38bdf8'
                      : '#0284c7'
                    : oceanNight
                      ? '#fde047'
                      : '#0e7490',
              }}
            />
            <span>
              {weather === 'rain'
                ? pick('Mưa nhẹ trên mặt biển', 'Light rain on the sea')
                : pick('Trời quang · Sóng êm', 'Clear sky · Calm swells')}
            </span>
          </span>

          {!motionActive && (
            <span
              className="inline-flex items-center px-2.5 py-1 rounded-full text-[0.75rem] font-semibold border backdrop-blur-md"
              style={{
                background: oceanNight ? 'rgb(10 24 40 / 0.78)' : 'rgb(244 249 252 / 0.84)',
                borderColor: oceanNight ? 'rgb(206 232 246 / 0.22)' : 'rgb(14 38 54 / 0.14)',
                color: 'var(--muted)',
              }}
            >
              {pick('Khung tĩnh', 'Static frame')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
