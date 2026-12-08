import { createUuid, type TideDatabase } from '../db/dexie';
import type {
  SyncConflictRecord,
  SyncOutboxItem,
  TaskGroup,
  WorkItem,
  WorkItemException,
} from '../types/models';
import {
  normalizeServerException,
  normalizeServerTaskGroup,
  normalizeServerWorkItem,
  type PlannerEntityType,
  type PlannerSyncCommand,
  type SyncTransport,
} from './syncTransport';

export interface SyncCycleSummary {
  pushedCount: number;
  pulledCommitCount: number;
  conflictsCreated: number;
  epochResetCount: number;
  authExpired: boolean;
  networkError: string | null;
}

/**
 * Enqueues a Planner mutation into durable `syncOutbox`.
 * - Coalesces consecutive unsent single-entity upserts on the same entityId
 *   (keeping original `baseVersion`, updating latest `payload` & `expectedLocalRevs`)
 *   so multiple offline edits do not self-conflict!
 */
export async function enqueuePlannerOp(
  db: TideDatabase,
  params: {
    commandType: PlannerSyncCommand['commandType'];
    entityType: PlannerEntityType;
    entityId: string;
    baseVersion: number;
    expectedLocalRev: number;
    payload: unknown;
  }
): Promise<string> {
  const now = Date.now();
  return db.transaction('rw', db.syncOutbox, async () => {
    const isCoalesceable =
      params.commandType === 'upsert_work_item' ||
      params.commandType === 'upsert_work_item_exception' ||
      params.commandType === 'upsert_task_group';

    if (isCoalesceable) {
      const queued = await db.syncOutbox
        .filter(
          (o) =>
            (o.status === 'pending' || o.status === 'retry_wait') &&
            o.commandType === params.commandType &&
            o.affectedEntities.length === 1 &&
            o.affectedEntities[0]?.entityId === params.entityId
        )
        .first();

      if (queued) {
        await db.syncOutbox.put({
          ...queued,
          payload: params.payload,
          expectedLocalRevs: {
            ...queued.expectedLocalRevs,
            [params.entityId]: params.expectedLocalRev,
          },
          status: 'pending',
          nextRetryAt: 0,
        });
        return queued.opId;
      }
    }

    // Find any earlier queued op touching the same entity to chain baseVersion updates
    const earlierOps = await db.syncOutbox
      .filter(
        (o) =>
          o.status !== 'rejected' &&
          o.affectedEntities.some((e) => e.entityId === params.entityId)
      )
      .sortBy('createdAt');
    const lastDep = earlierOps.length > 0 ? earlierOps[earlierOps.length - 1]!.opId : null;

    const opId = createUuid();
    const row: SyncOutboxItem = {
      opId,
      commandType: params.commandType,
      affectedEntities: [
        {
          entityType: params.entityType,
          entityId: params.entityId,
          baseVersion: params.baseVersion,
        },
      ],
      payload: params.payload,
      expectedLocalRevs: { [params.entityId]: params.expectedLocalRev },
      dependsOnOpId: lastDep,
      status: 'pending',
      attemptCount: 0,
      nextRetryAt: 0,
      lastError: null,
      createdAt: now,
    };
    await db.syncOutbox.put(row);
    return opId;
  });
}

/**
 * Unified consistent snapshot reload (used for new device, RESYNC_REQUIRED, and EPOCH_MISMATCH):
 * - Freezes any unsent `syncOutbox` items into durable `epochRecoveryStash` if `stashOutbox=true`.
 * - Replaces local Planner tables atomically from the consistent snapshot and updates cursor & epoch.
 */
