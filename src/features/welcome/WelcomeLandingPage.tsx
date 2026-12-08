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
  CalendarDays,
  Check,
  ChevronDown,
  Cloud,
  FolderKanban,
  HardDrive,
  Images,
  Layers,
  Moon,
  NotebookPen,
  Orbit,
  Palette,
  Pause,
  Play,
  ShieldCheck,
  Sun,
  Wallet,
  Waves,
  X,
} from 'lucide-react';
import { OceanCanvas } from '../../components/background/OceanCanvas';
import { LanguageToggle } from '../../components/ui/LanguageToggle';
import { TideLogo } from '../../components/ui/TideLogo';
import { SOCIAL_LINKS, useI18n } from '../../lib/i18n';
import { isCloudConfigured } from '../../lib/supabase';
import { preloadAllTideFonts, TIDE_FONTS, TIDE_PALETTES } from '../../lib/theme';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';
import {
  FinanceFundsPreview,
  NotesKanbanPreview,
  ProjectsMindmapPreview,
  RelaxOceanPreview,
} from './LandingModulePreviews';
import { HeroTodayPreview, PlannerWeekPreview } from './LandingPlannerPreviews';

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

function readInitialExpandedModule(): ModuleId | null {
  if (typeof window === 'undefined') return 'planner';
  // On mobile (< md), start all 5 modules collapsed so visitors see the full workspace scope immediately
  return window.innerWidth < 768 ? null : 'planner';
}

