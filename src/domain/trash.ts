import {
  createUuid,
  resolveDefaultNoteGroupId,
  resolveDefaultTaskGroupId,
  type TideDatabase,
} from '../db/dexie';
import {
  UNDO_TTL_MS,
  type FinanceTransaction,
  type Project,
  type ProjectNode,
  type QuickNote,
  type TaskGroup,
  type UndoRecordChange,
  type UndoSnapshot,
  type WorkItem,
} from '../types/models';

export interface UndoExecutionResult {
  expired: boolean;
  restoredCount: number;
  skippedIds: string[];
}

/**
 * Deletes a custom TaskGroup atomically:
 * - Rejects if isDefault === true
 * - Moves all active children to the protected default group, preserving originalGroupName
 * - Soft-deletes the group
 * - Returns an 8-second UndoSnapshot keyed by `localRev` (works offline & after remote sync!)
 */
export async function deleteTaskGroupWithUndo(
  db: TideDatabase,
  groupId: string,
  nowMs: number = Date.now()
): Promise<UndoSnapshot> {
  const defaultGroupId = await resolveDefaultTaskGroupId(db);
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  const groupName = await db.transaction('rw', [db.taskGroups, db.workItems], async () => {
    const group = await db.taskGroups.get(groupId);
    if (!group || group.deletedAt !== null) {
      throw new Error('Không tìm thấy nhóm công việc.');
    }
    if (group.isDefault) {
      throw new Error('Không thể xóa nhóm mặc định.');
    }

    const activeChildren = await db.workItems
      .where('groupId')
      .equals(groupId)
      .and((item) => item.deletedAt === null)
      .toArray();

    for (const child of activeChildren) {
      const nextRev = child.localRev + 1;
      changes.push({
        table: 'workItems',
        id: child.id,
        expectedLocalRev: nextRev,
        previousRecord: { ...child },
      });
      await db.workItems.put({
        ...child,
        groupId: defaultGroupId,
        originalGroupName: group.name,
        localRev: nextRev,
        updatedAt: nowIso,
      });
    }

    const nextGroupRev = group.localRev + 1;
    changes.push({
      table: 'taskGroups',
      id: group.id,
      expectedLocalRev: nextGroupRev,
      previousRecord: { ...group },
    });
    await db.taskGroups.put({
      ...group,
      deletedAt: nowIso,
      deleteBatchId: batchId,
      localRev: nextGroupRev,
      updatedAt: nowIso,
    });

    return group.name;
  });

  return {
    id: batchId,
    label: `Đã xóa nhóm "${groupName}"`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

/**
 * Soft-deletes a single WorkItem with an 8-second localRev-guarded Undo snapshot.
 */
export async function softDeleteWorkItemWithUndo(
  db: TideDatabase,
  itemId: string,
  nowMs: number = Date.now()
): Promise<UndoSnapshot> {
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  const title = await db.transaction('rw', db.workItems, async () => {
    const item = await db.workItems.get(itemId);
    if (!item || item.deletedAt !== null) {
      throw new Error('Không tìm thấy mục công việc để xóa.');
    }
    const nextRev = item.localRev + 1;
    changes.push({
      table: 'workItems',
      id: item.id,
      expectedLocalRev: nextRev,
      previousRecord: { ...item },
    });
    await db.workItems.put({
      ...item,
      deletedAt: nowIso,
      deleteBatchId: batchId,
      localRev: nextRev,
      updatedAt: nowIso,
    });
    return item.title;
  });

  return {
    id: batchId,
    label: `Đã chuyển "${title}" vào Thùng rác`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

/**
 * Soft-deletes a Project and ONLY its currently active descendants in 1 atomic transaction
 * under a shared `deleteBatchId`. Previously soft-deleted nodes keep their old batchId!
 */
export async function softDeleteProjectWithUndo(
  db: TideDatabase,
  projectId: string,
  nowMs: number = Date.now()
): Promise<UndoSnapshot> {
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  const title = await db.transaction('rw', [db.projects, db.projectNodes], async () => {
    const project = await db.projects.get(projectId);
    if (!project || project.deletedAt !== null) {
      throw new Error('Không tìm thấy dự án để xóa.');
    }

    const activeNodes = await db.projectNodes
      .where('projectId')
      .equals(projectId)
      .and((n) => n.deletedAt === null)
      .toArray();

    for (const node of activeNodes) {
      const nextRev = node.localRev + 1;
      changes.push({
        table: 'projectNodes',
        id: node.id,
        expectedLocalRev: nextRev,
        previousRecord: { ...node },
      });
      await db.projectNodes.put({
        ...node,
        deletedAt: nowIso,
        deleteBatchId: batchId,
        localRev: nextRev,
        updatedAt: nowIso,
      });
    }

    const nextProjRev = project.localRev + 1;
    changes.push({
      table: 'projects',
      id: project.id,
      expectedLocalRev: nextProjRev,
      previousRecord: { ...project },
    });
    await db.projects.put({
      ...project,
      deletedAt: nowIso,
      deleteBatchId: batchId,
      localRev: nextProjRev,
      updatedAt: nowIso,
    });

    return project.title;
  });

  return {
    id: batchId,
    label: `Đã xóa dự án "${title}"`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

/**
 * Soft-deletes a ProjectNode and its active subtree under a shared deleteBatchId.
 */
export async function softDeleteProjectNodeSubtreeWithUndo(
  db: TideDatabase,
  nodeId: string,
  nowMs: number = Date.now()
): Promise<UndoSnapshot> {
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  const title = await db.transaction('rw', db.projectNodes, async () => {
    const root = await db.projectNodes.get(nodeId);
    if (!root || root.deletedAt !== null) {
      throw new Error('Không tìm thấy nhánh để xóa.');
    }

    const allProjectNodes = await db.projectNodes
      .where('projectId')
      .equals(root.projectId)
      .and((n) => n.deletedAt === null)
      .toArray();

    // BFS over active nodes only
    const toDelete: ProjectNode[] = [root];
    const queue = [root.id];
    const visited = new Set<string>([root.id]);
    while (queue.length > 0) {
      const currId = queue.shift()!;
      for (const n of allProjectNodes) {
        if (n.parentId === currId && !visited.has(n.id)) {
          visited.add(n.id);
          toDelete.push(n);
          queue.push(n.id);
        }
      }
    }

    for (const node of toDelete) {
      const nextRev = node.localRev + 1;
      changes.push({
        table: 'projectNodes',
        id: node.id,
        expectedLocalRev: nextRev,
        previousRecord: { ...node },
      });
      await db.projectNodes.put({
        ...node,
        deletedAt: nowIso,
        deleteBatchId: batchId,
        localRev: nextRev,
        updatedAt: nowIso,
      });
    }

    return root.title;
  });

  return {
    id: batchId,
    label: `Đã xóa nhánh "${title}"`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

/**
 * Executes an 8-second Undo safely:
 * - Rejects if expired (> 8s)
 * - Compares EVERY affected record's current `localRev` against `expectedLocalRev`.
 * - If a record was modified afterwards (offline local edit OR remote server pull!),
 *   skips overwriting that record and reports its id in `skippedIds`.
 */
export async function executeUndo(
  db: TideDatabase,
  snapshot: UndoSnapshot,
  nowMs: number = Date.now()
): Promise<UndoExecutionResult> {
  if (nowMs > snapshot.expiresAt) {
    return { expired: true, restoredCount: 0, skippedIds: [] };
  }

  let restoredCount = 0;
  const skippedIds: string[] = [];
  const nowIso = new Date(nowMs).toISOString();

  await db.transaction(
    'rw',
    [
      db.taskGroups,
      db.noteGroups,
      db.workItems,
      db.quickNotes,
      db.projects,
      db.projectNodes,
      db.financeTransactions,
    ],
    async () => {
      for (const change of snapshot.changes) {
        const table = db[change.table];
        const current = (await table.get(change.id)) as
          | { localRev: number; serverVersion?: number; commitSeq?: number }
          | undefined;
        if (!current || current.localRev !== change.expectedLocalRev) {
          skippedIds.push(change.id);
          continue;
        }
        const prev = change.previousRecord as Record<string, unknown>;
        await (table as { put: (item: unknown) => Promise<unknown> }).put({
          ...prev,
          ...(typeof current.serverVersion === 'number' ? { serverVersion: current.serverVersion } : {}),
          ...(typeof current.commitSeq === 'number' ? { commitSeq: current.commitSeq } : {}),
          localRev: current.localRev + 1,
          updatedAt: nowIso,
        });
        restoredCount++;
      }
    }
  );

  return { expired: false, restoredCount, skippedIds };
}

export type RestoreResult =
  | { status: 'restored'; restoredCount: number; reassignedToDefault?: boolean; originalGroupName?: string | null }
  | { status: 'needs_parent_confirm'; ancestorProjectId?: string; ancestorNodeIds: string[] }
  | { status: 'needs_new_parent' };

/**
 * Restores a soft-deleted WorkItem:
 * - If its group is soft-deleted or permanently deleted, falls back cleanly to defaultTaskGroupId
 *   while preserving `originalGroupName` for UI context.
 */
export async function restoreWorkItemFromTrash(
  db: TideDatabase,
  itemId: string
): Promise<RestoreResult> {
  const defaultGroupId = await resolveDefaultTaskGroupId(db);
  const nowIso = new Date().toISOString();

  return db.transaction('rw', [db.workItems, db.taskGroups], async () => {
    const item = await db.workItems.get(itemId);
    if (!item || item.deletedAt === null) {
      throw new Error('Mục không nằm trong Thùng rác.');
    }

    let nextGroupId = item.groupId;
    let reassignedToDefault = false;

    if (item.kind === 'task') {
      const group = item.groupId ? await db.taskGroups.get(item.groupId) : undefined;
      if (!group || group.deletedAt !== null) {
        nextGroupId = defaultGroupId;
        reassignedToDefault = true;
      }
    }

    await db.workItems.put({
      ...item,
      groupId: nextGroupId,
      deletedAt: null,
      deleteBatchId: null,
      localRev: item.localRev + 1,
      updatedAt: nowIso,
    });

    return {
      status: 'restored',
      restoredCount: 1,
      reassignedToDefault,
      originalGroupName: item.originalGroupName,
    };
  });
}

/**
 * Restores a Project & ONLY nodes deleted in the SAME `deleteBatchId` (never resurrects
 * nodes that were already deleted in an earlier batch!).
 */
export async function restoreProjectFromTrash(
  db: TideDatabase,
  projectId: string
): Promise<RestoreResult> {
  const nowIso = new Date().toISOString();
  return db.transaction('rw', [db.projects, db.projectNodes], async () => {
    const project = await db.projects.get(projectId);
    if (!project || project.deletedAt === null) {
      throw new Error('Dự án không nằm trong Thùng rác.');
    }

    const batchId = project.deleteBatchId;
    let restoredCount = 1;

    await db.projects.put({
      ...project,
      deletedAt: null,
      deleteBatchId: null,
      localRev: project.localRev + 1,
      updatedAt: nowIso,
    });

    if (batchId) {
      const sameBatchNodes = await db.projectNodes
        .where('deleteBatchId')
        .equals(batchId)
        .and((n) => n.projectId === projectId)
        .toArray();
      for (const n of sameBatchNodes) {
        await db.projectNodes.put({
          ...n,
          deletedAt: null,
          deleteBatchId: null,
          localRev: n.localRev + 1,
          updatedAt: nowIso,
        });
        restoredCount++;
      }
    }

    return { status: 'restored', restoredCount };
  });
}

/**
 * Restores a soft-deleted ProjectNode:
 * - If parent project or ancestor node is in Trash and `confirmRestoreAncestors` is false,
 *   returns `needs_parent_confirm` so the UI asks the user first!
 * - If parent project was permanently deleted (missing) and no `targetProjectId` supplied,
 *   returns `needs_new_parent` (never silently creates a ghost parent!).
 */
export async function restoreProjectNodeFromTrash(
  db: TideDatabase,
  nodeId: string,
  options?: { confirmRestoreAncestors?: boolean; targetProjectId?: string; targetParentId?: string | null }
): Promise<RestoreResult> {
  const nowIso = new Date().toISOString();

  return db.transaction('rw', [db.projects, db.projectNodes], async () => {
    const node = await db.projectNodes.get(nodeId);
    if (!node || node.deletedAt === null) {
      throw new Error('Nhánh không nằm trong Thùng rác.');
    }

    const project = await db.projects.get(node.projectId);
    const reparentingToNewProject = Boolean(
      options?.targetProjectId && options.targetProjectId !== node.projectId
    );
    if (reparentingToNewProject) {
      const targetProj = await db.projects.get(options!.targetProjectId!);
      if (!targetProj || targetProj.deletedAt !== null) {
        throw new Error('Dự án đích không hợp lệ.');
      }
    } else if (!project) {
      if (!options?.targetProjectId) {
        return { status: 'needs_new_parent' };
      }
      const targetProj = await db.projects.get(options.targetProjectId);
      if (!targetProj || targetProj.deletedAt !== null) {
        throw new Error('Dự án đích không hợp lệ.');
      }
    }

    // Collect deleted ancestor nodes in Trash (only needed when restoring into the original project)
    const deletedAncestorIds: string[] = [];
    if (!reparentingToNewProject && project) {
      let currParentId = node.parentId;
      while (currParentId) {
        const pNode = await db.projectNodes.get(currParentId);
        if (!pNode) {
          if (options?.targetProjectId === undefined && options?.targetParentId === undefined) {
            return { status: 'needs_new_parent' };
          }
          break;
        }
        if (pNode.deletedAt !== null) {
          deletedAncestorIds.push(pNode.id);
        }
        currParentId = pNode.parentId;
      }
    }

    const projectInTrash = !reparentingToNewProject && Boolean(project && project.deletedAt !== null);
    if ((projectInTrash || deletedAncestorIds.length > 0) && !options?.confirmRestoreAncestors) {
      return {
        status: 'needs_parent_confirm',
        ancestorProjectId: projectInTrash ? project?.id : undefined,
        ancestorNodeIds: deletedAncestorIds,
      };
    }

    let restoredCount = 0;

    if (projectInTrash && project) {
      await db.projects.put({
        ...project,
        deletedAt: null,
        deleteBatchId: null,
        localRev: project.localRev + 1,
        updatedAt: nowIso,
      });
      restoredCount++;
    }

    for (const ancId of deletedAncestorIds) {
      const anc = await db.projectNodes.get(ancId);
      if (anc && anc.deletedAt !== null) {
        await db.projectNodes.put({
          ...anc,
          deletedAt: null,
          deleteBatchId: null,
          localRev: anc.localRev + 1,
          updatedAt: nowIso,
        });
        restoredCount++;
      }
    }

    // Restore ONLY `node` + its strict BFS descendants sharing the SAME `deleteBatchId`
    // (never resurrect unrelated siblings that happened to share a project-level deleteBatchId!)
    let subtreeNodes: ProjectNode[];
    if (node.deleteBatchId) {
      const sameBatch = await db.projectNodes
        .where('deleteBatchId')
        .equals(node.deleteBatchId)
        .and((n) => n.projectId === node.projectId)
        .toArray();
      const childrenByParent = new Map<string, ProjectNode[]>();
      for (const n of sameBatch) {
        if (n.parentId) {
          const list = childrenByParent.get(n.parentId) ?? [];
          list.push(n);
          childrenByParent.set(n.parentId, list);
        }
      }
      const visited = new Set<string>([node.id]);
      const queue: ProjectNode[] = [node];
      subtreeNodes = [];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        subtreeNodes.push(curr);
        for (const child of childrenByParent.get(curr.id) ?? []) {
          if (!visited.has(child.id)) {
            visited.add(child.id);
            queue.push(child);
          }
        }
      }
    } else {
      subtreeNodes = [node];
    }

    const targetProjectId = options?.targetProjectId ?? node.projectId;
    for (const bn of subtreeNodes) {
      const isRootRestored = bn.id === node.id;
      await db.projectNodes.put({
        ...bn,
        projectId: targetProjectId,
        parentId:
          isRootRestored && (options?.targetParentId !== undefined || reparentingToNewProject)
            ? (options?.targetParentId ?? null)
            : bn.parentId,
        deletedAt: null,
        deleteBatchId: null,
        localRev: bn.localRev + 1,
        updatedAt: nowIso,
      });
      restoredCount++;
    }

    return { status: 'restored', restoredCount };
  });
}

/**
 * Permanently deletes a soft-deleted TaskGroup while keeping FK consistency:
 * re-points any soft-deleted workItems still referencing it to `defaultGroupId`
 * (preserving `originalGroupName` for display context) before deleting the group row.
 */
export async function hardDeleteTaskGroupFromTrash(
  db: TideDatabase,
  groupId: string
): Promise<void> {
  const defaultGroupId = await resolveDefaultTaskGroupId(db);
  const nowIso = new Date().toISOString();

  await db.transaction('rw', [db.taskGroups, db.workItems], async () => {
    const group = await db.taskGroups.get(groupId);
    if (!group || group.deletedAt === null) {
      throw new Error('Nhóm phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
    }
    if (group.isDefault) {
      throw new Error('Không thể xóa vĩnh viễn nhóm mặc định.');
    }

    const referencingItems = await db.workItems.where('groupId').equals(groupId).toArray();
    for (const item of referencingItems) {
      await db.workItems.put({
        ...item,
        groupId: defaultGroupId,
        originalGroupName: item.originalGroupName ?? group.name,
        localRev: item.localRev + 1,
        updatedAt: nowIso,
      });
    }

    await db.taskGroups.delete(groupId);
  });
}

/**
 * Permanently deletes a soft-deleted WorkItem (and its exceptions).
 */
export async function hardDeleteWorkItemFromTrash(
  db: TideDatabase,
  itemId: string
): Promise<void> {
  await db.transaction('rw', [db.workItems, db.workItemExceptions], async () => {
    const item = await db.workItems.get(itemId);
    if (!item || item.deletedAt === null) {
      throw new Error('Mục phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
    }
    await db.workItemExceptions.where('workItemId').equals(itemId).delete();
    await db.workItems.delete(itemId);
  });
}

/**
 * Permanently deletes a soft-deleted Project and all its deleted child nodes atomically.
 */
export async function hardDeleteProjectFromTrash(
  db: TideDatabase,
  projectId: string
): Promise<number> {
  return db.transaction('rw', [db.projects, db.projectNodes], async () => {
    const project = await db.projects.get(projectId);
    if (!project || project.deletedAt === null) {
      throw new Error('Dự án phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
    }
    const deletedNodeCount = await db.projectNodes.where('projectId').equals(projectId).delete();
    await db.projects.delete(projectId);
    return deletedNodeCount + 1;
  });
}

/**
 * Helper to delete a soft-deleted NoteGroup cleanly (re-pointing trashed notes to default note group).
 */
export async function hardDeleteNoteGroupFromTrash(
  db: TideDatabase,
  groupId: string
): Promise<void> {
  const defaultNoteGroupId = await resolveDefaultNoteGroupId(db);
  const nowIso = new Date().toISOString();

  await db.transaction('rw', [db.noteGroups, db.quickNotes], async () => {
    const group = await db.noteGroups.get(groupId);
    if (!group || group.deletedAt === null) {
      throw new Error('Cột phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
    }
    if (group.isDefault) {
      throw new Error('Không thể xóa vĩnh viễn cột mặc định.');
    }
    const referencingNotes = await db.quickNotes.where('groupId').equals(groupId).toArray();
    for (const note of referencingNotes) {
      await db.quickNotes.put({
        ...note,
        groupId: defaultNoteGroupId,
        originalGroupName: note.originalGroupName ?? group.name,
        localRev: note.localRev + 1,
        updatedAt: nowIso,
      });
    }
    await db.noteGroups.delete(groupId);
  });
}

/**
 * Permanently deletes a soft-deleted ProjectNode and any soft-deleted descendants in its subtree.
 */
export async function hardDeleteProjectNodeFromTrash(
  db: TideDatabase,
  nodeId: string
): Promise<number> {
  return db.transaction('rw', db.projectNodes, async () => {
    const node = await db.projectNodes.get(nodeId);
    if (!node || node.deletedAt === null) {
      throw new Error('Nhánh phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
    }
    const allInProject = await db.projectNodes.where('projectId').equals(node.projectId).toArray();
    const toDeleteIds = new Set<string>([node.id]);
    const queue = [node.id];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const n of allInProject) {
        if (n.parentId === curr && !toDeleteIds.has(n.id)) {
          toDeleteIds.add(n.id);
          queue.push(n.id);
        }
      }
    }
    await db.projectNodes.bulkDelete([...toDeleteIds]);
    return toDeleteIds.size;
  });
}

/**
 * Permanently deletes a soft-deleted FinanceTransaction (and any trashed refunds referencing it).
 */
export async function hardDeleteFinanceTransactionFromTrash(
  db: TideDatabase,
  txId: string
): Promise<number> {
  return db.transaction('rw', db.financeTransactions, async () => {
    const tx = await db.financeTransactions.get(txId);
    if (!tx || tx.deletedAt === null) {
      throw new Error('Giao dịch phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
    }
    let count = 1;
    if (tx.kind === 'expense') {
      const linked = await db.financeTransactions.where('refundOfTxId').equals(tx.id).toArray();
      if (linked.some((r) => r.deletedAt === null)) {
        throw new Error('Khoản chi vẫn có hoàn tiền đang hoạt động.');
      }
      if (linked.length > 0) {
        await db.financeTransactions.bulkDelete(linked.map((r) => r.id));
        count += linked.length;
      }
    }
    await db.financeTransactions.delete(tx.id);
    return count;
  });
}

export type { TaskGroup, QuickNote, Project, FinanceTransaction, WorkItem };
