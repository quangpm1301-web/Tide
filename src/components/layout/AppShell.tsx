import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Camera,
  Cloud,
  CloudOff,
  HardDrive,
  LogOut,
  Menu,
  PenLine,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createQuickNote } from '../../domain/notes';
import { handleMenuKeyDown } from '../../lib/a11y';
import { SOCIAL_LINKS, useI18n } from '../../lib/i18n';
import { signOutCloud } from '../../lib/supabase';
import { applyFontToDocument, applyPaletteToDocument, applyThemeToDocument } from '../../lib/theme';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { removeLocalAvatar, saveLocalAvatar } from '../../lib/wallpaperStore';
import { useUiStore } from '../../store/uiStore';
import type { AccountPreferences, DeviceSettings } from '../../types/models';
import { BackgroundLayer } from '../background/BackgroundLayer';
import { LiquidGlassOverlay } from '../background/LiquidGlassOverlay';
import { FloatingMenuPortal } from '../ui/FloatingMenuPortal';
import { LanguageToggle } from '../ui/LanguageToggle';
import { TideMark } from '../ui/TideLogo';
import { UserAvatar, useLocalAvatar } from '../ui/UserAvatar';
import { NotificationBell } from './NotificationBell';
import { Sidebar, TideLogo } from './Sidebar';

interface AppShellProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
  trashCount: number;
  userEmail: string | null;
  userAvatarUrl: string | null;
  pendingOutboxCount: number;
  openConflictCount: number;
  epochStashCount: number;
  lastSyncedAt?: string | null;
  syncing: boolean;
  onOpenSyncModal: () => void;
  onOpenWelcome?: () => void;
  children: ReactNode;
}

