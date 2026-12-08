import Dexie from 'dexie';
import {
  deterministicUuid,
  ensureWorkspaceDefaults,
  resolveDefaultNoteGroupId,
  resolveDefaultTaskGroupId,
  TideDatabase,
} from '../db/dexie';
import { exportBackupJson } from '../domain/backup';
import { enqueuePlannerOp } from './syncEngine';

export interface GuestPlannerSummary {
  hasData: boolean;
  customGroupCount: number;
  workItemCount: number;
  exceptionCount: number;
  noteCount: number;
  projectCount: number;
  financeTxCount: number;
  totalItems: number;
}

const EMPTY_GUEST_SUMMARY: GuestPlannerSummary = {
  hasData: false,
  customGroupCount: 0,
  workItemCount: 0,
  exceptionCount: 0,
  noteCount: 0,
  projectCount: 0,
  financeTxCount: 0,
  totalItems: 0,
};

/**
 * Checks whether an existing local-only (`tide_db_guest`) database has user-created records
 * across Planner, Quick Notes, Projects, or Finance — without creating an empty DB for new visitors.
 */
export async function inspectGuestPlannerData(): Promise<GuestPlannerSummary> {
  try {
    const exists = await Dexie.exists('tide_db_guest');
    if (!exists) return { ...EMPTY_GUEST_SUMMARY };
  } catch {
    // Fallback if Dexie.exists is unavailable in a restricted environment
  }

  const guestDb = new TideDatabase('guest');
  try {
    const [
      customGroupCount,
      workItemCount,
      exceptionCount,
      noteCount,
      projectCount,
      financeTxCount,
    ] = await Promise.all([
      guestDb.taskGroups.filter((g) => !g.isDefault && g.deletedAt === null).count(),
      guestDb.workItems.filter((w) => w.deletedAt === null).count(),
      guestDb.workItemExceptions.count(),
      guestDb.quickNotes.filter((n) => n.deletedAt === null).count(),
      guestDb.projects.filter((p) => p.deletedAt === null).count(),
      guestDb.financeTransactions.filter((t) => t.deletedAt === null).count(),
    ]);

    const totalItems = workItemCount + noteCount + projectCount + financeTxCount;
    return {
      hasData: totalItems > 0 || customGroupCount > 0,
      customGroupCount,
      workItemCount,
      exceptionCount,
      noteCount,
      projectCount,
      financeTxCount,
      totalItems,
    };
  } catch {
    return { ...EMPTY_GUEST_SUMMARY };
  } finally {
    guestDb.close();
  }
}

/**
 * Exports all records stored in the legacy local browser database (`tide_db_guest`)
 * as a standard Tide JSON v1 backup so existing users can always archive their data,
 * even before signing in.
 */
export async function exportGuestLocalBackupJson(): Promise<string> {
  const guestDb = new TideDatabase('guest');
  try {
    return await exportBackupJson(guestDb);
  } finally {
    guestDb.close();
  }
}

export interface GuestImportResult {
  importedGroups: number;
  importedItems: number;
  importedExceptions: number;
  importedNotes: number;
  importedProjects: number;
  importedFinanceTx: number;
}

/**
 * Idempotent Guest -> Authenticated Account workspace migration:
 * - Migrates Planner (task groups, work items, exceptions + enqueues cloud sync ops),
 *   Quick Notes (note groups, notes), Projects (projects, nodes), and Finance (funds, transactions, budgets).
 * - Maps every Guest record to a deterministic UUIDv5 derived from `(targetUserId, guest, entityType, sourceId)`.
 * - Maps Guest's protected default task/note groups directly into Account's protected default groups
 *   (never creates a duplicate `isDefault = true` group!).
 * - Keeps `tide_db_guest` completely untouched so retries or safety checks never lose data.
 * - Safe to retry after a mid-flight crash: identical deterministic IDs skip existing records with 0 duplicates.
 */
