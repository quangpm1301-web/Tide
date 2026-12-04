import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  LogIn,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { isCloudConfigured, signInWithGoogleOAuth, signOutCloud } from '../../lib/supabase';
import { resolveSyncConflict } from '../../lib/syncEngine';
import { useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import type {
  EpochRecoveryItem,
  SyncConflictRecord,
  SyncCursorMeta,
  SyncOutboxItem,
} from '../../types/models';
import { ModalDialog } from '../ui/ModalDialog';

interface SyncStatusModalProps {
  open: boolean;
  onClose: () => void;
  db: TideDatabase;
  userEmail: string | null;
  authExpired: boolean;
  lastSyncError: string | null;
  syncing: boolean;
  onTriggerSync: () => Promise<void>;
  cursorMeta: SyncCursorMeta | undefined;
  outbox: SyncOutboxItem[];
  conflicts: SyncConflictRecord[];
  epochStash: EpochRecoveryItem[];
}

export function SyncStatusModal({
  open,
  onClose,
  db,
  userEmail,
  authExpired,
  lastSyncError,
  syncing,
  onTriggerSync,
  cursorMeta,
  outbox,
  conflicts,
  epochStash,
}: SyncStatusModalProps) {
  const { showNotice } = useUiStore();
  const { pick, locale } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const cloudConfigured = isCloudConfigured();
  const openConflicts = conflicts.filter((c) => c.status === 'open');
  const rejectedOps = outbox.filter((o) => o.status === 'rejected');

  const handleResolve = async (
    conflictId: string,
    action: 'keep_server' | 'apply_local' | 'fork_copy'
  ) => {
    setBusyId(conflictId);
    try {
      await resolveSyncConflict(db, conflictId, action);
      showNotice('success', pick('Đã xử lý xung đột bản ghi.', 'Record conflict resolved.'));
      if (userEmail) {
        await onTriggerSync();
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : pick('Không thể xử lý xung đột.', 'Could not resolve conflict.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleExportStash = () => {
    const json = JSON.stringify(
      { exportedAt: new Date().toISOString(), items: epochStash },
      null,
      2
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tide-epoch-recovery-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('success', pick('Đã xuất vùng đối chiếu dữ liệu chưa đồng bộ.', 'Exported recovery stash JSON.'));
  };

  const handleClearStash = async () => {
    await db.epochRecoveryStash.clear();
    showNotice('info', pick('Đã dọn vùng đối chiếu sau Replace.', 'Cleared epoch recovery stash.'));
  };

  const handleGoogleLogin = async () => {
    try {
      await signInWithGoogleOAuth();
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : pick('Không thể khởi động đăng nhập Google.', 'Could not start Google sign-in.')
      );
    }
  };

  const handleSignOut = async () => {
    await signOutCloud();
    onClose();
    showNotice('info', pick('Đã đăng xuất và chuyển về chế độ cục bộ trên thiết bị.', 'Signed out and switched back to local-only mode on this device.'));
  };

  return (
    <ModalDialog open={open} onClose={onClose} titleId="sync-status-title" wide>
      <div className="flex items-center justify-between mb-4">
        <h2 id="sync-status-title" className="font-title font-bold text-[20px] tracking-[-0.03em]">
          {pick('Đồng bộ & Xung đột', 'Cloud Sync & Conflicts')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={pick('Đóng cửa sổ đồng bộ', 'Close sync dialog')}
          className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-4">
        {/* Connection & Account Card */}
        <div
          className="p-4 rounded-2xl border space-y-3"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {userEmail ? (
                <Cloud className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              ) : (
                <CloudOff className="w-5 h-5 opacity-60" />
              )}
              <div>
                <div className="font-semibold text-[14px]">
                  {userEmail
                    ? pick(`Đang đồng bộ: ${userEmail}`, `Syncing: ${userEmail}`)
                    : pick('Chế độ cục bộ (Chưa đăng nhập)', 'Local Mode (Not signed in)')}
                </div>
                <div className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
                  {cursorMeta?.lastSyncedAt
                    ? pick(
                        `Đồng bộ gần nhất lúc ${new Date(cursorMeta.lastSyncedAt).toLocaleTimeString(locale)}`,
                        `Last synced at ${new Date(cursorMeta.lastSyncedAt).toLocaleTimeString(locale)}`
                      )
                    : userEmail
                      ? pick('Tự động đồng bộ khi có thay đổi', 'Auto-syncs whenever changes occur')
                      : pick('Dữ liệu đang lưu riêng trên thiết bị này', 'Data is stored locally on this device')}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {userEmail ? (
                <>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void onTriggerSync()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    {pick('Đồng bộ ngay', 'Sync now')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12.5px] font-medium border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ borderColor: 'var(--line-strong)' }}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    {pick('Đăng xuất', 'Sign out')}
                  </button>
                </>
              ) : cloudConfigured ? (
                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  <LogIn className="w-4 h-4" />
                  {pick('Đăng nhập với Google', 'Sign in with Google')}
                </button>
              ) : (
                <span className="text-[12px] px-2.5 py-1 rounded-full border" style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}>
                  {pick('Chưa cấu hình .env Supabase', 'Supabase .env not configured')}
                </span>
              )}
            </div>
          </div>

          {!cloudConfigured && (
            <div className="text-[12px] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                <>
                  Để bật Google OAuth &amp; Cloud Sync đa thiết bị, chạy <code>supabase/schema.sql</code> trên dự án Supabase của bạn và điền <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>.
                </>,
                <>
                  To enable Google OAuth &amp; multi-device Cloud Sync, run <code>supabase/schema.sql</code> on your Supabase project and set <code>VITE_SUPABASE_URL</code> &amp; <code>VITE_SUPABASE_ANON_KEY</code>.
                </>
              )}
            </div>
          )}

          {lastSyncError && !authExpired && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium tide-expand-panel"
              style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
            >
              {pick('Lỗi đồng bộ:', 'Sync error:')} {lastSyncError}
            </div>
          )}

          {authExpired && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium flex items-center justify-between gap-2 tide-expand-panel"
              style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
            >
              <span>
                {pick(
                  'Phiên đăng nhập đã hết hạn. Dữ liệu cục bộ vẫn được giữ an toàn — đăng nhập lại để đồng bộ.',
                  'Session expired. Local data remains safe — sign in again to sync.'
                )}
              </span>
              <button
                type="button"
                onClick={() => void handleGoogleLogin()}
                className="underline font-semibold shrink-0 cursor-pointer"
              >
                {pick('Đăng nhập lại', 'Sign in again')}
              </button>
            </div>
          )}
        </div>

        {/* Storage / Outbox Queue Summary */}
        <div
          className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          {userEmail ? (
            <>
              <div>
                <div className="font-semibold text-[13.5px]">{pick('Hàng đợi đồng bộ', 'Sync Outbox Queue')}</div>
                <div className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
                  {pick('Đang chờ gửi:', 'Pending:')} <strong>{outbox.length - rejectedOps.length}</strong>,{' '}
                  {pick('từ chối:', 'rejected:')} <strong>{rejectedOps.length}</strong>
                </div>
              </div>
              {outbox.length === 0 && openConflicts.length === 0 && (
                cursorMeta?.lastSyncedAt ? (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    {pick('Đã đồng bộ hết', 'All synced')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>
                    <Cloud className="w-4 h-4" />
                    {pick('Sẵn sàng đồng bộ', 'Ready to sync')}
                  </span>
                )
              )}
            </>
          ) : (
            <>
              <div>
                <div className="font-semibold text-[13.5px]">{pick('Lưu trữ trên thiết bị', 'Device Storage')}</div>
                <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Chưa đăng nhập — mọi thay đổi chỉ lưu trên trình duyệt này, chưa gửi lên đám mây.',
                    'Not signed in — all changes stay in this browser and are not synced to the cloud.'
                  )}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
                {pick('Đã lưu trên thiết bị này', 'Saved on this device')}
              </span>
            </>
          )}
        </div>

        {/* Rejected Ops */}
        {rejectedOps.length > 0 && (
          <div className="p-4 rounded-2xl border border-red-500/35 bg-red-500/8 space-y-2">
            <div className="font-semibold text-[13.5px] text-red-700 dark:text-red-300">
              {pick(`Thao tác bị máy chủ từ chối (${rejectedOps.length})`, `Operations rejected by server (${rejectedOps.length})`)}
            </div>
            {rejectedOps.map((op) => (
              <div key={op.opId} className="text-[12px] flex items-center justify-between gap-2">
                <span>
                  <code>{op.commandType}</code>: {op.lastError ?? pick('Lỗi kiểm tra dữ liệu', 'Validation error')}
                </span>
                <button
                  type="button"
                  onClick={() => void db.syncOutbox.delete(op.opId)}
                  className="text-red-600 dark:text-red-400 font-semibold hover:underline cursor-pointer"
                >
                  {pick('Bỏ khỏi hàng đợi', 'Dismiss')}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Open Sync Conflicts */}
        {openConflicts.length > 0 && (
          <div className="space-y-3">
            <div className="font-semibold text-[14px] flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              {pick(`Xung đột cần đối chiếu (${openConflicts.length})`, `Conflicts requiring review (${openConflicts.length})`)}
            </div>
            {openConflicts.map((c) => {
              const serverObj = (c.serverSnapshot ?? {}) as Record<string, unknown>;
              const localObj = (c.localSnapshot ?? {}) as Record<string, unknown>;
              const isEditDelete = c.conflictKind === 'edit_delete';

              return (
                <div
                  key={c.conflictId}
                  className="p-3.5 rounded-2xl border space-y-2.5 bg-white/80 dark:bg-slate-900/75"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-bold">
                      {isEditDelete
                        ? pick('Xung đột Sửa – Xóa (Máy chủ đang ở trạng thái đã xóa)', 'Edit-Delete Conflict (Deleted on server)')
                        : pick('Xung đột Sửa – Sửa (2 thiết bị cùng sửa)', 'Edit-Edit Conflict (Modified on 2 devices)')}
                    </span>
                    <span className="tabular-nums" style={{ color: 'var(--muted)' }}>
                      v{c.baseVersion} vs server v{c.serverVersion}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12.5px]">
                    <div className="p-2.5 rounded-xl border" style={{ borderColor: 'var(--line)' }}>
                      <div className="text-[11px] font-semibold uppercase opacity-65 mb-1">
                        {pick('Bản hiện hành trên máy chủ', 'Current Server Version')}
                      </div>
                      <div className="font-semibold">
                        {isEditDelete
                          ? pick('(Đã xóa trên thiết bị khác)', '(Deleted on another device)')
                          : String(serverObj.title ?? serverObj.name ?? '—')}
                      </div>
                      {serverObj.notes ? (
                        <div className="text-[11.5px] mt-0.5 truncate" style={{ color: 'var(--muted)' }}>
                          {String(serverObj.notes)}
                        </div>
                      ) : null}
                    </div>

                    <div className="p-2.5 rounded-xl border" style={{ borderColor: 'var(--line)' }}>
                      <div className="text-[11px] font-semibold uppercase opacity-65 mb-1">
                        {pick('Bản sửa trên máy này', 'Local Edit on This Device')}
                      </div>
                      <div className="font-semibold">
                        {String(localObj.title ?? localObj.name ?? '—')}
                      </div>
                      {localObj.notes ? (
                        <div className="text-[11.5px] mt-0.5 truncate" style={{ color: 'var(--muted)' }}>
                          {String(localObj.notes)}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === c.conflictId}
                      onClick={() => void handleResolve(c.conflictId, 'keep_server')}
                      className="px-3 py-1.5 rounded-full text-[12px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ borderColor: 'var(--line-strong)' }}
                    >
                      {isEditDelete
                        ? pick('Giữ trạng thái đã xóa', 'Keep deleted')
                        : pick('Giữ bản máy chủ', 'Keep server version')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === c.conflictId}
                      onClick={() => void handleResolve(c.conflictId, 'apply_local')}
                      className="px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      {isEditDelete
                        ? pick('Khôi phục kèm bản sửa này', 'Restore with local edit')
                        : pick('Ghi đè bằng bản máy này', 'Use local version')}
                    </button>
                    {!isEditDelete && c.entityType === 'work_items' && (
                      <button
                        type="button"
                        disabled={busyId === c.conflictId}
                        onClick={() => void handleResolve(c.conflictId, 'fork_copy')}
                        className="px-3 py-1.5 rounded-full text-[12px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ borderColor: 'var(--line-strong)' }}
                      >
                        {pick('Tạo thành bản sao mới', 'Save as duplicate')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Epoch Recovery Stash after Cloud Replace */}
        {epochStash.length > 0 && (
          <div className="p-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
            <div className="font-semibold text-[13.5px]">
              {pick(
                `Vùng phục hồi sau Replace (${epochStash.length} thay đổi chưa gửi từ epoch cũ)`,
                `Epoch Recovery Stash (${epochStash.length} unsent local change(s))`
              )}
            </div>
            <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
              {pick(
                'Một thiết bị khác đã thực hiện Thay thế workspace. Các thay đổi cục bộ chưa kịp đồng bộ trên máy này được giữ an toàn tại đây để bạn tải về đối chiếu.',
                'Another device replaced the workspace. Unsynced local changes from this device are preserved here for review.'
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportStash}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <Download className="w-3.5 h-3.5" />
                {pick('Xuất JSON vùng phục hồi', 'Export recovery JSON')}
              </button>
              <button
                type="button"
                onClick={() => void handleClearStash()}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium border cursor-pointer"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                {pick('Đã đối chiếu xong, dọn vùng tạm', 'Done reviewing, clear stash')}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