export function AppShell({
  db,
  preferences,
  deviceSettings,
  trashCount,
  userEmail,
  userAvatarUrl,
  pendingOutboxCount,
  openConflictCount,
  epochStashCount,
  lastSyncedAt = null,
  syncing,
  onOpenSyncModal,
  onOpenWelcome,
  children,
}: AppShellProps) {
  const { activeSection, mobileDrawerOpen, setMobileDrawerOpen, openSettings, openCommand, showNotice } = useUiStore();
  const { pick } = useI18n();
  const { localAvatarUrl } = useLocalAvatar(db);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountPopover = useAnimatedPresence(accountOpen, 160);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [quickNoteText, setQuickNoteText] = useState('');
  const quickNotePopover = useAnimatedPresence(quickNoteOpen, 160);
  const quickNoteTriggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const wasDrawerOpenRef = useRef(false);
  const isRelax = activeSection === 'relax';

  // Restore keyboard focus to the mobile menu button when drawer closes
  useEffect(() => {
    if (wasDrawerOpenRef.current && !mobileDrawerOpen) {
      mobileMenuBtnRef.current?.focus();
    }
    wasDrawerOpenRef.current = mobileDrawerOpen;
  }, [mobileDrawerOpen]);

  // Sync live CSS variables, glass material, motion preference & <meta name="color-scheme">
  useEffect(() => {
    const root = document.documentElement;
    const glassStyle = preferences.glassStyle === 'liquid' ? 'liquid' : 'frosted';
    root.style.setProperty('--glass-opacity', String(preferences.glassOpacity / 100));
    root.style.setProperty('--glass-blur', `${preferences.glassBlur}px`);
    const activeTheme = preferences.oceanNight ? 'night' : 'light';
    const activePalette = preferences.colorPalette ?? 'ocean';
    const activeFont = preferences.fontFamily ?? 'jakarta';
    applyThemeToDocument(activeTheme, activePalette);
    applyPaletteToDocument(activePalette, activeTheme);
    applyFontToDocument(activeFont);
    root.setAttribute('data-glass', glassStyle);
    root.setAttribute('data-motion', deviceSettings.motionEnabled ? 'full' : 'reduced');
    try {
      window.localStorage.setItem('tide_glass_style', glassStyle);
      window.localStorage.setItem('tide_motion', deviceSettings.motionEnabled ? 'full' : 'reduced');
    } catch {
      // ignore storage issues
    }
  }, [
    preferences.glassOpacity,
    preferences.glassBlur,
    preferences.glassStyle,
    preferences.oceanNight,
    preferences.colorPalette,
    preferences.fontFamily,
    deviceSettings.motionEnabled,
  ]);

  useEffect(() => {
    if (!accountOpen) return;
    const onDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountOpen(false);
        accountTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [accountOpen]);

  const handleUploadAvatar = async (file: File | undefined) => {
    if (!file) return;
    try {
      await saveLocalAvatar(db, file);
      setAccountOpen(false);
      showNotice(
        'success',
        file.type === 'image/gif'
          ? pick('Đã cập nhật ảnh đại diện GIF động.', 'Updated animated GIF avatar.')
          : pick('Đã cập nhật ảnh đại diện mới.', 'Updated profile picture.')
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể tải ảnh đại diện.', 'Could not upload avatar.'));
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleResetAvatar = async () => {
    await removeLocalAvatar(db);
    setAccountOpen(false);
    showNotice(
      'info',
      userAvatarUrl
        ? pick('Đã quay về ảnh đại diện Google.', 'Reverted to your Google profile picture.')
        : pick('Đã xóa ảnh đại diện tùy chỉnh.', 'Removed custom avatar.')
    );
  };

  const handleQuickCaptureSave = async () => {
    const trimmed = quickNoteText.trim();
    if (!trimmed) return;
    try {
      await createQuickNote(db, trimmed);
      setQuickNoteText('');
      setQuickNoteOpen(false);
      showNotice('success', pick('Đã lưu vào Ghi chú (cột Ý tưởng).', 'Saved to Notes (Ideas column).'));
      quickNoteTriggerRef.current?.focus();
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : pick('Không thể lưu ghi chú.', 'Could not save note.')
      );
    }
  };

  return (
    <div className="min-h-dvh flex relative">
      <a href="#main-content" className="tide-skip-link">
        {pick('Bỏ qua đến nội dung chính', 'Skip to main content')}
      </a>

      <BackgroundLayer db={db} preferences={preferences} deviceSettings={deviceSettings} />

      <LiquidGlassOverlay
        enabled={preferences.glassStyle === 'liquid' && !isRelax}
        scope="main"
        bgMode={preferences.bgMode}
        gradientId={preferences.gradientId}
        night={preferences.oceanNight}
        glassBlur={preferences.glassBlur}
        glassOpacity={preferences.glassOpacity}
        refractionStrength={preferences.liquidRefraction ?? 68}
        motionEnabled={deviceSettings.motionEnabled}
        zClassName="z-[1]"
      />

      <Sidebar
        db={db}
        deviceSettings={deviceSettings}
        trashCount={trashCount}
        hiddenForRelax={isRelax}
        onOpenWelcome={onOpenWelcome}
      />

      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Top bar (Mobile drawer trigger + Desktop logo, search, quick capture & account controls) */}
        <header
          aria-hidden={isRelax}
          inert={isRelax}
          className={`flex items-center justify-between gap-1.5 sm:gap-2 px-3 sm:px-4 md:px-8 pt-4 md:pt-5 pb-2 relative z-40 transition-opacity duration-300 ${
            isRelax ? 'opacity-0 -translate-y-3 pointer-events-none' : 'opacity-100'
          }`}
          style={{ transitionTimingFunction: 'var(--ease-tide)' }}
        >
          <div className="flex items-center gap-1.5 sm:gap-3 md:hidden min-w-0">
            <button
              ref={mobileMenuBtnRef}
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={pick('Mở menu điều hướng', 'Open navigation menu')}
              aria-expanded={mobileDrawerOpen}
              aria-controls="tide-mobile-drawer"
              className="glass-panel w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <a
              href="/welcome"
              onClick={(e) => {
                if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onOpenWelcome();
                }
              }}
              aria-label={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
              className="rounded-xl hover:opacity-85 transition-opacity"
            >
              <TideLogo />
            </a>
          </div>

          <div className="hidden md:flex items-center gap-2.5">
            <a
              href="/welcome"
              onClick={(e) => {
                if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onOpenWelcome();
                }
              }}
              aria-label={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
              title={pick('Quay lại trang giới thiệu Tide', 'Back to Tide welcome page')}
              data-desktop-brand-logo="true"
              className="w-10 h-10 rounded-[14px] glass-panel flex items-center justify-center transition-transform hover:scale-[1.04] active:scale-95 shrink-0"
            >
              <TideMark size={24} className="w-6 h-6" decorative />
            </a>

            <button
              type="button"
              onClick={openCommand}
              aria-label={pick('Tìm nhanh', 'Quick search')}
              className="tide-search-pill cursor-pointer"
            >
              <span className="tide-search-pill-icon" aria-hidden="true">
                <Search className="w-4 h-4" />
              </span>
              <span className="tide-search-pill-label">
                {pick('Tìm nhanh...', 'Quick search...')}
              </span>
            </button>

            <button
              ref={quickNoteTriggerRef}
              type="button"
              onClick={() => setQuickNoteOpen((v) => !v)}
              aria-expanded={quickNoteOpen}
              aria-haspopup="dialog"
              data-quick-capture-trigger="true"
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full text-[0.875rem] font-semibold glass-panel cursor-pointer transition-transform hover:scale-[1.02] active:scale-[0.98]"
              style={
                quickNoteOpen
                  ? { borderColor: 'var(--accent-teal)', color: 'var(--accent-teal)' }
                  : undefined
              }
            >
              <PenLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{pick('Ghi nhanh', 'Quick note')}</span>
            </button>

            <FloatingMenuPortal
              anchorEl={quickNoteTriggerRef.current}
              mounted={quickNotePopover.mounted}
              closing={quickNotePopover.closing}
              onClose={() => setQuickNoteOpen(false)}
              align="left"
              offsetY={8}
              role="dialog"
              ariaLabel={pick('Ghi chú nhanh vào cột Ý tưởng', 'Quick capture to Ideas column')}
              className="w-[320px] max-w-[calc(100vw-24px)] rounded-2xl p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="quick-capture-desktop"
                  className="text-[0.875rem] font-semibold"
                  style={{ color: 'var(--ink)' }}
                >
                  {pick('Ghi nhanh', 'Quick capture')}
                </label>
                {quickNoteText.trim() && (
                  <button
                    type="button"
                    onClick={() => void handleQuickCaptureSave()}
                    aria-label={pick('Lưu ghi nhanh vào cột Ý tưởng', 'Save quick note to Ideas column')}
                    className="inline-flex items-center gap-1 text-[0.8125rem] font-semibold px-2.5 py-1 rounded-full cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <Send className="w-3 h-3" aria-hidden="true" />
                    {pick('Lưu', 'Save')}
                  </button>
                )}
              </div>
              <div
                className="rounded-xl p-2.5 border tide-focus-shell"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                <textarea
                  id="quick-capture-desktop"
                  rows={3}
                  autoFocus
                  value={quickNoteText}
                  onChange={(e) => setQuickNoteText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleQuickCaptureSave();
                    }
                  }}
                  placeholder={pick('Gõ ý tưởng ở đây...', 'Jot a thought here...')}
                  className="w-full text-[0.9375rem] bg-transparent outline-none resize-none leading-snug tide-bare-input"
                />
              </div>
              <div className="text-[0.75rem] leading-snug" style={{ color: 'var(--muted)' }}>
                {pick('Nhấn Enter để lưu vào cột Ý tưởng · Esc để đóng', 'Press Enter to save to Ideas · Esc to close')}
              </div>
            </FloatingMenuPortal>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={openCommand}
              aria-label={pick('Tìm nhanh (Ctrl+K)', 'Quick search (Ctrl+K)')}
              className="md:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center glass-panel cursor-pointer active:scale-95 transition-transform"
            >
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
            <LanguageToggle size="sm" />

            {/* Sync Status & Conflict Pill */}
            <button
              type="button"
              onClick={onOpenSyncModal}
              aria-label={pick('Mở trạng thái lưu dữ liệu và đồng bộ', 'Open storage and cloud sync status')}
              title={
                userEmail
                  ? lastSyncedAt
                    ? pick('Đã đồng bộ với đám mây — bấm để xem chi tiết', 'Synced with cloud — click for details')
                    : pick('Đã đăng nhập — bấm để đồng bộ Kế hoạch', 'Signed in — click to sync Planner')
                  : pick('Đã lưu trên thiết bị này — bấm để xem hoặc bật đồng bộ', 'Saved on this device — click to inspect or enable sync')
              }
              className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 h-8 sm:h-9 rounded-full text-[0.8125rem] sm:text-[0.875rem] font-semibold glass-panel cursor-pointer hover:scale-[1.02] transition-transform tabular-nums ${
                openConflictCount > 0 || epochStashCount > 0
                  ? 'w-auto px-2.5 sm:px-3.5'
                  : 'w-8 sm:w-auto sm:px-3.5'
              }`}
              style={
                openConflictCount > 0 || epochStashCount > 0
                  ? { borderColor: 'var(--accent-coral)', color: 'var(--accent-coral)' }
                  : undefined
              }
            >
              {openConflictCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{pick(`Xung đột (${openConflictCount})`, `Conflicts (${openConflictCount})`)}</span>
                  <span className="sm:hidden">{openConflictCount}</span>
                </>
              ) : epochStashCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{pick(`Phục hồi (${epochStashCount})`, `Recovery (${epochStashCount})`)}</span>
                  <span className="sm:hidden">{epochStashCount}</span>
                </>
              ) : syncing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span className="hidden sm:inline">{pick('Đang đồng bộ...', 'Syncing...')}</span>
                </>
              ) : userEmail ? (
                <>
                  <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span className="hidden sm:inline">
                    {pendingOutboxCount > 0
                      ? pick(`Chờ đồng bộ (${pendingOutboxCount})`, `Pending (${pendingOutboxCount})`)
                      : lastSyncedAt
                        ? pick('Đã đồng bộ', 'Synced')
                        : pick('Đã kết nối', 'Connected')}
                  </span>
                </>
              ) : (
                <>
                  <CloudOff className="w-4 h-4 opacity-75" />
                  <span className="hidden sm:inline">{pick('Cục bộ', 'Local')}</span>
                </>
              )}
            </button>

            <NotificationBell db={db} />
            <div className="relative" ref={popoverRef}>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*,.gif,.jpg,.jpeg,.png,.webp,.avif"
              onChange={(e) => void handleUploadAvatar(e.target.files?.[0])}
              className="hidden"
            />
            <button
              ref={accountTriggerRef}
              type="button"
              onClick={() => setAccountOpen((v) => !v)}
              aria-expanded={accountOpen}
              aria-haspopup="menu"
              aria-label={pick('Tài khoản Tide', 'Tide account')}
              className="rounded-full flex items-center justify-center cursor-pointer transition-transform hover:scale-[1.05] active:scale-[0.96]"
            >
              <UserAvatar
                db={db}
                googleAvatarUrl={userAvatarUrl}
                userEmail={userEmail}
                sizeClass="w-8 h-8 sm:w-10 sm:h-10"
              />
            </button>

            {accountPopover.mounted && (
              <div
                role="menu"
                aria-label={pick('Tài khoản', 'Account')}
                onKeyDown={handleMenuKeyDown}
                data-closing={accountPopover.closing ? 'true' : undefined}
                className="absolute right-0 mt-2 w-72 rounded-2xl p-2 glass-popover z-50 tide-pop-in"
              >
                <div className="px-3 py-2.5 border-b mb-1 flex items-center gap-3" style={{ borderColor: 'var(--line)' }}>
                  <UserAvatar
                    db={db}
                    googleAvatarUrl={userAvatarUrl}
                    userEmail={userEmail}
                    sizeClass="w-11 h-11"
                    textClass="text-[1.0625rem]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[0.9375rem] font-semibold flex items-center gap-1.5">
                      {userEmail ? (
                        <Cloud className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                      ) : (
                        <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      )}
                      <span className="truncate">
                        {userEmail ? pick('Đã kết nối Cloud', 'Cloud Connected') : pick('Chế độ cục bộ', 'Local Mode')}
                      </span>
                    </div>
                    <div className="text-[0.8125rem] mt-0.5 truncate" style={{ color: 'var(--muted)' }}>
                      {userEmail ?? pick('Lưu trực tiếp trên thiết bị này', 'Saved locally on this device')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  autoFocus
                  onClick={() => avatarInputRef.current?.click()}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Camera className="w-4 h-4 opacity-75 shrink-0" />
                  {pick('Đổi ảnh đại diện (Ảnh / GIF)', 'Change avatar (Image / GIF)')}
                </button>

                {localAvatarUrl && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleResetAvatar()}
                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                  >
                    <RotateCcw className="w-4 h-4 opacity-75 shrink-0" />
                    {userAvatarUrl
                      ? pick('Dùng lại ảnh Google', 'Revert to Google avatar')
                      : pick('Xóa ảnh đại diện riêng', 'Remove custom avatar')}
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountOpen(false);
                    openSettings('appearance');
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Settings className="w-4 h-4 opacity-75 shrink-0" />
                  {pick('Cài đặt nền & giao diện', 'Appearance & Language')}
                </button>

                {userEmail && (
                  <>
                    <div className="my-1 border-t" style={{ borderColor: 'var(--line)' }} />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountOpen(false);
                        void signOutCloud().catch((err) => {
                          showNotice(
                            'error',
                            err instanceof Error
                              ? err.message
                              : pick('Không thể đăng xuất lúc này.', 'Could not sign out right now.')
                          );
                        });
                      }}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer text-left"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      {pick('Đăng xuất', 'Sign out')}
                    </button>
                  </>
                )}
              </div>
            )}
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-[1440px] mx-auto px-4 md:px-8 pb-12 pt-1">
          {children}
        </main>

        <footer className="w-full max-w-[1440px] mx-auto px-4 md:px-8 pb-5 md:pb-[96px] pt-2">
          <div
            className="rounded-2xl px-4 py-2.5 glass-panel flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] font-medium"
            style={{ color: 'var(--muted)' }}
          >
            <span>{pick('Tide — Không gian làm việc tĩnh lặng', 'Tide — Calm Productivity Workspace')}</span>
            <nav aria-label={pick('Thông tin và hỗ trợ', 'Information and support')} className="flex flex-wrap items-center gap-4" style={{ color: 'var(--ink)' }}>
              <a
                href="/welcome"
                onClick={(e) => {
                  if (onOpenWelcome && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onOpenWelcome();
                  }
                }}
                className="tide-line-link"
              >
                {pick('Trang giới thiệu', 'Welcome')}
              </a>
              <a href="/help" className="tide-line-link">
                {pick('Hướng dẫn & FAQ', 'Help & FAQ')}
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
    </div>
  );
}
