import { useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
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
import { useUiStore, type NavSection } from '../../store/uiStore';
import type { DeviceSettings } from '../../types/models';

export function TideLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      {/* Geometric 2x2 Ocean Glyph: wave, sun, sail, droplet */}
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="10" height="10" rx="3" fill="currentColor" />
        <circle cx="19" cy="7" r="5" fill="currentColor" opacity="0.82" />
        <path d="M2 24L7 14L12 24H2Z" fill="currentColor" opacity="0.88" />
        <path
          d="M14.5 19.5C16.2 17.5 18 17.5 19.5 19.5C21 21.5 22.8 21.5 24 19.5V24H14.5V19.5Z"
          fill="currentColor"
        />
      </svg>
      {!compact && (
        <span className="font-title font-extrabold text-[26px] tracking-[-0.045em] leading-none">
          Tide
        </span>
      )}
    </div>
  );
}

interface SidebarProps {
  db: TideDatabase;
  deviceSettings: DeviceSettings;
  trashCount: number;
}

export function Sidebar({ db, deviceSettings, trashCount }: SidebarProps) {
  const { activeSection, setActiveSection, openSettings, mobileDrawerOpen, setMobileDrawerOpen, showNotice } =
    useUiStore();
  const [quickCapture, setQuickCapture] = useState('');

  const collapsed = deviceSettings.sidebarCollapsed;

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
      showNotice('success', 'Đã lưu nhanh vào Quick Note (Ý tưởng).');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể lưu ghi chú.');
    }
  };

  const mainNav: { id: NavSection; label: string; icon: typeof CalendarDays; ready: boolean; badge?: string }[] = [
    { id: 'planner', label: 'Kế hoạch', icon: CalendarDays, ready: true },
    { id: 'quick-notes', label: 'Quick Note', icon: NotebookPen, ready: true },
    { id: 'projects', label: 'Project', icon: FolderKanban, ready: true },
    { id: 'finance', label: 'Finance', icon: Wallet, ready: true },
    { id: 'relax', label: 'Relax', icon: Waves, ready: false, badge: 'GĐ 6' },
  ];

  const renderContent = (isMobile: boolean) => {
    const isCompact = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full px-3.5 py-5">
        <div className="flex items-center justify-between px-1.5 mb-7">
          <TideLogo compact={isCompact} />
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Đóng menu"
              className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {!isCompact && (
          <div className="px-2.5 mb-2 text-[10px] font-semibold tracking-[0.13em] uppercase opacity-55">
            Workspace
          </div>
        )}

        <nav aria-label="Điều hướng chính" className="space-y-1">
          {mainNav.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                title={isCompact ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'shadow-sm font-semibold'
                    : 'hover:bg-black/[0.045] dark:hover:bg-white/[0.06] opacity-85 hover:opacity-100'
                }`}
                style={
                  active
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : undefined
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isCompact && (
                  <>
                    <span className="truncate flex-1 text-left">{item.label}</span>
                    {!item.ready && item.badge && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full border border-current/20 opacity-55">
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        <div className="my-5 border-t" style={{ borderColor: 'var(--line)' }} />

        <nav aria-label="Tiện ích" className="space-y-1">
          <button
            type="button"
            onClick={() => setActiveSection('trash')}
            title={isCompact ? 'Thùng rác' : undefined}
            aria-current={activeSection === 'trash' ? 'page' : undefined}
            className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all cursor-pointer ${
              activeSection === 'trash'
                ? 'shadow-sm font-semibold'
                : 'hover:bg-black/[0.045] dark:hover:bg-white/[0.06] opacity-85 hover:opacity-100'
            }`}
            style={
              activeSection === 'trash'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : undefined
            }
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            {!isCompact && (
              <>
                <span className="flex-1 text-left">Thùng rác</span>
                {trashCount > 0 && (
                  <span className="tabular-nums text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/10 dark:bg-white/15">
                    {trashCount}
                  </span>
                )}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => openSettings('appearance')}
            title={isCompact ? 'Cài đặt & Sao lưu' : undefined}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all cursor-pointer hover:bg-black/[0.045] dark:hover:bg-white/[0.06] opacity-85 hover:opacity-100"
          >
            <Settings className="w-4 h-4 shrink-0" />
            {!isCompact && <span className="flex-1 text-left">Cài đặt & Sao lưu</span>}
          </button>
        </nav>

        <div className="mt-auto pt-4 space-y-2.5">
          {!isCompact && (
            <div
              className="rounded-2xl p-2.5 border space-y-1.5 tide-focus-shell"
              style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
            >
              <div className="flex items-center justify-between px-0.5">
                <label
                  htmlFor={isMobile ? 'quick-capture-mobile' : 'quick-capture-desktop'}
                  className="text-[11px] font-semibold uppercase tracking-[0.09em]"
                  style={{ color: 'var(--muted)' }}
                >
                  Quick note
                </label>
                {quickCapture.trim() && (
                  <button
                    type="button"
                    onClick={() => void handleSidebarCapture()}
                    aria-label="Lưu ghi chú nhanh"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <Send className="w-2.5 h-2.5" />
                    Lưu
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
                placeholder="Đang nghĩ gì? Gõ ở đây..."
                className="w-full text-[12.5px] bg-transparent outline-none resize-none leading-snug tide-bare-input"
              />
            </div>
          )}

          {!isMobile && (
            <button
              type="button"
              onClick={toggleCollapse}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-medium opacity-70 hover:opacity-100 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  <span>Thu nhỏ menu</span>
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
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden md:block shrink-0 h-dvh sticky top-0 glass-sidebar transition-[width] duration-300 ${
          collapsed ? 'w-[72px]' : 'w-[236px]'
        }`}
      >
        {renderContent(false)}
      </aside>

      {/* Mobile Off-Canvas Drawer (<= 768px) */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[268px] max-w-[82vw] h-full glass-panel-strong">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