async function applyConsistentSnapshot(
  db: TideDatabase,
  transport: SyncTransport,
  options: { stashOutbox: boolean; oldEpoch: number }
): Promise<void> {
  const snap = await transport.getWorkspaceSnapshot();
  const nowMs = Date.now();

  await db.transaction(
    'rw',
    [
      db.taskGroups,
      db.workItems,
      db.workItemExceptions,
      db.syncOutbox,
      db.epochRecoveryStash,
      db.syncCursorMeta,
    ],
    async () => {
      if (options.stashOutbox) {
        const unsent = await db.syncOutbox.toArray();
        for (const op of unsent) {
          await db.epochRecoveryStash.put({
            id: createUuid(),
            oldEpoch: options.oldEpoch,
            newEpoch: snap.workspaceEpoch,
            opId: op.opId,
            commandType: op.commandType,
            localSnapshot: op.payload,
            createdAt: nowMs,
          });
        }
        await db.syncOutbox.clear();
      }

      // Preserve localRev monotonicity across snapshot replacement
      const prevGroups = new Map((await db.taskGroups.toArray()).map((g) => [g.id, g.localRev]));
      const prevItems = new Map((await db.workItems.toArray()).map((w) => [w.id, w.localRev]));
      const prevEx = new Map((await db.workItemExceptions.toArray()).map((e) => [e.id, e.localRev]));

      await Promise.all([
        db.taskGroups.clear(),
        db.workItems.clear(),
        db.workItemExceptions.clear(),
      ]);

      for (const g of snap.tables.taskGroups) {
        await db.taskGroups.put({
          ...g,
          localRev: (prevGroups.get(g.id) ?? 0) + 1,
          lastOpId: null,
        });
      }
      for (const w of snap.tables.workItems) {
        await db.workItems.put({
          ...w,
          localRev: (prevItems.get(w.id) ?? 0) + 1,
          lastOpId: null,
        });
      }
      for (const ex of snap.tables.workItemExceptions) {
        await db.workItemExceptions.put({
          ...ex,
          localRev: (prevEx.get(ex.id) ?? 0) + 1,
          lastOpId: null,
        });
      }

      await db.syncCursorMeta.put({
        key: 'meta',
        workspaceEpoch: snap.workspaceEpoch,
        lastCommitSeq: snap.snapshotCommitSeq,
        lastSyncedAt: new Date(nowMs).toISOString(),
      });
    }
  );
}

/**
 * Executes 1 full Planner Push -> Pull sync cycle under Web Lock `tide-sync-lock`.
 * Never rolls back local IndexedDB data on network or 401 errors!
 */
