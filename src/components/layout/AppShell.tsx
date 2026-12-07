import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Camera,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  LogOut,
  Menu,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { exportBackupJson } from '../../domain/backup';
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
import { LanguageToggle } from '../ui/LanguageToggle';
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

  const handleQuickJsonBackup = async () => {
    try {
      const json = await exportBackupJson(db);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tide-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setAccountOpen(false);
      showNotice('success', pick('Đã tải xuống bản sao lưu JSON (v1).', 'Downloaded JSON backup (v1).'));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xuất sao lưu.', 'Could not export backup.'));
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
        {/* Top bar (Mobile drawer trigger + Desktop floating account button) */}
        <header
          aria-hidden={isRelax}
          className={`flex items-center justify-between gap-1.5 sm:gap-2 px-3 sm:px-4 md:px-8 pt-4 md:pt-5 pb-2 relative z-20 transition-all duration-300 ${
            isRelax ? 'opacity-0 -translate-y-3 pointer-events-none' : 'opacity-100 translate-y-0'
          }`}
          style={{ transitionTimingFunction: 'var(--ease-tide)' }}
        >
          <div className="flex items-center gap-1.5 sm:gap-3 md:hidden shrink-0">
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

          <div className="hidden md:flex items-center">
            <button
              type="button"
              onClick={openCommand}
              aria-label={pick('Mở tìm nhanh và bảng lệnh (Ctrl+K)', 'Open Quick Search and Command Palette (Ctrl+K)')}
              className="inline-flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-full text-[0.875rem] font-medium glass-panel cursor-pointer hover:scale-[1.015] active:scale-[0.985] transition-transform"
              style={{ color: 'var(--muted)' }}
            >
              <Search className="w-4 h-4 opacity-75 shrink-0" />
              <span>{pick('Tìm nhanh...', 'Quick search...')}</span>
              <kbd
                className="ml-2 px-2 py-0.5 rounded-full text-[0.75rem] font-bold border"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)', color: 'var(--ink)' }}
              >
                ⌘K
              </kbd>
            </button>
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
              className="inline-flex items-center justify-center gap-2 h-8 w-8 sm:w-auto sm:h-9 sm:px-3.5 rounded-full text-[0.875rem] font-semibold glass-panel cursor-pointer hover:scale-[1.02] transition-transform tabular-nums"
              style={
                openConflictCount > 0 || epochStashCount > 0
                  ? { borderColor: 'var(--accent-coral)', color: 'var(--accent-coral)' }
                  : undefined
              }
            >
              {openConflictCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>{pick(`Xung đột (${openConflictCount})`, `Conflicts (${openConflictCount})`)}</span>
                </>
              ) : epochStashCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>{pick(`Phục hồi (${epochStashCount})`, `Recovery (${epochStashCount})`)}</span>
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
              aria-label={pick('Tài khoản và sao lưu Tide', 'Tide account and backup')}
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
                aria-label={pick('Tài khoản và sao lưu', 'Account and backup')}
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

                <div className="my-1 border-t" style={{ borderColor: 'var(--line)' }} />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountOpen(false);
                    onOpenSyncModal();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Cloud className="w-4 h-4 opacity-75 shrink-0" />
                  {pick('Đồng bộ Cloud & Xung đột', 'Cloud Sync & Conflicts')}
                </button>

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

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountOpen(false);
                    openSettings('backup');
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Download className="w-4 h-4 opacity-75 shrink-0" />
                  {pick('Sao lưu JSON & Xuất CSV', 'JSON Backup & CSV Export')}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={handleQuickJsonBackup}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Download className="w-4 h-4 opacity-75 shrink-0" />
                  {pick('Tải nhanh bản sao (.json)', 'Quick Backup (.json)')}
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

        <footer className="w-full max-w-[1440px] mx-auto px-4 md:px-8 pb-5 pt-2">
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
