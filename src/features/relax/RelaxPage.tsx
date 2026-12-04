import { useEffect, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  CloudDrizzle,
  CloudRain,
  CloudRainWind,
  Eye,
  EyeOff,
  FolderKanban,
  Menu,
  Moon,
  NotebookPen,
  Pause,
  Play,
  Settings,
  Shuffle,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Wallet,
  Wind,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { sharedOceanAudio } from '../../lib/oceanAudio';
import { useI18n } from '../../lib/i18n';
import { useUiStore, type NavSection } from '../../store/uiStore';
import type { AccountPreferences, DeviceSettings, RainMode } from '../../types/models';
import { OceanCanvas } from '../../components/background/OceanCanvas';
import { LiquidGlassOverlay } from '../../components/background/LiquidGlassOverlay';
import { SpotifyPlayerCard } from './SpotifyPlayerCard';

interface RelaxPageProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
  leaving?: boolean;
  initialOpenSpotifyNowPlaying?: boolean;
}

const RAIN_LEVELS: { id: RainMode; vi: string; en: string; icon: typeof Sun }[] = [
  { id: 'off', vi: 'Tạnh', en: 'Clear', icon: Sun },
  { id: 'drizzle', vi: 'Mưa bụi', en: 'Drizzle', icon: CloudDrizzle },
  { id: 'moderate', vi: 'Mưa vừa', en: 'Rain', icon: CloudRain },
  { id: 'heavy', vi: 'Mưa rào', en: 'Storm', icon: CloudRainWind },
  { id: 'random', vi: 'Ngẫu nhiên', en: 'Auto', icon: Shuffle },
];

