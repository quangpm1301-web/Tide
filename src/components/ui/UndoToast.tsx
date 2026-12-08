import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { executeUndo } from '../../domain/trash';
import { useI18n } from '../../lib/i18n';
import { maybeEnqueueTaskGroup, maybeEnqueueWorkItem } from '../../lib/plannerOutboxHook';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';
import type { UndoSnapshot } from '../../types/models';
import { TopLayerToast } from './TopLayerToast';

interface UndoToastProps {
  db: TideDatabase;
}

export function UndoToast({ db }: UndoToastProps) {
  const { activeUndo, setActiveUndo, showNotice } = useUiStore();
  const { pick } = useI18n();
  const [remainingSec, setRemainingSec] = useState(8);
  const [displayUndo, setDisplayUndo] = useState<UndoSnapshot | null>(activeUndo);
  const toastPresence = useAnimatedPresence(Boolean(activeUndo), 160);

  useEffect(() => {
    if (activeUndo) {
      setDisplayUndo(activeUndo);
    }
  }, [activeUndo]);

  useEffect(() => {
    if (!activeUndo) return;
    const tick = () => {
      const left = Math.ceil((activeUndo.expiresAt - Date.now()) / 1000);
      if (left <= 0) {
        setActiveUndo(null);
      } else {
        setRemainingSec(left);
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [activeUndo, setActiveUndo]);

  if (!toastPresence.mounted || !displayUndo) return null;

  const handleUndo = async () => {
    const snap = activeUndo ?? displayUndo;
    setActiveUndo(null);
    const res = await executeUndo(db, snap);

    // Enqueue restored Planner records back to Cloud Sync outbox so deletions don't remain stuck in cloud
    if (!res.expired && res.restoredCount > 0) {
      const skipped = new Set(res.skippedIds);
      for (const ch of snap.changes) {
        if (skipped.has(ch.id)) continue;
        if (ch.table === 'taskGroups') {
          const row = await db.taskGroups.get(ch.id);
          if (row) await maybeEnqueueTaskGroup(db, row, false);
        } else if (ch.table === 'workItems') {
          const row = await db.workItems.get(ch.id);
          if (row) await maybeEnqueueWorkItem(db, row, false);
        }
      }
    }

    if (res.expired) {
      showNotice(
        'info',
        pick(
          'Đã hết thời gian hoàn tác nhanh (8 giây). Bạn vẫn có thể khôi phục trong Thùng rác.',
          'Quick undo expired (8s). You can still restore it from Trash.'
        )
      );
    } else if (res.skippedIds.length > 0) {
      showNotice(
        'info',
        pick(
          `Đã hoàn tác ${res.restoredCount} mục; bỏ qua ${res.skippedIds.length} mục vì đã có chỉnh sửa mới hơn.`,
          `Restored ${res.restoredCount} item(s); skipped ${res.skippedIds.length} newer edit(s).`
        )
      );
    } else {
      showNotice('success', pick('Đã hoàn tác thao tác xóa.', 'Deletion undone.'));
    }
  };

  return (
    <TopLayerToast
      mounted={toastPresence.mounted}
      closing={toastPresence.closing}
      position="bottom"
      className="flex items-center gap-3 px-4 py-3 rounded-full glass-popover shadow-lg max-w-[calc(100vw-24px)]"
    >
      <span className="text-[0.9375rem] font-medium truncate">{displayUndo.label}</span>
      <button
        type="button"
        onClick={() => void handleUndo()}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[0.875rem] font-semibold cursor-pointer shrink-0 tabular-nums"
        style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
      >
        <RotateCcw className="w-4 h-4" />
        {pick(`Hoàn tác (${remainingSec}s)`, `Undo (${remainingSec}s)`)}
      </button>
      <button
        type="button"
        onClick={() => setActiveUndo(null)}
        aria-label={pick('Đóng thông báo hoàn tác', 'Dismiss undo toast')}
        className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </TopLayerToast>
  );
}
