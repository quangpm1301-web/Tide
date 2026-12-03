import { useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import {
  hardDeleteTaskGroupFromTrash,
  hardDeleteWorkItemFromTrash,
  restoreWorkItemFromTrash,
} from '../../domain/trash';
import { useUiStore } from '../../store/uiStore';
import type { TaskGroup, WorkItem } from '../../types/models';
import { ModalDialog } from '../../components/ui/ModalDialog';

type TrashTab = 'all' | 'task' | 'reminder' | 'group';

interface TrashPageProps {
  db: TideDatabase;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
}

export function TrashPage({ db, taskGroups, workItems }: TrashPageProps) {
  const { showNotice } = useUiStore();
  const [tab, setTab] = useState<TrashTab>('all');
  const [query, setQuery] = useState('');
  const [confirmHardDelete, setConfirmHardDelete] = useState<{
    type: 'workItem' | 'taskGroup';
    id: string;
    label: string;
  } | null>(null);

  const deletedTasks = workItems.filter((w) => w.deletedAt !== null && w.kind === 'task');
  const deletedReminders = workItems.filter((w) => w.deletedAt !== null && w.kind === 'reminder');
  const deletedGroups = taskGroups.filter((g) => g.deletedAt !== null);

  const entries = useMemo(() => {
    const list: {
      id: string;
      type: 'workItem' | 'taskGroup';
      category: 'task' | 'reminder' | 'group';
      title: string;
      subtitle: string;
      deletedAt: string;
    }[] = [];

    if (tab === 'all' || tab === 'task') {
      for (const t of deletedTasks) {
        list.push({
          id: t.id,
          type: 'workItem',
          category: 'task',
          title: t.title,
          subtitle: t.originalGroupName
            ? `Task · từ nhóm đã xóa: ${t.originalGroupName}`
            : 'Task · Kho công việc',
          deletedAt: t.deletedAt!,
        });
      }
    }
    if (tab === 'all' || tab === 'reminder') {
      for (const r of deletedReminders) {
        list.push({
          id: r.id,
          type: 'workItem',
          category: 'reminder',
          title: r.title,
          subtitle: `Lời nhắc · hạn ${r.dueDate ?? 'không rõ'}`,
          deletedAt: r.deletedAt!,
        });
      }
    }
    if (tab === 'all' || tab === 'group') {
      for (const g of deletedGroups) {
        list.push({
          id: g.id,
          type: 'taskGroup',
          category: 'group',
          title: g.name,
          subtitle: 'Nhóm công việc',
          deletedAt: g.deletedAt!,
        });
      }
    }

    const q = query.trim().toLowerCase();
    return list
      .filter((e) => !q || e.title.toLowerCase().includes(q) || e.subtitle.toLowerCase().includes(q))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }, [tab, deletedTasks, deletedReminders, deletedGroups, query]);

  const handleRestore = async (entry: { type: 'workItem' | 'taskGroup'; id: string; title: string }) => {
    try {
      if (entry.type === 'workItem') {
        const res = await restoreWorkItemFromTrash(db, entry.id);
        if (res.status === 'restored') {
          showNotice(
            'success',
            res.reassignedToDefault
              ? `Đã khôi phục "${entry.title}" về nhóm mặc định (Cần làm).`
              : `Đã khôi phục "${entry.title}".`
          );
        }
      } else {
        const grp = await db.taskGroups.get(entry.id);
        if (grp && grp.deletedAt !== null) {
          await db.taskGroups.put({
            ...grp,
            deletedAt: null,
            deleteBatchId: null,
            localRev: grp.localRev + 1,
            updatedAt: new Date().toISOString(),
          });
          showNotice('success', `Đã khôi phục nhóm "${entry.title}".`);
        }
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể khôi phục.');
    }
  };

  const handleConfirmHardDelete = async () => {
    if (!confirmHardDelete) return;
    try {
      if (confirmHardDelete.type === 'workItem') {
        await hardDeleteWorkItemFromTrash(db, confirmHardDelete.id);
      } else {
        await hardDeleteTaskGroupFromTrash(db, confirmHardDelete.id);
      }
      showNotice('info', `Đã xóa vĩnh viễn "${confirmHardDelete.label}".`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể xóa vĩnh viễn.');
    } finally {
      setConfirmHardDelete(null);
    }
  };

  const tabs: { id: TrashTab; label: string; count: number }[] = [
    { id: 'all', label: 'Tất cả', count: deletedTasks.length + deletedReminders.length + deletedGroups.length },
    { id: 'task', label: 'Task', count: deletedTasks.length },
    { id: 'reminder', label: 'Lời nhắc', count: deletedReminders.length },
    { id: 'group', label: 'Nhóm', count: deletedGroups.length },
  ];

  return (
    <div>
      <h1 className="font-title font-extrabold text-[32px] md:text-[36px] tracking-[-0.045em] mb-2">
        Thùng rác
      </h1>
      <p className="text-[13.5px] mb-6" style={{ color: 'var(--muted)' }}>
        Dữ liệu trong Thùng rác được giữ nguyên cho đến khi bạn chủ động xóa vĩnh viễn.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div
          className="inline-flex flex-wrap p-1 rounded-full border gap-1"
          style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer tabular-nums"
              style={
                tab === t.id
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                  : { color: 'var(--muted)' }
              }
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-55" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm trong Thùng rác..."
            className="w-full pl-9 pr-3 py-2 rounded-full text-[13px] border glass-panel"
            style={{ borderColor: 'var(--line-strong)' }}
          />
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-3xl p-10 text-center glass-panel">
          <Trash2 className="w-8 h-8 mx-auto mb-2 opacity-35" />
          <div className="font-semibold text-[15px]">Thùng rác đang trống</div>
          <div className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>
            Các mục bạn xóa từ Kế hoạch sẽ xuất hiện tại đây để khôi phục khi cần.
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {entries.map((entry) => (
            <div
              key={`${entry.type}-${entry.id}`}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 rounded-2xl glass-panel"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[14px] truncate">{entry.title}</div>
                <div className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                  {entry.subtitle} · Xóa lúc {new Date(entry.deletedAt).toLocaleString('vi-VN')}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRestore(entry)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Khôi phục
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmHardDelete({ type: entry.type, id: entry.id, label: entry.title })
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12.5px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa vĩnh viễn
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ModalDialog
        open={confirmHardDelete !== null}
        onClose={() => setConfirmHardDelete(null)}
        titleId="confirm-hard-delete-title"
      >
        <h1 id="confirm-hard-delete-title" className="font-title font-bold text-[18px] mb-2">
          Xác nhận xóa vĩnh viễn?
        </h1>
        <p className="text-[13.5px] mb-5 leading-relaxed" style={{ color: 'var(--muted)' }}>
          Hành động này sẽ xóa vĩnh viễn <strong>{confirmHardDelete?.label}</strong> và không thể
          khôi phục lại.
          {confirmHardDelete?.type === 'taskGroup' &&
            ' Các mục con vẫn đang trong Thùng rác (nếu có) sẽ được chuyển tham chiếu về nhóm mặc định để vẫn có thể khôi phục.'}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmHardDelete(null)}
            className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            Giữ lại
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmHardDelete()}
            className="px-4 py-2 rounded-full text-[13px] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
          >
            Xóa vĩnh viễn
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
