import {
  deterministicUuid,
  ensureWorkspaceDefaults,
  resolveDefaultTaskGroupId,
  TideDatabase,
} from '../db/dexie';
import { enqueuePlannerOp } from './syncEngine';

export interface GuestPlannerSummary {
  hasData: boolean;
  customGroupCount: number;
  workItemCount: number;
  exceptionCount: number;
}

export async function inspectGuestPlannerData(): Promise<GuestPlannerSummary> {
  const guestDb = new TideDatabase('guest');
  try {
    const [groups, items, exceptions] = await Promise.all([
      guestDb.taskGroups.filter((g) => !g.isDefault && g.deletedAt === null).count(),
      guestDb.workItems.filter((w) => w.deletedAt === null).count(),
      guestDb.workItemExceptions.count(),
    ]);
    return {
      hasData: items > 0,
      customGroupCount: groups,
      workItemCount: items,
      exceptionCount: exceptions,
    };
  } finally {
    guestDb.close();
  }
}

/**
 * Idempotent Guest -> Authenticated Account Planner migration:
 * - Maps every Guest record to a deterministic UUIDv5 derived from `(targetUserId, guest, entityType, sourceId)`.
 * - Maps Guest's protected default group items directly into Account's protected `defaultTaskGroupId`
 *   (never creates a duplicate `isDefault = true` group!).
 * - Keeps `tide_db_guest` completely untouched until all records are durably enqueued & committed!
 * - Safe to retry after a mid-flight crash: identical deterministic IDs skip existing records with 0 duplicates.
 */
export async function importGuestPlannerToAccount(
  targetDb: TideDatabase,
  targetUserId: string
): Promise<{ importedGroups: number; importedItems: number; importedExceptions: number }> {
  await ensureWorkspaceDefaults(targetDb);
  const targetDefaultGroupId = await resolveDefaultTaskGroupId(targetDb);
  const guestDb = new TideDatabase('guest');

  try {
    const [guestGroups, guestItems, guestExceptions] = await Promise.all([
      guestDb.taskGroups.toArray(),
      guestDb.workItems.toArray(),
      guestDb.workItemExceptions.toArray(),
    ]);

    const groupIdMap = new Map<string, string>();
    let importedGroups = 0;
    let importedItems = 0;
    let importedExceptions = 0;
    const now = new Date().toISOString();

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
          seriesRootId: w.seriesRootId ? deterministicUuid(`${targetUserId}:guest`, `work_items:${w.seriesRootId}`) : null,
          splitFromId: w.splitFromId ? deterministicUuid(`${targetUserId}:guest`, `work_items:${w.splitFromId}`) : null,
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

    return { importedGroups, importedItems, importedExceptions };
  } finally {
    guestDb.close();
  }
}