export async function importGuestPlannerToAccount(
  targetDb: TideDatabase,
  targetUserId: string
): Promise<GuestImportResult> {
  await ensureWorkspaceDefaults(targetDb);
  const [targetDefaultGroupId, targetDefaultNoteGroupId] = await Promise.all([
    resolveDefaultTaskGroupId(targetDb),
    resolveDefaultNoteGroupId(targetDb),
  ]);
  const guestDb = new TideDatabase('guest');

  try {
    const [
      guestGroups,
      guestItems,
      guestExceptions,
      guestNoteGroups,
      guestNotes,
      guestProjects,
      guestProjectNodes,
      guestFunds,
      guestTx,
      guestBudgets,
    ] = await Promise.all([
      guestDb.taskGroups.toArray(),
      guestDb.workItems.toArray(),
      guestDb.workItemExceptions.toArray(),
      guestDb.noteGroups.toArray(),
      guestDb.quickNotes.toArray(),
      guestDb.projects.toArray(),
      guestDb.projectNodes.toArray(),
      guestDb.financeFunds.toArray(),
      guestDb.financeTransactions.toArray(),
      guestDb.financeMonthlyBudgets.toArray(),
    ]);

    const now = new Date().toISOString();
    let importedGroups = 0;
    let importedItems = 0;
    let importedExceptions = 0;
    let importedNotes = 0;
    let importedProjects = 0;
    let importedFinanceTx = 0;

    // 1. Planner: Task Groups, Work Items, Recurrence Exceptions (enqueued for Cloud Sync)
    const groupIdMap = new Map<string, string>();
    for (const g of guestGroups) {
      if (g.isDefault) {
        groupIdMap.set(g.id, targetDefaultGroupId);
        continue;
      }
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `task_groups:${g.id}`);
      groupIdMap.set(g.id, mappedId);

      const existing = await targetDb.taskGroups.get(mappedId);
      if (!existing) {
        const nextRow = {
          ...g,
          id: mappedId,
          isDefault: false,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        };
        await targetDb.taskGroups.put(nextRow);
        await enqueuePlannerOp(targetDb, {
          commandType: 'upsert_task_group',
          entityType: 'task_groups',
          entityId: mappedId,
          baseVersion: 0,
          expectedLocalRev: 1,
          payload: nextRow,
        });
        importedGroups++;
      }
    }

    const itemIdMap = new Map<string, string>();
    for (const w of guestItems) {
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `work_items:${w.id}`);
      itemIdMap.set(w.id, mappedId);

      const existing = await targetDb.workItems.get(mappedId);
      if (!existing) {
        const mappedGroupId = w.groupId ? (groupIdMap.get(w.groupId) ?? targetDefaultGroupId) : null;
        const nextRow = {
          ...w,
          id: mappedId,
          groupId: mappedGroupId,
          seriesRootId: w.seriesRootId
            ? deterministicUuid(`${targetUserId}:guest`, `work_items:${w.seriesRootId}`)
            : null,
          splitFromId: w.splitFromId
            ? deterministicUuid(`${targetUserId}:guest`, `work_items:${w.splitFromId}`)
            : null,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        };
        await targetDb.workItems.put(nextRow);
        await enqueuePlannerOp(targetDb, {
          commandType: 'upsert_work_item',
          entityType: 'work_items',
          entityId: mappedId,
          baseVersion: 0,
          expectedLocalRev: 1,
          payload: nextRow,
        });
        importedItems++;
      }
    }

    for (const ex of guestExceptions) {
      const mappedWorkItemId = itemIdMap.get(ex.workItemId);
      if (!mappedWorkItemId) continue;
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `work_item_exceptions:${ex.id}`);
      const existing = await targetDb.workItemExceptions.get(mappedId);
      if (!existing) {
        const nextRow = {
          ...ex,
          id: mappedId,
          workItemId: mappedWorkItemId,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        };
        await targetDb.workItemExceptions.put(nextRow);
        await enqueuePlannerOp(targetDb, {
          commandType: 'upsert_work_item_exception',
          entityType: 'work_item_exceptions',
          entityId: mappedId,
          baseVersion: 0,
          expectedLocalRev: 1,
          payload: nextRow,
        });
        importedExceptions++;
      }
    }

    // 2. Quick Notes: Note Groups & Notes
    const noteGroupIdMap = new Map<string, string>();
    for (const ng of guestNoteGroups) {
      if (ng.isDefault) {
        noteGroupIdMap.set(ng.id, targetDefaultNoteGroupId);
        continue;
      }
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `note_groups:${ng.id}`);
      noteGroupIdMap.set(ng.id, mappedId);
      const existing = await targetDb.noteGroups.get(mappedId);
      if (!existing) {
        await targetDb.noteGroups.put({
          ...ng,
          id: mappedId,
          isDefault: false,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
      }
    }

    for (const note of guestNotes) {
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `quick_notes:${note.id}`);
      const existing = await targetDb.quickNotes.get(mappedId);
      if (!existing) {
        await targetDb.quickNotes.put({
          ...note,
          id: mappedId,
          groupId: noteGroupIdMap.get(note.groupId) ?? targetDefaultNoteGroupId,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
        importedNotes++;
      }
    }

    // 3. Projects & Mindmap Nodes
    const projectIdMap = new Map<string, string>();
    for (const proj of guestProjects) {
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `projects:${proj.id}`);
      projectIdMap.set(proj.id, mappedId);
      const existing = await targetDb.projects.get(mappedId);
      if (!existing) {
        await targetDb.projects.put({
          ...proj,
          id: mappedId,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
        importedProjects++;
      }
    }

    for (const node of guestProjectNodes) {
      const mappedProjectId = projectIdMap.get(node.projectId);
      if (!mappedProjectId) continue;
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `project_nodes:${node.id}`);
      const existing = await targetDb.projectNodes.get(mappedId);
      if (!existing) {
        await targetDb.projectNodes.put({
          ...node,
          id: mappedId,
          projectId: mappedProjectId,
          parentId: node.parentId
            ? deterministicUuid(`${targetUserId}:guest`, `project_nodes:${node.parentId}`)
            : null,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
      }
    }

    // 4. Finance: Funds, Transactions & Monthly Budgets
    const targetFunds = await targetDb.financeFunds.toArray();
    const targetFundByName = new Map(
      targetFunds.map((f) => [f.name.trim().toLowerCase(), f.id])
    );
    const fundIdMap = new Map<string, string>();

    for (const fund of guestFunds) {
      const matchedTargetId = targetFundByName.get(fund.name.trim().toLowerCase());
      const isDefaultEmptyFund =
        (fund.openingBalanceVnd === '0' || !fund.openingBalanceVnd) &&
        !fund.bankCode &&
        !fund.isArchived;
      if (matchedTargetId && isDefaultEmptyFund) {
        // Unmodified default-named guest fund with zero opening balance -> reuse existing account fund silently
        fundIdMap.set(fund.id, matchedTargetId);
        continue;
      }

      const mappedId = deterministicUuid(`${targetUserId}:guest`, `finance_funds:${fund.id}`);
      fundIdMap.set(fund.id, mappedId);
      const existing = await targetDb.financeFunds.get(mappedId);
      if (!existing) {
        await targetDb.financeFunds.put({
          ...fund,
          id: mappedId,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
      }
    }

    const fallbackFundId = targetFunds[0]?.id ?? '';
    for (const tx of guestTx) {
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `finance_transactions:${tx.id}`);
      const existing = await targetDb.financeTransactions.get(mappedId);
      if (!existing) {
        await targetDb.financeTransactions.put({
          ...tx,
          id: mappedId,
          fundId: fundIdMap.get(tx.fundId) ?? fallbackFundId,
          counterpartyFundId: tx.counterpartyFundId
            ? (fundIdMap.get(tx.counterpartyFundId) ?? fallbackFundId)
            : null,
          refundOfTxId: tx.refundOfTxId
            ? deterministicUuid(`${targetUserId}:guest`, `finance_transactions:${tx.refundOfTxId}`)
            : null,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
        importedFinanceTx++;
      }
    }

    const existingTargetBudgets = await targetDb.financeMonthlyBudgets.toArray();
    const existingBudgetKeys = new Set(
      existingTargetBudgets.map((b) => `${b.yearMonth}|${b.category.trim().toLowerCase()}`)
    );
    for (const budget of guestBudgets) {
      const key = `${budget.yearMonth}|${budget.category.trim().toLowerCase()}`;
      const mappedId = deterministicUuid(`${targetUserId}:guest`, `finance_budgets:${budget.id}`);
      const existing = await targetDb.financeMonthlyBudgets.get(mappedId);
      if (!existing && !existingBudgetKeys.has(key)) {
        await targetDb.financeMonthlyBudgets.put({
          ...budget,
          id: mappedId,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
        existingBudgetKeys.add(key);
      }
    }

    return {
      importedGroups,
      importedItems,
      importedExceptions,
      importedNotes,
      importedProjects,
      importedFinanceTx,
    };
  } finally {
    guestDb.close();
  }
}
