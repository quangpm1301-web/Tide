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
      showNotice('success', 'Đã xử lý xung đột bản ghi.');
      if (userEmail) {
        await onTriggerSync();
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể xử lý xung đột.');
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
    showNotice('success', 'Đã xuất vùng đối chiếu dữ liệu chưa đồng bộ.');
  };

  const handleClearStash = async () => {
    await db.epochRecoveryStash.clear();
    showNotice('info', 'Đã dọn vùng đối chiếu sau Replace.');
  };

  const handleGoogleLogin = async () => {
    try {
      await signInWithGoogleOAuth();
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể khởi động đăng nhập Google.');
    }
  };

  const handleSignOut = async () => {
    await signOutCloud();
    onClose();
    showNotice('info', 'Đã đăng xuất và chuyển về không gian Local-First cô lập.');
  };

  return (
    <ModalDialog open={open} onClose={onClose} titleId="sync-status-title" wide>
      <div className="flex items-center justify-between mb-4">
        <h1 id="sync-status-title" className="font-title font-bold text-[20px] tracking-[-0.03em]">
          Đồng bộ & Xung đột
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng cửa sổ đồng bộ"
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
                  {userEmail ? `Đang đồng bộ: ${userEmail}` : 'Chế độ Local-First (Chưa đăng nhập)'}
                </div>
                <div className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
                  {cursorMeta?.lastSyncedAt
                    ? `Đồng bộ gần nhất lúc ${new Date(cursorMeta.lastSyncedAt).toLocaleTimeString('vi-VN')}`
                    : userEmail
                      ? 'Tự động đồng bộ khi có thay đổi'
                      : 'Dữ liệu đang lưu riêng trên thiết bị này'}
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
                    Đồng bộ ngay
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12.5px] font-medium border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ borderColor: 'var(--line-strong)' }}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Đăng xuất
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
                  Đăng nhập với Google
                </button>
              ) : (
                <span className="text-[12px] px-2.5 py-1 rounded-full border" style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}>
                  Chưa cấu hình .env Supabase
                </span>
              )}
            </div>
          </div>

          {!cloudConfigured && (
            <div className="text-[12px] leading-relaxed" style={{ color: 'var(--muted)' }}>
              Để bật Google OAuth & Cloud Sync đa thiết bị, chạy <code>supabase/schema.sql</code> trên
              dự án Supabase của bạn và điền <code>VITE_SUPABASE_URL</code>,{' '}
              <code>VITE_SUPABASE_ANON_KEY</code> (xem chi tiết tại <code>docs/SETUP_CLOUD_AND_DEPLOY.md</code>).
            </div>
          )}

          {lastSyncError && !authExpired && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium"
              style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
            >
              Lỗi đồng bộ: {lastSyncError}
            </div>
          )}

          {authExpired && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium flex items-center justify-between gap-2"
              style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
            >
              <span>Phiên đăng nhập đã hết hạn. Dữ liệu cục bộ vẫn được giữ an toàn — đăng nhập lại để đồng bộ.</span>
              <button
                type="button"
                onClick={() => void handleGoogleLogin()}
                className="underline font-semibold shrink-0 cursor-pointer"
              >
                Đăng nhập lại
              </button>
            </div>
          )}
        </div>

        {/* Outbox Queue Summary */}
        <div
          className="p-4 rounded-2xl border flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
        >
          <div>
            <div className="font-semibold text-[13.5px]">Hàng đợi đồng bộ</div>
            <div className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
              Đang chờ gửi: <strong>{outbox.length - rejectedOps.length}</strong> · Từ chối:{' '}
              <strong>{rejectedOps.length}</strong>
            </div>
          </div>
          {outbox.length === 0 && openConflicts.length === 0 && (
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Đã đồng bộ hết
            </span>
          )}
        </div>

        {/* Rejected Ops */}
        {rejectedOps.length > 0 && (
          <div className="p-4 rounded-2xl border border-red-500/35 bg-red-500/8 space-y-2">
            <div className="font-semibold text-[13.5px] text-red-700 dark:text-red-300">
              Thao tác bị máy chủ từ chối ({rejectedOps.length})
            </div>
            {rejectedOps.map((op) => (
              <div key={op.opId} className="text-[12px] flex items-center justify-between gap-2">
                <span>
                  <code>{op.commandType}</code>: {op.lastError ?? 'Lỗi kiểm tra dữ liệu'}
                </span>
                <button
                  type="button"
                  onClick={() => void db.syncOutbox.delete(op.opId)}
                  className="text-red-600 dark:text-red-400 font-semibold hover:underline cursor-pointer"
                >
                  Bỏ khỏi hàng đợi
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
              Xung đột cần đối chiếu ({openConflicts.length})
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
                        ? 'Xung đột Sửa – Xóa (Máy chủ đang ở trạng thái đã xóa)'
                        : 'Xung đột Sửa – Sửa (2 thiết bị cùng sửa)'}
                    </span>
                    <span className="tabular-nums" style={{ color: 'var(--muted)' }}>
                      v{c.baseVersion} vs server v{c.serverVersion}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12.5px]">
                    <div className="p-2.5 rounded-xl border" style={{ borderColor: 'var(--line)' }}>
                      <div className="text-[11px] font-semibold uppercase opacity-65 mb-1">
                        Bản hiện hành trên máy chủ
                      </div>
                      <div className="font-semibold">
                        {isEditDelete ? '(Đã xóa trên thiết bị khác)' : String(serverObj.title ?? serverObj.name ?? '—')}
                      </div>
                      {serverObj.notes ? (
                        <div className="text-[11.5px] mt-0.5 truncate" style={{ color: 'var(--muted)' }}>
                          {String(serverObj.notes)}
                        </div>
                      ) : null}
                    </div>

                    <div className="p-2.5 rounded-xl border" style={{ borderColor: 'var(--line)' }}>
                      <div className="text-[11px] font-semibold uppercase opacity-65 mb-1">
                        Bản sửa trên máy này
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
                      {isEditDelete ? 'Giữ trạng thái đã xóa' : 'Giữ bản máy chủ'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === c.conflictId}
                      onClick={() => void handleResolve(c.conflictId, 'apply_local')}
                      className="px-3 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      {isEditDelete ? 'Khôi phục kèm bản sửa này' : 'Ghi đè bằng bản máy này'}
                    </button>
                    {!isEditDelete && c.entityType === 'work_items' && (
                      <button
                        type="button"
                        disabled={busyId === c.conflictId}
                        onClick={() => void handleResolve(c.conflictId, 'fork_copy')}
                        className="px-3 py-1.5 rounded-full text-[12px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ borderColor: 'var(--line-strong)' }}
                      >
                        Tạo thành bản sao mới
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
              Vùng phục hồi sau Replace ({epochStash.length} thay đổi chưa gửi từ epoch cũ)
            </div>
            <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Một thiết bị khác đã thực hiện Thay thế workspace. Các thay đổi cục bộ chưa kịp đồng bộ
              trên máy này được giữ an toàn tại đây để bạn tải về đối chiếu.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportStash}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <Download className="w-3.5 h-3.5" />
                Xuất JSON vùng phục hồi
              </button>
              <button
                type="button"
                onClick={() => void handleClearStash()}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium border cursor-pointer"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                Đã đối chiếu xong, dọn vùng tạm
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
