import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createUuid,
  ensureWorkspaceDefaults,
  getDefaultTaskGroupId,
  TideDatabase,
} from '../../db/dexie';
import {
  enqueuePlannerOp,
  resolveSyncConflict,
  runPlannerSyncCycle,
} from '../../lib/syncEngine';
import { MockCloudSyncTransport } from '../../lib/syncTransport';
import {
  exportGuestLocalBackupJson,
  importGuestPlannerToAccount,
  inspectGuestPlannerData,
} from '../../lib/guestImport';
import { upsertOccurrenceException } from '../recurrence';
import type { TaskGroup, WorkItem } from '../../types/models';

const openedDbs: TideDatabase[] = [];

async function makeDeviceDb(namespace: string): Promise<TideDatabase> {
  const db = new TideDatabase(namespace);
  openedDbs.push(db);
  await ensureWorkspaceDefaults(db);
  return db;
}

afterEach(async () => {
  while (openedDbs.length > 0) {
    const db = openedDbs.pop()!;
    db.close();
    await db.delete();
  }
});

function buildTask(groupId: string, overrides: Partial<WorkItem>): WorkItem {
  const now = new Date().toISOString();
  return {
    id: createUuid(),
    kind: 'task',
    groupId,
    originalGroupName: null,
    title: 'Việc đồng bộ',
    notes: '',
    anchorDate: '2026-12-03',
    anchorDay: 3,
    dueDate: '2026-12-03',
    dueTime: null,
    seriesEndDate: null,
    seriesRootId: null,
    splitFromId: null,
    advanceAlerts: [],
    recurrenceRule: null,
    isImportant: false,
    completed: false,
    completedAt: null,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
    ...overrides,
  };
}

