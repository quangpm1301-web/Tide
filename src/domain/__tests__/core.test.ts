import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyRemoteWorkItemUpdate,
  createUuid,
  ensureWorkspaceDefaults,
  getDefaultTaskGroupId,
  TideDatabase,
} from '../../db/dexie';
import {
  expandWorkItemOccurrences,
  splitRecurringSeries,
  buildNotificationDispatchKey,
  clearFutureNotificationDispatches,
} from '../recurrence';
import {
  deleteTaskGroupWithUndo,
  executeUndo,
  hardDeleteTaskGroupFromTrash,
  restoreProjectFromTrash,
  restoreProjectNodeFromTrash,
  restoreWorkItemFromTrash,
  softDeleteProjectNodeSubtreeWithUndo,
  softDeleteProjectWithUndo,
  softDeleteWorkItemWithUndo,
} from '../trash';
import {
  computeFundBalances,
  computeMonthlyFinanceSummary,
  deleteOrArchiveFinanceFund,
  parseBudgetLimitVnd,
  parseOpeningBalanceVnd,
  parseTransactionAmountVnd,
  restoreFinanceTransactionFromTrash,
  saveFinanceTransaction,
  softDeleteFinanceTransactionWithUndo,
} from '../finance';
import {
  analyzeBackupImport,
  applyBackupImport,
  buildSafeCsv,
  exportBackupJson,
  sanitizeCsvCell,
} from '../backup';
import { applyLatePushAck, InMemorySyncServerPrototype } from '../syncPrototype';
import type { FinanceFund, FinanceTransaction, Project, ProjectNode, TaskGroup, WorkItem, WorkItemException } from '../../types/models';

const createdDbs: TideDatabase[] = [];

async function makeFreshDb(namespace = `test_${Math.random().toString(36).slice(2)}`): Promise<TideDatabase> {
  const db = new TideDatabase(namespace);
  createdDbs.push(db);
  await ensureWorkspaceDefaults(db);
  return db;
}

afterEach(async () => {
  while (createdDbs.length > 0) {
    const db = createdDbs.pop()!;
    db.close();
    await db.delete();
  }
});

function makeWorkItem(overrides: Partial<WorkItem>): WorkItem {
  const now = new Date().toISOString();
  return {
    id: createUuid(),
    kind: 'reminder',
    groupId: null,
    originalGroupName: null,
    title: 'Việc mẫu',
    notes: '',
    anchorDate: '2026-01-31',
    anchorDay: 31,
    dueDate: '2026-01-31',
    dueTime: null,
    seriesEndDate: null,
    seriesRootId: null,
    splitFromId: null,
    advanceAlerts: [],
    recurrenceRule: null,
    isImportant: false,
    completed: false,
    completedAt: null,
    serverVersion: 1,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
    ...overrides,
  };
}

