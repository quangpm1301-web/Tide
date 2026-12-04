import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  FolderKanban,
  HardDrive,
  Moon,
  NotebookPen,
  Orbit,
  Pause,
  Play,
  ShieldCheck,
  Sun,
  Wallet,
  Waves,
  WifiOff,
  X,
} from 'lucide-react';
import { OceanCanvas } from '../../components/background/OceanCanvas';
import { TideLogo } from '../../components/ui/TideLogo';
import { LanguageToggle } from '../../components/ui/LanguageToggle';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';

// On-demand lazy chunk: NEVER downloaded or executed until user clicks "Mở bản thử tương tác"
const LazyLandingSolarDemo = lazy(() => import('./LandingSolarDemo'));

interface WelcomeLandingPageProps {
  onOpenApp: () => void;
}

type ModuleId = 'planner' | 'notes' | 'projects' | 'finance' | 'relax';
const MODULE_IDS: readonly ModuleId[] = ['planner', 'notes', 'projects', 'finance', 'relax'];

function readInitialNightTheme(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem('tide_theme');
    if (saved === 'night') return true;
    if (saved === 'light') return false;
  } catch {
    // ignore storage errors
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Single lightweight reveal-on-scroll wrapper:
 * - Runs once via IntersectionObserver and disconnects immediately (`unobserve`).
 * - Under reduced motion or paused motion, stays immediately visible (`opacity: 1`).
 */
function RevealSection({
  id,
  ariaLabelledBy,
  motionEnabled,
  className = '',
  children,
}: {
  id?: string;
  ariaLabelledBy?: string;
  motionEnabled: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(() => !motionEnabled || readReducedMotion());

  useEffect(() => {
    if (!motionEnabled || readReducedMotion()) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          obs.unobserve(el);
        }
      },
      { threshold: 0.1 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [motionEnabled]);

  return (
    <section
      ref={ref}
      id={id}
      aria-labelledby={ariaLabelledBy}
      data-revealed={visible ? 'true' : 'false'}
      className={`tide-welcome-reveal scroll-mt-24 ${className}`}
    >
      {children}
    </section>
  );
}

export default function WelcomeLandingPage({ onOpenApp }: WelcomeLandingPageProps) {
  const { lang, pick } = useI18n();
  const [oceanNight, setOceanNight] = useState<boolean>(readInitialNightTheme);
  const [prefersReduced, setPrefersReduced] = useState<boolean>(readReducedMotion);
  const [oceanPaused, setOceanPaused] = useState<boolean>(false);
  const [tabHidden, setTabHidden] = useState<boolean>(false);
  const [activeModule, setActiveModule] = useState<ModuleId>('planner');
  const [demoOpen, setDemoOpen] = useState<boolean>(false);

  // Sync document lang & title
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? 'Tide — Move gently at your own rhythm'
        : 'Tide — Nhẹ nhàng theo nhịp riêng của bạn';
  }, [lang]);

  // Sync document theme attribute cleanly (respects user choice, falls back to system)
  useEffect(() => {
    document.documentElement.dataset.theme = oceanNight ? 'night' : 'light';
  }, [oceanNight]);

  // Track reduced-motion media query & tab visibility
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => setPrefersReduced(mq.matches);
    mq.addEventListener('change', onMq);

    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);

    return () => {
      mq.removeEventListener('change', onMq);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const motionActive = !prefersReduced && !oceanPaused && !tabHidden;

  useEffect(() => {
    document.documentElement.dataset.motion = motionActive ? 'full' : 'reduced';
  }, [motionActive]);

  const handleToggleTheme = () => {
    setOceanNight((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('tide_theme', next ? 'night' : 'light');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const modules: {
    id: ModuleId;
    label: string;
    icon: typeof CalendarDays;
    headline: string;
    summary: string;
    bullets: string[];
    image: string;
    imageAlt: string;
  }[] = [
    {
      id: 'planner',
      label: pick('Kế hoạch', 'Planner'),
      icon: CalendarDays,
      headline: pick('Kế hoạch ngày, tháng và lời nhắc lặp lại', 'Daily timeline, month calendar & recurring reminders'),
      summary: pick(
        'Sắp xếp công việc theo nhóm màu, chuyển nhanh giữa Dòng thời gian và Lịch tháng, và xem tổng kết Nhìn lại.',
        'Organize tasks by color-coded groups, switch between Timeline and Month views, and check Review summaries.'
      ),
      bullets: [
        pick('Phân tách Công việc và Lời nhắc ngay trên kệ bên trái', 'Separate Tasks and Reminders cleanly in the side shelf'),
        pick('Lặp lại theo ngày/tuần/tháng, sửa hoặc bỏ qua riêng từng lần', 'Daily/weekly/monthly recurrence with single-occurrence edits'),
        pick('Chế độ hiển thị việc đã xong linh hoạt (gạch ngang, mờ nhẹ hoặc ẩn)', 'Flexible completed-task display (strikethrough, dim, or hide)'),
      ],
      image: oceanNight ? '/landing/planner-night.png' : '/landing/planner-day.png',
      imageAlt: pick('Ảnh chụp màn hình Kế hoạch trong Tide', 'Tide Planner interface screenshot'),
    },
    {
      id: 'notes',
      label: pick('Ghi chú nhanh', 'Quick Note'),
      icon: NotebookPen,
      headline: pick('Ghi chú đa cột gọn gàng, lưu ý tưởng tức thì', 'Multi-column notes for fast capture'),
      summary: pick(
        'Tạo cột theo chủ đề, đính kèm liên kết an toàn, tìm kiếm tức thì và di chuyển hoặc xóa hàng loạt.',
        'Organize columns by topic, attach safe links, search instantly, and move or clean up notes in bulk.'
      ),
      bullets: [
        pick('Ô ghi chú nhanh luôn sẵn ở thanh bên để ghi lại ý nghĩ không bị gián đoạn', 'Quick capture input stays handy in the sidebar without switching views'),
        pick('Sắp xếp thứ tự cột, đổi tên nhanh và lọc theo từ khóa', 'Reorder columns, rename inline, and filter by keyword'),
        pick('Chọn nhiều ghi chú để chuyển cột hoặc đưa vào Thùng rác cùng lúc', 'Bulk selection to move or move multiple notes to Trash'),
      ],
      image: '/landing/notes-night.png',
      imageAlt: pick('Ảnh chụp màn hình Ghi chú nhanh trong Tide', 'Tide Quick Note interface screenshot'),
    },
    {
      id: 'projects',
      label: pick('Dự án', 'Projects'),
      icon: FolderKanban,
      headline: pick('Vũ trụ Quỹ đạo 3D và sơ đồ nhánh Mind-Map', '3D Orbit view & branch Mind-Map canvas'),
      summary: pick(
        'Quan sát toàn bộ dự án đang triển khai trên quỹ đạo 3D, bấm vào từng dự án để mở bảng vẽ sơ đồ nhánh.',
        'See all active projects orbiting in 3D, then open any project into a structured branch Mind-Map.'
      ),
      bullets: [
        pick('Góc nhìn Quỹ đạo 3D tương tác và chế độ Danh sách gọn nhẹ', 'Interactive 3D Orbit view alongside a clean List view'),
        pick('Tạo nhánh con nhiều cấp, đổi nhánh cha an toàn và đánh dấu hoàn thành', 'Multi-level child branches, cycle-safe reparenting, and todo toggles'),
        pick('Cửa sổ viết chi tiết mở rộng cho từng nhánh ý tưởng dài', 'Focused expanded editor for detailed notes on any branch'),
      ],
      image: '/landing/projects-night.png',
      imageAlt: pick('Ảnh chụp màn hình Vũ trụ Dự án trong Tide', 'Tide Projects 3D Orbit screenshot'),
    },
    {
      id: 'finance',
      label: pick('Tài chính', 'Finance'),
      icon: Wallet,
      headline: pick('Theo dõi đa quỹ, thu chi và hạn mức theo VND', 'Multi-fund tracking, cashflow & VND budgets'),
      summary: pick(
        'Ghi thu nhập, chi tiêu, chuyển quỹ và hoàn tiền liên kết; theo dõi ngân sách tháng qua 3 dạng biểu đồ.',
        'Record income, expenses, transfers, and linked refunds; monitor monthly budgets with 3 chart types.'
      ),
      bullets: [
        pick('Tính toán chính xác số nguyên VND cho từng quỹ và tổng tài sản', 'Exact integer VND arithmetic per fund and total net worth'),
        pick('Biểu đồ Dòng tiền tích lũy, Biểu đồ tròn danh mục và Biểu đồ cột 6 tháng', 'Cumulative Cashflow, Category Pie, and 6-Month Bar charts'),
        pick('Đặt hạn mức chi tiêu theo danh mục từng tháng và cảnh báo vượt mức', 'Per-category monthly budget caps with clear overrun indicators'),
      ],
      image: '/landing/finance-night.png',
      imageAlt: pick('Ảnh chụp màn hình Tài chính trong Tide', 'Tide Finance interface screenshot'),
    },
    {
      id: 'relax',
      label: pick('Thư giãn', 'Relax'),
      icon: Waves,
      headline: pick('Không gian biển động, mưa êm và trình nghe nhạc Spotify', 'Full-screen ocean sanctuary, rain audio & Spotify'),
      summary: pick(
        'Tạm gác danh sách việc để nghỉ mắt với sóng biển, 5 mức mưa, tiếng gió biển và trình phát Playlist Spotify kèm đĩa vinyl.',
        'Take a visual breather with calm ocean waves, 5 rain levels, sea-wind audio, and a Spotify Playlist card with spinning vinyl.'
      ),
      bullets: [
        pick('Điều chỉnh độc lập mức mưa, tiếng gió biển và bật/tắt chuyển động sóng', 'Independent rain levels, sea wind volume, and wave motion pause'),
        pick('Phát Playlist Spotify trực tiếp trong thẻ gọn hoặc xem bài đang nghe (chỉ đọc)', 'Play saved Spotify playlists or view read-only Now Playing state'),
        pick('Đĩa vinyl xoay theo nhạc, kéo xoay trực tiếp mà không tác động phát nhạc', 'Interactive vinyl disc synced to playback without altering audio controls'),
      ],
      image: '/landing/relax-night.png',
      imageAlt: pick('Ảnh chụp màn hình Thư giãn trong Tide', 'Tide Relax ocean mode screenshot'),
    },
  ];

  const currentModule = modules.find((m) => m.id === activeModule) ?? modules[0]!;
  const heroPlannerImg = oceanNight ? '/landing/planner-night.png' : '/landing/planner-day.png';

  const faqs = [
    {
      q: pick('Dùng Tide có cần đăng ký tài khoản không?', 'Do I need an account to use Tide?'),
      a: pick(
        'Không. Khi mở Tide, bạn dùng ngay lập tức và dữ liệu được lưu trực tiếp trong IndexedDB của trình duyệt. Đăng nhập Google hoàn toàn là tùy chọn khi bạn muốn đồng bộ Kế hoạch giữa nhiều thiết bị.',
        'No. Open Tide and start immediately — data is saved locally in your browser via IndexedDB. Google Sign-In is completely optional when you want to sync Planner across devices.'
      ),
    },
    {
      q: pick('Phần nào hoạt động ngoại tuyến sau khi đã tải ứng dụng?', 'What works offline after the app has loaded?'),
      a: pick(
        'Sau khi ứng dụng đã được trình duyệt lưu bộ đệm (PWA), bạn vẫn tạo và chỉnh sửa bình thường trên Kế hoạch, Ghi chú nhanh, Dự án, Tài chính và mở không gian biển Thư giãn. Các tính năng cần mạng như đồng bộ đám mây và phát nhạc Spotify sẽ hoạt động lại khi có kết nối.',
        'Once cached as a PWA, Planner, Quick Note, Projects, Finance, and the Ocean Relax view all work offline. Network-dependent features like Cloud Sync and Spotify playback resume when online.'
      ),
    },
    {
      q: pick('Lỡ xóa nhầm công việc, ghi chú hoặc giao dịch thì sao?', 'What if I accidentally delete a task, note, or entry?'),
      a: pick(
        'Ngay sau khi xóa, thanh Hoàn tác hiện trong 8 giây ở cuối màn hình để khôi phục bằng một bấm. Sau thời gian đó, mọi mục vẫn được giữ an toàn trong Thùng rác cho đến khi bạn chủ động xóa vĩnh viễn.',
        'An 8-second Undo bar appears immediately after deletion. Beyond that, deleted items stay safely in Trash until you explicitly delete them forever.'
      ),
    },
    {
      q: pick('Làm sao sao lưu hoặc chuyển dữ liệu sang máy khác?', 'How do I back up or move my data?'),
      a: pick(
        'Trong Cài đặt → Sao lưu JSON & CSV, bạn có thể tải bản sao JSON toàn bộ dữ liệu hoặc xuất bảng tính CSV cho Excel / Google Sheets. Khi nhập lại JSON, Tide luôn cho xem trước số bản ghi và cho phép chọn Gộp an toàn hoặc Thay thế toàn bộ.',
        'Under Settings → JSON & CSV Backup, download a full JSON backup or export CSV tables for Excel / Google Sheets. JSON import shows a full record preview before merging or replacing.'
      ),
    },
    {
      q: pick('Tide có miễn phí và có những tùy chọn giao diện nào?', 'Is Tide free, and what appearance options are included?'),
      a: pick(
        'Tide miễn phí và không gắn quảng cáo. Bản phát hành hiện tại hỗ trợ Biển ngày / Biển đêm, chế độ Kính mờ nhẹ hoặc Kính lỏng (WebGL), song ngữ VIE | ENG, ảnh nền thiết bị riêng và tùy chọn ủng hộ dự án qua mã QR MB Bank / MoMo trong mục Ủng hộ.',
        'Tide is free and ad-free. The current release includes Ocean Day / Night themes, Classic Frosted or Liquid Glass (WebGL), Vietnamese & English UI, device-local custom wallpapers, and optional project support via MB Bank / MoMo QR.'
      ),
    },
  ];

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      {/* Skip Link (WCAG 2.4.1) */}
      <a
        href="#welcome-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:px-4 focus:py-2.5 focus:rounded-full focus:font-bold focus:shadow-lg"
        style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
      >
        {pick('Bỏ qua đến nội dung chính', 'Skip to main content')}
      </a>

      {/* Living Ocean Background (reuses Tide's own OceanCanvas with explicit pause & reduced-motion stop) */}
      <div className="fixed inset-0 -z-20 pointer-events-none" aria-hidden="true">
        <OceanCanvas night={oceanNight} motionEnabled={motionActive} dprCap={1.5} variant="background" />
        <div
          className="absolute inset-0"
          style={{
            background: oceanNight
              ? 'linear-gradient(180deg, rgb(7 18 30 / 0.56) 0%, rgb(7 18 30 / 0.72) 55%, rgb(7 18 30 / 0.86) 100%)'
              : 'linear-gradient(180deg, rgb(244 250 252 / 0.45) 0%, rgb(244 250 252 / 0.64) 55%, rgb(240 248 251 / 0.78) 100%)',
          }}
        />
      </div>

      {/* Minimal Sticky Top Navigation (1 clean row on desktop & 390x844 mobile) */}
      <header className="sticky top-0 z-40 px-3 sm:px-6 pt-3">
        <div
          className="max-w-[1140px] mx-auto rounded-full glass-panel-strong px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--line)' }}
        >
          <a
            href="/welcome"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: motionActive ? 'smooth' : 'auto' });
            }}
            className="inline-flex items-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 rounded-full"
          >
            <TideLogo />
          </a>

          <nav
            aria-label={pick('Điều hướng trang giới thiệu', 'Landing page navigation')}
            className="hidden md:flex items-center gap-6 text-[0.9375rem] font-semibold"
          >
            <a href="#features" className="tide-line-link">
              {pick('Tính năng', 'Features')}
            </a>
            <a href="#demo" className="tide-line-link">
              {pick('Bản thử 3D', '3D Preview')}
            </a>
            <a href="#privacy" className="tide-line-link">
              {pick('Dữ liệu', 'Privacy')}
            </a>
            <a href="#faq" className="tide-line-link">
              {pick('Hỏi đáp', 'FAQ')}
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <LanguageToggle size="sm" />

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                oceanNight
                  ? pick('Chuyển sang giao diện Biển ngày', 'Switch to Ocean Day')
                  : pick('Chuyển sang giao diện Biển đêm', 'Switch to Ocean Night')
              }
              title={oceanNight ? pick('Biển ngày', 'Ocean Day') : pick('Biển đêm', 'Ocean Night')}
              className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer hover:bg-black/6 dark:hover:bg-white/10"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              {oceanNight ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>

            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onOpenApp();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full text-[0.875rem] sm:text-[0.9375rem] font-bold cursor-pointer shrink-0 transition-transform active:scale-95"
              style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
            >
              <span>{pick('Mở Tide', 'Open Tide')}</span>
              <ArrowRight className="w-4 h-4 hidden sm:inline" />
            </a>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="max-w-[1140px] mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-20 space-y-16 sm:space-y-24">
        {/* =================================================================
            SECTION 1: HERO — Clear product statement + Real Planner Screenshot
            ================================================================= */}
        <section
          aria-labelledby="welcome-hero-title"
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] gap-8 lg:gap-10 items-center"
        >
          <div className="space-y-5">
            <div
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[0.8125rem] font-semibold border"
              style={{ background: 'var(--soft)', borderColor: 'var(--line)', color: 'var(--muted)' }}
            >
              <Waves className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300 shrink-0" />
              <span>{pick('Không gian làm việc Tide', 'Tide Productivity Workspace')}</span>
            </div>

            <h1
              id="welcome-hero-title"
              className="font-title font-extrabold text-[2rem] sm:text-[2.625rem] lg:text-[2.9rem] leading-[1.12] tracking-[-0.03em]"
            >
              {pick('Nhẹ nhàng theo nhịp riêng của bạn', 'Move gently at your own rhythm')}
            </h1>

            <p className="text-[1.0625rem] sm:text-[1.1875rem] leading-relaxed font-medium" style={{ color: 'var(--muted)' }}>
              {pick(
                'Lên kế hoạch, ghi chú, vẽ sơ đồ dự án và theo dõi chi tiêu trong một không gian làm việc chủ đề biển.',
                'Plan your days, take quick notes, map project ideas, and track spending in one calm ocean workspace.'
              )}
            </p>

            {/* Exactly 2 clear CTAs: Mở Tide + Xem tính năng */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenApp();
                }}
                className="tide-cta-primary inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full text-[1rem] font-bold shadow-md cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <span>{pick('Mở Tide', 'Open Tide')}</span>
                <ArrowRight className="w-[18px] h-[18px]" />
              </a>

              <a
                href="#features"
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full text-[0.9375rem] font-semibold glass-panel-strong hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                <span>{pick('Xem tính năng', 'Explore Features')}</span>
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[0.875rem]" style={{ color: 'var(--muted)' }}>
              <span>{pick('Miễn phí, không cần tạo tài khoản để bắt đầu.', 'Free to use — no account required to start.')}</span>
              {!prefersReduced && (
                <button
                  type="button"
                  onClick={() => setOceanPaused((p) => !p)}
                  aria-label={
                    oceanPaused
                      ? pick('Chạy lại nền sóng biển', 'Resume ocean wave motion')
                      : pick('Dừng chuyển động nền biển', 'Pause ocean wave motion')
                  }
                  className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold underline underline-offset-4 cursor-pointer opacity-85 hover:opacity-100"
                >
                  {oceanPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{oceanPaused ? pick('Chạy nền biển', 'Play waves') : pick('Dừng nền biển', 'Pause waves')}</span>
                </button>
              )}
            </div>
          </div>

          {/* Real Tide Planner Screenshot Right Above the Fold */}
          <figure className="m-0">
            <div
              className="rounded-[26px] p-2 sm:p-2.5 glass-panel-strong shadow-xl overflow-hidden"
              style={{ borderColor: 'var(--line-strong)' }}
            >
              <div className="rounded-[18px] overflow-hidden border" style={{ borderColor: 'var(--line)' }}>
                <img
                  src={heroPlannerImg}
                  alt={pick(
                    'Giao diện Kế hoạch thật của Tide hiển thị nhóm màu công việc và dòng thời gian theo ngày',
                    'Real Tide Planner workspace showing color-coded task groups and daily timeline'
                  )}
                  width={1280}
                  height={800}
                  fetchPriority="high"
                  decoding="async"
                  className="w-full h-auto block"
                />
              </div>
            </div>
            <figcaption
              className="text-center text-[0.8125rem] font-medium mt-2.5"
              style={{ color: 'var(--muted)' }}
            >
              {pick(
                'Giao diện Kế hoạch thật của Tide — nhóm công việc theo màu và lịch trình theo ngày.',
                'Actual Tide Planner workspace — color-coded task groups and daily schedule.'
              )}
            </figcaption>
          </figure>
        </section>

        {/* =================================================================
            SECTION 2: 5 CORE MODULES WITH REAL SCREENSHOTS
            ================================================================= */}
        <RevealSection id="features" ariaLabelledBy="features-heading" motionEnabled={motionActive} className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h2 id="features-heading" className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight">
              {pick('5 không gian chính trong cùng một cửa sổ', '5 core spaces in one calm workspace')}
            </h2>
            <p className="text-[1rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Chọn từng phân hệ bên dưới để xem giao diện thật của Tide trước khi mở ứng dụng.',
                'Select any space below to inspect the real Tide interface before opening the app.'
              )}
            </p>
          </div>

          {/* Accessible 5-Module Tablist */}
          <div
            role="tablist"
            aria-label={pick('5 module chính của Tide', '5 core Tide modules')}
            onKeyDown={(e) => handleTabListKeyDown(e, MODULE_IDS, activeModule, setActiveModule)}
            className="flex flex-wrap gap-2"
          >
            {modules.map((mod) => {
              const Icon = mod.icon;
              const selected = mod.id === activeModule;
              return (
                <button
                  key={mod.id}
                  type="button"
                  role="tab"
                  id={`tab-mod-${mod.id}`}
                  aria-selected={selected}
                  aria-controls={`panel-mod-${mod.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveModule(mod.id)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold border cursor-pointer transition-colors"
                  style={
                    selected
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                      : { background: 'var(--soft)', borderColor: 'var(--line)' }
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{mod.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Module Detail + Real Screenshot */}
          <div
            key={currentModule.id}
            role="tabpanel"
            id={`panel-mod-${currentModule.id}`}
            aria-labelledby={`tab-mod-${currentModule.id}`}
            className="rounded-[26px] p-4 sm:p-6 glass-panel-strong grid grid-cols-1 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-6 items-center tide-view-enter"
          >
            <div className="space-y-4">
              <div
                className="inline-flex items-center gap-2 text-[0.8125rem] font-bold uppercase tracking-[0.08em]"
                style={{ color: 'var(--accent-teal)' }}
              >
                <currentModule.icon className="w-4 h-4" />
                <span>{currentModule.label}</span>
              </div>
              <h3 className="font-title font-bold text-[1.35rem] sm:text-[1.5rem] leading-snug tracking-[-0.02em]">
                {currentModule.headline}
              </h3>
              <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                {currentModule.summary}
              </p>
              <ul className="space-y-2.5 text-[0.9375rem] pt-1">
                {currentModule.bullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5">
                    <span
                      className="w-2 h-2 rounded-full mt-2 shrink-0"
                      style={{ background: 'var(--accent-teal)' }}
                      aria-hidden="true"
                    />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-[18px] overflow-hidden border shadow-md" style={{ borderColor: 'var(--line)' }}>
              <img
                src={currentModule.image}
                alt={currentModule.imageAlt}
                width={1280}
                height={800}
                loading="lazy"
                decoding="async"
                className="w-full h-auto block"
              />
            </div>
          </div>

          {/* Shared Capabilities (explicitly separated from the 5 modules) */}
          <div
            className="rounded-2xl px-4 sm:px-5 py-3.5 glass-panel flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.875rem]"
            style={{ color: 'var(--muted)' }}
          >
            <span className="font-bold" style={{ color: 'var(--ink)' }}>
              {pick('Tính năng dùng chung:', 'Workspace-wide:')}
            </span>
            <span>{pick('Lưu cục bộ & đồng bộ tùy chọn', 'Local-first & optional sync')}</span>
            <span>{pick('Biển ngày / Biển đêm & Kính lỏng WebGL', 'Ocean Day / Night & Liquid Glass')}</span>
            <span>{pick('Song ngữ VIE | ENG', 'Bilingual VIE | ENG')}</span>
            <span>{pick('Tìm nhanh ⌘K & Sao lưu JSON/CSV', '⌘K Command Palette & JSON/CSV backup')}</span>
          </div>
        </RevealSection>

        {/* =================================================================
            SECTION 3: ONE ON-DEMAND INTERACTIVE DEMO (Projects 3D Orbit)
            ================================================================= */}
        <RevealSection id="demo" ariaLabelledBy="demo-heading" motionEnabled={motionActive} className="space-y-4">
          <div className="rounded-[26px] p-5 sm:p-7 glass-panel-strong space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <div
                  className="inline-flex items-center gap-1.5 text-[0.8125rem] font-bold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--accent-teal)' }}
                >
                  <Orbit className="w-4 h-4" />
                  <span>{pick('Bản thử tương tác theo yêu cầu', 'On-demand interactive preview')}</span>
                </div>
                <h2 id="demo-heading" className="font-title font-extrabold text-[1.5rem] sm:text-[1.85rem] tracking-[-0.025em] leading-tight">
                  {pick('Thử Vũ trụ Dự án 3D ngay tại đây', 'Try the 3D Project Orbit right here')}
                </h2>
                <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Bản thử chỉ tải khi bạn bấm mở để giữ trang ban đầu nhẹ nhất. Bạn có thể kéo xoay góc 3D, di chuột nối tia sáng và bấm vào từng dự án mẫu để xem các nhánh công việc bên trong.',
                    'The interactive demo only loads when you open it to keep initial page load fast. Drag to tilt in 3D, hover to connect laser beams, and click sample projects to inspect their branches.'
                  )}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setDemoOpen((v) => !v)}
                aria-expanded={demoOpen}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-[0.9375rem] font-bold cursor-pointer shrink-0 transition-transform active:scale-95"
                style={
                  demoOpen
                    ? { background: 'var(--soft)', border: '1px solid var(--line-strong)' }
                    : { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                }
              >
                {demoOpen ? (
                  <>
                    <X className="w-4 h-4" />
                    <span>{pick('Đóng bản thử', 'Close demo')}</span>
                  </>
                ) : (
                  <>
                    <Orbit className="w-4 h-4" />
                    <span>{pick('Mở bản thử tương tác', 'Launch interactive demo')}</span>
                  </>
                )}
              </button>
            </div>

            {demoOpen && (
              <Suspense
                fallback={
                  <div
                    className="h-[360px] rounded-[24px] border flex items-center justify-center text-[0.9375rem] font-medium"
                    style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                  >
                    {pick('Đang tải Vũ trụ Dự án 3D...', 'Loading 3D Project Orbit...')}
                  </div>
                }
              >
                <LazyLandingSolarDemo motionEnabled={motionActive} onOpenWorkspace={onOpenApp} />
              </Suspense>
            )}
          </div>
        </RevealSection>

        {/* =================================================================
            SECTION 4: DATA, OFFLINE SCOPE & PRIVACY (Honest & Verifiable)
            ================================================================= */}
        <RevealSection id="privacy" ariaLabelledBy="privacy-heading" motionEnabled={motionActive} className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h2 id="privacy-heading" className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight">
              {pick('Dữ liệu và quyền riêng tư minh bạch', 'Clear data ownership & privacy')}
            </h2>
            <p className="text-[1rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Không ép đăng nhập, không quảng cáo và luôn cho phép bạn tự xuất bản sao toàn bộ dữ liệu.',
                'No forced signup, no ads, and full control to back up or export your records anytime.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <article className="rounded-[24px] p-5 glass-panel-strong space-y-2.5">
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center"
                style={{ background: 'var(--soft)', border: '1px solid var(--line)' }}
              >
                <HardDrive className="w-5 h-5 text-teal-600 dark:text-teal-300" />
              </div>
              <h3 className="font-title font-bold text-[1.0625rem]">
                {pick('Lưu trên thiết bị theo mặc định, có thể bật đồng bộ', 'Stored on your device by default, sync when you want')}
              </h3>
              <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Công việc, ghi chú, dự án và tài chính lưu trực tiếp trong IndexedDB của trình duyệt. Khi bạn chủ động đăng nhập Google, dữ liệu Kế hoạch có thể đồng bộ riêng theo tài khoản có bảo vệ RLS.',
                  'Tasks, notes, projects, and finance records stay in browser IndexedDB by default. When you optionally sign in with Google, Planner syncs under your isolated account with Row Level Security.'
                )}
              </p>
            </article>

            <article className="rounded-[24px] p-5 glass-panel-strong space-y-2.5">
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center"
                style={{ background: 'var(--soft)', border: '1px solid var(--line)' }}
              >
                <WifiOff className="w-5 h-5 text-sky-600 dark:text-sky-300" />
              </div>
              <h3 className="font-title font-bold text-[1.0625rem]">
                {pick('Phạm vi dùng ngoại tuyến rõ ràng', 'Clear offline boundaries')}
              </h3>
              <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Sau khi đã tải ứng dụng, bạn vẫn tạo và chỉnh sửa Kế hoạch, Ghi chú, Dự án, Tài chính và mở nền biển ngoại tuyến. Đồng bộ đám mây và phát nhạc Spotify cần kết nối mạng.',
                  'After the app loads and caches, Planner, Quick Note, Projects, Finance, and the ocean view work offline. Cloud sync and Spotify playback require an internet connection.'
                )}
              </p>
            </article>

            <article className="rounded-[24px] p-5 glass-panel-strong space-y-2.5">
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center"
                style={{ background: 'var(--soft)', border: '1px solid var(--line)' }}
              >
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-300" />
              </div>
              <h3 className="font-title font-bold text-[1.0625rem]">
                {pick('An toàn khi xóa & sao lưu chủ động', 'Safe deletion & portable backups')}
              </h3>
              <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Mọi thao tác xóa đều có Hoàn tác 8 giây và lưu trong Thùng rác. Bạn có thể tải bản sao JSON hoặc xuất CSV bất kỳ lúc nào trong Cài đặt.',
                  'Deletions include an 8-second Undo bar plus Trash retention. Export full JSON backups or CSV spreadsheets anytime from Settings.'
                )}
              </p>
            </article>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[0.9375rem] font-semibold">
            <a href="/privacy" className="tide-line-link">
              {pick('Đọc chi tiết Quyền riêng tư →', 'Read full Privacy Policy →')}
            </a>
            <a href="/help" className="tide-line-link">
              {pick('Xem Hướng dẫn sử dụng →', 'Read Help & Shortcuts →')}
            </a>
          </div>
        </RevealSection>

        {/* =================================================================
            SECTION 5: CONCISE FAQ + CLOSING CTA
            ================================================================= */}
        <RevealSection id="faq" ariaLabelledBy="faq-heading" motionEnabled={motionActive} className="space-y-10">
          <div className="space-y-4">
            <h2 id="faq-heading" className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight">
              {pick('Câu hỏi thường gặp', 'Frequently asked questions')}
            </h2>

            <div className="space-y-2.5">
              {faqs.map((item, idx) => (
                <details
                  key={item.q}
                  open={idx === 0}
                  className="tide-welcome-faq rounded-2xl glass-panel-strong overflow-hidden"
                >
                  <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer font-title font-bold text-[1.03rem] select-none list-none">
                    <span>{item.q}</span>
                    <ChevronDown className="tide-welcome-faq-chevron w-4 h-4 shrink-0 opacity-70" />
                  </summary>
                  <div className="px-5 pb-4 text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {item.a}
                  </div>
                </details>
              ))}
            </div>
          </div>

          {/* Closing CTA Card */}
          <div className="rounded-[28px] p-6 sm:p-10 glass-panel-strong text-center space-y-5">
            <h2 className="font-title font-extrabold text-[1.625rem] sm:text-[2.125rem] tracking-[-0.03em] leading-tight">
              {pick('Bắt đầu làm việc theo nhịp riêng của bạn', 'Start moving at your own rhythm')}
            </h2>
            <p className="max-w-xl mx-auto text-[1rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Mở thẳng không gian làm việc trên trình duyệt, không cần đăng ký trước. Dữ liệu luôn sẵn sàng trên thiết bị của bạn.',
                'Jump straight into the workspace in your browser with no signup wall. Your data stays ready on your device.'
              )}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenApp();
                }}
                className="tide-cta-primary inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full text-[1rem] font-bold shadow-md cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <span>{pick('Mở Tide', 'Open Tide')}</span>
                <ArrowRight className="w-[18px] h-[18px]" />
              </a>
              <a
                href="/help"
                className="inline-flex items-center justify-center px-5 py-3.5 rounded-full text-[0.9375rem] font-semibold border hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
              >
                {pick('Hướng dẫn & Phím tắt', 'Guide & Shortcuts')}
              </a>
            </div>
          </div>
        </RevealSection>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="max-w-[1140px] mx-auto px-4 sm:px-6 pb-10">
        <div
          className="pt-6 border-t flex flex-wrap items-center justify-between gap-4 text-[0.875rem]"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <div className="flex items-center gap-3">
            <TideLogo compact />
            <span>{pick('Tide — Nhẹ nhàng theo nhịp riêng của bạn', 'Tide — Move gently at your own rhythm')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-semibold" style={{ color: 'var(--ink)' }}>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onOpenApp();
              }}
              className="tide-line-link"
            >
              {pick('Mở ứng dụng', 'Open App')}
            </a>
            <a href="/help" className="tide-line-link">
              {pick('Hướng dẫn', 'Help')}
            </a>
            <a href="/privacy" className="tide-line-link">
              {pick('Quyền riêng tư', 'Privacy')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