export async function runPlannerSyncCycle(
  db: TideDatabase,
  transport: SyncTransport,
  nowMs: number = Date.now()
): Promise<SyncCycleSummary> {
  const execute = async (): Promise<SyncCycleSummary> => {
    const summary: SyncCycleSummary = {
      pushedCount: 0,
      pulledCommitCount: 0,
      conflictsCreated: 0,
      epochResetCount: 0,
      authExpired: false,
      networkError: null,
    };

    try {
      let cursorMeta = await db.syncCursorMeta.get('meta');
      if (!cursorMeta || cursorMeta.lastSyncedAt === null) {
        const init = await transport.ensureDefaults();
        // Reconcile ALL local default task groups (and any duplicates created pre-fix) to server's defaultTaskGroupId
        await db.transaction('rw', [db.taskGroups, db.workItems, db.syncOutbox, db.syncCursorMeta], async () => {
          const allLocalDefaults = await db.taskGroups.filter((g) => g.isDefault).toArray();
          const staleDefaultIds = allLocalDefaults
            .map((g) => g.id)
            .filter((id) => id !== init.defaultTaskGroupId);

          const serverDefExists = await db.taskGroups.get(init.defaultTaskGroupId);
          if (!serverDefExists) {
            const template = allLocalDefaults[0];
            await db.taskGroups.put({
              id: init.defaultTaskGroupId,
              name: template?.name ?? 'Cá nhân',
              color: template?.color ?? '#2563eb',
              sortOrder: 0,
              isDefault: true,
              serverVersion: 1,
              commitSeq: 0,
              localRev: 1,
              lastOpId: null,
              deletedAt: null,
              deleteBatchId: null,
              updatedAt: new Date().toISOString(),
            });
          }

          for (const oldDefId of staleDefaultIds) {
            const itemsInOldDef = await db.workItems.where('groupId').equals(oldDefId).toArray();
            for (const item of itemsInOldDef) {
              await db.workItems.put({ ...item, groupId: init.defaultTaskGroupId });
            }
            const outboxRows = await db.syncOutbox.toArray();
            for (const op of outboxRows) {
              const p = op.payload as Record<string, unknown> | null;
              if (p && p.groupId === oldDefId) {
                await db.syncOutbox.put({ ...op, payload: { ...p, groupId: init.defaultTaskGroupId } });
              }
            }
            await db.taskGroups.delete(oldDefId);
          }

          cursorMeta = {
            key: 'meta',
            workspaceEpoch: cursorMeta ? cursorMeta.workspaceEpoch : init.workspaceEpoch,
            lastCommitSeq: cursorMeta?.lastCommitSeq ?? 0,
            lastSyncedAt: cursorMeta?.lastSyncedAt ?? null,
          };
          await db.syncCursorMeta.put(cursorMeta);
        });
      }
      cursorMeta = (await db.syncCursorMeta.get('meta'))!;

      // Auto-repair legacy local starter groups (created before serverVersion=0 fix) that never synced
      const unsyncedStarterGroups = await db.taskGroups
        .filter((g) => !g.isDefault && g.commitSeq === 0 && g.serverVersion === 1)
        .toArray();
      for (const ug of unsyncedStarterGroups) {
        await db.taskGroups.put({ ...ug, serverVersion: 0 });
      }
      // Also repair any pending outbox upsert_task_group op targeting those unsynced starter groups
      if (unsyncedStarterGroups.length > 0) {
        const unsyncedIds = new Set(unsyncedStarterGroups.map((g) => g.id));
        const pendingGroupOps = await db.syncOutbox
          .filter((o) => o.commandType === 'upsert_task_group')
          .toArray();
        for (const op of pendingGroupOps) {
          const ent = op.affectedEntities[0];
          if (ent && unsyncedIds.has(ent.entityId) && ent.baseVersion === 1) {
            await db.syncOutbox.put({
              ...op,
              affectedEntities: [{ ...ent, baseVersion: 0 }],
            });
          }
        }
      }

      // Also clean up any stray duplicate default groups created before this fix
      const duplicateDefaults = await db.taskGroups.filter((g) => g.isDefault && g.deletedAt === null).toArray();
      if (duplicateDefaults.length > 1) {
        const init = await transport.ensureDefaults();
        for (const d of duplicateDefaults) {
          if (d.id === init.defaultTaskGroupId) continue;
          const items = await db.workItems.where('groupId').equals(d.id).toArray();
          for (const item of items) {
            await db.workItems.put({ ...item, groupId: init.defaultTaskGroupId });
          }
          await db.taskGroups.delete(d.id);
        }
      }

      // Ensure any custom taskGroup referenced by pending work_items is queued before the work_item
      const existingOutboxOps = await db.syncOutbox.toArray();
      const queuedGroupIds = new Set(
        existingOutboxOps
          .filter((o) => o.commandType === 'upsert_task_group')
          .map((o) => o.affectedEntities[0]?.entityId)
      );
      const referencedGroupIds = new Set(
        existingOutboxOps
          .filter((o) => o.commandType === 'upsert_work_item')
          .map((o) => (o.payload as Record<string, unknown> | null)?.groupId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      );
      for (const refGroupId of referencedGroupIds) {
        if (queuedGroupIds.has(refGroupId)) continue;
        const grp = await db.taskGroups.get(refGroupId);
        if (grp && !grp.isDefault && grp.deletedAt === null && grp.commitSeq === 0) {
          await enqueuePlannerOp(db, {
            commandType: 'upsert_task_group',
            entityType: 'task_groups',
            entityId: grp.id,
            baseVersion: 0,
            expectedLocalRev: grp.localRev,
            payload: grp,
          });
        }
      }

      // ---- PHASE A: PUSH PENDING OUTBOX ----
      const dueOps = (await db.syncOutbox.orderBy('createdAt').toArray())
        .filter((o) => (o.status === 'pending' || o.status === 'retry_wait') && o.nextRetryAt <= nowMs)
        // Always push task_groups before work_items before exceptions so FKs satisfy cleanly!
        .sort((a, b) => {
          const rank = (t: string) =>
            t === 'upsert_task_group' ? 0 : t === 'upsert_work_item' ? 1 : t === 'upsert_work_item_exception' ? 2 : 3;
          return rank(a.commandType) - rank(b.commandType) || a.createdAt - b.createdAt;
        });

      for (const op of dueOps) {
        // Re-read fresh op (baseVersion may have been updated by an earlier op in this loop)
        const freshOp = await db.syncOutbox.get(op.opId);
        if (!freshOp) continue;
        const primary = freshOp.affectedEntities[0];
        if (!primary) continue;

        const cmd: PlannerSyncCommand =
          freshOp.commandType === 'delete_task_group_and_reassign'
            ? {
                commandType: 'delete_task_group_and_reassign',
                opId: freshOp.opId,
                opCreatedAt: new Date(freshOp.createdAt).toISOString(),
                expectedEpoch: cursorMeta.workspaceEpoch,
                groupId: primary.entityId,
                baseVersion: primary.baseVersion,
              }
            : ({
                commandType: freshOp.commandType,
                opId: freshOp.opId,
                opCreatedAt: new Date(freshOp.createdAt).toISOString(),
                expectedEpoch: cursorMeta.workspaceEpoch,
                baseVersion: primary.baseVersion,
                payload: freshOp.payload,
              } as PlannerSyncCommand);

        let res;
        try {
          res = await transport.pushCommand(cmd);
        } catch (err) {
          // Network/transient failure: NEVER rollback local IndexedDB; schedule exponential backoff!
          const nextAttempt = freshOp.attemptCount + 1;
          const backoffMs = Math.min(60_000, 2_000 * Math.pow(2, nextAttempt - 1));
          await db.syncOutbox.put({
            ...freshOp,
            status: 'retry_wait',
            attemptCount: nextAttempt,
            nextRetryAt: nowMs + backoffMs,
            lastError: err instanceof Error ? err.message : 'Lỗi mạng',
          });
          summary.networkError = err instanceof Error ? err.message : 'Lỗi mạng';
          return summary;
        }

        if (res.status === 'AUTH_EXPIRED') {
          summary.authExpired = true;
          return summary;
        }

        if (res.status === 'EPOCH_MISMATCH') {
          await applyConsistentSnapshot(db, transport, {
            stashOutbox: true,
            oldEpoch: cursorMeta.workspaceEpoch,
          });
          summary.epochResetCount += 1;
          return summary;
        }

        if (res.status === 'RETRY_WINDOW_EXPIRED_RECONCILE') {
          // Move to conflict/reconciliation queue without guessing whether earlier op succeeded
          await db.transaction('rw', [db.syncOutbox, db.syncConflicts], async () => {
            await db.syncConflicts.put({
              conflictId: createUuid(),
              entityType: primary.entityType,
              entityId: primary.entityId,
              conflictKind: 'edit_edit',
              baseVersion: primary.baseVersion,
              serverVersion: 0,
              serverSnapshot: null,
              localSnapshot: freshOp.payload,
              status: 'open',
              createdAt: nowMs,
            });
            await db.syncOutbox.delete(freshOp.opId);
          });
          summary.conflictsCreated += 1;
          continue;
        }

        if (res.status === 'REJECTED') {
          await db.syncOutbox.put({
            ...freshOp,
            status: 'rejected',
            lastError: res.message,
          });
          continue;
        }

        if (res.status === 'CONFLICT') {
          await db.transaction(
            'rw',
            [db.taskGroups, db.workItems, db.workItemExceptions, db.syncOutbox, db.syncConflicts],
            async () => {
              // Keep server snapshot in live table (bumping localRev); for edit_delete keep deleted state!
              if (res.serverSnapshot) {
                if (res.entityType === 'task_groups') {
                  const norm = normalizeServerTaskGroup(res.serverSnapshot);
                  const cur = await db.taskGroups.get(norm.id);
                  await db.taskGroups.put({ ...norm, localRev: (cur?.localRev ?? 0) + 1, lastOpId: null });
                } else if (res.entityType === 'work_items') {
                  const norm = normalizeServerWorkItem(res.serverSnapshot);
                  const cur = await db.workItems.get(norm.id);
                  await db.workItems.put({ ...norm, localRev: (cur?.localRev ?? 0) + 1, lastOpId: null });
                } else if (res.entityType === 'work_item_exceptions') {
                  const norm = normalizeServerException(res.serverSnapshot);
                  const cur = await db.workItemExceptions.get(norm.id);
                  await db.workItemExceptions.put({ ...norm, localRev: (cur?.localRev ?? 0) + 1, lastOpId: null });
                }
              }

              await db.syncConflicts.put({
                conflictId: createUuid(),
                entityType: res.entityType,
                entityId: res.entityId,
                conflictKind: res.conflictKind,
                baseVersion: primary.baseVersion,
                serverVersion: res.serverVersion,
                serverSnapshot: res.serverSnapshot,
                localSnapshot: freshOp.payload,
                status: 'open',
                createdAt: nowMs,
              });

              // Remove ONLY this conflicting op so other pending ops keep syncing!
              await db.syncOutbox.delete(freshOp.opId);
            }
          );
          summary.conflictsCreated += 1;
          continue;
        }

        // status === 'OK': Update serverVersion guarded by localRev & advance dependent ops' baseVersion
        await db.transaction(
          'rw',
          [db.taskGroups, db.workItems, db.workItemExceptions, db.syncOutbox],
          async () => {
            for (const [id, nextServerVer] of Object.entries(res.versions)) {
              const expectedRev = freshOp.expectedLocalRevs[id];
              if (primary.entityType === 'work_items' || (await db.workItems.get(id))) {
                const cur = await db.workItems.get(id);
                if (cur) {
                  // Late ack guard: even if cur.localRev > expectedRev, keep newer local payload and only advance serverVersion!
                  await db.workItems.put({
                    ...cur,
                    serverVersion: nextServerVer,
                    commitSeq: res.commitSeq,
                    lastOpId: expectedRev !== undefined && cur.localRev > expectedRev ? cur.lastOpId : null,
                  });
                }
              }
              const curGrp = await db.taskGroups.get(id);
              if (curGrp) {
                await db.taskGroups.put({ ...curGrp, serverVersion: nextServerVer, commitSeq: res.commitSeq });
              }
              const curEx = await db.workItemExceptions.get(id);
              if (curEx) {
                await db.workItemExceptions.put({ ...curEx, serverVersion: nextServerVer, commitSeq: res.commitSeq });
              }

              // Update baseVersion of any dependent queued ops for this id
              const dependents = await db.syncOutbox
                .filter((o) => o.opId !== freshOp.opId && o.affectedEntities.some((e) => e.entityId === id))
                .toArray();
              for (const dep of dependents) {
                await db.syncOutbox.put({
                  ...dep,
                  dependsOnOpId: dep.dependsOnOpId === freshOp.opId ? null : dep.dependsOnOpId,
                  affectedEntities: dep.affectedEntities.map((e) =>
                    e.entityId === id ? { ...e, baseVersion: nextServerVer } : e
                  ),
                });
              }
            }
            await db.syncOutbox.delete(freshOp.opId);
          }
        );
        summary.pushedCount += 1;
      }

      // ---- PHASE B: PULL DELTA BY COMPLETE COMMIT_SEQ ----
      cursorMeta = (await db.syncCursorMeta.get('meta')) ?? cursorMeta;
      let hasMore = true;
      let safetyPages = 0;

      while (hasMore && safetyPages < 20) {
        safetyPages += 1;
        let pullRes;
        try {
          pullRes = await transport.pullChanges(cursorMeta.lastCommitSeq, cursorMeta.workspaceEpoch, 50);
        } catch (err) {
          summary.networkError = err instanceof Error ? err.message : 'Lỗi mạng khi tải thay đổi';
          return summary;
        }

        if (pullRes.status === 'AUTH_EXPIRED') {
          summary.authExpired = true;
          return summary;
        }

        if (pullRes.status === 'EPOCH_MISMATCH' || pullRes.status === 'RESYNC_REQUIRED') {
          await applyConsistentSnapshot(db, transport, {
            stashOutbox: pullRes.status === 'EPOCH_MISMATCH',
            oldEpoch: cursorMeta.workspaceEpoch,
          });
          summary.epochResetCount += 1;
          return summary;
        }

        if (pullRes.commits.length > 0) {
          const pendingEntityIds = new Set(
            (await db.syncOutbox.toArray())
              .filter((o) => o.status === 'pending' || o.status === 'syncing' || o.status === 'retry_wait')
              .flatMap((o) => o.affectedEntities.map((e) => e.entityId))
          );

          await db.transaction(
            'rw',
            [db.taskGroups, db.workItems, db.workItemExceptions, db.syncCursorMeta],
            async () => {
              for (const commit of pullRes.commits) {
                for (const entry of commit.entries) {
                  if (entry.op === 'tombstone' && entry.entityId) {
                    if (pendingEntityIds.has(entry.entityId)) continue;
                    if (entry.entityType === 'task_groups') await db.taskGroups.delete(entry.entityId);
                    else if (entry.entityType === 'work_items') await db.workItems.delete(entry.entityId);
                    else if (entry.entityType === 'work_item_exceptions') await db.workItemExceptions.delete(entry.entityId);
                    continue;
                  }

                  if (entry.op === 'upsert' && entry.row) {
                    const rowId = String(entry.row.id);
                    // Never clobber an entity that still has an unsent local op in syncOutbox!
                    if (pendingEntityIds.has(rowId)) continue;

                    if (entry.entityType === 'task_groups') {
                      const norm = normalizeServerTaskGroup(entry.row);
                      const cur = await db.taskGroups.get(norm.id);
                      if (!cur || norm.serverVersion >= cur.serverVersion) {
                        await db.taskGroups.put({
                          ...norm,
                          localRev: (cur?.localRev ?? 0) + 1, // v4.1: remote updates bump localRev!
                          lastOpId: null,
                        });
                      }
                    } else if (entry.entityType === 'work_items') {
                      const norm = normalizeServerWorkItem(entry.row);
                      const cur = await db.workItems.get(norm.id);
                      if (!cur || norm.serverVersion >= cur.serverVersion) {
                        await db.workItems.put({
                          ...norm,
                          localRev: (cur?.localRev ?? 0) + 1, // v4.1: remote updates bump localRev!
                          lastOpId: null,
                        });
                      }
                    } else if (entry.entityType === 'work_item_exceptions') {
                      const norm = normalizeServerException(entry.row);
                      const cur = await db.workItemExceptions.get(norm.id);
                      if (!cur || norm.serverVersion >= cur.serverVersion) {
                        await db.workItemExceptions.put({
                          ...norm,
                          localRev: (cur?.localRev ?? 0) + 1,
                          lastOpId: null,
                        });
                      }
                    }
                  }
                }
                summary.pulledCommitCount += 1;
              }

              cursorMeta = {
                key: 'meta',
                workspaceEpoch: pullRes.workspaceEpoch,
                lastCommitSeq: pullRes.nextCursor,
                lastSyncedAt: new Date(nowMs).toISOString(),
              };
              await db.syncCursorMeta.put(cursorMeta);
            }
          );
        } else {
          await db.syncCursorMeta.put({
            ...cursorMeta,
            lastSyncedAt: new Date(nowMs).toISOString(),
          });
        }

        hasMore = pullRes.hasMore;
      }

      return summary;
    } catch (err) {
      summary.networkError = err instanceof Error ? err.message : 'Lỗi đồng bộ';
      return summary;
    }
  };

  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('tide-sync-lock', { ifAvailable: true }, async (lock) => {
      if (!lock) {
        return {
          pushedCount: 0,
          pulledCommitCount: 0,
          conflictsCreated: 0,
          epochResetCount: 0,
          authExpired: false,
          networkError: null,
        };
      }
      return execute();
    });
  }

  return execute();
}