describe('1. Recurrence, Anchor Day 31, Leap Year, Split Series & Orthogonal Exceptions', () => {
  it('handles monthly day-31 clamping (31/01 -> 28/02 -> 31/03 -> 30/04) and leap year 29/02', () => {
    const monthly31 = makeWorkItem({
      anchorDate: '2026-01-31',
      anchorDay: 31,
      dueDate: '2026-01-31',
      recurrenceRule: { freq: 'monthly', interval: 1 },
    });
    const occs = expandWorkItemOccurrences(monthly31, [], '2026-01-01', '2026-05-31');
    expect(occs.map((o) => o.occurrenceDate)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);

    const leapYearly = makeWorkItem({
      anchorDate: '2028-02-29',
      anchorDay: 29,
      dueDate: '2028-02-29',
      recurrenceRule: { freq: 'yearly', interval: 1 },
    });
    const leapOccs = expandWorkItemOccurrences(leapYearly, [], '2028-01-01', '2032-12-31');
    expect(leapOccs.map((o) => o.occurrenceDate)).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('supports simultaneous override + completion on 1 occurrence and late completion does not shift schedule', () => {
    const item = makeWorkItem({
      anchorDate: '2026-03-01',
      anchorDay: 1,
      dueDate: '2026-03-01',
      recurrenceRule: { freq: 'weekly', interval: 1 },
    });
    const ex: WorkItemException = {
      id: createUuid(),
      workItemId: item.id,
      occurrenceDate: '2026-03-01',
      isSkipped: false,
      completed: true,
      completedAt: '2026-03-04T10:00:00.000Z', // completed 3 days late!
      overrideTitle: 'Đóng tiền điện (đã điều chỉnh)',
      overrideNotes: null,
      overrideDueDate: null,
      overrideDueTime: '09:30',
      overrideIsImportant: true,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      updatedAt: '2026-03-04T10:00:00.000Z',
    };

    const occs = expandWorkItemOccurrences(item, [ex], '2026-03-01', '2026-03-20');
    expect(occs[0]?.title).toBe('Đóng tiền điện (đã điều chỉnh)');
    expect(occs[0]?.completed).toBe(true);
    expect(occs[0]?.effectiveDueTime).toBe('09:30');
    // Next occurrence remains fixed at 2026-03-08, NOT shifted to 2026-03-11!
    expect(occs[1]?.occurrenceDate).toBe('2026-03-08');
    expect(occs[1]?.completed).toBe(false);
  });

  it('splits "Lần này và các lần sau" preserving anchorDay=31, interval>1 cadence, and completed history', async () => {
    const db = await makeFreshDb();
    const series = makeWorkItem({
      title: 'Họp định kỳ 2 tháng',
      anchorDate: '2026-01-31',
      anchorDay: 31,
      dueDate: '2026-01-31',
      recurrenceRule: { freq: 'monthly', interval: 2 },
    });
    await db.workItems.put(series);

    // Past completed occurrence on 2026-01-31 + future override on 2026-05-31
    await db.workItemExceptions.bulkPut([
      {
        id: createUuid(),
        workItemId: series.id,
        occurrenceDate: '2026-01-31',
        isSkipped: false,
        completed: true,
        completedAt: '2026-01-31T12:00:00.000Z',
        overrideTitle: null,
        overrideNotes: null,
        overrideDueDate: null,
        overrideDueTime: null,
        overrideIsImportant: null,
        serverVersion: 1,
        commitSeq: 0,
        localRev: 1,
        lastOpId: null,
        updatedAt: '2026-01-31T12:00:00.000Z',
      },
      {
        id: createUuid(),
        workItemId: series.id,
        occurrenceDate: '2026-05-31',
        isSkipped: false,
        completed: false,
        completedAt: null,
        overrideTitle: 'Ghi chú tháng 5',
        overrideNotes: null,
        overrideDueDate: null,
        overrideDueTime: null,
        overrideIsImportant: null,
        serverVersion: 1,
        commitSeq: 0,
        localRev: 1,
        lastOpId: null,
        updatedAt: '2026-02-01T12:00:00.000Z',
      },
    ]);

    // Split on 2026-03-31 changing only title (keep interval=2 & anchorDay=31!)
    const { oldSeries, newSeries, migratedExceptions } = await splitRecurringSeries(
      db,
      series.id,
      '2026-03-31',
      { title: 'Họp định kỳ (Tên mới)' }
    );

    expect(oldSeries.seriesEndDate).toBe('2026-03-30');
    expect(newSeries.anchorDay).toBe(31);
    expect(newSeries.recurrenceRule).toEqual({ freq: 'monthly', interval: 2 });
    expect(newSeries.splitFromId).toBe(oldSeries.id);
    expect(migratedExceptions).toBe(1);

    const allEx = await db.workItemExceptions.toArray();
    const oldOccs = expandWorkItemOccurrences(oldSeries, allEx, '2026-01-01', '2026-09-30');
    const newOccs = expandWorkItemOccurrences(newSeries, allEx, '2026-01-01', '2026-09-30');

    expect(oldOccs.map((o) => o.occurrenceDate)).toEqual(['2026-01-31']);
    expect(oldOccs[0]?.completed).toBe(true);
    expect(newOccs.map((o) => o.occurrenceDate)).toEqual(['2026-03-31', '2026-05-31', '2026-07-31', '2026-09-30']);
    expect(newOccs[1]?.title).toBe('Ghi chú tháng 5');
  });

  it('deduplicates notification dispatch keys cleanly and clears future dispatches on reschedule', async () => {
    const db = await makeFreshDb();
    const key = buildNotificationDispatchKey('item-1', '2026-05-10', '1d');
    expect(key).toBe('item-1|2026-05-10|1d');
    await db.notificationDispatches.put({
      dispatchKey: key,
      workItemId: 'item-1',
      occurrenceDate: '2026-05-10',
      alertOffset: '1d',
      dispatchedAt: Date.now(),
    });
    const cleared = await clearFutureNotificationDispatches(db, 'item-1', '2026-05-01');
    expect(cleared).toBe(1);
    expect(await db.notificationDispatches.count()).toBe(0);
  });
});

describe('2. Trash, Parent-Child Cascade, FK-Safe Hard Delete & localRev Undo (Offline + Remote)', () => {
  it('blocks deleting default group, reassigns active children on custom group delete, and restores via Undo', async () => {
    const db = await makeFreshDb();
    const defGroupId = getDefaultTaskGroupId(db.namespace);
    await expect(deleteTaskGroupWithUndo(db, defGroupId)).rejects.toThrow(/mặc định/);

    const customGroup: TaskGroup = {
      id: createUuid(),
      name: 'Dự án phụ',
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
    await db.taskGroups.put(customGroup);

    const task = makeWorkItem({ kind: 'task', groupId: customGroup.id, title: 'Viết đặc tả' });
    await db.workItems.put(task);

    const t0 = 1_000_000;
    const undoSnap = await deleteTaskGroupWithUndo(db, customGroup.id, t0);

    const afterTask = await db.workItems.get(task.id);
    expect(afterTask?.groupId).toBe(defGroupId);
    expect(afterTask?.originalGroupName).toBe('Dự án phụ');

    // Undo within 8 seconds restores group and child's previous groupId
    const undoRes = await executeUndo(db, undoSnap, t0 + 3000);
    expect(undoRes.expired).toBe(false);
    expect(undoRes.skippedIds).toHaveLength(0);
    expect((await db.workItems.get(task.id))?.groupId).toBe(customGroup.id);
    expect((await db.taskGroups.get(customGroup.id))?.deletedAt).toBeNull();
  });

  it('refuses to overwrite a record edited offline OR updated remotely during the 8-second Undo window', async () => {
    const db = await makeFreshDb();
    const defGroupId = getDefaultTaskGroupId(db.namespace);
    const task = makeWorkItem({ kind: 'task', groupId: defGroupId, title: 'Bản gốc' });
    await db.workItems.put(task);

    const t0 = 2_000_000;
    const undoSnap = await softDeleteWorkItemWithUndo(db, task.id, t0);

    // Simulate a remote update arriving from another device -> increments localRev!
    const current = (await db.workItems.get(task.id))!;
    await applyRemoteWorkItemUpdate(db, {
      ...current,
      title: 'Sửa từ thiết bị khác',
      deletedAt: null,
      serverVersion: 2,
      commitSeq: 5,
    });

    const undoRes = await executeUndo(db, undoSnap, t0 + 2000);
    expect(undoRes.skippedIds).toContain(task.id);
    expect((await db.workItems.get(task.id))?.title).toBe('Sửa từ thiết bị khác');
  });

  it('batch-deletes only active project nodes, preserves earlier deleted nodes, and prompts parent on child restore', async () => {
    const db = await makeFreshDb();
    const now = new Date().toISOString();
    const proj: Project = {
      id: createUuid(),
      title: 'Tide Launch',
      color: '#1d8a99',
      orbitAngle: 0,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    };
    const oldDeletedNode: ProjectNode = {
      id: createUuid(),
      projectId: proj.id,
      parentId: null,
      title: 'Nhánh đã xóa từ tuần trước',
      richNote: '',
      x: 0,
      y: 0,
      isTodo: false,
      completed: false,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: '2026-01-01T00:00:00.000Z',
      deleteBatchId: 'old-batch-id',
      updatedAt: now,
    };
    const activeNode: ProjectNode = {
      id: createUuid(),
      projectId: proj.id,
      parentId: null,
      title: 'Nhánh đang chạy',
      richNote: '',
      x: 100,
      y: 0,
      isTodo: false,
      completed: false,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    };
    await db.projects.put(proj);
    await db.projectNodes.bulkPut([oldDeletedNode, activeNode]);

    await softDeleteProjectWithUndo(db, proj.id);

    // Restoring activeNode while project is in Trash prompts for parent confirmation
    const probe = await restoreProjectNodeFromTrash(db, activeNode.id);
    expect(probe.status).toBe('needs_parent_confirm');

    // Restoring project restores ONLY same-batch activeNode, NOT oldDeletedNode!
    await restoreProjectFromTrash(db, proj.id);
    expect((await db.projectNodes.get(activeNode.id))?.deletedAt).toBeNull();
    expect((await db.projectNodes.get(oldDeletedNode.id))?.deletedAt).not.toBeNull();

    // Deleting a node subtree cleanly soft-deletes subtree
    const childNode: ProjectNode = {
      ...activeNode,
      id: createUuid(),
      parentId: activeNode.id,
      title: 'Nhánh con',
    };
    await db.projectNodes.put(childNode);
    await softDeleteProjectNodeSubtreeWithUndo(db, activeNode.id);
    expect((await db.projectNodes.get(childNode.id))?.deletedAt).not.toBeNull();
  });

  it('hard-deleting a soft-deleted group keeps trashed children restorable to default group with originalGroupName', async () => {
    const db = await makeFreshDb();
    const defGroupId = getDefaultTaskGroupId(db.namespace);
    const customGroup: TaskGroup = {
      id: createUuid(),
      name: 'Nhóm cũ',
      color: '#10b981',
      sortOrder: 4,
      isDefault: false,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: '2026-02-01T00:00:00.000Z',
      deleteBatchId: 'g-batch',
      updatedAt: '2026-02-01T00:00:00.000Z',
    };
    const trashedTask = makeWorkItem({
      kind: 'task',
      groupId: customGroup.id,
      title: 'Task nằm trong thùng rác',
      deletedAt: '2026-01-20T00:00:00.000Z',
      deleteBatchId: 't-batch',
    });
    await db.taskGroups.put(customGroup);
    await db.workItems.put(trashedTask);

    await hardDeleteTaskGroupFromTrash(db, customGroup.id);
    expect(await db.taskGroups.get(customGroup.id)).toBeUndefined();

    const restored = await restoreWorkItemFromTrash(db, trashedTask.id);
    expect(restored.status).toBe('restored');
    const finalTask = await db.workItems.get(trashedTask.id);
    expect(finalTask?.groupId).toBe(defGroupId);
    expect(finalTask?.originalGroupName).toBe('Nhóm cũ');
  });
});

describe('3. Finance BigInt Accounting, Per-Field Bounds, Transfer Invariance, Refunds & Archive', () => {
  it('enforces separate BigInt bounds for tx amount, opening balance, and budget limit', () => {
    expect(parseTransactionAmountVnd('500000')).toBe(500000n);
    expect(() => parseTransactionAmountVnd('0')).toThrow();
    expect(() => parseTransactionAmountVnd('1000000000000000')).toThrow(); // > 999_999_999_999_999
    expect(parseOpeningBalanceVnd('-2000000')).toBe(-2000000n);
    expect(parseBudgetLimitVnd('0')).toBe(0n);
    expect(() => parseBudgetLimitVnd('-1')).toThrow();
  });

  it('computes exact BigInt fund balances, keeps net worth invariant on transfer, and enforces refund cap & period', async () => {
    const db = await makeFreshDb();
    const now = new Date().toISOString();
    const fundA: FinanceFund = {
      id: createUuid(),
      name: 'Ví tiền mặt',
      bankCode: null,
      color: '#2563eb',
      openingBalanceVnd: '10000000',
      isArchived: false,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      updatedAt: now,
    };
    const fundB: FinanceFund = {
      id: createUuid(),
      name: 'Ngân hàng',
      bankCode: 'TCB',
      color: '#1d8a99',
      openingBalanceVnd: '5000000',
      isArchived: false,
      serverVersion: 1,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      updatedAt: now,
    };
    await db.financeFunds.bulkPut([fundA, fundB]);

    // Transfer 2M from A -> B: total net worth stays 15M, income=0, expense=0
    await saveFinanceTransaction(db, {
      id: createUuid(),
      kind: 'transfer',
      fundId: fundA.id,
      counterpartyFundId: fundB.id,
      refundOfTxId: null,
      category: 'Chuyển quỹ',
      title: 'Nạp vào ngân hàng',
      amountVnd: '2000000',
      txDate: '2026-03-05',
      notes: '',
    });

    // Expense 1M on fund A in March
    const expense = await saveFinanceTransaction(db, {
      id: createUuid(),
      kind: 'expense',
      fundId: fundA.id,
      counterpartyFundId: null,
      refundOfTxId: null,
      category: 'Mua sắm',
      title: 'Mua bàn phím',
      amountVnd: '1000000',
      txDate: '2026-03-10',
      notes: '',
    });

    // Refund 400k credited to DIFFERENT fund (fundB) in April (kỳ nhận hoàn tiền = 2026-04)
    await saveFinanceTransaction(db, {
      id: createUuid(),
      kind: 'refund',
      fundId: fundB.id,
      counterpartyFundId: null,
      refundOfTxId: expense.id,
      category: 'Mua sắm',
      title: 'Hoàn 1 phần',
      amountVnd: '400000',
      txDate: '2026-04-02',
      notes: '',
    });

    // Second refund of 700k MUST be rejected (400k + 700k > 1M!)
    await expect(
      saveFinanceTransaction(db, {
        id: createUuid(),
        kind: 'refund',
        fundId: fundA.id,
        counterpartyFundId: null,
        refundOfTxId: expense.id,
        category: 'Mua sắm',
        title: 'Hoàn vượt mức',
        amountVnd: '700000',
        txDate: '2026-04-03',
        notes: '',
      })
    ).rejects.toThrow(/vượt quá khoản chi gốc/);

    // Deleting fund with history must be rejected; archiving succeeds
    await expect(deleteOrArchiveFinanceFund(db, fundA.id, 'delete')).rejects.toThrow(/lịch sử giao dịch/);

    // Deleting expense with active refund requires includeLinkedRefunds=true, and restoring restores the batch!
    await expect(softDeleteFinanceTransactionWithUndo(db, expense.id)).rejects.toThrow(/hoàn tiền liên kết/);

    const txs = await db.financeTransactions.toArray();
    const { byFundId, totalNetWorthVnd } = computeFundBalances([fundA, fundB], txs);
    // A: 10M - 2M - 1M = 7M; B: 5M + 2M + 400k = 7.4M; Total = 14.4M
    expect(byFundId.get(fundA.id)).toBe(7_000_000n);
    expect(byFundId.get(fundB.id)).toBe(7_400_000n);
    expect(totalNetWorthVnd).toBe(14_400_000n);

    // March summary: income=0, expense=1M, refund=0; April summary: refund=400k counted in April!
    const march = computeMonthlyFinanceSummary('2026-03', txs);
    const april = computeMonthlyFinanceSummary('2026-04', txs);
    expect(march.totalIncomeVnd).toBe(0n);
    expect(march.grossExpenseVnd).toBe(1_000_000n);
    expect(april.totalRefundVnd).toBe(400_000n);
    expect(april.totalIncomeVnd).toBe(0n);

    // Batch delete + batch restore of expense + linked refund
    await softDeleteFinanceTransactionWithUndo(db, expense.id, { includeLinkedRefunds: true });
    const restoredCount = await restoreFinanceTransactionFromTrash(db, expense.id);
    expect(restoredCount).toBe(2);
  });
});

describe('4. Backup JSON v1 Round-Trip, Merge/Replace Safety & CSV Formula Sanitization', () => {
  it('round-trips JSON backup, stays idempotent on merge, never silently overwrites conflicts, and sanitizes CSV formulas', async () => {
    const db = await makeFreshDb();
    const defGroupId = getDefaultTaskGroupId(db.namespace);
    const item = makeWorkItem({
      kind: 'task',
      groupId: defGroupId,
      title: '=SUM(A1:A5)',
      notes: '  +cmd|calc',
    });
    await db.workItems.put(item);

    const exported = await exportBackupJson(db);
    expect(exported).toContain('"schemaVersion": 1');
    expect(exported).toContain('"includesWallpapers": false');
    expect(exported).not.toContain('serverVersion');

    // Re-importing same backup in merge mode produces 0 duplicates (1 workItem + 2 default financeFunds match)
    const preview1 = await analyzeBackupImport(db, exported);
    expect(preview1.identicalIdCount).toBe(3);
    const merge1 = await applyBackupImport(db, preview1.parsed, 'merge');
    expect(merge1.importedCount).toBe(0);
    expect(merge1.skippedIdenticalCount).toBeGreaterThanOrEqual(1);
    expect(await db.workItems.count()).toBe(1);

    // Modify item locally, then merge backup -> conflict detected, forks copy instead of silently overwriting
    await db.workItems.put({ ...item, title: 'Đã sửa trên máy', localRev: item.localRev + 1 });
    const preview2 = await analyzeBackupImport(db, exported);
    expect(preview2.conflictingIdCount).toBe(1);
    const merge2 = await applyBackupImport(db, preview2.parsed, 'merge', 'fork_copy');
    expect(merge2.forkedConflictCount).toBe(1);
    expect(await db.workItems.count()).toBe(2);

    // Replace mode creates preReplaceBackupJson and restores exact exported count
    const replaceRes = await applyBackupImport(db, preview2.parsed, 'replace');
    expect(replaceRes.preReplaceBackupJson).not.toBeNull();
    expect(await db.workItems.count()).toBe(1);

    // CSV formula neutralization + UTF-8 BOM
    expect(sanitizeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvCell('  +1+1')).toBe("'  +1+1");
    expect(sanitizeCsvCell('-2*3')).toBe("'-2*3");
    expect(sanitizeCsvCell('@evil')).toBe("'@evil");
    const csv = buildSafeCsv(['Tiêu đề', 'Ghi chú'], [['=1+1', 'Bình thường']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=1+1");
  });
});

describe('5. Phase 1 Sync Prototype (Commit Order, Immutable Log, Replace Retry & localRev Guard)', () => {
  it('preserves full batch in immutable commit log even when next commit overwrites a row, and handles Replace retry + stale epoch + expired window', () => {
    const server = new InMemorySyncServerPrototype();
    const now = Date.now();
    server.minRetainedOpAtMs = now - 30 * 86_400_000;

    // Commit 1 touches BOTH A and B atomically
    const r1 = server.executeUpsertBatch({
      opId: 'op-1',
      opCreatedAtMs: now,
      expectedEpoch: 1,
      commandType: 'batch_create',
      items: [
        { id: 'A', baseVersion: 0, title: 'Task A', groupId: 'g1', deletedAt: null },
        { id: 'B', baseVersion: 0, title: 'Task B', groupId: 'g1', deletedAt: null },
      ],
    });
    expect(r1.status).toBe('OK');

    // Commit 2 overwrites ONLY B
    const r2 = server.executeUpsertBatch({
      opId: 'op-2',
      opCreatedAtMs: now,
      expectedEpoch: 1,
      commandType: 'update_b',
      items: [{ id: 'B', baseVersion: 1, title: 'Task B v2', groupId: 'g1', deletedAt: null }],
    });
    expect(r2.status).toBe('OK');

    // Pulling page of 1 commit from cursor 0 MUST still return BOTH A and B intact for Commit 1!
    const pull1 = server.pullChanges(0, 1, 1);
    expect(pull1.status).toBe('OK');
    if (pull1.status === 'OK') {
      expect(pull1.commits).toHaveLength(1);
      expect(pull1.commits[0]?.entries).toHaveLength(2);
      expect(pull1.hasMore).toBe(true);
    }

    // Replace increments epoch to 2; retrying SAME Replace opId returns OK (NOT EPOCH_MISMATCH!)
    const rep1 = server.executeReplaceWorkspace({
      opId: 'op-replace-1',
      opCreatedAtMs: now,
      expectedEpoch: 1,
      newRows: [{ id: 'C', title: 'Restored C', groupId: 'g1', deletedAt: null }],
    });
    expect(rep1.status).toBe('OK');
    const repRetry = server.executeReplaceWorkspace({
      opId: 'op-replace-1',
      opCreatedAtMs: now,
      expectedEpoch: 1,
      newRows: [{ id: 'C', title: 'Restored C', groupId: 'g1', deletedAt: null }],
    });
    expect(repRetry).toEqual(rep1);

    // Stale op from epoch 1 receives EPOCH_MISMATCH
    const stale = server.executeUpsertBatch({
      opId: 'op-stale',
      opCreatedAtMs: now,
      expectedEpoch: 1,
      commandType: 'stale_edit',
      items: [{ id: 'A', baseVersion: 1, title: 'Stale', groupId: 'g1', deletedAt: null }],
    });
    expect(stale.status).toBe('EPOCH_MISMATCH');

    // Expired retry window returns RETRY_WINDOW_EXPIRED_RECONCILE before executing
    const expired = server.executeUpsertBatch({
      opId: 'op-expired',
      opCreatedAtMs: now - 45 * 86_400_000,
      expectedEpoch: 2,
      commandType: 'old_edit',
      items: [{ id: 'C', baseVersion: 1, title: 'Old', groupId: 'g1', deletedAt: null }],
    });
    expect(expired.status).toBe('RETRY_WINDOW_EXPIRED_RECONCILE');

    // Late push ack does not overwrite newer offline local edit
    const localAfterNewerEdit = { title: 'Bản sửa mới nhất trên máy', localRev: 4, serverVersion: 1 };
    const afterLateAck = applyLatePushAck(localAfterNewerEdit, 2, 2, { title: 'Bản cũ đang bay' });
    expect(afterLateAck.title).toBe('Bản sửa mới nhất trên máy');
    expect(afterLateAck.serverVersion).toBe(2);
  });
});

// Unused import guard for FinanceTransaction type
export type _EnsureTxType = FinanceTransaction;
