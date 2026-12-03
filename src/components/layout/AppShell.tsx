import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Cloud, CloudOff, Download, HardDrive, Menu, RefreshCw, Settings } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { exportBackupJson } from '../../domain/backup';
import { handleMenuKeyDown } from '../../lib/a11y';
import { useUiStore } from '../../store/uiStore';
import type { AccountPreferences, DeviceSettings } from '../../types/models';
import { BackgroundLayer } from '../background/BackgroundLayer';
import { NotificationBell } from './NotificationBell';
import { Sidebar, TideLogo } from './Sidebar';

interface AppShellProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
  trashCount: number;
  userEmail: string | null;
  pendingOutboxCount: number;
  openConflictCount: number;
  epochStashCount: number;
  syncing: boolean;
  onOpenSyncModal: () => void;
  children: ReactNode;
}

export function AppShell({
  db,
  preferences,
  deviceSettings,
  trashCount,
  userEmail,
  pendingOutboxCount,
  openConflictCount,
  epochStashCount,
  syncing,
  onOpenSyncModal,
  children,
}: AppShellProps) {
  const { mobileDrawerOpen, setMobileDrawerOpen, openSettings, showNotice } = useUiStore();
  const [accountOpen, setAccountOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const wasDrawerOpenRef = useRef(false);

  // Restore keyboard focus to the mobile menu button when drawer closes
  useEffect(() => {
    if (wasDrawerOpenRef.current && !mobileDrawerOpen) {
      mobileMenuBtnRef.current?.focus();
    }
    wasDrawerOpenRef.current = mobileDrawerOpen;
  }, [mobileDrawerOpen]);

  // Sync live CSS variables, motion preference & <meta name="color-scheme">
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--glass-opacity', String(preferences.glassOpacity / 100));
    root.style.setProperty('--glass-blur', `${preferences.glassBlur}px`);
    root.setAttribute('data-theme', preferences.oceanNight ? 'night' : 'light');
    root.setAttribute('data-motion', deviceSettings.motionEnabled ? 'full' : 'reduced');

    let meta = document.querySelector('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'color-scheme');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', preferences.oceanNight ? 'dark' : 'light');
  }, [preferences.glassOpacity, preferences.glassBlur, preferences.oceanNight, deviceSettings.motionEnabled]);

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
      showNotice('success', 'Đã tải xuống bản sao lưu JSON (v1).');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể xuất sao lưu.');
    }
  };

  return (
    <div className="min-h-dvh flex relative">
      <a href="#main-content" className="tide-skip-link">
        Bỏ qua đến nội dung chính
      </a>

      <BackgroundLayer db={db} preferences={preferences} deviceSettings={deviceSettings} />

      <Sidebar db={db} deviceSettings={deviceSettings} trashCount={trashCount} />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar (Mobile drawer trigger + Desktop floating account button) */}
        <header className="flex items-center justify-between px-4 md:px-8 pt-4 md:pt-5 pb-2">
          <div className="flex items-center gap-3 md:hidden">
            <button
              ref={mobileMenuBtnRef}
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Mở menu điều hướng"
              aria-expanded={mobileDrawerOpen}
              aria-controls="tide-mobile-drawer"
              className="glass-panel p-2.5 rounded-xl cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <TideLogo />
          </div>

          <div className="hidden md:block" />

          <div className="flex items-center gap-2.5">
            {/* Sync Status & Conflict Pill */}
            <button
              type="button"
              onClick={onOpenSyncModal}
              aria-label="Mở trạng thái đồng bộ và xung đột"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-[0.875rem] font-semibold glass-panel cursor-pointer hover:scale-[1.02] transition-transform tabular-nums"
              style={
                openConflictCount > 0 || epochStashCount > 0
                  ? { borderColor: 'var(--accent-coral)', color: 'var(--accent-coral)' }
                  : undefined
              }
            >
              {openConflictCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>Xung đột ({openConflictCount})</span>
                </>
              ) : epochStashCount > 0 ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span>Phục hồi ({epochStashCount})</span>
                </>
              ) : syncing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span className="hidden sm:inline">Đang đồng bộ...</span>
                </>
              ) : userEmail ? (
                <>
                  <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span className="hidden sm:inline">
                    {pendingOutboxCount > 0 ? `Chờ đồng bộ (${pendingOutboxCount})` : 'Đã đồng bộ'}
                  </span>
                </>
              ) : (
                <>
                  <CloudOff className="w-4 h-4 opacity-70" />
                  <span className="hidden sm:inline">Cục bộ</span>
                </>
              )}
            </button>

            <NotificationBell db={db} />
            <div className="relative" ref={popoverRef}>
            <button
              ref={accountTriggerRef}
              type="button"
              onClick={() => setAccountOpen((v) => !v)}
              aria-expanded={accountOpen}
              aria-haspopup="menu"
              aria-label="Tài khoản và sao lưu Tide"
              className="w-10 h-10 rounded-full flex items-center justify-center font-title font-bold text-[1rem] shadow-sm cursor-pointer transition-transform hover:scale-[1.03]"
              style={{
                background: 'var(--active-pill-bg)',
                color: 'var(--active-pill-ink)',
              }}
            >
              {userEmail ? userEmail.charAt(0).toUpperCase() : 'T'}
            </button>

            {accountOpen && (
              <div
                role="menu"
                aria-label="Tài khoản và sao lưu"
                onKeyDown={handleMenuKeyDown}
                className="absolute right-0 mt-2 w-72 rounded-2xl p-2 glass-panel-strong z-30 tide-view-enter"
              >
                <div className="px-3.5 py-2.5 border-b mb-1" style={{ borderColor: 'var(--line)' }}>
                  <div className="text-[0.9375rem] font-semibold flex items-center gap-2">
                    {userEmail ? (
                      <Cloud className="w-4 h-4 text-sky-500" />
                    ) : (
                      <HardDrive className="w-4 h-4 text-emerald-500" />
                    )}
                    {userEmail ? 'Đã kết nối Cloud' : 'Chế độ cục bộ'}
                  </div>
                  <div className="text-[0.8125rem] mt-0.5 truncate" style={{ color: 'var(--muted)' }}>
                    {userEmail ?? 'Lưu trực tiếp trên thiết bị này'}
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  autoFocus
                  onClick={() => {
                    setAccountOpen(false);
                    onOpenSyncModal();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Cloud className="w-4 h-4 opacity-75 shrink-0" />
                  Đồng bộ Cloud & Xung đột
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
                  Cài đặt nền & giao diện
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
                  Sao lưu JSON & Xuất CSV
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={handleQuickJsonBackup}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[0.9375rem] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-left"
                >
                  <Download className="w-4 h-4 opacity-75 shrink-0" />
                  Tải nhanh bản sao (.json)
                </button>
              </div>
            )}
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-[1440px] mx-auto px-4 md:px-8 pb-12 pt-1">
          {children}
        </main>

        <footer
          className="w-full max-w-[1440px] mx-auto px-4 md:px-8 pb-5 pt-2 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem]"
          style={{ color: 'var(--muted)' }}
        >
          <span>Tide · Không gian làm việc tĩnh lặng</span>
          <nav aria-label="Thông tin và hỗ trợ" className="flex items-center gap-4">
            <a href="/help" className="hover:underline underline-offset-4">
              Hướng dẫn & FAQ
            </a>
            <a href="/privacy" className="hover:underline underline-offset-4">
              Quyền riêng tư
            </a>
          </nav>
        </footer>
      </div>
    </div>
  );
}