export function RelaxPage({
  db,
  preferences,
  deviceSettings,
  leaving = false,
  initialOpenSpotifyNowPlaying = false,
}: RelaxPageProps) {
  const { setActiveSection, openSettings } = useUiStore();
  const { locale, pick } = useI18n();

  const [rainMode, setRainMode] = useState<RainMode>('drizzle');
  const [wind, setWind] = useState(30);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [dockCompact, setDockCompact] = useState(false);
  const [showClock, setShowClock] = useState(true);
  const [spotifyExpanded, setSpotifyExpanded] = useState(initialOpenSpotifyNowPlaying);
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [nowTime, setNowTime] = useState(() => new Date());

  // Live clock tick every 15s (minimal work)
  useEffect(() => {
    const id = window.setInterval(() => setNowTime(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Normalize legacy 0..1 float audioVolume values seamlessly into 0..100 integer percent
  const normalizedVolume =
    deviceSettings.audioVolume > 0 && deviceSettings.audioVolume <= 1
      ? Math.round(deviceSettings.audioVolume * 100)
      : Math.max(0, Math.min(100, Math.round(deviceSettings.audioVolume)));

  // Sync procedural Web Audio independently from motionEnabled!
  useEffect(() => {
    void sharedOceanAudio.sync({
      enabled: deviceSettings.audioEnabled,
      volume: normalizedVolume,
      rainMode,
      wind,
    });
  }, [deviceSettings.audioEnabled, normalizedVolume, rainMode, wind]);

  // Silence audio gracefully when leaving Relax screen
  useEffect(() => {
    return () => {
      void sharedOceanAudio.sync({ enabled: false });
    };
  }, []);

  // Escape closes nav drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && navDrawerOpen) {
        setNavDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navDrawerOpen]);

  const updateDevice = async (patch: Partial<DeviceSettings>) => {
    await db.deviceSettings.put({
      ...deviceSettings,
      ...patch,
    });
  };

  const toggleNight = async () => {
    const meta = await db.accountMeta.get('account');
    if (!meta) return;
    await db.accountMeta.put({
      ...meta,
      preferences: { ...meta.preferences, oceanNight: !meta.preferences.oceanNight },
      localRev: meta.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const quickNavItems: { id: NavSection; label: string; icon: typeof CalendarDays }[] = [
    { id: 'planner', label: pick('Kế hoạch', 'Planner'), icon: CalendarDays },
    { id: 'quick-notes', label: pick('Ghi chú', 'Notes'), icon: NotebookPen },
    { id: 'projects', label: pick('Dự án', 'Projects'), icon: FolderKanban },
    { id: 'finance', label: pick('Tài chính', 'Finance'), icon: Wallet },
    { id: 'trash', label: pick('Thùng rác', 'Trash'), icon: Trash2 },
  ];

  const timeStr = nowTime.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dateStr = nowTime.toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <div
      data-tide-relax-root="true"
      data-leaving={leaving ? 'true' : undefined}
      className="fixed inset-0 z-40 overflow-hidden select-none tide-relax-overlay"
    >
      {/* Full-bleed Ocean Sanctuary Canvas */}
      <OceanCanvas
        night={preferences.oceanNight}
        motionEnabled={deviceSettings.motionEnabled}
        dprCap={deviceSettings.canvasDprCap}
        variant="relax"
        rainMode={rainMode}
        wind={wind}
      />

      {/* Global Liquid Glass WebGL refraction over live Relax rain & waves when enabled */}
      <LiquidGlassOverlay
        enabled={preferences.glassStyle === 'liquid'}
        scope="relax"
        bgMode="ocean"
        gradientId={preferences.gradientId}
        night={preferences.oceanNight}
        glassBlur={preferences.glassBlur}
        glassOpacity={preferences.glassOpacity}
        refractionStrength={preferences.liquidRefraction ?? 68}
        motionEnabled={deviceSettings.motionEnabled}
        zClassName="z-[5]"
      />

      {/* Edge-hover trigger zone on Desktop left edge */}
      <div
        aria-hidden="true"
        onMouseEnter={() => setNavDrawerOpen(true)}
        className="hidden md:block fixed left-0 top-0 bottom-0 w-4 z-40"
      />

      {/* Slide-out Glass Navigation Drawer (Edge-Hover OR Keyboard Button) */}
      {navDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pick('Điều hướng rời chế độ Thư giãn', 'Leave Relax mode navigation')}
          className="fixed inset-0 z-50 flex"
          onClick={() => setNavDrawerOpen(false)}
        >
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-black/35 backdrop-blur-[2px] tide-drawer-backdrop"
          />
          <aside
            onMouseLeave={() => {
              if (typeof window !== 'undefined' && window.innerWidth >= 768) {
                setNavDrawerOpen(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-[264px] max-w-[82vw] h-full glass-popover tide-drawer-panel p-4 flex flex-col gap-2 shadow-2xl"
          >
            <div className="flex items-center justify-between px-1.5 mb-3">
              <span className="font-title font-extrabold text-[1.5rem] tracking-[-0.04em]">Tide</span>
              <button
                type="button"
                autoFocus
                onClick={() => setNavDrawerOpen(false)}
                aria-label={pick('Đóng trình đơn', 'Close menu')}
                className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="space-y-1.5">
              {quickNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setNavDrawerOpen(false);
                      setActiveSection(item.id);
                    }}
                    className="w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-[1.0625rem] font-semibold hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer text-left"
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="mt-auto pt-3 border-t" style={{ borderColor: 'var(--line)' }}>
              <button
                type="button"
                onClick={() => {
                  setNavDrawerOpen(false);
                  openSettings('appearance');
                }}
                className="w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-[1.0625rem] font-semibold hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer text-left"
              >
                <Settings className="w-5 h-5 shrink-0" />
                <span>{pick('Cài đặt', 'Settings')}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Always-reachable Top Bar (glides gently from top) */}
      <div className="fixed top-4 left-3 right-3 sm:left-4 sm:right-4 z-40 flex items-center justify-between gap-1.5 sm:gap-2 pointer-events-none tide-relax-top">
        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setNavDrawerOpen(true)}
            aria-label={pick('Mở menu điều hướng', 'Open navigation menu')}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full text-[12px] sm:text-[13px] font-semibold whitespace-nowrap glass-panel-strong cursor-pointer hover:scale-[1.02] active:scale-[0.97] transition-transform"
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span>{pick('Trình đơn', 'Menu')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('planner')}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full text-[12px] sm:text-[13px] font-semibold whitespace-nowrap glass-panel cursor-pointer hover:scale-[1.02] active:scale-[0.97] transition-transform"
          >
            {pick('Thoát Thư giãn', 'Exit Relax')}
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowClock((v) => !v)}
            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full text-[12px] sm:text-[12.5px] font-semibold whitespace-nowrap glass-panel cursor-pointer active:scale-[0.97] transition-transform"
          >
            {showClock ? pick('Ẩn đồng hồ', 'Hide clock') : pick('Hiện đồng hồ', 'Show clock')}
          </button>

          <button
            type="button"
            onClick={() => setControlsVisible((v) => !v)}
            aria-label={controlsVisible ? pick('Ẩn bảng điều khiển', 'Hide controls') : pick('Hiện bảng điều khiển', 'Show controls')}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full text-[12px] sm:text-[12.5px] font-semibold whitespace-nowrap glass-panel cursor-pointer active:scale-[0.97] transition-transform"
          >
            {controlsVisible ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
            <span className="hidden sm:inline">
              {controlsVisible ? pick('Ẩn điều khiển', 'Hide controls') : pick('Điều khiển', 'Controls')}
            </span>
          </button>
        </div>
      </div>

      {/* Minimal Calm Clock Overlay — smoothly yields space when Spotify card expands (uses inner opacity wrapper so CSS animation fill-mode never overrides mobile hide) */}
      {showClock && (
        <div
          className={`fixed top-[21vh] sm:top-[14vh] z-30 text-center pointer-events-none px-4 tide-relax-clock transition-[left] duration-300 ${
            spotifyExpanded && controlsVisible
              ? 'left-1/2 md:left-[30%] lg:left-[34%] xl:left-1/2'
              : 'left-1/2'
          }`}
        >
          <div
            className={`transition-opacity duration-200 ${
              spotifyExpanded && controlsVisible ? 'opacity-0 md:opacity-100' : 'opacity-100'
            }`}
          >
            <div
              className="font-title font-extrabold text-[58px] sm:text-[76px] leading-none tracking-[-0.04em] tabular-nums drop-shadow-sm"
              style={{ color: preferences.oceanNight ? '#f1f8fc' : '#0f2533' }}
            >
              {timeStr}
            </div>
            <div
              className="text-[14px] sm:text-[15px] font-medium mt-2 capitalize opacity-85"
              style={{ color: preferences.oceanNight ? '#d5e9f7' : '#1b3a4b' }}
            >
              {dateStr}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Tide Spotify Player Card (kept mounted when hiding controls so music never interrupts) */}
      <div
        className={`transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden={!controlsVisible}
      >
        <SpotifyPlayerCard
          leaving={leaving}
          initialOpenNowPlaying={initialOpenSpotifyNowPlaying}
          bottomDockExpanded={controlsVisible && !dockCompact}
          bottomDockExtraTall={controlsVisible && !dockCompact && !deviceSettings.motionEnabled}
          onExpandedChange={setSpotifyExpanded}
        />
      </div>

      {/* Bottom Floating Sanctuary Control Dock (Full OR Collapsible Mini Glass Pill) */}
      {controlsVisible && (
        <div
          className={`fixed bottom-5 left-1/2 z-40 tide-relax-dock ${
            dockCompact ? 'w-auto max-w-[calc(100vw-24px)]' : 'w-[min(740px,calc(100vw-24px))]'
          }`}
        >
          {dockCompact ? (
            <div className="rounded-full px-3.5 py-2 glass-panel-strong flex items-center gap-2.5 shadow-lg tide-view-enter">
              <button
                type="button"
                onClick={() => void updateDevice({ audioEnabled: !deviceSettings.audioEnabled })}
                aria-pressed={deviceSettings.audioEnabled}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-transform active:scale-95"
                style={
                  deviceSettings.audioEnabled
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { background: 'var(--soft)', border: '1px solid var(--line-strong)' }
                }
              >
                {deviceSettings.audioEnabled ? (
                  <>
                    <span className="inline-flex items-end gap-[2px] h-3.5" aria-hidden="true">
                      <span className="w-[2.5px] h-3 rounded-full bg-current tide-eq-bar" style={{ animationDelay: '0ms' }} />
                      <span className="w-[2.5px] h-3.5 rounded-full bg-current tide-eq-bar" style={{ animationDelay: '180ms' }} />
                      <span className="w-[2.5px] h-2.5 rounded-full bg-current tide-eq-bar" style={{ animationDelay: '340ms' }} />
                    </span>
                    <span>{pick('Đang phát', 'Playing')}</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>{pick('Âm thanh', 'Sound')}</span>
                  </>
                )}
              </button>

              {(() => {
                const activeLvl = RAIN_LEVELS.find((l) => l.id === rainMode) ?? RAIN_LEVELS[0]!;
                const ActiveIcon = activeLvl.icon;
                return (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold"
                    style={{ color: 'var(--muted)', background: 'var(--soft)' }}
                  >
                    <ActiveIcon className="w-3.5 h-3.5" />
                    <span>{pick(activeLvl.vi, activeLvl.en)}</span>
                  </span>
                );
              })()}

              <button
                type="button"
                onClick={() => void toggleNight()}
                aria-label={preferences.oceanNight ? pick('Chuyển sang Biển ngày', 'Switch to Ocean Day') : pick('Chuyển sang Biển đêm', 'Switch to Ocean Night')}
                className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
              >
                {preferences.oceanNight ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setDockCompact(false)}
                aria-label={pick('Mở rộng bảng điều khiển', 'Expand relax controls')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[12px] font-semibold hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
              >
                <ChevronUp className="w-4 h-4" />
                <span className="hidden sm:inline">{pick('Mở rộng', 'Expand')}</span>
              </button>
            </div>
          ) : (
          <div className="rounded-3xl p-4 glass-panel-strong space-y-3.5 tide-view-enter">
            {/* Row 1: 5 Rain Levels */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={pick('Mức mưa', 'Rain level')}>
                {RAIN_LEVELS.map((lvl) => {
                  const Icon = lvl.icon;
                  const active = rainMode === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => setRainMode(lvl.id)}
                      aria-pressed={active}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer transition-colors"
                      style={
                        active
                          ? {
                              background: 'var(--active-pill-bg)',
                              color: 'var(--active-pill-ink)',
                              borderColor: 'transparent',
                            }
                          : { borderColor: 'var(--line-strong)', background: 'var(--soft)' }
                      }
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{pick(lvl.vi, lvl.en)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDockCompact(true)}
                  aria-label={pick('Thu gọn thanh điều khiển thành viên thuốc nhỏ', 'Collapse controls into mini pill')}
                  title={pick('Thu gọn', 'Minimize')}
                  className="p-2 rounded-full border cursor-pointer hover:bg-black/6 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleNight()}
                  aria-pressed={preferences.oceanNight}
                  title={
                    preferences.oceanNight
                      ? pick('Đang ở Biển đêm — bấm để chuyển sang Biển ngày', 'Ocean Night active — click to switch to Ocean Day')
                      : pick('Đang ở Biển ngày — bấm để chuyển sang Biển đêm', 'Ocean Day active — click to switch to Ocean Night')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer transition-colors"
                  style={
                    preferences.oceanNight
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                      : { borderColor: 'var(--line-strong)', background: 'var(--soft)' }
                  }
                >
                  {preferences.oceanNight ? (
                    <>
                      <Moon className="w-3.5 h-3.5 text-sky-400" />
                      <span>{pick('Nền: Biển đêm', 'Theme: Night')}</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-500" />
                      <span>{pick('Nền: Biển ngày', 'Theme: Day')}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void updateDevice({ motionEnabled: !deviceSettings.motionEnabled })}
                  aria-pressed={!deviceSettings.motionEnabled}
                  title={
                    deviceSettings.motionEnabled
                      ? pick('Sóng đang chạy — bấm để tạm dừng chuyển động sóng', 'Waves are running — click to pause wave motion')
                      : pick('Sóng đang tạm dừng — bấm để bật lại chuyển động sóng', 'Waves are paused — click to resume wave motion')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer transition-colors"
                  style={
                    !deviceSettings.motionEnabled
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                      : { borderColor: 'var(--line-strong)', background: 'var(--soft)' }
                  }
                >
                  {deviceSettings.motionEnabled ? (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>{pick('Sóng: Đang chạy', 'Waves: On')}</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>{pick('Sóng: Đã dừng', 'Waves: Paused')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Row 2: Wind + Independent Web Audio Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t" style={{ borderColor: 'var(--line)' }}>
              {/* Wind Slider */}
              <div className="flex items-center gap-2.5">
                <Wind className="w-4 h-4 shrink-0 opacity-75" />
                <label htmlFor="relax-wind-slider" className="text-[12.5px] font-medium whitespace-nowrap">
                  {pick('Gió biển', 'Sea Wind')}
                </label>
                <input
                  id="relax-wind-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={wind}
                  onChange={(e) => setWind(Number(e.target.value))}
                  className="flex-1 accent-sky-600 cursor-pointer"
                />
                <span className="text-[12px] font-semibold tabular-nums w-9 text-right">
                  {wind}%
                </span>
              </div>

              {/* Independent Sound Toggle + Volume */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void updateDevice({ audioEnabled: !deviceSettings.audioEnabled })}
                  aria-pressed={deviceSettings.audioEnabled}
                  title={
                    deviceSettings.audioEnabled
                      ? pick('Âm thanh đang bật — bấm để tắt', 'Ambient sound is playing — click to mute')
                      : pick('Âm thanh đang tắt — bấm để phát sóng & mưa', 'Ambient sound is off — click to play')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12.5px] font-semibold cursor-pointer shrink-0"
                  style={
                    deviceSettings.audioEnabled
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                      : { background: 'var(--soft)', border: '1px solid var(--line-strong)' }
                  }
                >
                  {deviceSettings.audioEnabled ? (
                    <>
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{pick('Âm thanh: Bật', 'Sound: On')}</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>{pick('Âm thanh: Tắt', 'Sound: Off')}</span>
                    </>
                  )}
                </button>

                <input
                  aria-label={pick('Âm lượng sóng và mưa', 'Ocean and rain volume')}
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={normalizedVolume}
                  onChange={(e) => void updateDevice({ audioVolume: Number(e.target.value) })}
                  className="flex-1 accent-sky-600 cursor-pointer"
                />
                <span className="text-[12px] font-semibold tabular-nums w-9 text-right">
                  {normalizedVolume}%
                </span>
              </div>
            </div>

            {!deviceSettings.motionEnabled && (
              <div className="text-[11.5px] text-center" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Chuyển động nền đang tạm dừng — âm thanh sóng & mưa vẫn hoạt động độc lập.',
                  'Wave motion is paused — ambient wave & rain audio remains independent.'
                )}
              </div>
            )}
          </div>
          )}
        </div>
      )}
    </div>
  );
}