/**
 * Resolves an open SyncConflict explicitly chosen by the user.
 */
export async function resolveSyncConflict(
  db: TideDatabase,
  conflictId: string,
  resolution: 'keep_server' | 'apply_local' | 'fork_copy'
): Promise<void> {
  const conflict = await db.syncConflicts.get(conflictId);
  if (!conflict || conflict.status === 'resolved') return;

  const now = new Date().toISOString();

  if (resolution === 'keep_server') {
    await db.syncConflicts.put({ ...conflict, status: 'resolved' });
    return;
  }

  if (conflict.entityType === 'work_items') {
    const localSnap = conflict.localSnapshot as Partial<WorkItem>;
    const currentLive = await db.workItems.get(conflict.entityId);
    const activeDefaultGroup = await db.taskGroups.filter((g) => g.isDefault && g.deletedAt === null).first();
    const rawGroupId = localSnap.groupId ?? currentLive?.groupId ?? null;
    const validGroup = rawGroupId ? await db.taskGroups.get(rawGroupId) : undefined;
    const safeGroupId =
      (localSnap.kind ?? currentLive?.kind) === 'task'
        ? (validGroup && validGroup.deletedAt === null ? validGroup.id : (activeDefaultGroup?.id ?? rawGroupId))
        : null;

    if (resolution === 'apply_local') {
      const baseVer = conflict.serverVersion;
      const restored: WorkItem = {
        ...(currentLive ?? (localSnap as WorkItem)),
        ...localSnap,
        id: conflict.entityId,
        groupId: safeGroupId,
        deletedAt: null, // explicit restore if edit_delete
        deleteBatchId: null,
        serverVersion: baseVer,
        localRev: (currentLive?.localRev ?? 0) + 1,
        updatedAt: now,
      };
      await db.workItems.put(restored);
      await enqueuePlannerOp(db, {
        commandType: 'upsert_work_item',
        entityType: 'work_items',
        entityId: restored.id,
        baseVersion: baseVer,
        expectedLocalRev: restored.localRev,
        payload: restored,
      });
    } else if (resolution === 'fork_copy') {
      const forkedId = createUuid();
      const forked: WorkItem = {
        ...(localSnap as WorkItem),
        id: forkedId,
        groupId: safeGroupId,
        title: `${localSnap.title ?? 'Bản sao'} (Bản máy)`,
        deletedAt: null,
        deleteBatchId: null,
        serverVersion: 0,
        commitSeq: 0,
        localRev: 1,
        lastOpId: null,
        updatedAt: now,
      };
      await db.workItems.put(forked);
      await enqueuePlannerOp(db, {
        commandType: 'upsert_work_item',
        entityType: 'work_items',
        entityId: forked.id,
        baseVersion: 0,
        expectedLocalRev: 1,
        payload: forked,
      });
    }
  } else if (conflict.entityType === 'task_groups') {
    const localSnap = conflict.localSnapshot as Partial<TaskGroup>;
    const currentLive = await db.taskGroups.get(conflict.entityId);
    if (resolution === 'apply_local') {
      const baseVer = conflict.serverVersion;
      const restored: TaskGroup = {
        ...(currentLive ?? (localSnap as TaskGroup)),
        ...localSnap,
        id: conflict.entityId,
        isDefault: currentLive?.isDefault ?? false,
        deletedAt: null,
        deleteBatchId: null,
        serverVersion: baseVer,
        localRev: (currentLive?.localRev ?? 0) + 1,
        updatedAt: now,
      };
      await db.taskGroups.put(restored);
      await enqueuePlannerOp(db, {
        commandType: 'upsert_task_group',
        entityType: 'task_groups',
        entityId: restored.id,
        baseVersion: baseVer,
        expectedLocalRev: restored.localRev,
        payload: restored,
      });
    }
  } else if (conflict.entityType === 'work_item_exceptions') {
    const localSnap = conflict.localSnapshot as Partial<WorkItemException>;
    const currentLive = await db.workItemExceptions.get(conflict.entityId);
    if (resolution === 'apply_local') {
      const baseVer = conflict.serverVersion;
      const restored: WorkItemException = {
        ...(currentLive ?? (localSnap as WorkItemException)),
        ...localSnap,
        id: conflict.entityId,
        serverVersion: baseVer,
        localRev: (currentLive?.localRev ?? 0) + 1,
        updatedAt: now,
      };
      await db.workItemExceptions.put(restored);
      await enqueuePlannerOp(db, {
        commandType: 'upsert_work_item_exception',
        entityType: 'work_item_exceptions',
        entityId: restored.id,
        baseVersion: baseVer,
        expectedLocalRev: restored.localRev,
        payload: restored,
      });
    }
  }

  await db.syncConflicts.put({ ...conflict, status: 'resolved' });
}

export type { SyncConflictRecord };
