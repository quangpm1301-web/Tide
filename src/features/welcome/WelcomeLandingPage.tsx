import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  FolderKanban,
  HardDrive,
  Images,
  Layers,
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
import { LanguageToggle } from '../../components/ui/LanguageToggle';
import { TideLogo } from '../../components/ui/TideLogo';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';

// Strictly on-demand lazy chunk: NEVER fetched until user clicks "Thử Quỹ đạo 3D"
const LazyLandingSolarDemo = lazy(() => import('./LandingSolarDemo'));

interface WelcomeLandingPageProps {
  onOpenApp: () => void;
}

type ModuleId = 'planner' | 'notes' | 'projects' | 'finance' | 'relax';

function readReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function readInitialMotionPaused(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.getAttribute('data-motion') === 'reduced') return true;
  try {
    return window.localStorage.getItem('tide_motion') === 'reduced';
  } catch {
    return false;
  }
}

export default function WelcomeLandingPage({ onOpenApp }: WelcomeLandingPageProps) {
  const { lang, pick } = useI18n();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const oceanNight = theme === 'night';
  const [prefersReduced, setPrefersReduced] = useState<boolean>(readReducedMotion);
  const [oceanPaused, setOceanPaused] = useState<boolean>(readInitialMotionPaused);
  const [tabHidden, setTabHidden] = useState<boolean>(false);

  // Section 1 (Hero): On-demand "Xem thêm ảnh" (Image Scatter + Staggered Grid) with symmetric exit animation
  const [galleryOpen, setGalleryOpen] = useState<boolean>(false);
  const galleryPresence = useAnimatedPresence(galleryOpen, 175);

  // Section 2 (Bento): Only 1 expanded module card at a time + symmetric close animation
  const [expandedModule, setExpandedModule] = useState<ModuleId | null>('planner');
  const [displayModule, setDisplayModule] = useState<ModuleId | null>('planner');
  const detailPresence = useAnimatedPresence(Boolean(expandedModule), 170);
  const [solarDemoOpen, setSolarDemoOpen] = useState<boolean>(false);
  const [bentoHighlight, setBentoHighlight] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    visible: boolean;
  }>({ x: 0, y: 0, w: 0, h: 0, visible: false });

  // Section 3 (Data): On-demand expandable panels with symmetric open/close animations
  const [dataDetailsOpen, setDataDetailsOpen] = useState<boolean>(false);
  const dataDetailsPresence = useAnimatedPresence(dataDetailsOpen, 165);
  const [examplesOpen, setExamplesOpen] = useState<boolean>(false);
  const examplesPresence = useAnimatedPresence(examplesOpen, 165);
  const [activeExampleIdx, setActiveExampleIdx] = useState<number>(0);

  useEffect(() => {
    if (expandedModule) {
      setDisplayModule(expandedModule);
    }
  }, [expandedModule]);

  const headerRef = useRef<HTMLElement>(null);
  const bentoGridRef = useRef<HTMLDivElement>(null);

  const motionActive = !prefersReduced && !oceanPaused && !tabHidden;

  // Sync document lang & title
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? 'Tide — Move gently at your own rhythm'
        : 'Tide — Nhẹ nhàng theo nhịp riêng của bạn';
  }, [lang]);

  // Sync reduced motion preference & tab visibility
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

  useEffect(() => {
    document.documentElement.dataset.motion = motionActive ? 'full' : 'reduced';
  }, [motionActive]);

  // Deterministic hash scrolling (fixes direct open / reload of /welcome#features + Back/Forward!)
  const scrollToHash = useCallback(
    (hash: string, smooth: boolean) => {
      const id = hash.replace(/^#/, '');
      if (!id) {
        window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
        return;
      }
      const target = document.getElementById(id);
      if (!target) return;
      const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 72;
      const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - headerHeight - 20);
      window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    },
    []
  );

  // Scroll to hash right after lazy page mounts (direct load or reload of /welcome#features)
  useEffect(() => {
    if (!window.location.hash) return;
    const hash = window.location.hash;
    const raf1 = window.requestAnimationFrame(() => {
      scrollToHash(hash, false);
    });
    // Re-verify once fonts/layout settle on cold reload so offset stays exact
    const settleTimer = window.setTimeout(() => {
      if (window.location.hash === hash) {
        scrollToHash(hash, false);
      }
    }, 140);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.clearTimeout(settleTimer);
    };
  }, [scrollToHash]);

  // Handle browser Back/Forward & hashchange cleanly
  useEffect(() => {
    const onNav = () => {
      scrollToHash(window.location.hash, motionActive);
    };
    window.addEventListener('hashchange', onNav);
    window.addEventListener('popstate', onNav);
    return () => {
      window.removeEventListener('hashchange', onNav);
      window.removeEventListener('popstate', onNav);
    };
  }, [scrollToHash, motionActive]);

  const handleAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>, hash: string) => {
    e.preventDefault();
    const targetUrl = hash ? `/welcome${hash}` : '/welcome';
    if (`${window.location.pathname}${window.location.hash}` !== targetUrl) {
      window.history.pushState(null, '', targetUrl);
    }
    scrollToHash(hash, motionActive);
  };

  const handleToggleTheme = () => {
    toggleTheme();
  };

  // Highlight Grid helper — tracks hovered/focused CLOSED card without ever overlapping Glow Border Card
  const updateBentoHighlight = (el: HTMLElement | null, isExpanded: boolean) => {
    if (!el || isExpanded || !bentoGridRef.current) {
      setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const gridRect = bentoGridRef.current.getBoundingClientRect();
    const cardRect = el.getBoundingClientRect();
    setBentoHighlight({
      x: cardRect.left - gridRect.left,
      y: cardRect.top - gridRect.top,
      w: cardRect.width,
      h: cardRect.height,
      visible: true,
    });
  };

  const handleToggleModule = (id: ModuleId) => {
    setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    setExpandedModule((curr) => {
      const next = curr === id ? null : id;
      if (next !== 'projects') {
        setSolarDemoOpen(false);
      }
      return next;
    });
  };

  const heroPlannerImg = oceanNight ? '/landing/planner-night.png' : '/landing/planner-day.png';

  // Hero "Xem thêm ảnh" (Image Scatter + Staggered Grid) items
  const extraGallery = [
    {
      id: 'gal-notes',
      title: pick('Ghi chú', 'Notes'),
      caption: pick('Bảng cột theo chủ đề và tìm nhanh.', 'Topic columns with instant search.'),
      image: '/landing/notes-night.png',
      scatterX: '-16px',
      scatterY: '12px',
      scatterRot: '-2deg',
      delay: '0ms',
      staggerClass: '',
    },
    {
      id: 'gal-projects',
      title: pick('Dự án — Quỹ đạo 3D', 'Projects — 3D Orbit'),
      caption: pick('Quan sát dự án và sơ đồ nhánh.', 'Orbit view and branch mind-maps.'),
      image: '/landing/projects-night.png',
      scatterX: '0px',
      scatterY: '16px',
      scatterRot: '1.5deg',
      delay: '45ms',
      staggerClass: 'md:mt-6',
    },
    {
      id: 'gal-finance',
      title: pick('Tài chính VND', 'VND Finance'),
      caption: pick('Đa quỹ, thu chi và biểu đồ theo tháng.', 'Multi-fund ledger and monthly charts.'),
      image: '/landing/finance-night.png',
      scatterX: '16px',
      scatterY: '12px',
      scatterRot: '2deg',
      delay: '90ms',
      staggerClass: '',
    },
    {
      id: 'gal-relax',
      title: pick('Thư giãn biển động', 'Ocean Relax'),
      caption: pick('Sóng biển, mưa êm và Spotify.', 'Calm waves, rain audio, and Spotify.'),
      image: '/landing/relax-night.png',
      scatterX: '-10px',
      scatterY: '14px',
      scatterRot: '-1.5deg',
      delay: '120ms',
      staggerClass: 'md:mt-6',
    },
  ];

  // Exact 5 Module Cards for Section 2 (icon + title + exact 1 sentence; max 2 bullets on expand)
  const modules: {
    id: ModuleId;
    label: string;
    oneLiner: string;
    icon: typeof CalendarDays;
    spanClass: string;
    image: string;
    imageAlt: string;
    details: [string, string];
  }[] = [
    {
      id: 'planner',
      label: pick('Kế hoạch', 'Planner'),
      oneLiner: pick(
        'Sắp xếp công việc, xem lịch và đặt lời nhắc.',
        'Organize tasks, view calendars, and set reminders.'
      ),
      icon: CalendarDays,
      // Agent Bento Grid: Planner takes the larger featured slot on desktop
      spanClass: 'md:col-span-6 lg:col-span-4',
      image: heroPlannerImg,
      imageAlt: pick('Ảnh chụp giao diện Kế hoạch trong Tide', 'Real Tide Planner interface screenshot'),
      details: [
        pick(
          'Phân nhóm theo màu, chuyển nhanh giữa Dòng thời gian và Lịch tháng.',
          'Color-coded task groups with instant Timeline and Month switching.'
        ),
        pick(
          'Hỗ trợ lời nhắc lặp định kỳ và tổng kết Nhìn lại theo kỳ.',
          'Supports recurring reminders and periodic Review summaries.'
        ),
      ],
    },
    {
      id: 'notes',
      label: pick('Ghi chú', 'Notes'),
      oneLiner: pick(
        'Ghi lại ý tưởng và sắp xếp theo cột.',
        'Capture ideas and organize them in columns.'
      ),
      icon: NotebookPen,
      spanClass: 'md:col-span-3 lg:col-span-2',
      image: '/landing/notes-night.png',
      imageAlt: pick('Ảnh chụp giao diện Ghi chú trong Tide', 'Real Tide Notes screenshot'),
      details: [
        pick(
          'Ô ghi chú luôn sẵn trên thanh bên để lưu ý tưởng không ngắt mạch.',
          'Sidebar capture input saves thoughts without leaving your current view.'
        ),
        pick(
          'Đính kèm liên kết, tìm nhanh và chọn nhiều để chuyển cột.',
          'Attach links, search instantly, and move notes in bulk.'
        ),
      ],
    },
    {
      id: 'projects',
      label: pick('Dự án', 'Projects'),
      oneLiner: pick(
        'Biến ý tưởng thành sơ đồ nhánh.',
        'Turn ideas into visual branch mind-maps.'
      ),
      icon: FolderKanban,
      spanClass: 'md:col-span-3 lg:col-span-2',
      image: '/landing/projects-night.png',
      imageAlt: pick('Ảnh chụp giao diện Vũ trụ Dự án trong Tide', 'Real Tide Projects Orbit screenshot'),
      details: [
        pick(
          'Xem tổng quan trên Quỹ đạo 3D rồi mở bảng vẽ sơ đồ nhánh chi tiết.',
          'Survey projects in 3D Orbit, then dive into each branch Mind-Map.'
        ),
        pick(
          'Hỗ trợ nhánh con nhiều cấp, đánh dấu hoàn thành và ghi chú mở rộng.',
          'Multi-level child branches, completion toggles, and expanded notes.'
        ),
      ],
    },
    {
      id: 'finance',
      label: pick('Tài chính', 'Finance'),
      oneLiner: pick(
        'Theo dõi thu chi và số dư từng quỹ.',
        'Track cashflow and balances across funds.'
      ),
      icon: Wallet,
      spanClass: 'md:col-span-3 lg:col-span-2',
      image: '/landing/finance-night.png',
      imageAlt: pick('Ảnh chụp giao diện Tài chính trong Tide', 'Real Tide Finance screenshot'),
      details: [
        pick(
          'Ghi thu nhập, chi tiêu, chuyển quỹ và hoàn tiền chính xác theo VND.',
          'Record income, expenses, transfers, and refunds with integer VND accuracy.'
        ),
        pick(
          'Theo dõi hạn mức tháng cùng 3 dạng biểu đồ dòng tiền, tròn và cột.',
          'Track monthly category limits with cashflow, pie, and 6-month bar charts.'
        ),
      ],
    },
    {
      id: 'relax',
      label: pick('Thư giãn', 'Relax'),
      oneLiner: pick(
        'Nghỉ một nhịp với sóng biển và tiếng mưa.',
        'Take a breather with ocean waves and rain.'
      ),
      icon: Waves,
      spanClass: 'md:col-span-3 lg:col-span-2',
      image: '/landing/relax-night.png',
      imageAlt: pick('Ảnh chụp giao diện Thư giãn trong Tide', 'Real Tide Relax mode screenshot'),
      details: [
        pick(
          'Điều chỉnh 5 mức mưa, gió biển và tạm dừng sóng độc lập với âm thanh.',
          'Adjust 5 rain levels, sea wind, and pause wave motion independently.'
        ),
        pick(
          'Tích hợp trình phát Playlist Spotify kèm đĩa vinyl xoay tương tác.',
          'Includes an optional Spotify Playlist player with an interactive vinyl disc.'
        ),
      ],
    },
  ];

  const activeModuleId = expandedModule ?? displayModule;
  const expandedModuleObj = activeModuleId
    ? modules.find((m) => m.id === activeModuleId) ?? null
    : null;

  // Section 3: Illustrative examples ONLY (explicitly labeled as sample scenarios, never fake reviews)
  const exampleScenarios = [
    {
      id: 'ex-study',
      role: pick('Ví dụ · Lên lịch học', 'Example · Study schedule'),
      title: pick('Ôn thi cuối kỳ gọn trong một tuần', 'Organize finals week in one view'),
      summary: pick(
        'Tạo nhóm màu "Học tập" trong Kế hoạch, đặt lời nhắc lặp mỗi tối và lưu tóm tắt bài đọc vào cột Ghi chú.',
        'Create a "Study" group in Planner, set daily evening reminders, and keep reading summaries in Notes columns.'
      ),
      modulesUsed: pick('Kế hoạch + Ghi chú + Thư giãn', 'Planner + Notes + Relax'),
    },
    {
      id: 'ex-project',
      role: pick('Ví dụ · Dự án cá nhân', 'Example · Personal project'),
      title: pick('Tách ý tưởng lớn thành từng nhánh nhỏ', 'Break a big idea into clear branches'),
      summary: pick(
        'Khởi tạo dự án trong Quỹ đạo 3D, vẽ nhánh con trong Mind-Map và tick tiến độ từng hạng mục trước khi đưa deadline vào Kế hoạch.',
        'Create a project in 3D Orbit, map child branches in Mind-Map, and check off milestones as deadlines move into Planner.'
      ),
      modulesUsed: pick('Dự án + Kế hoạch', 'Projects + Planner'),
    },
    {
      id: 'ex-budget',
      role: pick('Ví dụ · Theo dõi chi tiêu', 'Example · Monthly spending'),
      title: pick('Kiểm soát quỹ tiền mặt & tài khoản cuối tháng', 'Balance cash wallet and bank funds'),
      summary: pick(
        'Tách riêng Ví tiền mặt và Ngân hàng chính trong Tài chính, đặt hạn mức ăn uống theo tháng và kiểm tra tỷ lệ tiết kiệm ròng.',
        'Separate Cash Wallet and Main Bank in Finance, set monthly category caps, and review net savings in one glance.'
      ),
      modulesUsed: pick('Tài chính + Sao lưu CSV', 'Finance + CSV Export'),
    },
  ];

  // Exact 3 concise FAQs for Section 4
  const faqs = [
    {
      q: pick('Tide dùng được khi mất mạng không?', 'Does Tide work offline?'),
      a: pick(
        'Các tính năng cục bộ hoạt động ngoại tuyến sau khi ứng dụng đã tải và sẵn sàng. Đồng bộ và Spotify cần mạng.',
        'Local features work offline once the app has loaded and cached. Cloud sync and Spotify require a connection.'
      ),
    },
    {
      q: pick('Lỡ xóa nhầm thì sao?', 'What if I delete something by mistake?'),
      a: pick(
        'Bạn có thể hoàn tác ngay hoặc khôi phục mục còn trong Thùng rác.',
        'Undo immediately or restore any item still kept in Trash.'
      ),
    },
    {
      q: pick('Chuyển dữ liệu sang máy khác thế nào?', 'How do I move data to another device?'),
      a: pick(
        'Xuất bản sao JSON trên máy cũ rồi nhập vào Tide trên máy mới.',
        'Export a JSON backup on your old device and import it into Tide on the new one.'
      ),
    },
  ];

  // Shared renderer for Expanded Module Detail (renders inline on mobile, docked smoothly on desktop)
  const renderModuleDetail = (mod: (typeof modules)[number]) => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] gap-5 items-center">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div
              className="inline-flex items-center gap-2 text-[0.8125rem] font-bold uppercase tracking-[0.08em]"
              style={{ color: 'var(--accent-teal)' }}
            >
              <mod.icon className="w-4 h-4 shrink-0" />
              <span>{mod.label}</span>
            </div>
            <button
              type="button"
              onClick={() => handleToggleModule(mod.id)}
              aria-label={pick(`Thu gọn ${mod.label}`, `Collapse ${mod.label}`)}
              className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[0.9375rem] font-semibold leading-snug">{mod.oneLiner}</p>

          <ul className="space-y-2 text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
            {mod.details.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check className="w-4 h-4 mt-1 shrink-0 text-teal-600 dark:text-teal-300" />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          {/* On-demand 3D Orbit Demo trigger lives ONLY inside Projects card */}
          {mod.id === 'projects' && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setSolarDemoOpen((v) => !v)}
                aria-expanded={solarDemoOpen}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer transition-colors"
                style={
                  solarDemoOpen
                    ? { background: 'var(--soft)', borderColor: 'var(--line-strong)' }
                    : { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                }
              >
                <Orbit className="w-4 h-4 shrink-0" />
                <span>
                  {solarDemoOpen
                    ? pick('Đóng Quỹ đạo 3D', 'Close 3D Orbit')
                    : pick('Thử Quỹ đạo 3D', 'Try 3D Orbit')}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Real screenshot (or on-demand 3D demo for Projects when opened under normal motion) */}
        {mod.id === 'projects' && solarDemoOpen ? (
          !motionActive ? (
            <div className="space-y-2">
              <div className="aspect-[16/10] rounded-[16px] overflow-hidden border" style={{ borderColor: 'var(--line)' }}>
                <img
                  src={mod.image}
                  alt={mod.imageAlt}
                  width={1280}
                  height={800}
                  className="w-full h-full object-cover block"
                />
              </div>
              <p className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Đang hiển thị ảnh tĩnh vì chế độ giảm chuyển động đang bật.',
                  'Showing static preview while reduced motion is active.'
                )}
              </p>
            </div>
          ) : (
            <Suspense
              fallback={
                <div
                  className="h-[360px] rounded-[20px] border flex items-center justify-center text-[0.9375rem] font-medium"
                  style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                >
                  {pick('Đang tải bản thử Quỹ đạo 3D...', 'Loading 3D Orbit preview...')}
                </div>
              }
            >
              <LazyLandingSolarDemo motionEnabled={motionActive} onOpenWorkspace={onOpenApp} />
            </Suspense>
          )
        ) : (
          <div className="aspect-[16/10] rounded-[16px] overflow-hidden border shadow-sm" style={{ borderColor: 'var(--line)' }}>
            <img
              src={mod.image}
              alt={mod.imageAlt}
              width={1280}
              height={800}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover block"
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative min-h-dvh overflow-x-clip tide-page-fade">
      {/* Skip Link (WCAG 2.4.1) */}
      <a
        href="#welcome-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[80] focus:px-4 focus:py-2.5 focus:rounded-full focus:font-bold focus:shadow-lg"
        style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
      >
        {pick('Bỏ qua đến nội dung chính', 'Skip to main content')}
      </a>

      {/* Living Ocean Background (explicit pause + reduced motion + tab visibility) */}
      <div className="fixed inset-0 -z-20 pointer-events-none" aria-hidden="true">
        <OceanCanvas night={oceanNight} motionEnabled={motionActive} dprCap={1.5} variant="background" />
        <div
          className="absolute inset-0 transition-colors duration-300"
          style={{
            background: oceanNight
              ? 'linear-gradient(180deg, rgb(7 18 30 / 0.56) 0%, rgb(7 18 30 / 0.72) 55%, rgb(7 18 30 / 0.86) 100%)'
              : 'linear-gradient(180deg, rgb(214 230 238 / 0.22) 0%, rgb(206 225 235 / 0.36) 55%, rgb(198 220 232 / 0.48) 100%)',
          }}
        />
      </div>

      {/* Minimal Sticky Top Navigation (1 clean row on 1280x800 & 390x844) */}
      <header ref={headerRef} className="sticky top-0 z-40 px-3 sm:px-6 pt-3">
        <div className="max-w-[1120px] mx-auto rounded-full glass-navbar px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2">
          <a
            href="/welcome"
            onClick={(e) => handleAnchorClick(e, '')}
            className="inline-flex items-center shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <TideLogo />
          </a>

          <nav
            aria-label={pick('Điều hướng trang giới thiệu', 'Landing page navigation')}
            className="hidden md:flex items-center gap-6 text-[0.9375rem] font-semibold"
          >
            <a href="/welcome#features" onClick={(e) => handleAnchorClick(e, '#features')} className="tide-line-link">
              {pick('Khám phá', 'Explore')}
            </a>
            <a href="/welcome#data" onClick={(e) => handleAnchorClick(e, '#data')} className="tide-line-link">
              {pick('Dữ liệu', 'Data')}
            </a>
            <a href="/welcome#faq" onClick={(e) => handleAnchorClick(e, '#faq')} className="tide-line-link">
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
                  ? pick('Chuyển sang Biển Sáng', 'Switch to Ocean Day')
                  : pick('Chuyển sang Biển Đêm', 'Switch to Ocean Night')
              }
              title={oceanNight ? pick('Biển Sáng', 'Ocean Day') : pick('Biển Đêm', 'Ocean Night')}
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

      {/* Exactly 4 Focused Sections — immediately legible on load (no scroll-hide trapping) */}
      <main
        id="welcome-main"
        tabIndex={-1}
        className="max-w-[1120px] mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-16 sm:space-y-20"
      >
        {/* =================================================================
            SECTION 1: HERO (+ On-Demand Image Scatter / Staggered Grid Gallery)
            ================================================================= */}
        <section aria-labelledby="welcome-hero-title" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-7 lg:gap-10 items-center">
            <div className="space-y-5">
              <h1
                id="welcome-hero-title"
                className="font-title font-extrabold text-[2rem] sm:text-[2.625rem] lg:text-[2.875rem] leading-[1.12] tracking-[-0.03em]"
              >
                {pick('Nhẹ nhàng theo nhịp riêng của bạn', 'Move gently at your own rhythm')}
              </h1>

              <p
                className="text-[1.0625rem] sm:text-[1.15rem] leading-relaxed font-medium"
                style={{ color: 'var(--muted)' }}
              >
                {pick(
                  'Lên kế hoạch, ghi chú, phát triển ý tưởng và theo dõi chi tiêu trong một không gian làm việc chủ đề biển.',
                  'Plan tasks, take notes, grow ideas, and track spending in one calm ocean workspace.'
                )}
              </p>

              {/* Primary & Secondary CTAs */}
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
                  href="/welcome#features"
                  onClick={(e) => handleAnchorClick(e, '#features')}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full text-[0.9375rem] font-semibold border backdrop-blur-md hover:bg-black/6 dark:hover:bg-white/10 active:scale-[0.985] transition-all"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                >
                  <span>{pick('Xem tính năng', 'See features')}</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.875rem]" style={{ color: 'var(--muted)' }}>
                <span>{pick('Miễn phí, dùng ngay không cần tài khoản.', 'Free to use right away, no account needed.')}</span>
                {!prefersReduced && (
                  <button
                    type="button"
                    onClick={() =>
                      setOceanPaused((p) => {
                        const next = !p;
                        try {
                          window.localStorage.setItem('tide_motion', next ? 'reduced' : 'full');
                        } catch {
                          // ignore storage errors
                        }
                        return next;
                      })
                    }
                    aria-label={
                      oceanPaused
                        ? pick('Chạy nền biển', 'Resume ocean waves')
                        : pick('Dừng nền biển', 'Pause ocean waves')
                    }
                    className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold underline underline-offset-4 cursor-pointer opacity-85 hover:opacity-100"
                  >
                    {oceanPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    <span>{oceanPaused ? pick('Chạy sóng', 'Play waves') : pick('Dừng sóng', 'Pause waves')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Real Tide Planner Screenshot (fixed 16:10 box prevents CLS for accurate #hash scroll!) */}
            <div className="space-y-2.5">
              <div
                className="rounded-[24px] p-2 sm:p-2.5 glass-panel-strong shadow-xl overflow-hidden"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <div className="aspect-[16/10] rounded-[16px] overflow-hidden border" style={{ borderColor: 'var(--line)' }}>
                  <img
                    src={heroPlannerImg}
                    alt={pick(
                      'Giao diện Kế hoạch thật của Tide hiển thị nhóm màu công việc và dòng thời gian',
                      'Real Tide Planner workspace showing color-coded task groups and timeline'
                    )}
                    width={1280}
                    height={800}
                    fetchPriority="high"
                    decoding="async"
                    className="w-full h-full object-cover block"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-[0.8125rem] font-medium" style={{ color: 'var(--muted)' }}>
                  {pick('Ảnh giao diện thật của Kế hoạch trong Tide', 'Real Tide Planner interface')}
                </span>
                <button
                  type="button"
                  onClick={() => setGalleryOpen((v) => !v)}
                  aria-expanded={galleryOpen}
                  aria-controls="hero-more-screenshots"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                >
                  <Images className="w-3.5 h-3.5" />
                  <span>
                    {galleryOpen
                      ? pick('Thu gọn ảnh', 'Hide screenshots')
                      : pick('Xem thêm ảnh', 'More screenshots')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* On-Demand Extra Screenshots Gallery: Image Scatter entrance + symmetric scatter exit */}
          {galleryPresence.mounted && (
            <div
              id="hero-more-screenshots"
              aria-label={pick('Bộ ảnh giao diện thực tế khác của Tide', 'Additional real Tide screenshots')}
              data-closing={galleryPresence.closing ? 'true' : undefined}
              className="rounded-[24px] p-4 sm:p-5 glass-panel-strong tide-scatter-panel space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.875rem] font-bold">
                  {pick('Ảnh chụp thật 4 không gian khác trong Tide', 'Real screenshots of Tide’s other spaces')}
                </span>
                <button
                  type="button"
                  onClick={() => setGalleryOpen(false)}
                  aria-label={pick('Đóng bộ ảnh bổ sung', 'Close additional screenshots')}
                  className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Staggered Grid (2x2 staggered on desktop, single readable column on mobile 390x844) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {extraGallery.map((shot) => (
                  <figure
                    key={shot.id}
                    className={`tide-scatter-item m-0 rounded-2xl p-2.5 border space-y-2 ${shot.staggerClass}`}
                    style={
                      {
                        borderColor: 'var(--line)',
                        background: 'var(--soft)',
                        '--scatter-x': shot.scatterX,
                        '--scatter-y': shot.scatterY,
                        '--scatter-rot': shot.scatterRot,
                        '--scatter-delay': shot.delay,
                      } as CSSProperties
                    }
                  >
                    <div className="aspect-[16/10] rounded-xl overflow-hidden border" style={{ borderColor: 'var(--line)' }}>
                      <img
                        src={shot.image}
                        alt={shot.title}
                        width={1280}
                        height={800}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover block"
                      />
                    </div>
                    <figcaption className="px-1">
                      <div className="text-[0.875rem] font-bold">{shot.title}</div>
                      <div className="text-[0.8125rem]" style={{ color: 'var(--muted)' }}>
                        {shot.caption}
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* =================================================================
            SECTION 2: KHÁM PHÁ TIDE — id="features"
            (Agent Bento Grid + Expandable Bento Grid + Highlight Grid + Glow Border Card)
            ================================================================= */}
        <section id="features" aria-labelledby="features-heading" className="scroll-mt-[92px] space-y-5">
          <div className="max-w-2xl space-y-1.5">
            <h2
              id="features-heading"
              className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight"
            >
              {pick('Khám phá Tide', 'Explore Tide')}
            </h2>
            <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Chọn từng thẻ để xem ảnh giao diện thật. Chỉ một thẻ mở tại một thời điểm.',
                'Select any card to preview the real interface. One card opens at a time.'
              )}
            </p>
          </div>

          {/* Agent Bento Grid + Highlight Grid gliding backdrop + Glow Border Card on active */}
          <div
            ref={bentoGridRef}
            onMouseLeave={() => setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev))}
            className="relative grid grid-cols-1 md:grid-cols-6 gap-3.5 items-start md:items-stretch"
          >
            {/* Highlight Grid single subtle backdrop (only tracks hovered/focused CLOSED cards on md+) */}
            <div
              aria-hidden="true"
              className="hidden md:block pointer-events-none absolute top-0 left-0 z-0 rounded-[22px] tide-bento-highlight bg-black/[0.045] dark:bg-white/[0.07]"
              style={{
                transform: `translate3d(${bentoHighlight.x}px, ${bentoHighlight.y}px, 0)`,
                width: `${bentoHighlight.w}px`,
                height: `${bentoHighlight.h}px`,
                opacity: bentoHighlight.visible ? 1 : 0,
              }}
            />

            {modules.map((mod) => {
              const Icon = mod.icon;
              const isExpanded = expandedModule === mod.id;

              return (
                <div
                  key={mod.id}
                  className={`relative z-10 ${mod.spanClass} flex flex-col gap-3`}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`bento-detail-${mod.id}`}
                    onMouseEnter={(e) => updateBentoHighlight(e.currentTarget, isExpanded)}
                    onFocus={(e) => updateBentoHighlight(e.currentTarget, isExpanded)}
                    onBlur={() => setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev))}
                    onClick={() => handleToggleModule(mod.id)}
                    className={`w-full md:h-full text-left rounded-[22px] p-4 sm:p-5 border cursor-pointer transition-[border-color,box-shadow,background-color] duration-150 ${
                      isExpanded ? 'glass-panel-strong tide-glow-card' : 'glass-panel hover:bg-white/30 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border"
                          style={
                            isExpanded
                              ? {
                                  background: 'var(--active-pill-bg)',
                                  color: 'var(--active-pill-ink)',
                                  borderColor: 'transparent',
                                }
                              : {
                                  background: 'var(--soft)',
                                  borderColor: 'var(--line)',
                                }
                          }
                        >
                          <Icon className="w-[19px] h-[19px]" />
                        </span>
                        <div className="min-w-0 space-y-1">
                          <div className="font-title font-bold text-[1.0625rem] leading-snug break-words">
                            {mod.label}
                          </div>
                          <p className="text-[0.875rem] leading-snug" style={{ color: 'var(--muted)' }}>
                            {mod.oneLiner}
                          </p>
                        </div>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 mt-1 opacity-65 transition-transform duration-150 ${
                          isExpanded ? 'rotate-180 opacity-100' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {/* Mobile inline detail (< md): wrapped so .md:hidden never clashes with .tide-collapse-grid display:grid */}
                  <div className="md:hidden">
                    <div
                      id={`bento-detail-${mod.id}`}
                      className="tide-collapse-grid"
                      data-open={isExpanded ? 'true' : 'false'}
                      aria-hidden={!isExpanded}
                    >
                      <div className="tide-collapse-inner">
                        {(isExpanded || (detailPresence.mounted && displayModule === mod.id)) && (
                          <div className="rounded-[22px] p-4 glass-panel-strong tide-glow-card">
                            {renderModuleDetail(mod)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop predictable detail panel (>= md): symmetric open & close animation */}
          {detailPresence.mounted && expandedModuleObj && (
            <div
              key={expandedModuleObj.id}
              id={`bento-detail-desktop-${expandedModuleObj.id}`}
              data-closing={detailPresence.closing ? 'true' : undefined}
              className="hidden md:block rounded-[24px] p-5 sm:p-6 glass-panel-strong tide-glow-card tide-expand-panel"
            >
              {renderModuleDetail(expandedModuleObj)}
            </div>
          )}
        </section>

        {/* =================================================================
            SECTION 3: DỮ LIỆU CỦA BẠN — id="data"
            (Why Us Bento Grid + Pricing Section/Tiers + Developer Service Bento + Team Reveal & Example Cards)
            ================================================================= */}
        <section id="data" aria-labelledby="data-heading" className="scroll-mt-[92px] space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="max-w-2xl space-y-2">
              <h2
                id="data-heading"
                className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight"
              >
                {pick('Lưu trên thiết bị. Đồng bộ khi cần.', 'Saved on your device. Sync when needed.')}
              </h2>
              <p className="text-[0.9375rem] sm:text-[1rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Tide lưu dữ liệu trên trình duyệt theo mặc định. Bạn có thể đăng nhập Google để đồng bộ Kế hoạch hoặc xuất bản sao JSON/CSV trong Cài đặt.',
                  'Tide stores data in your browser by default. Sign in with Google to sync Planner or export JSON/CSV backups in Settings.'
                )}
              </p>
            </div>
            <a href="/privacy" className="tide-line-link text-[0.9375rem] font-semibold shrink-0">
              {pick('Quyền riêng tư →', 'Privacy →')}
            </a>
          </div>

          {/* Why Us Bento Grid: 3 concise benefits strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                icon: Play,
                title: pick('Dùng ngay', 'Start right away'),
                desc: pick('Mở trình duyệt là dùng, không cần đăng ký trước.', 'Open in browser and begin — no signup wall.'),
              },
              {
                icon: HardDrive,
                title: pick('Lưu cục bộ', 'Saved locally'),
                desc: pick('Dữ liệu nằm trên máy bạn trong IndexedDB.', 'Records live on your device in IndexedDB.'),
              },
              {
                icon: Download,
                title: pick('Sao lưu được', 'Easy backups'),
                desc: pick('Xuất và nhập bản sao JSON hoặc bảng tính CSV.', 'Export and import JSON backups or CSV tables.'),
              },
            ].map((b) => (
              <div
                key={b.title}
                className="rounded-2xl px-4 py-3.5 glass-panel flex items-start gap-3"
              >
                <span
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border"
                  style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
                >
                  <b.icon className="w-4 h-4 text-teal-600 dark:text-teal-300" />
                </span>
                <div className="min-w-0">
                  <div className="font-title font-bold text-[0.9375rem]">{b.title}</div>
                  <div className="text-[0.8125rem] mt-0.5 leading-snug" style={{ color: 'var(--muted)' }}>
                    {b.desc}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pricing Section + Pricing Tiers layout — explicitly presented as 2 free usage modes */}
          <div className="rounded-[26px] p-4 sm:p-5 glass-panel space-y-4">
            <div className="text-[0.8125rem] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--muted)' }}>
              {pick('Hai cách sử dụng Tide (đều miễn phí)', 'Two free ways to use Tide')}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Usage Mode 1 */}
              <article className="rounded-[20px] p-5 glass-panel-strong flex flex-col justify-between gap-4 border">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[0.75rem] font-bold uppercase tracking-[0.06em] px-2.5 py-1 rounded-full border"
                      style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
                    >
                      {pick('Mặc định', 'Default')}
                    </span>
                    <HardDrive className="w-4 h-4 opacity-70" />
                  </div>
                  <h3 className="font-title font-bold text-[1.125rem]">
                    {pick('Dùng ngay trên thiết bị', 'Use directly on your device')}
                  </h3>
                  <ul className="space-y-1.5 text-[0.875rem]" style={{ color: 'var(--muted)' }}>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-teal-600 dark:text-teal-300" />
                      <span>{pick('Không cần tài khoản, dùng đủ cả 5 không gian.', 'No account needed — full access to all 5 spaces.')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-teal-600 dark:text-teal-300" />
                      <span>{pick('Hoạt động ngoại tuyến sau khi đã tải ứng dụng.', 'Works offline once the app has loaded.')}</span>
                    </li>
                  </ul>
                </div>
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenApp();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full text-[0.875rem] font-bold border hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                >
                  <span>{pick('Mở ngay', 'Open now')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>

              {/* Usage Mode 2 */}
              <article
                className="rounded-[20px] p-5 glass-panel-strong flex flex-col justify-between gap-4 border"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[0.75rem] font-bold uppercase tracking-[0.06em] px-2.5 py-1 rounded-full"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      {pick('Tùy chọn', 'Optional')}
                    </span>
                    <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-300" />
                  </div>
                  <h3 className="font-title font-bold text-[1.125rem]">
                    {pick('Đăng nhập để đồng bộ Kế hoạch', 'Sign in to sync Planner')}
                  </h3>
                  <ul className="space-y-1.5 text-[0.875rem]" style={{ color: 'var(--muted)' }}>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-sky-600 dark:text-sky-300" />
                      <span>{pick('Đăng nhập Google để đồng bộ Kế hoạch giữa các máy.', 'Google sign-in keeps Planner synced across devices.')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 mt-0.5 shrink-0 text-sky-600 dark:text-sky-300" />
                      <span>{pick('Tách biệt kho khách và tài khoản, bảo vệ bởi RLS.', 'Isolated from guest data and protected with RLS.')}</span>
                    </li>
                  </ul>
                </div>
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenApp();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full text-[0.875rem] font-bold transition-colors"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  <span>{pick('Vào Tide để bật đồng bộ', 'Open Tide to enable sync')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>
            </div>
          </div>

          {/* On-Demand Expandable Triggers: "Chi tiết dữ liệu & đồng bộ" + "Ví dụ dùng Tide" */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDataDetailsOpen((v) => !v)}
              aria-expanded={dataDetailsOpen}
              aria-controls="panel-data-details"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[0.875rem] font-semibold glass-panel-strong border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              style={{ borderColor: dataDetailsOpen ? 'var(--accent-teal)' : 'var(--line-strong)' }}
            >
              <Layers className="w-4 h-4 text-teal-600 dark:text-teal-300" />
              <span>{pick('Chi tiết dữ liệu & đồng bộ', 'Data & sync details')}</span>
              <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${dataDetailsOpen ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setExamplesOpen((v) => !v)}
              aria-expanded={examplesOpen}
              aria-controls="panel-tide-examples"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[0.875rem] font-semibold glass-panel-strong border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              style={{ borderColor: examplesOpen ? 'var(--accent-teal)' : 'var(--line-strong)' }}
            >
              <BookOpen className="w-4 h-4 text-sky-600 dark:text-sky-300" />
              <span>{pick('Ví dụ dùng Tide', 'Example workflows')}</span>
              <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${examplesOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* On-Demand Panel A: Developer Service Bento ("Chi tiết dữ liệu & đồng bộ") */}
          {dataDetailsPresence.mounted && (
            <div
              id="panel-data-details"
              data-closing={dataDetailsPresence.closing ? 'true' : undefined}
              className="rounded-[24px] p-4 sm:p-5 glass-panel-strong tide-expand-panel grid grid-cols-1 md:grid-cols-12 gap-3.5"
            >
              <div className="md:col-span-4 rounded-2xl p-4 border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
                  <WifiOff className="w-4 h-4 text-teal-600 dark:text-teal-300" />
                  <span>{pick('Hoạt động ngoại tuyến', 'Offline capability')}</span>
                </div>
                <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Kế hoạch, Ghi chú, Dự án, Tài chính và nền biển dùng được ngoại tuyến sau khi ứng dụng đã tải xong. Đồng bộ đám mây và Spotify cần mạng.',
                    'Planner, Notes, Projects, Finance, and the ocean view work offline after initial load. Cloud sync and Spotify require internet.'
                  )}
                </p>
              </div>

              <div className="md:col-span-4 rounded-2xl p-4 border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
                  <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-300" />
                  <span>{pick('Đồng bộ Cloud Sync', 'Cloud Sync')}</span>
                </div>
                <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Tùy chọn đăng nhập Google (OAuth PKCE) để đồng bộ Kế hoạch vào bảng riêng bảo vệ bằng Row Level Security, kèm phát hiện xung đột rõ ràng.',
                    'Optional Google OAuth PKCE syncs Planner into user-scoped tables protected by Row Level Security with clear conflict handling.'
                  )}
                </p>
              </div>

              <div className="md:col-span-4 rounded-2xl p-4 border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
                <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
                  <span>{pick('Sao lưu JSON & CSV', 'JSON & CSV backup')}</span>
                </div>
                <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Tải bản sao JSON toàn bộ dữ liệu hoặc xuất CSV cho bảng tính. Khi nhập lại JSON, Tide cho xem trước số bản ghi trước khi Gộp hoặc Thay thế.',
                    'Download full JSON backups or export CSV spreadsheets. JSON import previews record counts before you Merge or Replace.'
                  )}
                </p>
              </div>
            </div>
          )}

          {/* On-Demand Panel B: Team Reveal Grid + Testimonials Card ("Ví dụ dùng Tide" — explicitly illustrative) */}
          {examplesPresence.mounted && (
            <div
              id="panel-tide-examples"
              data-closing={examplesPresence.closing ? 'true' : undefined}
              className="rounded-[24px] p-4 sm:p-5 glass-panel-strong tide-expand-panel space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[0.8125rem] font-semibold" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Các tình huống minh họa cách kết hợp công cụ trong Tide (không phải đánh giá người dùng thật).',
                    'Illustrative examples showing how Tide’s spaces work together (not real user testimonials).'
                  )}
                </span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveExampleIdx((i) => (i - 1 + exampleScenarios.length) % exampleScenarios.length)
                    }
                    aria-label={pick('Ví dụ trước', 'Previous example')}
                    className="p-1.5 rounded-full border hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveExampleIdx((i) => (i + 1) % exampleScenarios.length)}
                    aria-label={pick('Ví dụ tiếp theo', 'Next example')}
                    className="p-1.5 rounded-full border hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 items-stretch">
                {/* Team Reveal Grid pattern: clickable/keyboard scenario switcher */}
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2">
                  {exampleScenarios.map((ex, idx) => {
                    const active = idx === activeExampleIdx;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setActiveExampleIdx(idx)}
                        className="text-left rounded-2xl px-4 py-3 border cursor-pointer transition-colors duration-150"
                        style={
                          active
                            ? {
                                background: 'var(--active-pill-bg)',
                                color: 'var(--active-pill-ink)',
                                borderColor: 'transparent',
                              }
                            : {
                                background: 'var(--soft)',
                                borderColor: 'var(--line)',
                              }
                        }
                      >
                        <div className="text-[0.75rem] font-semibold opacity-80">{ex.role}</div>
                        <div className="font-title font-bold text-[0.9375rem] mt-0.5 leading-snug">{ex.title}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Testimonials Card pattern: active stacked example card */}
                {(() => {
                  const activeEx = exampleScenarios[activeExampleIdx] ?? exampleScenarios[0]!;
                  return (
                    <article
                      key={activeEx.id}
                      className="rounded-2xl p-5 border flex flex-col justify-between gap-4 tide-expand-panel"
                      style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                    >
                      <div className="space-y-2.5">
                        <span
                          className="inline-block text-[0.75rem] font-bold uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-full border"
                          style={{ borderColor: 'var(--line)', color: 'var(--accent-teal)' }}
                        >
                          {activeEx.role}
                        </span>
                        <h3 className="font-title font-bold text-[1.125rem] leading-snug">{activeEx.title}</h3>
                        <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                          {activeEx.summary}
                        </p>
                      </div>
                      <div
                        className="pt-3 border-t text-[0.8125rem] font-semibold flex items-center justify-between gap-2"
                        style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                      >
                        <span>{activeEx.modulesUsed}</span>
                        <span className="tabular-nums">
                          {activeExampleIdx + 1}/{exampleScenarios.length}
                        </span>
                      </div>
                    </article>
                  );
                })()}
              </div>
            </div>
          )}
        </section>

        {/* =================================================================
            SECTION 4: HỎI ĐÁP VÀ VÀO ỨNG DỤNG — id="faq"
            ================================================================= */}
        <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-[92px] space-y-8">
          <div className="space-y-4">
            <h2
              id="faq-heading"
              className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight"
            >
              {pick('Hỏi đáp nhanh', 'Quick FAQ')}
            </h2>

            <div className="space-y-2.5">
              {faqs.map((item, idx) => (
                <details
                  key={item.q}
                  open={idx === 0}
                  className="tide-welcome-faq rounded-2xl glass-panel-strong overflow-hidden"
                >
                  <summary className="px-5 py-4 flex items-center justify-between gap-3 cursor-pointer font-title font-bold text-[1rem] select-none list-none">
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

          {/* Closing CTA */}
          <div className="rounded-[26px] p-6 sm:p-8 glass-panel-strong flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <h3 className="font-title font-extrabold text-[1.375rem] sm:text-[1.625rem] tracking-[-0.025em] leading-tight">
                {pick('Sẵn sàng mở không gian làm việc của bạn?', 'Ready to open your workspace?')}
              </h3>
              <p className="text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
                {pick('Miễn phí, dùng ngay không cần tài khoản.', 'Free to use right away, no account needed.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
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
                href="/help"
                className="inline-flex items-center justify-center px-5 py-3.5 rounded-full text-[0.9375rem] font-semibold border hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
              >
                {pick('Hướng dẫn', 'Help')}
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="max-w-[1120px] mx-auto px-4 sm:px-6 pb-8">
        <div
          className="pt-5 border-t flex flex-wrap items-center justify-between gap-3 text-[0.875rem]"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <div className="flex items-center gap-2.5">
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
              {pick('Mở Tide', 'Open Tide')}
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
