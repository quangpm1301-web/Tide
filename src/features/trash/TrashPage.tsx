import { useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { formatVnd, restoreFinanceTransactionFromTrash } from '../../domain/finance';
import { hardDeleteQuickNoteFromTrash, restoreQuickNoteFromTrash } from '../../domain/notes';
import {
  hardDeleteFinanceTransactionFromTrash,
  hardDeleteNoteGroupFromTrash,
  hardDeleteProjectFromTrash,
  hardDeleteProjectNodeFromTrash,
  hardDeleteTaskGroupFromTrash,
  hardDeleteWorkItemFromTrash,
  restoreProjectFromTrash,
  restoreProjectNodeFromTrash,
  restoreWorkItemFromTrash,
} from '../../domain/trash';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';
import {
  maybeEnqueueDeleteTaskGroup,
  maybeEnqueueTaskGroup,
  maybeEnqueueWorkItem,
} from '../../lib/plannerOutboxHook';
import { useUiStore } from '../../store/uiStore';
import type {
  FinanceTransaction,
  NoteGroup,
  Project,
  ProjectNode,
  QuickNote,
  TaskGroup,
  WorkItem,
} from '../../types/models';
import { ModalDialog } from '../../components/ui/ModalDialog';

type TrashTab = 'all' | 'task' | 'reminder' | 'group' | 'note' | 'project' | 'finance';

type EntryType =
  | 'workItem'
  | 'taskGroup'
  | 'quickNote'
  | 'noteGroup'
  | 'project'
  | 'projectNode'
  | 'financeTx';

interface TrashPageProps {
  db: TideDatabase;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
  noteGroups: NoteGroup[];
  quickNotes: QuickNote[];
  projects: Project[];
  projectNodes: ProjectNode[];
  financeTransactions: FinanceTransaction[];
}

export function TrashPage({
  db,
  taskGroups,
  workItems,
  noteGroups,
  quickNotes,
  projects,
  projectNodes,
  financeTransactions,
}: TrashPageProps) {
  const { showNotice } = useUiStore();
  const { locale, pick } = useI18n();
  const [tab, setTab] = useState<TrashTab>('all');
  const [query, setQuery] = useState('');

  const [confirmHardDelete, setConfirmHardDelete] = useState<{
    type: EntryType;
    id: string;
    label: string;
    extraWarning?: string;
  } | null>(null);

  // Confirm restoring ancestors when restoring a ProjectNode whose parent project/nodes are in Trash
  const [confirmRestoreAncestors, setConfirmRestoreAncestors] = useState<{
    nodeId: string;
    title: string;
    ancestorProjectTitle?: string;
    ancestorNodeCount: number;
  } | null>(null);

  // Pick a new active Project when restoring a ProjectNode whose original parent was permanently deleted
  const [pickNewParentModal, setPickNewParentModal] = useState<{
    nodeId: string;
    title: string;
  } | null>(null);
  const [targetProjectId, setTargetProjectId] = useState<string>('');

  const activeProjects = useMemo(
    () => projects.filter((p) => p.deletedAt === null),
    [projects]
  );
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const deletedTasks = workItems.filter((w) => w.deletedAt !== null && w.kind === 'task');
  const deletedReminders = workItems.filter((w) => w.deletedAt !== null && w.kind === 'reminder');
  const deletedTaskGroups = taskGroups.filter((g) => g.deletedAt !== null);
  const deletedNoteGroups = noteGroups.filter((g) => g.deletedAt !== null);
  const deletedQuickNotes = quickNotes.filter((n) => n.deletedAt !== null);
  const deletedProjects = projects.filter((p) => p.deletedAt !== null);
  const deletedProjectNodes = projectNodes.filter((n) => n.deletedAt !== null);
  const deletedFinanceTx = financeTransactions.filter((t) => t.deletedAt !== null);

  const entries = useMemo(() => {
    const list: {
      id: string;
      type: EntryType;
      category: TrashTab;
      title: string;
      subtitle: string;
      deletedAt: string;
      extraWarning?: string;
    }[] = [];

    if (tab === 'all' || tab === 'task') {
      for (const t of deletedTasks) {
        list.push({
          id: t.id,
          type: 'workItem',
          category: 'task',
          title: t.title,
          subtitle: t.originalGroupName
            ? pick(`Công việc — từ nhóm đã xóa: ${t.originalGroupName}`, `Task — from deleted group: ${t.originalGroupName}`)
            : pick('Công việc — Kho công việc', 'Task — Planner'),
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
          subtitle: pick(`Lời nhắc — hạn ${r.dueDate ?? 'không rõ'}`, `Reminder — due ${r.dueDate ?? 'unspecified'}`),
          deletedAt: r.deletedAt!,
        });
      }
    }

    if (tab === 'all' || tab === 'group') {
      for (const g of deletedTaskGroups) {
        list.push({
          id: g.id,
          type: 'taskGroup',
          category: 'group',
          title: g.name,
          subtitle: pick('Nhóm công việc', 'Task Group'),
          deletedAt: g.deletedAt!,
          extraWarning: pick(
            'Các mục con vẫn đang trong Thùng rác (nếu có) sẽ được chuyển tham chiếu về nhóm mặc định để vẫn có thể khôi phục.',
            'Child items still in Trash (if any) will re-link to the default group so they remain restorable.'
          ),
        });
      }
      for (const ng of deletedNoteGroups) {
        list.push({
          id: ng.id,
          type: 'noteGroup',
          category: 'group',
          title: ng.name,
          subtitle: pick('Cột Ghi chú', 'Note Column'),
          deletedAt: ng.deletedAt!,
          extraWarning: pick(
            'Các ghi chú còn nằm trong Thùng rác thuộc cột này (nếu có) sẽ chuyển tham chiếu về cột mặc định (Ý tưởng).',
            'Notes still in Trash from this column (if any) will re-link to the default column.'
          ),
        });
      }
    }

    if (tab === 'all' || tab === 'note') {
      for (const n of deletedQuickNotes) {
        list.push({
          id: n.id,
          type: 'quickNote',
          category: 'note',
          title: n.content.split('\n')[0]?.slice(0, 80) || pick('(Ghi chú trống)', '(Empty note)'),
          subtitle: n.originalGroupName
            ? pick(`Ghi chú — từ cột đã xóa: ${n.originalGroupName}`, `Note — from deleted column: ${n.originalGroupName}`)
            : pick('Ghi chú', 'Note'),
          deletedAt: n.deletedAt!,
        });
      }
    }

    if (tab === 'all' || tab === 'project') {
      for (const p of deletedProjects) {
        const nodeCount = projectNodes.filter((n) => n.projectId === p.id).length;
        list.push({
          id: p.id,
          type: 'project',
          category: 'project',
          title: p.title,
          subtitle: pick(`Dự án — ${nodeCount} nhánh ý tưởng`, `Project — ${nodeCount} branches`),
          deletedAt: p.deletedAt!,
          extraWarning:
            nodeCount > 0
              ? pick(
                  `Toàn bộ ${nodeCount} nhánh thuộc dự án này cũng sẽ bị xóa vĩnh viễn.`,
                  `All ${nodeCount} branches in this project will also be permanently deleted.`
                )
              : undefined,
        });
      }
      for (const pn of deletedProjectNodes) {
        const proj = projectMap.get(pn.projectId);
        list.push({
          id: pn.id,
          type: 'projectNode',
          category: 'project',
          title: pn.title,
          subtitle: proj
            ? pick(
                `Nhánh dự án — thuộc "${proj.title}"${proj.deletedAt ? ' (đang ở Thùng rác)' : ''}`,
                `Branch — in "${proj.title}"${proj.deletedAt ? ' (in Trash)' : ''}`
              )
            : pick('Nhánh dự án — dự án gốc đã xóa vĩnh viễn', 'Branch — parent project permanently deleted'),
          deletedAt: pn.deletedAt!,
        });
      }
    }

    if (tab === 'all' || tab === 'finance') {
      for (const tx of deletedFinanceTx) {
        list.push({
          id: tx.id,
          type: 'financeTx',
          category: 'finance',
          title: tx.title,
          subtitle: pick(
            `Tài chính (${tx.kind === 'income' ? 'Thu' : tx.kind === 'expense' ? 'Chi' : tx.kind === 'transfer' ? 'Chuyển quỹ' : 'Hoàn tiền'}) — ${formatVnd(tx.amountVnd)} (${tx.txDate})`,
            `Finance (${tx.kind}) — ${formatVnd(tx.amountVnd)} (${tx.txDate})`
          ),
          deletedAt: tx.deletedAt!,
        });
      }
    }

    const q = query.trim().toLowerCase();
    return list
      .filter((e) => !q || e.title.toLowerCase().includes(q) || e.subtitle.toLowerCase().includes(q))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }, [
    tab,
    deletedTasks,
    deletedReminders,
    deletedTaskGroups,
    deletedNoteGroups,
    deletedQuickNotes,
    deletedProjects,
    deletedProjectNodes,
    deletedFinanceTx,
    projectNodes,
    projectMap,
    query,
  ]);

  const handleRestore = async (entry: { type: EntryType; id: string; title: string }) => {
    try {
      if (entry.type === 'workItem') {
        const res = await restoreWorkItemFromTrash(db, entry.id);
        if (res.status === 'restored') {
          const restored = await db.workItems.get(entry.id);
          if (restored) {
            await maybeEnqueueWorkItem(db, restored, false);
          }
          showNotice(
            'success',
            res.reassignedToDefault
              ? pick(
                  `Đã khôi phục "${entry.title}" về nhóm mặc định (Cá nhân).`,
                  `Restored "${entry.title}" to the default group (Personal).`
                )
              : pick(`Đã khôi phục "${entry.title}".`, `Restored "${entry.title}".`)
          );
        }
      } else if (entry.type === 'taskGroup') {
        const grp = await db.taskGroups.get(entry.id);
        if (grp && grp.deletedAt !== null) {
          const restoredGrp: TaskGroup = {
            ...grp,
            deletedAt: null,
            deleteBatchId: null,
            localRev: grp.localRev + 1,
            updatedAt: new Date().toISOString(),
          };
          await db.taskGroups.put(restoredGrp);
          await maybeEnqueueTaskGroup(db, restoredGrp, false);
          showNotice('success', pick(`Đã khôi phục nhóm "${entry.title}".`, `Restored group "${entry.title}".`));
        }
      } else if (entry.type === 'noteGroup') {
        const ng = await db.noteGroups.get(entry.id);
        if (ng && ng.deletedAt !== null) {
          await db.noteGroups.put({
            ...ng,
            deletedAt: null,
            deleteBatchId: null,
            localRev: ng.localRev + 1,
            updatedAt: new Date().toISOString(),
          });
          showNotice('success', pick(`Đã khôi phục cột "${entry.title}".`, `Restored column "${entry.title}".`));
        }
      } else if (entry.type === 'quickNote') {
        const res = await restoreQuickNoteFromTrash(db, entry.id);
        showNotice(
          'success',
          res.reassignedToDefault
            ? pick('Đã khôi phục ghi chú về cột mặc định (Ý tưởng).', 'Restored note to the default column (Ideas).')
            : pick('Đã khôi phục ghi chú.', 'Restored note.')
        );
      } else if (entry.type === 'project') {
        const res = await restoreProjectFromTrash(db, entry.id);
        if (res.status === 'restored') {
          showNotice(
            'success',
            pick(
              `Đã khôi phục dự án "${entry.title}" cùng ${res.restoredCount - 1} nhánh bị xóa cùng đợt.`,
              `Restored project "${entry.title}" with ${res.restoredCount - 1} branch(es).`
            )
          );
        }
      } else if (entry.type === 'projectNode') {
        const res = await restoreProjectNodeFromTrash(db, entry.id);
        if (res.status === 'restored') {
          showNotice(
            'success',
            pick(
              `Đã khôi phục nhánh "${entry.title}" (${res.restoredCount} mục).`,
              `Restored branch "${entry.title}" (${res.restoredCount} item(s)).`
            )
          );
        } else if (res.status === 'needs_parent_confirm') {
          const ancProj = res.ancestorProjectId ? projectMap.get(res.ancestorProjectId) : undefined;
          setConfirmRestoreAncestors({
            nodeId: entry.id,
            title: entry.title,
            ancestorProjectTitle: ancProj?.title,
            ancestorNodeCount: res.ancestorNodeIds.length,
          });
        } else if (res.status === 'needs_new_parent') {
          setTargetProjectId(activeProjects[0]?.id ?? '');
          setPickNewParentModal({ nodeId: entry.id, title: entry.title });
        }
      } else if (entry.type === 'financeTx') {
        const count = await restoreFinanceTransactionFromTrash(db, entry.id);
        showNotice(
          'success',
          count > 1
            ? pick(
                `Đã khôi phục "${entry.title}" cùng ${count - 1} khoản liên kết cùng đợt.`,
                `Restored "${entry.title}" with ${count - 1} linked entry(ies).`
              )
            : pick(`Đã khôi phục giao dịch "${entry.title}".`, `Restored transaction "${entry.title}".`)
        );
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể khôi phục.', 'Could not restore item.'));
    }
  };

  const handleConfirmRestoreWithAncestors = async () => {
    if (!confirmRestoreAncestors) return;
    try {
      const res = await restoreProjectNodeFromTrash(db, confirmRestoreAncestors.nodeId, {
        confirmRestoreAncestors: true,
      });
      if (res.status === 'restored') {
        showNotice(
          'success',
          pick(
            `Đã khôi phục nhánh "${confirmRestoreAncestors.title}" cùng các mục cha liên quan (${res.restoredCount} mục).`,
            `Restored branch "${confirmRestoreAncestors.title}" and its parent items (${res.restoredCount} total).`
          )
        );
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể khôi phục nhánh.', 'Could not restore branch.'));
    } finally {
      setConfirmRestoreAncestors(null);
    }
  };

  const handleConfirmRestoreToNewParent = async () => {
    if (!pickNewParentModal || !targetProjectId) return;
    try {
      const res = await restoreProjectNodeFromTrash(db, pickNewParentModal.nodeId, {
        confirmRestoreAncestors: true,
        targetProjectId,
        targetParentId: null,
      });
      if (res.status === 'restored') {
        const proj = projectMap.get(targetProjectId);
        showNotice(
          'success',
          pick(
            `Đã khôi phục nhánh "${pickNewParentModal.title}" vào dự án "${proj?.title ?? 'đã chọn'}".`,
            `Restored branch "${pickNewParentModal.title}" into "${proj?.title ?? 'selected project'}".`
          )
        );
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể khôi phục nhánh.', 'Could not restore branch.'));
    } finally {
      setPickNewParentModal(null);
    }
  };

  const handleConfirmHardDelete = async () => {
    if (!confirmHardDelete) return;
    try {
      if (confirmHardDelete.type === 'workItem') {
        const existingItem = await db.workItems.get(confirmHardDelete.id);
        await hardDeleteWorkItemFromTrash(db, confirmHardDelete.id);
        if (existingItem) {
          await maybeEnqueueWorkItem(db, existingItem, false);
        }
      } else if (confirmHardDelete.type === 'taskGroup') {
        const existingGrp = await db.taskGroups.get(confirmHardDelete.id);
        const refItemIds = (
          await db.workItems.where('groupId').equals(confirmHardDelete.id).toArray()
        ).map((w) => w.id);
        await hardDeleteTaskGroupFromTrash(db, confirmHardDelete.id);
        for (const wid of refItemIds) {
          const updatedItem = await db.workItems.get(wid);
          if (updatedItem) await maybeEnqueueWorkItem(db, updatedItem, false);
        }
        if (existingGrp) {
          await maybeEnqueueDeleteTaskGroup(
            db,
            existingGrp.id,
            existingGrp.serverVersion,
            existingGrp.localRev + 1
          );
        }
      } else if (confirmHardDelete.type === 'noteGroup') {
        await hardDeleteNoteGroupFromTrash(db, confirmHardDelete.id);
      } else if (confirmHardDelete.type === 'quickNote') {
        await hardDeleteQuickNoteFromTrash(db, confirmHardDelete.id);
      } else if (confirmHardDelete.type === 'project') {
        await hardDeleteProjectFromTrash(db, confirmHardDelete.id);
      } else if (confirmHardDelete.type === 'projectNode') {
        await hardDeleteProjectNodeFromTrash(db, confirmHardDelete.id);
      } else if (confirmHardDelete.type === 'financeTx') {
        await hardDeleteFinanceTransactionFromTrash(db, confirmHardDelete.id);
      }
      showNotice('info', pick(`Đã xóa vĩnh viễn "${confirmHardDelete.label}".`, `Permanently deleted "${confirmHardDelete.label}".`));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa vĩnh viễn.', 'Could not permanently delete.'));
    } finally {
      setConfirmHardDelete(null);
    }
  };

  const totalCount =
    deletedTasks.length +
    deletedReminders.length +
    deletedTaskGroups.length +
    deletedNoteGroups.length +
    deletedQuickNotes.length +
    deletedProjects.length +
    deletedProjectNodes.length +
    deletedFinanceTx.length;

  const tabs: { id: TrashTab; label: string; count: number }[] = [
    { id: 'all', label: pick('Tất cả', 'All'), count: totalCount },
    { id: 'task', label: pick('Công việc', 'Tasks'), count: deletedTasks.length },
    { id: 'reminder', label: pick('Lời nhắc', 'Reminders'), count: deletedReminders.length },
    { id: 'group', label: pick('Nhóm / Cột', 'Groups / Columns'), count: deletedTaskGroups.length + deletedNoteGroups.length },
    { id: 'note', label: pick('Ghi chú', 'Notes'), count: deletedQuickNotes.length },
    { id: 'project', label: pick('Dự án & Nhánh', 'Projects & Branches'), count: deletedProjects.length + deletedProjectNodes.length },
    { id: 'finance', label: pick('Tài chính', 'Finance'), count: deletedFinanceTx.length },
  ];

  return (
    <div>
      <h1 className="tide-page-title mb-2">{pick('Thùng rác', 'Trash')}</h1>
      <p className="text-[0.9375rem] mb-6" style={{ color: 'var(--muted)' }}>
        {pick(
          'Dữ liệu trong Thùng rác được giữ nguyên cho đến khi bạn chủ động xóa vĩnh viễn.',
          'Deleted items remain safely in Trash until you permanently remove them.'
        )}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div
          role="tablist"
          aria-label={pick('Lọc mục trong Thùng rác', 'Filter Trash categories')}
          onKeyDown={(e) =>
            handleTabListKeyDown(
              e,
              ['all', 'task', 'reminder', 'group', 'note', 'project', 'finance'] as const,
              tab,
              setTab
            )
          }
          className="inline-flex flex-wrap p-1.5 rounded-[22px] border gap-1"
          style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
              className="px-3.5 py-1.5 rounded-full text-[0.875rem] font-semibold whitespace-nowrap cursor-pointer tabular-nums transition-colors"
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
          <Search
            aria-hidden="true"
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none opacity-65"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick('Tìm trong Thùng rác...', 'Search in Trash...')}
            className="w-full pl-10 pr-3.5 py-2.5 rounded-full text-[1rem] border glass-panel"
            style={{ borderColor: 'var(--line-strong)' }}
          />
        </div>
      </div>

      {entries.length === 0 ? (
        <div key={`trash-empty-${tab}`} className="rounded-3xl p-10 text-center glass-panel tide-view-enter">
          <Trash2 className="w-8 h-8 mx-auto mb-2 opacity-35" />
          <div className="font-semibold text-[1.0625rem]">{pick('Thùng rác đang trống', 'Trash is empty')}</div>
          <div className="text-[0.9375rem] mt-1" style={{ color: 'var(--muted)' }}>
            {pick(
              'Các mục bạn xóa từ Kế hoạch, Ghi chú, Dự án và Tài chính sẽ xuất hiện tại đây.',
              'Items deleted from Planner, Notes, Projects, and Finance will appear here.'
            )}
          </div>
        </div>
      ) : (
        <div key={`trash-list-${tab}`} className="space-y-2.5 tide-view-enter">
          {entries.map((entry) => (
            <div
              key={`${entry.type}-${entry.id}`}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 rounded-2xl glass-panel"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[1.0625rem] truncate">{entry.title}</div>
                <div className="text-[0.875rem] mt-0.5" style={{ color: 'var(--muted)' }}>
                  {entry.subtitle} ({pick('Xóa lúc', 'Deleted')} {new Date(entry.deletedAt).toLocaleString(locale)})
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRestore(entry)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  <RotateCcw className="w-4 h-4" />
                  {pick('Khôi phục', 'Restore')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmHardDelete({
                      type: entry.type,
                      id: entry.id,
                      label: entry.title,
                      extraWarning: entry.extraWarning,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.9375rem] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {pick('Xóa vĩnh viễn', 'Delete forever')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Hard-Delete Confirmation Modal */}
      <ModalDialog
        open={confirmHardDelete !== null}
        onClose={() => setConfirmHardDelete(null)}
        titleId="confirm-hard-delete-title"
      >
        <h2 id="confirm-hard-delete-title" className="font-title font-bold text-[18px] mb-2">
          {pick('Xác nhận xóa vĩnh viễn?', 'Permanently delete?')}
        </h2>
        <p className="text-[13.5px] mb-5 leading-relaxed" style={{ color: 'var(--muted)' }}>
          {pick('Hành động này sẽ xóa vĩnh viễn ', 'This will permanently delete ')}
          <strong>{confirmHardDelete?.label}</strong>
          {pick(' và không thể khôi phục lại.', ' and cannot be undone.')}
          {confirmHardDelete?.extraWarning && ` ${confirmHardDelete.extraWarning}`}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmHardDelete(null)}
            className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            {pick('Giữ lại', 'Keep')}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmHardDelete()}
            className="px-4 py-2 rounded-full text-[13px] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
          >
            {pick('Xóa vĩnh viễn', 'Delete forever')}
          </button>
        </div>
      </ModalDialog>

      {/* Restore Ancestors Confirmation Modal (ProjectNode) */}
      <ModalDialog
        open={confirmRestoreAncestors !== null}
        onClose={() => setConfirmRestoreAncestors(null)}
        titleId="confirm-restore-ancestors-title"
      >
        <h2 id="confirm-restore-ancestors-title" className="font-title font-bold text-[18px] mb-2">
          {pick('Khôi phục kèm mục cha đang trong Thùng rác?', 'Restore parent items in Trash too?')}
        </h2>
        <p className="text-[13.5px] mb-5 leading-relaxed" style={{ color: 'var(--muted)' }}>
          {pick('Nhánh ', 'Branch ')}
          <strong>{confirmRestoreAncestors?.title}</strong>
          {pick(' có mục cha đang nằm trong Thùng rác', ' has parent items currently in Trash')}
          {confirmRestoreAncestors?.ancestorProjectTitle
            ? pick(
                ` (dự án "${confirmRestoreAncestors.ancestorProjectTitle}")`,
                ` (project "${confirmRestoreAncestors.ancestorProjectTitle}")`
              )
            : ''}
          {confirmRestoreAncestors && confirmRestoreAncestors.ancestorNodeCount > 0
            ? pick(
                ` và ${confirmRestoreAncestors.ancestorNodeCount} nhánh cha liên quan`,
                ` and ${confirmRestoreAncestors.ancestorNodeCount} parent branch(es)`
              )
            : ''}
          {pick(
            '. Bạn có muốn khôi phục đồng thời các mục cha này để giữ đúng cấu trúc cây?',
            '. Restore these parents together to keep the branch tree intact?'
          )}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmRestoreAncestors(null)}
            className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            {pick('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmRestoreWithAncestors()}
            className="px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            {pick('Khôi phục cùng mục cha', 'Restore with parents')}
          </button>
        </div>
      </ModalDialog>

      {/* Pick New Parent Modal (when original parent Project/Node was permanently deleted) */}
      <ModalDialog
        open={pickNewParentModal !== null}
        onClose={() => setPickNewParentModal(null)}
        titleId="pick-new-parent-title"
      >
        <h2 id="pick-new-parent-title" className="font-title font-bold text-[18px] mb-2">
          {pick('Chọn dự án đích để khôi phục nhánh', 'Choose destination project')}
        </h2>
        <p className="text-[13.5px] mb-4 leading-relaxed" style={{ color: 'var(--muted)' }}>
          {pick('Dự án hoặc nhánh cha gốc của ', 'The original project or parent branch of ')}
          <strong>{pickNewParentModal?.title}</strong>
          {pick(
            ' đã bị xóa vĩnh viễn. Tide không tự tạo dự án ảo — vui lòng chọn một dự án đang hoạt động để gắn nhánh này vào.',
            ' was permanently deleted. Choose an active project below to re-attach this branch.'
          )}
        </p>
        {activeProjects.length === 0 ? (
          <div className="text-[13px] mb-4 text-amber-700 dark:text-amber-300">
            {pick(
              'Hiện chưa có dự án nào đang hoạt động. Hãy tạo mới một dự án trong mục Dự án trước rồi quay lại khôi phục.',
              'There are no active projects yet. Create a new project in Projects first, then come back to restore.'
            )}
          </div>
        ) : (
          <select
            aria-label={pick('Chọn dự án đích', 'Select destination project')}
            value={targetProjectId}
            onChange={(e) => setTargetProjectId(e.target.value)}
            className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85 mb-4"
            style={{ borderColor: 'var(--line-strong)' }}
          >
            {activeProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setPickNewParentModal(null)}
            className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            {pick('Đóng', 'Close')}
          </button>
          <button
            type="button"
            disabled={!targetProjectId}
            onClick={() => void handleConfirmRestoreToNewParent()}
            className="px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer disabled:opacity-45"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            {pick('Khôi phục vào dự án này', 'Restore into project')}
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
