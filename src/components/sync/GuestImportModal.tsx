import { useState } from 'react';
import { HardDrive, Upload } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { importGuestPlannerToAccount, type GuestPlannerSummary } from '../../lib/guestImport';
import { useUiStore } from '../../store/uiStore';
import { ModalDialog } from '../ui/ModalDialog';

interface GuestImportModalProps {
  open: boolean;
  onClose: () => void;
  targetDb: TideDatabase;
  targetUserId: string;
  summary: GuestPlannerSummary;
  onImported: () => Promise<void>;
}

export function GuestImportModal({
  open,
  onClose,
  targetDb,
  targetUserId,
  summary,
  onImported,
}: GuestImportModalProps) {
  const { showNotice } = useUiStore();
  const [busy, setBusy] = useState(false);

  const handleImport = async () => {
    setBusy(true);
    try {
      const res = await importGuestPlannerToAccount(targetDb, targetUserId);
      showNotice(
        'success',
        `Đã nhập ${res.importedItems} việc/nhắc và ${res.importedGroups} nhóm vào tài khoản (bản Guest gốc vẫn được giữ nguyên an toàn).`
      );
      await onImported();
      onClose();
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Lỗi khi nhập dữ liệu Guest.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} titleId="guest-import-title">
      <div className="flex items-center gap-2.5 mb-3">
        <HardDrive className="w-5 h-5 text-sky-600" />
        <h1 id="guest-import-title" className="font-title font-bold text-[19px]">
          Phát hiện dữ liệu Local trên máy này
        </h1>
      </div>

      <p className="text-[13.5px] leading-relaxed mb-4" style={{ color: 'var(--muted)' }}>
        Trước khi đăng nhập, bạn có <strong>{summary.workItemCount} công việc / lời nhắc</strong> và{' '}
        <strong>{summary.customGroupCount} nhóm tùy biến</strong> trong không gian Local. Bạn muốn
        xử lý thế nào?
      </p>

      <div className="space-y-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleImport()}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-[13px] font-semibold cursor-pointer disabled:opacity-50"
          style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
        >
          <Upload className="w-4 h-4" />
          {busy ? 'Đang nhập an toàn...' : 'Nhập dữ liệu trên máy vào tài khoản'}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="w-full py-2.5 px-4 rounded-full text-[13px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
          style={{ borderColor: 'var(--line-strong)' }}
        >
          Giữ riêng (chỉ dùng dữ liệu tài khoản)
        </button>
      </div>

      <p className="text-[11.5px] mt-3" style={{ color: 'var(--muted)' }}>
        Dữ liệu Guest gốc vẫn được giữ nguyên đến khi quá trình nhập hoàn tất và không tự gộp chỉ vì
        trùng tên.
      </p>
    </ModalDialog>
  );
}