export default function WelcomeLandingPage({ onOpenApp }: WelcomeLandingPageProps) {
  const { lang, pick } = useI18n();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const colorPalette = useUiStore((s) => s.colorPalette);
  const setColorPalette = useUiStore((s) => s.setColorPalette);
  const fontFamily = useUiStore((s) => s.fontFamily);
  const setFontFamily = useUiStore((s) => s.setFontFamily);
  const oceanNight = theme === 'night';
  const authRequired = isCloudConfigured();

  const [styleMenuOpen, setStyleMenuOpen] = useState<boolean>(false);
  const styleMenuPresence = useAnimatedPresence(styleMenuOpen, 150);
  const styleMenuRef = useRef<HTMLDivElement>(null);
  const styleTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!styleMenuOpen) return;
    preloadAllTideFonts();
    const onDown = (e: MouseEvent) => {
      if (styleMenuRef.current && !styleMenuRef.current.contains(e.target as Node)) {
        setStyleMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStyleMenuOpen(false);
        styleTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [styleMenuOpen]);

  const [prefersReduced, setPrefersReduced] = useState<boolean>(readReducedMotion);
  const [oceanPaused, setOceanPaused] = useState<boolean>(readInitialMotionPaused);
  const [tabHidden, setTabHidden] = useState<boolean>(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  // Section 1 (Hero): On-demand full-workspace gallery with symmetric exit animation & focus return
  const [galleryOpen, setGalleryOpen] = useState<boolean>(false);
  const galleryPresence = useAnimatedPresence(galleryOpen, 175);
  const galleryTriggerRef = useRef<HTMLButtonElement>(null);

  // Section 2 (Bento): Unified single Bento grid + single expanded detail style
  const [expandedModule, setExpandedModule] = useState<ModuleId | null>(readInitialExpandedModule);
  const [displayModule, setDisplayModule] = useState<ModuleId | null>(readInitialExpandedModule);
  const detailPresence = useAnimatedPresence(Boolean(expandedModule), 170);
  const [solarDemoOpen, setSolarDemoOpen] = useState<boolean>(false);
  const moduleTriggerRefs = useRef<Partial<Record<ModuleId, HTMLButtonElement | null>>>({});
  const [bentoHighlight, setBentoHighlight] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    visible: boolean;
  }>({ x: 0, y: 0, w: 0, h: 0, visible: false });

  // Section 3 (Data): Single clean expandable technical details disclosure
  const [dataDetailsOpen, setDataDetailsOpen] = useState<boolean>(false);
  const dataDetailsPresence = useAnimatedPresence(dataDetailsOpen, 165);
  const dataDetailsTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (expandedModule) {
      setDisplayModule(expandedModule);
    }
  }, [expandedModule]);

  const headerRef = useRef<HTMLElement>(null);
  const bentoGridRef = useRef<HTMLDivElement>(null);
  const userScrolledRef = useRef<boolean>(false);

  const motionActive = !prefersReduced && !oceanPaused && !tabHidden;

  // Sync document lang & descriptive SEO browser tab title (10-70 chars)
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? 'Personal Planner, Notes & Finance Workspace | Tide'
        : 'Lập kế hoạch, ghi chú và tài chính cá nhân | Tide';
  }, [lang]);

  // Sync reduced motion preference, desktop breakpoint & tab visibility
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => setPrefersReduced(mq.matches);
    mq.addEventListener('change', onMq);

    const desktopMq = window.matchMedia('(min-width: 768px)');
    const onDesktopMq = () => setIsDesktop(desktopMq.matches);
    desktopMq.addEventListener('change', onDesktopMq);

    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);

    return () => {
      mq.removeEventListener('change', onMq);
      desktopMq.removeEventListener('change', onDesktopMq);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.motion = motionActive ? 'full' : 'reduced';
  }, [motionActive]);

  // Deterministic hash scrolling (direct open, reload, anchor click, AND Browser Back to /welcome#features)
  const scrollToHash = useCallback((hash: string, smooth: boolean) => {
    const id = hash.replace(/^#/, '');
    if (!id) {
      window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
      return;
    }
    const target = document.getElementById(id);
    if (!target) return;
    const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 74;
    const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - headerHeight - 20);
    window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Align hash right after lazy page mounts (direct load, F5 reload, or Back from / -> /welcome#features)
  useEffect(() => {
    if (!window.location.hash) return;
    const hash = window.location.hash;
    userScrolledRef.current = false;

    const markUserScrolled = () => {
      userScrolledRef.current = true;
    };
    window.addEventListener('wheel', markUserScrolled, { passive: true, once: true });
    window.addEventListener('touchmove', markUserScrolled, { passive: true, once: true });

    let cancelled = false;
    const alignIfStillTarget = () => {
      if (!cancelled && !userScrolledRef.current && window.location.hash === hash) {
        scrollToHash(hash, false);
      }
    };

    const raf1 = window.requestAnimationFrame(alignIfStillTarget);
    const settleTimer = window.setTimeout(alignIfStillTarget, 180);
    void document.fonts?.ready.then(alignIfStillTarget);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.clearTimeout(settleTimer);
      window.removeEventListener('wheel', markUserScrolled);
      window.removeEventListener('touchmove', markUserScrolled);
    };
  }, [scrollToHash]);

  // Handle browser Back/Forward & hashchange cleanly
  useEffect(() => {
    const onNav = () => {
      if (window.location.hash) {
        window.requestAnimationFrame(() => {
          scrollToHash(window.location.hash, false);
        });
      } else {
        scrollToHash('', motionActive);
      }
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

  // Highlight Grid helper — tracks hovered/focused CLOSED cards without overlapping active Liquid Glass card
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

  const handleToggleModule = (id: ModuleId, restoreFocus = false) => {
    setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    setExpandedModule((curr) => {
      const next = curr === id ? null : id;
      if (next !== 'projects') {
        setSolarDemoOpen(false);
      }
      return next;
    });
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        moduleTriggerRefs.current[id]?.focus();
      });
    }
  };

  const handleCloseGallery = (restoreFocus = false) => {
    setGalleryOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        galleryTriggerRef.current?.focus();
      });
    }
  };

  const handleCloseDataDetails = (restoreFocus = false) => {
    setDataDetailsOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        dataDetailsTriggerRef.current?.focus();
      });
    }
  };

  // Full-workspace screenshots belong inside the on-demand "Xem thêm ảnh" gallery
  const workspaceGallery = [
    {
      id: 'gal-planner-full',
      title: pick('Toàn cảnh Kế hoạch', 'Full Planner workspace'),
      caption: pick(
        'Thanh điều hướng, nhóm màu công việc và dòng thời gian trong cùng màn hình.',
        'Sidebar, color-coded task groups, and timeline side by side.'
      ),
      image: oceanNight ? '/landing/workspace-planner-night.png' : '/landing/workspace-planner-light.png',
      scatterX: '-14px',
      scatterY: '10px',
      scatterRot: '-1.5deg',
      delay: '0ms',
      staggerClass: '',
    },
    {
      id: 'gal-notes-full',
      title: pick('Bảng cột Ghi chú', 'Notes Kanban board'),
      caption: pick(
        'Quản lý nhiều cột chủ đề kèm tìm nhanh và chọn hàng loạt.',
        'Organize multiple topic columns with search and bulk actions.'
      ),
      image: oceanNight ? '/landing/notes-night.png' : '/landing/workspace-notes-light.png',
      scatterX: '10px',
      scatterY: '12px',
      scatterRot: '1.2deg',
      delay: '40ms',
      staggerClass: 'md:mt-5',
    },
    {
      id: 'gal-projects-full',
      title: pick('Không gian Dự án', 'Projects workspace'),
      caption: pick(
        'Vẽ sơ đồ nhánh chi tiết và quan sát tổng thể trên Quỹ đạo 3D.',
        'Map detailed branches and survey progress across 3D Orbit.'
      ),
      image: oceanNight ? '/landing/projects-night.png' : '/landing/workspace-projects-light.png',
      scatterX: '-10px',
      scatterY: '12px',
      scatterRot: '-1.2deg',
      delay: '80ms',
      staggerClass: '',
    },
    {
      id: 'gal-finance-full',
      title: pick('Quỹ & Tài chính VND', 'Funds & VND Finance'),
      caption: pick(
        'Số dư từng quỹ, sổ giao dịch và biểu đồ thu chi theo tháng.',
        'Per-fund balances, transaction ledger, and monthly cashflow charts.'
      ),
      image: oceanNight ? '/landing/finance-night.png' : '/landing/workspace-finance-light.png',
      scatterX: '12px',
      scatterY: '10px',
      scatterRot: '1.4deg',
      delay: '115ms',
      staggerClass: 'md:mt-5',
    },
  ];

  // Exact 5 Module Cards — each pairs a short explanation with its own interactive HTML/CSS/SVG preview
  const modules: {
    id: ModuleId;
    label: string;
    oneLiner: string;
    icon: typeof CalendarDays;
    spanClass: string;
    previewCaption: string;
    details: [string, string];
  }[] = [
    {
      id: 'planner',
      label: pick('Kế hoạch', 'Planner'),
      oneLiner: pick(
        'Xem nhanh việc theo ngày, lịch tháng và lời nhắc lặp.',
        'Switch between daily timeline, month view, and recurring reminders.'
      ),
      icon: CalendarDays,
      spanClass: 'md:col-span-6 lg:col-span-4',
      previewCaption: pick(
        'Chọn ngày để xem công việc phân màu theo từng nhóm.',
        'Select a day to inspect color-coded tasks by group.'
      ),
      details: [
        pick(
          'Chuyển mượt giữa Dòng thời gian và Lịch tháng để nhìn cả tuần lẫn cả tháng.',
          'Move between Timeline and Month view to plan both today and the month ahead.'
        ),
        pick(
          'Hỗ trợ lời nhắc lặp định kỳ, báo trước hạn và tổng kết Nhìn lại.',
          'Supports recurring reminders, advance alerts, and periodic Review summaries.'
        ),
      ],
    },
    {
      id: 'notes',
      label: pick('Ghi chú', 'Notes'),
      oneLiner: pick(
        'Ghi nhanh ý tưởng và gom gọn theo từng cột chủ đề.',
        'Capture ideas fast and sort them across topic columns.'
      ),
      icon: NotebookPen,
      spanClass: 'md:col-span-3 lg:col-span-2',
      previewCaption: pick(
        'Bấm nút trên thẻ để thử chuyển ghi chú mẫu giữa hai cột.',
        'Use the button on the card to move the sample note between columns.'
      ),
      details: [
        pick(
          'Ô ghi nhanh trên thanh bên lưu thẳng vào cột Ý tưởng mà không rời màn hình đang làm.',
          'The sidebar quick-capture box saves straight to Ideas without breaking focus.'
        ),
        pick(
          'Đính kèm liên kết, tìm nhanh và chọn nhiều ghi chú để chuyển cột cùng lúc.',
          'Attach links, search instantly, and move multiple notes across columns.'
        ),
      ],
    },
    {
      id: 'projects',
      label: pick('Dự án', 'Projects'),
      oneLiner: pick(
        'Tách kế hoạch lớn thành sơ đồ nhánh dễ theo dõi.',
        'Break big plans into visual branch mind-maps.'
      ),
      icon: FolderKanban,
      spanClass: 'md:col-span-3 lg:col-span-2',
      previewCaption: pick(
        'Chọn từng nhánh để xem nhanh mô tả và việc mẫu bên trong.',
        'Select any branch to preview its summary and sample steps.'
      ),
      details: [
        pick(
          'Tạo nhánh con nhiều cấp, đánh dấu hoàn thành trực tiếp và mở rộng ghi chú chi tiết.',
          'Add nested branches, check items off directly, and expand rich notes.'
        ),
        pick(
          'Quan sát tổng thể nhiều dự án trên Quỹ đạo 3D khi cần nhìn toàn cảnh.',
          'Switch to 3D Orbit whenever you want a bird’s-eye view across projects.'
        ),
      ],
    },
    {
      id: 'finance',
      label: pick('Tài chính', 'Finance'),
      oneLiner: pick(
        'Theo dõi số dư từng quỹ và thu chi hằng tháng.',
        'Track balances per fund alongside monthly cashflow.'
      ),
      icon: Wallet,
      spanClass: 'md:col-span-3 lg:col-span-2',
      previewCaption: pick(
        'Chọn từng quỹ để xem nhanh các giao dịch mẫu tương ứng.',
        'Select either fund to inspect its matching sample transactions.'
      ),
      details: [
        pick(
          'Tách rõ Ví tiền mặt, Ngân hàng chính và ghi thu, chi, chuyển quỹ, hoàn tiền theo VND.',
          'Separate cash and bank funds with integer VND income, expense, transfer, and refund entries.'
        ),
        pick(
          'Đặt hạn mức tháng và theo dõi biến động qua biểu đồ dòng tiền, tròn và cột.',
          'Set monthly category caps and follow trends with cashflow, pie, and bar charts.'
        ),
      ],
    },
    {
      id: 'relax',
      label: pick('Thư giãn', 'Relax'),
      oneLiner: pick(
        'Nghỉ ngắn cùng sóng biển, mưa dịu và nhạc nền.',
        'Unwind with gentle ocean waves, rain, and music.'
      ),
      icon: Waves,
      spanClass: 'md:col-span-3 lg:col-span-2',
      previewCaption: pick(
        'Đổi giữa Tạnh và Mưa nhẹ để thử không khí góc biển của Tide.',
        'Switch between Clear and Light rain to preview Tide’s ocean corner.'
      ),
      details: [
        pick(
          'Tùy chỉnh 5 mức mưa, gió biển, âm lượng sóng mưa và kéo thả vị trí bảng điều khiển.',
          'Tune 5 rain levels, sea wind, ambient volume, and drag floating panels freely.'
        ),
        pick(
          'Phát playlist Spotify yêu thích ngay trong không gian yên tĩnh khi cần tập trung.',
          'Play your favorite Spotify playlists inside the calm sanctuary whenever you focus.'
        ),
      ],
    },
  ];

  const activeModuleId = expandedModule ?? displayModule;
  const expandedModuleObj = activeModuleId
    ? modules.find((m) => m.id === activeModuleId) ?? null
    : null;

  // Honest microcopy matching actual running auth behavior
  const accessNote = authRequired
    ? pick(
        'Miễn phí. Đăng nhập Google hoặc tài khoản Tide để lưu trên máy và đồng bộ Kế hoạch.',
        'Free to use. Sign in with Google or a Tide account to save locally and sync Planner.'
      )
    : pick(
        'Miễn phí, lưu trực tiếp trên thiết bị của bạn.',
        'Free to use, stored directly on your device.'
      );

  // Exact 3 concise FAQs for Section 4
  const faqs = [
    {
      q: pick('Tide dùng được khi mất mạng không?', 'Does Tide work offline?'),
      a: pick(
        'Sau khi đã đăng nhập và tải ứng dụng, các thao tác cục bộ trên Kế hoạch, Ghi chú, Dự án, Tài chính và nền biển hoạt động ngoại tuyến. Đồng bộ đám mây và Spotify cần mạng.',
        'Once signed in and loaded, local work across Planner, Notes, Projects, Finance, and the ocean view works offline. Cloud sync and Spotify require an internet connection.'
      ),
    },
    {
      q: pick('Lỡ xóa nhầm thì sao?', 'What if I delete something by mistake?'),
      a: pick(
        'Bạn có thể bấm Hoàn tác ngay trong vài giây hoặc khôi phục các mục còn lưu trong Thùng rác.',
        'Use instant Undo right away, or restore items kept in Trash.'
      ),
    },
    {
      q: pick('Chuyển dữ liệu sang máy khác thế nào?', 'How do I move data to another device?'),
      a: pick(
        'Phần Kế hoạch tự đồng bộ qua tài khoản Google hoặc Tide của bạn. Để chuyển toàn bộ Ghi chú, Dự án và Tài chính, hãy xuất bản sao JSON rồi nhập vào Tide trên máy mới.',
        'Planner syncs automatically through your Google or Tide account. To move Notes, Projects, and Finance too, export a JSON backup and import it on your new device.'
      ),
    },
  ];

  // Shared single-style expanded detail renderer (used both inline on mobile and docked on desktop)
  const renderModuleDetail = (mod: (typeof modules)[number]) => (
    <div
      className="space-y-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          handleToggleModule(mod.id, true);
        }
      }}
    >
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
              onClick={() => handleToggleModule(mod.id, true)}
              aria-label={pick(`Thu gọn ${mod.label}`, `Collapse ${mod.label}`)}
              className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[0.9375rem] font-semibold leading-snug">{mod.oneLiner}</p>

          <ul className="space-y-2 text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
            {mod.details.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check className="w-4 h-4 mt-1 shrink-0 text-teal-700 dark:text-teal-300" />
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
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer transition-all active:scale-[0.98]"
                style={
                  solarDemoOpen
                    ? { background: 'var(--soft)', borderColor: 'var(--line-strong)' }
                    : { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                }
              >
                <Orbit className="w-4 h-4 shrink-0" />
                <span>
                  {solarDemoOpen
                    ? pick('Quay lại sơ đồ nhánh', 'Back to mind-map')
                    : pick('Thử Quỹ đạo 3D', 'Try 3D Orbit')}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Interactive HTML/CSS/SVG preview tailored to each of the 5 Tide spaces (plus on-demand lazy 3D Orbit) */}
        {mod.id === 'projects' && solarDemoOpen ? (
          !motionActive ? (
            <figure className="m-0 space-y-2 w-full">
              <ProjectsMindmapPreview oceanNight={oceanNight} />
              <figcaption className="text-[0.8125rem] font-medium px-0.5" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Đang hiển thị sơ đồ tĩnh vì chế độ giảm chuyển động đang bật.',
                  'Showing static mind-map while reduced motion is active.'
                )}
              </figcaption>
            </figure>
          ) : (
            <Suspense
              fallback={
                <div
                  className="h-[340px] rounded-[20px] border flex items-center justify-center text-[0.9375rem] font-medium"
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
          <figure className="m-0 space-y-2 w-full">
            {mod.id === 'planner' && <PlannerWeekPreview oceanNight={oceanNight} />}
            {mod.id === 'notes' && <NotesKanbanPreview oceanNight={oceanNight} />}
            {mod.id === 'projects' && <ProjectsMindmapPreview oceanNight={oceanNight} />}
            {mod.id === 'finance' && <FinanceFundsPreview oceanNight={oceanNight} />}
            {mod.id === 'relax' && (
              <RelaxOceanPreview oceanNight={oceanNight} motionActive={motionActive} />
            )}
            <figcaption className="text-[0.8125rem] font-medium px-0.5" style={{ color: 'var(--muted)' }}>
              {mod.previewCaption}
            </figcaption>
          </figure>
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

      {/* Layer 1: Living Ocean Background (palette-adaptive coastal veil so every theme stays crisp) */}
      <div className="fixed inset-0 -z-20 pointer-events-none" aria-hidden="true">
        <OceanCanvas night={oceanNight} motionEnabled={motionActive} dprCap={1.5} variant="background" />
        <div
          className="absolute inset-0 transition-colors duration-300"
          style={{ background: 'var(--welcome-veil)' }}
        />
      </div>

      {/* Pronounced Liquid Glass Floating Navbar */}
      <header ref={headerRef} className="sticky top-0 z-40 px-3 sm:px-6 pt-3">
        <div className="relative max-w-[1120px] mx-auto rounded-full glass-navbar px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2">
          <a
            href="/welcome"
            onClick={(e) => handleAnchorClick(e, '')}
            className="inline-flex items-center shrink-0 rounded-full"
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

            {/* Compact Palette & Typography Quick Switcher (anchored to navbar right edge so mobile 390px never clips) */}
            <div ref={styleMenuRef}>
              <button
                ref={styleTriggerRef}
                type="button"
                onClick={() => setStyleMenuOpen((v) => !v)}
                aria-expanded={styleMenuOpen}
                aria-haspopup="dialog"
                aria-label={pick('Đổi bảng màu và phông chữ', 'Customize color palette and font')}
                title={pick('Màu & Phông chữ', 'Colors & Fonts')}
                className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer hover:bg-black/6 dark:hover:bg-white/10 active:scale-95 transition-all"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <Palette className="w-4 h-4" aria-hidden="true" />
              </button>

              {styleMenuPresence.mounted && (
                <div
                  role="dialog"
                  aria-label={pick('Tùy chỉnh màu giao diện và phông chữ', 'Customize UI colors and typography')}
                  data-closing={styleMenuPresence.closing ? 'true' : undefined}
                  className="absolute right-0 top-full mt-2.5 w-[min(352px,calc(100vw-24px))] rounded-2xl glass-popover p-3.5 space-y-3.5 shadow-xl z-50 tide-pop-in"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-[0.09em] opacity-70 mb-2">
                      {pick('Bảng màu giao diện', 'Color Palette')}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {TIDE_PALETTES.map((pal) => {
                        const active = colorPalette === pal.id;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setColorPalette(pal.id)}
                            className="px-2.5 py-1.5 rounded-xl border text-left text-[12px] font-semibold cursor-pointer flex items-center justify-between gap-1.5"
                            style={{
                              backgroundColor: active ? 'var(--active-pill-bg)' : 'var(--soft)',
                              color: active ? 'var(--active-pill-ink)' : 'var(--ink)',
                              borderColor: active ? 'transparent' : 'var(--line)',
                            }}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                aria-hidden="true"
                                className="w-3 h-3 rounded-full shrink-0 border border-white/50"
                                style={{ backgroundColor: pal.swatch, forcedColorAdjust: 'none' }}
                              />
                              <span className="truncate">{pick(pal.labelVi, pal.labelEn)}</span>
                            </span>
                            {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
                    <div className="text-[11px] font-bold uppercase tracking-[0.09em] opacity-70 mb-2">
                      {pick('Phông chữ toàn trang', 'Typography')}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {TIDE_FONTS.map((font) => {
                        const active = fontFamily === font.id;
                        return (
                          <button
                            key={font.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setFontFamily(font.id)}
                            className="px-2.5 py-1.5 rounded-xl border text-left text-[12px] font-semibold cursor-pointer flex items-center justify-between gap-1.5"
                            style={{
                              backgroundColor: active ? 'var(--active-pill-bg)' : 'var(--soft)',
                              color: active ? 'var(--active-pill-ink)' : 'var(--ink)',
                              borderColor: active ? 'transparent' : 'var(--line)',
                              fontFamily: font.cssStack,
                            }}
                          >
                            <span className="truncate">Aa {pick(font.labelVi, font.labelEn)}</span>
                            {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => toggleTheme()}
              aria-label={
                oceanNight
                  ? pick('Chuyển sang Biển Sáng', 'Switch to Ocean Day')
                  : pick('Chuyển sang Biển Đêm', 'Switch to Ocean Night')
              }
              title={oceanNight ? pick('Biển Sáng', 'Ocean Day') : pick('Biển Đêm', 'Ocean Night')}
              className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer hover:bg-black/6 dark:hover:bg-white/10 active:scale-95 transition-all"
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

      {/* Strictly 4 Focused Sections: Hero -> Khám phá Tide -> Dữ liệu -> Hỏi đáp & Mở Tide */}
      <main
        id="welcome-main"
        tabIndex={-1}
        className="max-w-[1120px] mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 space-y-16 sm:space-y-20"
      >
        {/* =================================================================
            SECTION 1: HERO
            ================================================================= */}
        <section aria-labelledby="welcome-hero-title" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] gap-8 lg:gap-10 items-center">
            <div className="space-y-4 sm:space-y-5">
              <p
                className="text-[0.875rem] font-bold tracking-[0.01em]"
                style={{ color: 'var(--accent-teal)' }}
              >
                {pick('Nhẹ nhàng theo nhịp riêng của bạn', 'Move gently at your own rhythm')}
              </p>

              <h1
                id="welcome-hero-title"
                className="font-title font-extrabold text-[1.95rem] sm:text-[2.45rem] lg:text-[2.65rem] leading-[1.12] tracking-[-0.03em] text-balance"
              >
                {pick(
                  'Việc cần làm, lịch và ghi chú trong cùng một chỗ',
                  'Tasks, calendar, and notes in one calm space'
                )}
              </h1>

              <p
                className="text-[1rem] sm:text-[1.09375rem] leading-relaxed font-medium"
                style={{ color: 'var(--muted)' }}
              >
                {pick(
                  'Thêm sơ đồ dự án, sổ thu chi cá nhân và góc biển thư giãn khi bạn cần — tất cả gọn trong một không gian nhẹ mắt.',
                  'With branch mind-maps, personal cashflow tracking, and a quiet ocean corner whenever you need a breather.'
                )}
              </p>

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
                <span>{accessNote}</span>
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

            {/* Focused Hero Visual: crisp live HTML/CSS "Hôm nay" card sharing Tide's tokens */}
            <div className="space-y-2.5">
              <HeroTodayPreview oceanNight={oceanNight} />

              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-[0.8125rem] font-medium" style={{ color: 'var(--muted)' }}>
                  {pick('Việc hôm nay trong Dòng thời gian', 'Today’s tasks in Timeline')}
                </span>
                <button
                  ref={galleryTriggerRef}
                  type="button"
                  onClick={() => setGalleryOpen((v) => !v)}
                  aria-expanded={galleryOpen}
                  aria-controls="hero-more-screenshots"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold border cursor-pointer hover:bg-black/6 dark:hover:bg-white/10 active:scale-[0.98] transition-all"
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

          {/* On-Demand Full-Workspace Gallery: Image Scatter entrance + symmetric exit + Escape focus return */}
          {galleryPresence.mounted && (
            <div
              id="hero-more-screenshots"
              aria-label={pick('Ảnh toàn cảnh các không gian trong Tide', 'Full workspace views in Tide')}
              data-closing={galleryPresence.closing ? 'true' : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  handleCloseGallery(true);
                }
              }}
              className="rounded-[24px] p-4 sm:p-5 glass-liquid-focus tide-scatter-panel space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.9375rem] font-bold">
                  {pick('Toàn cảnh không gian làm việc trong Tide', 'Full Tide workspace views')}
                </span>
                <button
                  type="button"
                  onClick={() => handleCloseGallery(true)}
                  aria-label={pick('Đóng bộ ảnh toàn cảnh', 'Close workspace gallery')}
                  className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {workspaceGallery.map((shot) => (
                  <figure
                    key={shot.id}
                    className={`tide-scatter-item m-0 rounded-2xl p-2.5 border space-y-2 ${shot.staggerClass}`}
                    style={
                      {
                        borderColor: 'var(--line)',
                        background: 'var(--glass-reading)',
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
                        width={1024}
                        height={640}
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
            (Single unified Bento Grid + single Liquid Glass detail expansion)
            ================================================================= */}
        <section id="features" aria-labelledby="features-heading" className="scroll-mt-[96px] space-y-5">
          <div className="max-w-2xl space-y-1.5">
            <h2
              id="features-heading"
              className="font-title font-extrabold text-[1.625rem] sm:text-[2rem] tracking-[-0.025em] leading-tight"
            >
              {pick('Khám phá Tide', 'Explore Tide')}
            </h2>
            <p className="text-[0.9375rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Chọn từng không gian để xem thao tác thực tế bên trong.',
                'Select any space to preview how it works.'
              )}
            </p>
          </div>

          <div
            ref={bentoGridRef}
            onMouseLeave={() => setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev))}
            className="relative grid grid-cols-1 md:grid-cols-6 gap-3.5 items-start md:items-stretch"
          >
            {/* Subtle Highlight Grid glide behind hovered/focused closed cards on Desktop */}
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
                    ref={(node) => {
                      moduleTriggerRefs.current[mod.id] = node;
                    }}
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`bento-detail-${mod.id}`}
                    onMouseEnter={(e) => updateBentoHighlight(e.currentTarget, isExpanded)}
                    onFocus={(e) => updateBentoHighlight(e.currentTarget, isExpanded)}
                    onBlur={() => setBentoHighlight((prev) => (prev.visible ? { ...prev, visible: false } : prev))}
                    onClick={() => handleToggleModule(mod.id)}
                    className={`w-full md:h-full text-left rounded-[22px] p-4 sm:p-5 cursor-pointer transition-[border-color,box-shadow,background-color] duration-150 ${
                      isExpanded ? 'glass-liquid-focus' : 'glass-calm-card'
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

                  {/* Mobile inline detail (< md): mount ONLY on mobile so live Canvas/3D previews never double-mount */}
                  {!isDesktop && (
                    <div>
                      <div
                        id={`bento-detail-${mod.id}`}
                        className="tide-collapse-grid"
                        data-open={isExpanded ? 'true' : 'false'}
                        aria-hidden={!isExpanded}
                      >
                        <div className="tide-collapse-inner">
                          {(isExpanded || (detailPresence.mounted && displayModule === mod.id)) && (
                            <div className="rounded-[22px] p-4 glass-liquid-focus">
                              {renderModuleDetail(mod)}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop expanded detail (>= md): mount ONLY on desktop with matching aria-controls id */}
          {isDesktop && detailPresence.mounted && expandedModuleObj && (
            <div
              key={expandedModuleObj.id}
              id={`bento-detail-${expandedModuleObj.id}`}
              data-closing={detailPresence.closing ? 'true' : undefined}
              className="rounded-[24px] p-5 sm:p-6 glass-liquid-focus tide-expand-panel"
            >
              {renderModuleDetail(expandedModuleObj)}
            </div>
          )}
        </section>

        {/* =================================================================
            SECTION 3: DỮ LIỆU — id="data"
            (Concise, honest, zero template repetition; technical details in disclosure)
            ================================================================= */}
        <section id="data" aria-labelledby="data-heading" className="scroll-mt-[96px] space-y-4">
          <div className="rounded-[26px] p-5 sm:p-7 glass-reading-surface space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <h2
                  id="data-heading"
                  className="font-title font-extrabold text-[1.5rem] sm:text-[1.875rem] tracking-[-0.025em] leading-tight"
                >
                  {pick('Lưu trên thiết bị. Đồng bộ khi cần.', 'Saved on your device. Sync when needed.')}
                </h2>
                <p className="text-[0.9375rem] sm:text-[1rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Dữ liệu công việc, ghi chú, dự án và tài chính được lưu trực tiếp trong trình duyệt để mở nhanh và dùng ngoại tuyến. Đăng nhập Google hoặc tài khoản Tide giúp đồng bộ phần Kế hoạch giữa các máy, kèm xuất bản sao JSON/CSV bất kỳ lúc nào.',
                    'Your tasks, notes, projects, and finances stay right in your browser for fast offline use. Signing in with Google or a Tide account syncs Planner across devices, and you can export JSON/CSV backups anytime.'
                  )}
                </p>
              </div>

              <a
                href="/privacy"
                className="tide-line-link text-[0.9375rem] font-semibold shrink-0 self-start sm:self-end"
              >
                {pick('Quyền riêng tư →', 'Privacy →')}
              </a>
            </div>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                ref={dataDetailsTriggerRef}
                type="button"
                onClick={() => setDataDetailsOpen((v) => !v)}
                aria-expanded={dataDetailsOpen}
                aria-controls="panel-data-details"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.98] transition-all"
                style={{
                  borderColor: dataDetailsOpen ? 'var(--accent-teal)' : 'var(--line-strong)',
                  background: 'var(--soft)',
                }}
              >
                <Layers className="w-4 h-4 text-teal-700 dark:text-teal-300" />
                <span>{pick('Chi tiết lưu trữ & đồng bộ', 'Storage & sync details')}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-150 ${dataDetailsOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
          </div>

          {/* On-demand technical disclosure (IndexedDB, Planner RLS sync, JSON/CSV backups) */}
          {dataDetailsPresence.mounted && (
            <div
              id="panel-data-details"
              data-closing={dataDetailsPresence.closing ? 'true' : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  handleCloseDataDetails(true);
                }
              }}
              className="rounded-[24px] p-4 sm:p-5 glass-liquid-focus tide-expand-panel space-y-3"
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[0.8125rem] font-bold uppercase tracking-[0.07em]" style={{ color: 'var(--accent-teal)' }}>
                  {pick('Cơ chế lưu trữ & bảo vệ dữ liệu', 'Storage & protection architecture')}
                </span>
                <button
                  type="button"
                  onClick={() => handleCloseDataDetails(true)}
                  aria-label={pick('Đóng chi tiết lưu trữ', 'Close storage details')}
                  className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div
                  className="rounded-2xl p-4 border space-y-1.5"
                  style={{ borderColor: 'var(--line)', background: 'var(--glass-reading)' }}
                >
                  <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
                    <HardDrive className="w-4 h-4 text-teal-700 dark:text-teal-300" />
                    <span>{pick('IndexedDB & Ngoại tuyến', 'IndexedDB & Offline')}</span>
                  </div>
                  <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {pick(
                      'Toàn bộ dữ liệu được lưu cục bộ trong IndexedDB cô lập theo từng tài khoản. Sau khi tải xong, các không gian chính vẫn hoạt động khi mất mạng.',
                      'All records live locally in per-account IndexedDB storage. Once loaded, core spaces continue working offline.'
                    )}
                  </p>
                </div>

                <div
                  className="rounded-2xl p-4 border space-y-1.5"
                  style={{ borderColor: 'var(--line)', background: 'var(--glass-reading)' }}
                >
                  <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
                    <Cloud className="w-4 h-4 text-sky-700 dark:text-sky-300" />
                    <span>{pick('Đồng bộ Kế hoạch & RLS', 'Planner Sync & RLS')}</span>
                  </div>
                  <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {pick(
                      'Nhóm việc, công việc, lời nhắc và ngoại lệ lặp của Kế hoạch đồng bộ qua Supabase, bảo vệ theo từng tài khoản bằng Row Level Security (RLS).',
                      'Planner task groups, tasks, reminders, and recurrence exceptions sync via Supabase under per-user Row Level Security (RLS).'
                    )}
                  </p>
                </div>

                <div
                  className="rounded-2xl p-4 border space-y-1.5"
                  style={{ borderColor: 'var(--line)', background: 'var(--glass-reading)' }}
                >
                  <div className="inline-flex items-center gap-2 font-title font-bold text-[0.9375rem]">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                    <span>{pick('Sao lưu JSON & CSV', 'JSON & CSV Backups')}</span>
                  </div>
                  <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {pick(
                      'Xuất bản sao JSON toàn bộ dữ liệu hoặc CSV bất kỳ lúc nào trong Cài đặt. Khi nhập lại JSON, Tide cho xem trước số mục trước khi Gộp hoặc Thay thế.',
                      'Export full JSON backups or CSV tables anytime in Settings. JSON import previews counts before you Merge or Replace.'
                    )}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* =================================================================
            SECTION 4: HỎI ĐÁP VÀ MỞ TIDE — id="faq"
            ================================================================= */}
        <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-[96px] space-y-8">
          <div className="space-y-4">
            <h2
              id="faq-heading"
              className="font-title font-extrabold text-[1.5rem] sm:text-[1.875rem] tracking-[-0.025em] leading-tight"
            >
              {pick('Hỏi đáp nhanh', 'Quick FAQ')}
            </h2>

            <div className="space-y-2.5">
              {faqs.map((item, idx) => (
                <details
                  key={item.q}
                  open={idx === 0}
                  className="tide-welcome-faq rounded-2xl glass-calm-card overflow-hidden"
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
          <div className="rounded-[26px] p-6 sm:p-8 glass-liquid-focus flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <h3 className="font-title font-extrabold text-[1.375rem] sm:text-[1.625rem] tracking-[-0.025em] leading-tight">
                {pick('Sẵn sàng mở không gian làm việc của bạn?', 'Ready to open your workspace?')}
              </h3>
              <p className="text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
                {authRequired
                  ? pick(
                      'Miễn phí. Đăng nhập Google hoặc tài khoản Tide để bắt đầu.',
                      'Free to use. Sign in with Google or a Tide account to get started.'
                    )
                  : pick('Miễn phí, mở trình duyệt là dùng ngay.', 'Free to use right in your browser.')}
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
                className="inline-flex items-center justify-center px-5 py-3.5 rounded-full text-[0.9375rem] font-semibold border hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
              >
                {pick('Hướng dẫn', 'Help')}
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimal Footer with Contact & Legal Links */}
      <footer role="contentinfo" className="max-w-[1120px] mx-auto px-4 sm:px-6 pb-8">
        <div
          className="pt-5 border-t flex flex-wrap items-center justify-between gap-3 text-[0.875rem]"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <div className="flex items-center gap-2.5">
            <TideLogo compact />
            <span>{pick('Tide — Nhẹ nhàng theo nhịp riêng của bạn', 'Tide — Move gently at your own rhythm')}</span>
          </div>
          <nav
            aria-label={pick('Liên kết hỗ trợ, liên hệ và pháp lý', 'Support, contact and legal links')}
            className="flex flex-wrap items-center gap-x-5 gap-y-2 font-semibold"
            style={{ color: 'var(--ink)' }}
          >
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
            <a href="/help#contact" className="tide-line-link">
              {pick('Liên hệ', 'Contact')}
            </a>
            <a
              href={SOCIAL_LINKS.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="tide-line-link"
            >
              Facebook
            </a>
            <a
              href={SOCIAL_LINKS.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="tide-line-link"
            >
              Instagram
            </a>
            <a href="/terms" className="tide-line-link">
              {pick('Điều khoản sử dụng', 'Terms of Use')}
            </a>
            <a href="/privacy" className="tide-line-link">
              {pick('Quyền riêng tư', 'Privacy')}
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
