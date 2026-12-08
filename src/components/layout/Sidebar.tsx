import { useEffect, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Compass,
  FolderKanban,
  Heart,
  NotebookPen,
  Send,
  Settings,
  Trash2,
  Wallet,
  Waves,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createQuickNote } from '../../domain/notes';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore, type NavSection } from '../../store/uiStore';
import type { DeviceSettings } from '../../types/models';
import { TideLogo } from '../ui/TideLogo';

export { TideLogo };

interface SidebarProps {
  db: TideDatabase;
  deviceSettings: DeviceSettings;
  trashCount: number;
  hiddenForRelax?: boolean;
  onOpenWelcome?: () => void;
}

export function Sidebar({
  db,
  deviceSettings,
  trashCount,
  hiddenForRelax = false,
  onOpenWelcome,
}: SidebarProps) {
  const {
    activeSection,
    setActiveSection,
    openSettings,
    openSupport,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    showNotice,
  } = useUiStore();
  const { pick } = useI18n();
  const [quickCapture, setQuickCapture] = useState('');
  const [mainGlide, setMainGlide] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 0,
    visible: false,
  });
  const [utilGlide, setUtilGlide] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 0,
    visible: false,
  });

  const updateGlide = (
    setter: typeof setMainGlide,
    el: HTMLElement | null
  ) => {
    if (!el) return;
    setter({ top: el.offsetTop, height: el.offsetHeight, visible: true });
  };

  const collapsed = deviceSettings.sidebarCollapsed;
  const mobileDrawer = useAnimatedPresence(mobileDrawerOpen, 175);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileDrawerOpen, setMobileDrawerOpen]);

  const toggleCollapse = async () => {
    await db.deviceSettings.put({
      ...deviceSettings,
      sidebarCollapsed: !collapsed,
    });
  };

  const handleSidebarCapture = async () => {
    const trimmed = quickCapture.trim();
    if (!trimmed) return;
    try {
      await createQuickNote(db, trimmed);
      setQuickCapture('');
      showNotice('success', pick('Đã lưu vào Ghi chú (cột Ý tưởng).', 'Saved to Notes (Ideas column).'));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể lưu ghi chú.', 'Could not save note.'));
    }
  };

  const mainNav: { id: NavSection; label: string; icon: typeof CalendarDays }[] = [
    { id: 'planner', label: pick('Kế hoạch', 'Planner'), icon: CalendarDays },
    { id: 'quick-notes', label: pick('Ghi chú', 'Notes'), icon: NotebookPen },
    { id: 'projects', label: pick('Dự án', 'Projects'), icon: FolderKanban },
    { id: 'finance', label: pick('Tài chính', 'Finance'), icon: Wallet },
    { id: 'relax', label: pick('Thư giãn', 'Relax'), icon: Waves },
  ];

  const renderContent = (isMobile: boolean) => {
    const isCompact = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full px-4 py-4 overflow-y-auto">
        <div className="flex items-center justify-between px-1.5 mb-5">
          <a
            href="/welcome"
            onClick={(e) => {
              if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                setMobileDrawerOpen(false);
                onOpenWelcome();
              }
            }}
            aria-label={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
            title={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
            className="rounded-xl hover:opacity-85 transition-opacity"
          >
            <TideLogo compact={isCompact} />
          </a>
          {isMobile && (
            <button
              type="button"
              autoFocus
              onClick={() => setMobileDrawerOpen(false)}
              aria-label={pick('Đóng menu', 'Close menu')}
              className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {!isCompact && (
          <div
            className="px-3 mb-2.5 text-[0.75rem] font-semibold tracking-[0.12em] uppercase"
            style={{ color: 'var(--muted)' }}
          >
            {pick('Không gian', 'Workspace')}
          </div>
        )}

        <nav
          aria-label={pick('Chính', 'Primary')}
          onMouseLeave={() => setMainGlide((g) => ({ ...g, visible: false }))}
          className="relative space-y-1.5"
        >
          {!isMobile && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 rounded-2xl tide-glide-bg bg-black/[0.055] dark:bg-white/[0.08]"
              style={{
                transform: `translateY(${mainGlide.top}px)`,
                height: `${mainGlide.height}px`,
                opacity: mainGlide.visible ? 1 : 0,
              }}
            />
          )}
          {mainNav.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={(e) => {
                  if (!isMobile && !active) updateGlide(setMainGlide, e.currentTarget);
                  else if (active) setMainGlide((g) => ({ ...g, visible: false }));
                }}
                onClick={() => setActiveSection(item.id)}
                title={isCompact ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`relative z-10 w-full flex items-center ${
                  isCompact ? 'justify-center px-2' : 'gap-4 px-3.5'
                } py-3 rounded-2xl text-[1.125rem] leading-snug transition-colors cursor-pointer active:scale-[0.985] ${
                  active ? 'shadow-sm font-[650]' : 'font-semibold opacity-90 hover:opacity-100'
                }`}
                style={
                  active
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : undefined
                }
              >
                <Icon className="w-[21px] h-[21px] shrink-0" strokeWidth={2} />
                {!isCompact && <span className="truncate flex-1 text-left">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="my-3.5 border-t" style={{ borderColor: 'var(--line)' }} />

        <nav
          aria-label={pick('Tiện ích', 'Utilities')}
          onMouseLeave={() => setUtilGlide((g) => ({ ...g, visible: false }))}
          className="relative space-y-1.5"
        >
          {!isMobile && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 rounded-2xl tide-glide-bg bg-black/[0.055] dark:bg-white/[0.08]"
              style={{
                transform: `translateY(${utilGlide.top}px)`,
                height: `${utilGlide.height}px`,
                opacity: utilGlide.visible ? 1 : 0,
              }}
            />
          )}
          <button
            type="button"
            onMouseEnter={(e) => {
              if (!isMobile && activeSection !== 'trash') updateGlide(setUtilGlide, e.currentTarget);
              else if (activeSection === 'trash') setUtilGlide((g) => ({ ...g, visible: false }));
            }}
            onClick={() => setActiveSection('trash')}
            title={isCompact ? pick('Thùng rác', 'Trash') : undefined}
            aria-current={activeSection === 'trash' ? 'page' : undefined}
            className={`relative z-10 w-full flex items-center ${
              isCompact ? 'justify-center px-2' : 'gap-4 px-3.5'
            } py-3 rounded-2xl text-[1.125rem] leading-snug transition-colors cursor-pointer active:scale-[0.985] ${
              activeSection === 'trash' ? 'shadow-sm font-[650]' : 'font-semibold opacity-90 hover:opacity-100'
            }`}
            style={
              activeSection === 'trash'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : undefined
            }
          >
            <Trash2 className="w-[21px] h-[21px] shrink-0" strokeWidth={2} />
            {!isCompact && (
              <>
                <span className="flex-1 text-left truncate">{pick('Thùng rác', 'Trash')}</span>
                {trashCount > 0 && (
                  <span
                    className={`tabular-nums text-[0.8125rem] font-semibold px-2.5 py-0.5 rounded-full ${
                      activeSection === 'trash'
                        ? 'bg-white/22 dark:bg-black/18'
                        : 'bg-black/10 dark:bg-white/15'
                    }`}
                  >
                    {trashCount}
                  </span>
                )}
              </>
            )}
          </button>

          <button
            type="button"
            onMouseEnter={(e) => !isMobile && updateGlide(setUtilGlide, e.currentTarget)}
            onClick={openSupport}
            title={isCompact ? pick('Ủng hộ', 'Support') : undefined}
            className={`group relative z-10 w-full flex items-center ${
              isCompact ? 'justify-center px-2' : 'gap-4 px-3.5'
            } py-3 rounded-2xl text-[1.125rem] leading-snug font-semibold transition-colors cursor-pointer active:scale-[0.985] opacity-90 hover:opacity-100`}
          >
            <Heart className="w-[21px] h-[21px] shrink-0 text-rose-500 tide-heart-hover" strokeWidth={2} />
            {!isCompact && <span className="flex-1 text-left truncate">{pick('Ủng hộ', 'Support')}</span>}
          </button>

          <button
            type="button"
            onMouseEnter={(e) => !isMobile && updateGlide(setUtilGlide, e.currentTarget)}
            onClick={() => openSettings('appearance')}
            title={isCompact ? pick('Cài đặt', 'Settings') : undefined}
            className={`relative z-10 w-full flex items-center ${
              isCompact ? 'justify-center px-2' : 'gap-4 px-3.5'
            } py-3 rounded-2xl text-[1.125rem] leading-snug font-semibold transition-colors cursor-pointer active:scale-[0.985] opacity-90 hover:opacity-100`}
          >
            <Settings className="w-[21px] h-[21px] shrink-0" strokeWidth={2} />
            {!isCompact && <span className="flex-1 text-left truncate">{pick('Cài đặt', 'Settings')}</span>}
          </button>

          <a
            href="/welcome"
            onMouseEnter={(e) => !isMobile && updateGlide(setUtilGlide, e.currentTarget)}
            onClick={(e) => {
              if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                setMobileDrawerOpen(false);
                onOpenWelcome();
              }
            }}
            title={isCompact ? pick('Trang giới thiệu', 'Welcome Page') : undefined}
            className={`relative z-10 w-full flex items-center ${
              isCompact ? 'justify-center px-2' : 'gap-4 px-3.5'
            } py-3 rounded-2xl text-[1.125rem] leading-snug font-semibold transition-colors cursor-pointer active:scale-[0.985] opacity-90 hover:opacity-100`}
          >
            <Compass
              className="w-[21px] h-[21px] shrink-0"
              style={{ color: 'var(--accent-teal)' }}
              strokeWidth={2}
            />
            {!isCompact && <span className="flex-1 text-left truncate">{pick('Giới thiệu', 'Welcome')}</span>}
          </a>
        </nav>

        <div className="mt-auto pt-3.5 space-y-2">
          {!isCompact && (
            <div
              className="rounded-2xl p-3 border space-y-2 tide-focus-shell"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              <div className="flex items-center justify-between px-0.5">
                <label
                  htmlFor={isMobile ? 'quick-capture-mobile' : 'quick-capture-desktop'}
                  className="text-[0.8125rem] font-semibold"
                  style={{ color: 'var(--ink)' }}
                >
                  {pick('Ghi nhanh', 'Quick capture')}
                </label>
                {quickCapture.trim() && (
                  <button
                    type="button"
                    onClick={() => void handleSidebarCapture()}
                    aria-label={pick('Lưu ghi nhanh vào cột Ý tưởng', 'Save quick note to Ideas column')}
                    className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold px-2.5 py-0.5 rounded-full cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <Send className="w-3 h-3" />
                    {pick('Lưu', 'Save')}
                  </button>
                )}
              </div>
              <textarea
                id={isMobile ? 'quick-capture-mobile' : 'quick-capture-desktop'}
                rows={2}
                value={quickCapture}
                onChange={(e) => setQuickCapture(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSidebarCapture();
                  }
                }}
                placeholder={pick('Gõ ý tưởng ở đây...', 'Jot a thought here...')}
                className="w-full text-[0.9375rem] bg-transparent outline-none resize-none leading-snug tide-bare-input"
              />
              <div className="text-[0.75rem] leading-snug" style={{ color: 'var(--muted)' }}>
                {pick('Nhấn Enter để lưu vào cột Ý tưởng', 'Press Enter to save to Ideas')}
              </div>
            </div>
          )}

          {!isMobile && (
            <button
              type="button"
              onClick={toggleCollapse}
              aria-label={collapsed ? pick('Mở rộng menu', 'Expand menu') : pick('Thu nhỏ menu', 'Collapse menu')}
              title={collapsed ? pick('Mở rộng menu', 'Expand menu') : undefined}
              className="w-full flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-[0.875rem] font-medium opacity-75 hover:opacity-100 hover:bg-black/[0.045] dark:hover:bg-white/[0.07] cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="w-5 h-5" />
              ) : (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  <span>{pick('Thu nhỏ menu', 'Collapse menu')}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Sidebar — smoothly slides out to the left above Relax canvas! */}
      <aside
        aria-hidden={hiddenForRelax}
        {...(hiddenForRelax ? { inert: '' as unknown as boolean } : {})}
        className={`hidden md:block shrink-0 h-dvh sticky top-0 z-[45] glass-sidebar overflow-hidden tide-sidebar-shell ${
          hiddenForRelax
            ? 'w-0 -translate-x-full opacity-0 pointer-events-none border-r-0'
            : collapsed
            ? 'w-[76px] translate-x-0 opacity-100'
            : 'w-[264px] translate-x-0 opacity-100'
        }`}
      >
        <div className={collapsed ? 'w-[76px] h-full' : 'w-[264px] h-full'}>
          {renderContent(false)}
        </div>
      </aside>

      {/* Mobile Sliding Off-Canvas Drawer (<= 768px) — smooth enter & exit slide */}
      {mobileDrawer.mounted && (
        <div
          id="tide-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Tide"
          className={`fixed inset-0 z-50 md:hidden flex ${mobileDrawer.closing ? 'pointer-events-none' : ''}`}
        >
          <div
            data-closing={mobileDrawer.closing ? 'true' : undefined}
            className="fixed inset-0 bg-black/45 backdrop-blur-[3px] tide-drawer-backdrop"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            data-closing={mobileDrawer.closing ? 'true' : undefined}
            onKeyDown={(e) => {
              if (e.key !== 'Tab') return;
              const focusables = e.currentTarget.querySelectorAll<HTMLElement>(
                'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
              );
              if (focusables.length === 0) return;
              const first = focusables[0]!;
              const last = focusables[focusables.length - 1]!;
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }}
            className="relative z-10 w-[288px] max-w-[84vw] h-full glass-popover tide-drawer-panel shadow-2xl"
          >
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
