import { useState } from 'react';
import { HardDrive, Upload, X } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { importGuestPlannerToAccount, type GuestPlannerSummary } from '../../lib/guestImport';
import { useI18n } from '../../lib/i18n';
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
  const { pick } = useI18n();
  const [busy, setBusy] = useState(false);

  const handleImport = async () => {
    setBusy(true);
    try {
      const res = await importGuestPlannerToAccount(targetDb, targetUserId);
      const totalImported =
        res.importedItems + res.importedNotes + res.importedProjects + res.importedFinanceTx;
      showNotice(
        'success',
        pick(
          `Đã nhập ${totalImported} mục (${res.importedItems} việc/nhắc, ${res.importedNotes} ghi chú, ${res.importedProjects} dự án, ${res.importedFinanceTx} giao dịch) và ${res.importedGroups} nhóm vào tài khoản. Bản cục bộ gốc vẫn được giữ an toàn.`,
          `Imported ${totalImported} item(s) (${res.importedItems} tasks/reminders, ${res.importedNotes} notes, ${res.importedProjects} projects, ${res.importedFinanceTx} transactions) and ${res.importedGroups} group(s) into your account.`
        )
      );
      await onImported();
      onClose();
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : pick('Lỗi khi nhập dữ liệu cục bộ.', 'Failed to import local data.')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} titleId="guest-import-title">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <HardDrive className="w-5 h-5 text-sky-600 shrink-0" />
          <h2 id="guest-import-title" className="font-title font-bold text-[19px] leading-snug">
            {pick('Phát hiện dữ liệu cục bộ trên máy này', 'Local Data Detected on This Device')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={pick('Đóng cửa sổ nhập dữ liệu', 'Close import dialog')}
          className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-[13.5px] leading-relaxed mb-4" style={{ color: 'var(--muted)' }}>
        {pick(
          <>
            Trước khi đăng nhập, trình duyệt này đang lưu{' '}
            <strong>{summary.workItemCount} việc/nhắc</strong>,{' '}
            <strong>{summary.noteCount} ghi chú</strong>,{' '}
            <strong>{summary.projectCount} dự án</strong> và{' '}
            <strong>{summary.financeTxCount} giao dịch tài chính</strong>
            {summary.customGroupCount > 0 ? (
              <>
                {' '}cùng <strong>{summary.customGroupCount} nhóm riêng</strong>
              </>
            ) : null}
            . Bạn muốn xử lý thế nào?
          </>,
          <>
            Before signing in, this browser stored{' '}
            <strong>{summary.workItemCount} task(s)/reminder(s)</strong>,{' '}
            <strong>{summary.noteCount} note(s)</strong>,{' '}
            <strong>{summary.projectCount} project(s)</strong>, and{' '}
            <strong>{summary.financeTxCount} finance transaction(s)</strong>
            {summary.customGroupCount > 0 ? (
              <>
                {' '}plus <strong>{summary.customGroupCount} custom group(s)</strong>
              </>
            ) : null}
            . How would you like to handle them?
          </>
        )}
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
          {busy
            ? pick('Đang nhập an toàn...', 'Importing safely...')
            : pick('Nhập dữ liệu trên máy vào tài khoản', 'Import local data into account')}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="w-full py-2.5 px-4 rounded-full text-[13px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
          style={{ borderColor: 'var(--line-strong)' }}
        >
          {pick('Giữ riêng (chỉ dùng dữ liệu tài khoản)', 'Keep separate (use account data only)')}
        </button>
      </div>

      <p className="text-[11.5px] mt-3" style={{ color: 'var(--muted)' }}>
        {pick(
          'Dữ liệu cục bộ gốc vẫn được giữ nguyên đến khi quá trình nhập hoàn tất và không tự gộp chỉ vì trùng tên.',
          'Your original local data stays intact until import completes and is never merged automatically by name.'
        )}
      </p>
    </ModalDialog>
  );
}