describe('Phase 4: Two-Device Planner Cloud Sync, Conflicts, Offline Durability & Guest Import', () => {
  it('syncs task creation + single-occurrence recurring edit cleanly from Device A to Device B', async () => {
    const nsA = `devA_${Math.random().toString(36).slice(2)}`;
    const nsB = `devB_${Math.random().toString(36).slice(2)}`;
    const devA = await makeDeviceDb(nsA);
    const devB = await makeDeviceDb(nsB);

    const sharedDefGroup = getDefaultTaskGroupId(nsA);
    const cloud = new MockCloudSyncTransport(sharedDefGroup);

    // Ensure Device B also knows the shared default group
    const defGrpRow = (await devA.taskGroups.get(sharedDefGroup))!;
    await devB.taskGroups.put({ ...defGrpRow });

    // Device A creates a daily recurring task + edits Dec 4 occurrence ("Chỉ lần này")
    const recurring = buildTask(sharedDefGroup, {
      title: 'Đọc sách 20 phút',
      recurrenceRule: { freq: 'daily', interval: 1 },
    });
    await devA.workItems.put(recurring);
    await enqueuePlannerOp(devA, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: recurring.id,
      baseVersion: 0,
      expectedLocalRev: 1,
      payload: recurring,
    });

    const ex = await upsertOccurrenceException(devA, recurring.id, '2026-12-04', {
      overrideTitle: 'Đọc sách chương 2',
      completed: true,
    });
    await enqueuePlannerOp(devA, {
      commandType: 'upsert_work_item_exception',
      entityType: 'work_item_exceptions',
      entityId: ex.id,
      baseVersion: 0,
      expectedLocalRev: ex.localRev,
      payload: ex,
    });

    const pushA = await runPlannerSyncCycle(devA, cloud);
    expect(pushA.pushedCount).toBe(2);
    expect(await devA.syncOutbox.count()).toBe(0);

    // Device B pulls delta commits and receives both the recurring task and its exception
    const pullB = await runPlannerSyncCycle(devB, cloud);
    expect(pullB.pulledCommitCount).toBe(2);
    const syncedItemB = await devB.workItems.get(recurring.id);
    const syncedExB = await devB.workItemExceptions.get(ex.id);
    expect(syncedItemB?.title).toBe('Đọc sách 20 phút');
    expect(syncedItemB?.serverVersion).toBe(1);
    expect(syncedExB?.overrideTitle).toBe('Đọc sách chương 2');
    expect(syncedExB?.completed).toBe(true);
  });

  it('handles edit_edit conflict without blocking unrelated ops, and resolves via keep_server / apply_local / fork_copy', async () => {
    const nsA = `eeA_${Math.random().toString(36).slice(2)}`;
    const nsB = `eeB_${Math.random().toString(36).slice(2)}`;
    const devA = await makeDeviceDb(nsA);
    const devB = await makeDeviceDb(nsB);
    const defGroup = getDefaultTaskGroupId(nsA);
    const cloud = new MockCloudSyncTransport(defGroup);

    // Seed shared task v1 on both devices
    const task = buildTask(defGroup, { title: 'Bản gốc' });
    await devA.workItems.put(task);
    await enqueuePlannerOp(devA, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: 0,
      expectedLocalRev: 1,
      payload: task,
    });
    await runPlannerSyncCycle(devA, cloud);
    await runPlannerSyncCycle(devB, cloud);

    // Both devices go offline and edit the SAME task; Device B ALSO creates an unrelated task!
    const aCur = (await devA.workItems.get(task.id))!;
    const aEdit = { ...aCur, title: 'Sửa trên Máy A', localRev: aCur.localRev + 1 };
    await devA.workItems.put(aEdit);
    await enqueuePlannerOp(devA, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: aCur.serverVersion,
      expectedLocalRev: aEdit.localRev,
      payload: aEdit,
    });

    const bCur = (await devB.workItems.get(task.id))!;
    const bEdit = { ...bCur, title: 'Sửa trên Máy B', localRev: bCur.localRev + 1 };
    await devB.workItems.put(bEdit);
    await enqueuePlannerOp(devB, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: bCur.serverVersion,
      expectedLocalRev: bEdit.localRev,
      payload: bEdit,
    });

    const unrelated = buildTask(defGroup, { title: 'Việc độc lập trên B' });
    await devB.workItems.put(unrelated);
    await enqueuePlannerOp(devB, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: unrelated.id,
      baseVersion: 0,
      expectedLocalRev: 1,
      payload: unrelated,
    });

    // Device A syncs first -> serverVersion = 2
    await runPlannerSyncCycle(devA, cloud);

    // Device B syncs -> gets edit_edit conflict on `task`, YET `unrelated` STILL pushes cleanly!
    const syncB = await runPlannerSyncCycle(devB, cloud);
    expect(syncB.conflictsCreated).toBe(1);
    expect(syncB.pushedCount).toBe(1);
    expect(cloud.workItems.get(unrelated.id)?.title).toBe('Việc độc lập trên B');

    // Live table on B holds server snapshot ("Sửa trên Máy A"), while B's edit is in syncConflicts
    expect((await devB.workItems.get(task.id))?.title).toBe('Sửa trên Máy A');
    const conflicts = await devB.syncConflicts.toArray();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.conflictKind).toBe('edit_edit');

    // User resolves conflict by forking a copy
    await resolveSyncConflict(devB, conflicts[0]!.conflictId, 'fork_copy');
    await runPlannerSyncCycle(devB, cloud);
    expect(cloud.workItems.size).toBe(3);
  });

  it('handles edit_delete conflict by preserving server deletion (never auto-resurrects) and allowing explicit restore', async () => {
    const nsA = `edA_${Math.random().toString(36).slice(2)}`;
    const nsB = `edB_${Math.random().toString(36).slice(2)}`;
    const devA = await makeDeviceDb(nsA);
    const devB = await makeDeviceDb(nsB);
    const defGroup = getDefaultTaskGroupId(nsA);
    const cloud = new MockCloudSyncTransport(defGroup);

    const task = buildTask(defGroup, { title: 'Việc sẽ bị xóa' });
    await devA.workItems.put(task);
    await enqueuePlannerOp(devA, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: 0,
      expectedLocalRev: 1,
      payload: task,
    });
    await runPlannerSyncCycle(devA, cloud);
    await runPlannerSyncCycle(devB, cloud);

    // Device A soft-deletes task and syncs
    const aCur = (await devA.workItems.get(task.id))!;
    const aDel = { ...aCur, deletedAt: new Date().toISOString(), localRev: aCur.localRev + 1 };
    await devA.workItems.put(aDel);
    await enqueuePlannerOp(devA, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: aCur.serverVersion,
      expectedLocalRev: aDel.localRev,
      payload: aDel,
    });
    await runPlannerSyncCycle(devA, cloud);

    // Device B edits offline and syncs -> receives edit_delete conflict
    const bCur = (await devB.workItems.get(task.id))!;
    const bEdit = { ...bCur, title: 'Sửa khi máy kia đã xóa', localRev: bCur.localRev + 1 };
    await devB.workItems.put(bEdit);
    await enqueuePlannerOp(devB, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: bCur.serverVersion,
      expectedLocalRev: bEdit.localRev,
      payload: bEdit,
    });

    const syncB = await runPlannerSyncCycle(devB, cloud);
    expect(syncB.conflictsCreated).toBe(1);
    // Live state on B MUST stay deleted (no auto-resurrection!)
    expect((await devB.workItems.get(task.id))?.deletedAt).not.toBeNull();
    const conflict = (await devB.syncConflicts.toArray())[0]!;
    expect(conflict.conflictKind).toBe('edit_delete');

    // Explicit user action "Khôi phục kèm bản sửa này" restores it cleanly and pushes v3
    await resolveSyncConflict(devB, conflict.conflictId, 'apply_local');
    await runPlannerSyncCycle(devB, cloud);
    expect(cloud.workItems.get(task.id)?.deletedAt).toBeNull();
    expect(cloud.workItems.get(task.id)?.title).toBe('Sửa khi máy kia đã xóa');
  });

  it('preserves offline outbox across DB close/reopen, coalesces multiple edits, and stashes unsent ops on EPOCH_MISMATCH', async () => {
    const ns = `off_${Math.random().toString(36).slice(2)}`;
    const db1 = new TideDatabase(ns);
    await ensureWorkspaceDefaults(db1);
    const defGroup = getDefaultTaskGroupId(ns);
    const cloud = new MockCloudSyncTransport(defGroup);
    cloud.simulateNetworkError = true;

    // 3 offline edits on the same new task -> coalesced into 1 pending op with latest payload
    const task = buildTask(defGroup, { title: 'Nháp 1' });
    await db1.workItems.put(task);
    await enqueuePlannerOp(db1, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: 0,
      expectedLocalRev: 1,
      payload: task,
    });
    const edit2 = { ...task, title: 'Nháp 2', localRev: 2 };
    await db1.workItems.put(edit2);
    await enqueuePlannerOp(db1, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: 0,
      expectedLocalRev: 2,
      payload: edit2,
    });
    const edit3 = { ...task, title: 'Nháp 3 cuối cùng', localRev: 3 };
    await db1.workItems.put(edit3);
    await enqueuePlannerOp(db1, {
      commandType: 'upsert_work_item',
      entityType: 'work_items',
      entityId: task.id,
      baseVersion: 0,
      expectedLocalRev: 3,
      payload: edit3,
    });

    // Offline push fails -> NEVER rolls back local IndexedDB!
    const failRes = await runPlannerSyncCycle(db1, cloud, 1_000_000);
    expect(failRes.networkError).not.toBeNull();
    expect((await db1.workItems.get(task.id))?.title).toBe('Nháp 3 cuối cùng');
    expect(await db1.syncOutbox.count()).toBe(1);

    // Close DB and reopen to prove persistence across browser restart
    db1.close();
    const db2 = new TideDatabase(ns);
    openedDbs.push(db2);
    expect(await db2.syncOutbox.count()).toBe(1);

    // Meanwhile another device ran Cloud Replace -> epoch jumps 1 -> 2!
    cloud.simulateNetworkError = false;
    cloud.triggerRemoteReplace([
      {
        ...buildTask(defGroup, { title: 'Bản mới từ Replace' }),
      },
    ]);

    const resAfterReplace = await runPlannerSyncCycle(db2, cloud, 1_100_000);
    expect(resAfterReplace.epochResetCount).toBe(1);
    expect((await db2.syncCursorMeta.get('meta'))?.workspaceEpoch).toBe(2);
    // Unsent offline edit MUST be preserved durably in epochRecoveryStash!
    const stashed = await db2.epochRecoveryStash.toArray();
    expect(stashed).toHaveLength(1);
    expect((stashed[0]?.localSnapshot as WorkItem).title).toBe('Nháp 3 cuối cùng');
  });

  it('isolates accounts cleanly and imports Guest Planner data idempotently without duplicate default groups', async () => {
    const guestDb = new TideDatabase('guest');
    openedDbs.push(guestDb);
    await ensureWorkspaceDefaults(guestDb);
    const guestDefGroup = getDefaultTaskGroupId('guest');

    const customGroup: TaskGroup = {
      id: createUuid(),
      name: 'Nhóm Guest',
      color: '#0ea5e9',
      sortOrder: 5,
      isDefault: false,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: new Date().toISOString(),
    };
    await guestDb.taskGroups.put(customGroup);

    const guestTaskInDefault = buildTask(guestDefGroup, { title: 'Việc trong mặc định Guest' });
    const guestTaskInCustom = buildTask(customGroup.id, { title: 'Việc trong nhóm riêng Guest' });
    await guestDb.workItems.bulkPut([guestTaskInDefault, guestTaskInCustom]);

    const userAId = 'aaaa1111-1111-4111-8111-111111111111';
    const userBId = 'bbbb2222-2222-4222-8222-222222222222';
    const dbUserA = await makeDeviceDb(userAId);
    const dbUserB = await makeDeviceDb(userBId);

    // Import Guest -> User A twice (simulating retry after crash) -> 0 duplicates!
    const run1 = await importGuestPlannerToAccount(dbUserA, userAId);
    const run2 = await importGuestPlannerToAccount(dbUserA, userAId);
    expect(run1.importedItems).toBe(2);
    expect(run2.importedItems).toBe(0);
    expect(await dbUserA.workItems.count()).toBe(2);

    // User A still has EXACTLY 1 default group, and Guest's default-group task mapped to it!
    const userADefaultGroups = await dbUserA.taskGroups.filter((g) => g.isDefault).toArray();
    expect(userADefaultGroups).toHaveLength(1);
    const mappedDefTask = (await dbUserA.workItems.toArray()).find(
      (w) => w.title === 'Việc trong mặc định Guest'
    );
    expect(mappedDefTask?.groupId).toBe(getDefaultTaskGroupId(userAId));

    // User B DB is completely isolated from User A
    expect(await dbUserB.workItems.count()).toBe(0);
    // Guest DB remained untouched
    expect(await guestDb.workItems.count()).toBe(2);
  });

  it('detects, exports, and idempotently migrates legacy local Quick Notes, Projects, and Finance data', async () => {
    const guestDb = new TideDatabase('guest');
    openedDbs.push(guestDb);
    await ensureWorkspaceDefaults(guestDb);

    const now = new Date().toISOString();
    const guestNoteGroup = (await guestDb.noteGroups.toArray())[0]!;
    const guestFund = (await guestDb.financeFunds.toArray())[0]!;

    await guestDb.quickNotes.put({
      id: createUuid(),
      groupId: guestNoteGroup.id,
      originalGroupName: null,
      content: 'Ghi chú cục bộ cũ của người dùng',
      color: null,
      links: [],
      sortOrder: 0,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    });

    const projectId = createUuid();
    await guestDb.projects.put({
      id: projectId,
      title: 'Dự án cũ trên trình duyệt',
      color: '#0ea5e9',
      orbitAngle: 0,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    });

    await guestDb.financeTransactions.put({
      id: createUuid(),
      kind: 'expense',
      fundId: guestFund.id,
      counterpartyFundId: null,
      refundOfTxId: null,
      amountVnd: '120000',
      category: 'Ăn uống',
      title: 'Cà phê sáng',
      notes: '',
      txDate: '2026-12-04',
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    });

    const summary = await inspectGuestPlannerData();
    expect(summary.hasData).toBe(true);
    expect(summary.noteCount).toBe(1);
    expect(summary.projectCount).toBe(1);
    expect(summary.financeTxCount).toBe(1);
    expect(summary.totalItems).toBe(3);

    const backupJson = await exportGuestLocalBackupJson();
    expect(backupJson).toContain('Ghi chú cục bộ cũ của người dùng');

    const userId = 'cccc3333-3333-4333-8333-333333333333';
    const userDb = await makeDeviceDb(userId);
    const run1 = await importGuestPlannerToAccount(userDb, userId);
    const run2 = await importGuestPlannerToAccount(userDb, userId);

    expect(run1.importedNotes).toBe(1);
    expect(run1.importedProjects).toBe(1);
    expect(run1.importedFinanceTx).toBe(1);
    expect(run2.importedNotes).toBe(0);
    expect(run2.importedProjects).toBe(0);
    expect(run2.importedFinanceTx).toBe(0);

    expect(await userDb.quickNotes.count()).toBe(1);
    expect(await userDb.projects.count()).toBe(1);
    expect(await userDb.financeTransactions.count()).toBe(1);
  });
});
