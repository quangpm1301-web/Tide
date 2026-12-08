import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  createUuid,
  ensureWorkspaceDefaults,
  resolveDefaultTaskGroupId,
  TideDatabase,
} from '../../db/dexie';
import { analyzeBackupImport, applyBackupImport, exportBackupJson } from '../backup';
import {
  restoreFinanceTransactionFromTrash,
  saveFinanceTransaction,
  softDeleteFinanceTransactionWithUndo,
} from '../finance';
import { computePlanningReview } from '../planningReview';
import { createProject, createProjectNode } from '../projects';
import {
  expandWorkItemOccurrences,
  splitRecurringSeries,
  upsertOccurrenceException,
} from '../recurrence';
import {
  executeUndo,
  restoreProjectNodeFromTrash,
  softDeleteProjectWithUndo,
  softDeleteWorkItemWithUndo,
} from '../trash';
import type { FinanceFund, WorkItem } from '../../types/models';

async function makeFreshDb(): Promise<TideDatabase> {
  const db = new TideDatabase(`bugfixes-${createUuid()}`);
  await ensureWorkspaceDefaults(db);
  return db;
}

function makeWorkItem(overrides: Partial<WorkItem> = {}): WorkItem {
  const now = new Date().toISOString();
  return {
    id: createUuid(),
    kind: 'task',
    groupId: null,
    originalGroupName: null,
    title: 'Sample Item',
    notes: '',
    anchorDate: '2026-06-10',
    anchorDay: 10,
    dueDate: '2026-06-10',
    dueTime: '09:00',
    seriesEndDate: null,
    seriesRootId: null,
    splitFromId: null,
    advanceAlerts: [],
    recurrenceRule: null,
    isImportant: false,
    completed: false,
    completedAt: null,
    serverVersion: 1,
    commitSeq: 1,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
    ...overrides,
  };
}

describe('Comprehensive bugfix regressions', () => {
  it('PlanningReview streak ignores future incomplete days in an active period', async () => {
    const db = await makeFreshDb();
    const defGroupId = await resolveDefaultTaskGroupId(db);
    const groups = await db.taskGroups.toArray();

    const habit = makeWorkItem({
      groupId: defGroupId,
      title: 'Đọc sách 20 phút',
      anchorDate: '2026-12-07',
      anchorDay: 7,
      dueDate: '2026-12-07',
      recurrenceRule: { freq: 'daily', interval: 1 },
    });
    await db.workItems.put(habit);

    // Mon..Wed completed; Thu..Sun are in the future relative to asOfDate = 2026-12-09
    await upsertOccurrenceException(db, habit.id, '2026-12-07', { completed: true });
    await upsertOccurrenceException(db, habit.id, '2026-12-08', { completed: true });
    await upsertOccurrenceException(db, habit.id, '2026-12-09', { completed: true });

    const report = computePlanningReview(
      await db.workItems.toArray(),
      await db.workItemExceptions.toArray(),
      groups,
      [],
      '2026-12-07',
      '2026-12-13',
      '2026-12-09'
    );

    expect(report.recurringHabits[0]?.streak).toBe(3);
    expect(report.recurringHabits[0]?.completed).toBe(3);
    expect(report.recurringHabits[0]?.total).toBe(7);
  });

  it('Project child branches receive distinct alternating Y slots with zero overlap', async () => {
    const db = await makeFreshDb();
    const project = await createProject(db, 'Mindmap Overlap Check');
    const parent = await createProjectNode(db, project.id, null, 'Nhánh cha');

    const children = [];
    for (let i = 0; i < 6; i++) {
      children.push(await createProjectNode(db, project.id, parent.id, `Con ${i + 1}`));
    }

    const ys = children.map((c) => c.y);
    expect(new Set(ys).size).toBe(6);
    expect(ys).toEqual([0, 96, -96, 192, -192, 288]);
  });

  it('restoreProjectNodeFromTrash restores ONLY the target subtree (never unrelated siblings) and skips old project when reparenting', async () => {
    const db = await makeFreshDb();
    const projA = await createProject(db, 'Dự án A');
    const projB = await createProject(db, 'Dự án B');

    const branch1 = await createProjectNode(db, projA.id, null, 'Nhánh 1');
    const branch1Child = await createProjectNode(db, projA.id, branch1.id, 'Nhánh 1.1');
    const sibling2 = await createProjectNode(db, projA.id, null, 'Nhánh anh em 2');

    // Soft-delete whole project A (all 3 nodes share one deleteBatchId)
    await softDeleteProjectWithUndo(db, projA.id);

    // Restore ONLY branch1 into project B — must NOT restore projA or sibling2!
    const res = await restoreProjectNodeFromTrash(db, branch1.id, {
      targetProjectId: projB.id,
      targetParentId: null,
    });
    expect(res.status).toBe('restored');
    if (res.status === 'restored') {
      expect(res.restoredCount).toBe(2); // branch1 + branch1Child only
    }

    const freshProjA = await db.projects.get(projA.id);
    const freshBranch1 = await db.projectNodes.get(branch1.id);
    const freshChild = await db.projectNodes.get(branch1Child.id);
    const freshSibling2 = await db.projectNodes.get(sibling2.id);

    expect(freshProjA?.deletedAt).not.toBeNull();
    expect(freshSibling2?.deletedAt).not.toBeNull();
    expect(freshBranch1?.deletedAt).toBeNull();
    expect(freshBranch1?.projectId).toBe(projB.id);
    expect(freshChild?.deletedAt).toBeNull();
    expect(freshChild?.projectId).toBe(projB.id);
  });

  it('executeUndo preserves serverVersion and commitSeq when restoring a record', async () => {
    const db = await makeFreshDb();
    const defGroupId = await resolveDefaultTaskGroupId(db);
    const item = makeWorkItem({
      groupId: defGroupId,
      title: 'Synced Task',
      serverVersion: 4,
      commitSeq: 40,
      localRev: 2,
    });
    await db.workItems.put(item);

    const undo = await softDeleteWorkItemWithUndo(db, item.id);
    // Simulate server ack bumping serverVersion/commitSeq on the deleted row without changing localRev
    const deletedRow = await db.workItems.get(item.id);
    await db.workItems.put({ ...deletedRow!, serverVersion: 5, commitSeq: 51 });

    const undoRes = await executeUndo(db, undo);
    expect(undoRes.restoredCount).toBe(1);

    const restored = await db.workItems.get(item.id);
    expect(restored?.deletedAt).toBeNull();
    expect(restored?.serverVersion).toBe(5);
    expect(restored?.commitSeq).toBe(51);
  });

  it('Recurrence supports clearing single-occurrence dueTime via empty sentinel, rescheduling earlier than anchorDate, and propagating groupId/seriesEndDate/advanceAlerts on split', async () => {
    const db = await makeFreshDb();
    const defGroupId = await resolveDefaultTaskGroupId(db);
    const item = makeWorkItem({
      groupId: defGroupId,
      title: 'Daily Standup',
      anchorDate: '2026-06-10',
      anchorDay: 10,
      dueDate: '2026-06-10',
      dueTime: '09:00',
      recurrenceRule: { freq: 'daily', interval: 1 },
      advanceAlerts: ['1d'],
    });
    await db.workItems.put(item);

    // Clear dueTime on June 10 and move it earlier than anchorDate to June 08
    await upsertOccurrenceException(db, item.id, '2026-06-10', {
      overrideDueDate: '2026-06-08',
      overrideDueTime: '',
    });

    // Querying range [2026-06-01, 2026-06-09] (strictly before anchorDate!) must still return the moved occurrence with null time
    const allEx = await db.workItemExceptions.toArray();
    const earlyOccs = expandWorkItemOccurrences(item, allEx, '2026-06-01', '2026-06-09');
    expect(earlyOccs).toHaveLength(1);
    expect(earlyOccs[0]?.effectiveDueDate).toBe('2026-06-08');
    expect(earlyOccs[0]?.effectiveDueTime).toBeNull();

    // June 11 inherits original 09:00 dueTime
    const nextOccs = expandWorkItemOccurrences(item, allEx, '2026-06-11', '2026-06-11');
    expect(nextOccs[0]?.effectiveDueTime).toBe('09:00');

    // Split from June 12 with new seriesEndDate, advanceAlerts, and a future exception
    await upsertOccurrenceException(db, item.id, '2026-06-15', { overrideTitle: 'Special Standup' });
    const split = await splitRecurringSeries(db, item.id, '2026-06-12', {
      groupId: defGroupId,
      seriesEndDate: '2026-06-30',
      advanceAlerts: ['2d'],
    });

    expect(split.newSeries.seriesEndDate).toBe('2026-06-30');
    expect(split.newSeries.advanceAlerts).toEqual(['2d']);
    expect(split.migratedExceptions).toBe(1);
    expect(split.migratedExceptionRows).toHaveLength(1);
    expect(split.migratedExceptionRows[0]?.workItemId).toBe(split.newSeries.id);
  });

  it('Finance validates txDate, blocks kind change on refunded expense, and enforces refund cap on trash restore', async () => {
    const db = await makeFreshDb();
    const funds = await db.financeFunds.toArray();
    const cashFund: FinanceFund = funds[0]!;

    // Invalid date rejected
    await expect(
      saveFinanceTransaction(db, {
        id: createUuid(),
        fundId: cashFund.id,
        counterpartyFundId: null,
        refundOfTxId: null,
        kind: 'expense',
        amountVnd: '100000',
        title: 'Bad Date',
        category: 'Ăn uống',
        txDate: '2026-02-30',
        notes: '',
      })
    ).rejects.toThrow();

    const expense = await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: cashFund.id,
      counterpartyFundId: null,
      refundOfTxId: null,
      kind: 'expense',
      amountVnd: '100000',
      title: 'Mua áo',
      category: 'Mua sắm',
      txDate: '2026-06-10',
      notes: '',
    });

    const refund1 = await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: cashFund.id,
      counterpartyFundId: null,
      refundOfTxId: expense.id,
      kind: 'refund',
      amountVnd: '60000',
      title: 'Hoàn lần 1',
      category: 'Mua sắm',
      txDate: '2026-06-11',
      notes: '',
    });

    // Cannot change expense with active refund into income
    await expect(
      saveFinanceTransaction(db, {
        ...expense,
        kind: 'income',
      })
    ).rejects.toThrow(/hoàn tiền liên kết/i);

    // Delete refund1, add refund2 (70k), then restoring refund1 (60k + 70k > 100k) must be blocked!
    await softDeleteFinanceTransactionWithUndo(db, refund1.id);
    await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: cashFund.id,
      counterpartyFundId: null,
      refundOfTxId: expense.id,
      kind: 'refund',
      amountVnd: '70000',
      title: 'Hoàn lần 2',
      category: 'Mua sắm',
      txDate: '2026-06-12',
      notes: '',
    });

    await expect(restoreFinanceTransactionFromTrash(db, refund1.id)).rejects.toThrow(/vượt quá/i);
  });

  it('Backup Safe Merge imports projects, projectNodes, financeMonthlyBudgets, and forks conflicting exceptions with new UUIDs; Replace clears outbox', async () => {
    const dbA = await makeFreshDb();
    const defGroupA = await resolveDefaultTaskGroupId(dbA);

    const project = await createProject(dbA, 'Tide Roadmap');
    const rootNode = await createProjectNode(dbA, project.id, null, 'Milestone 1');
    const childNode = await createProjectNode(dbA, project.id, rootNode.id, 'Subtask 1.1');

    const recurring = makeWorkItem({
      groupId: defGroupA,
      title: 'Weekly Review',
      anchorDate: '2026-06-01',
      anchorDay: 1,
      dueDate: '2026-06-01',
      dueTime: '08:00',
      recurrenceRule: { freq: 'weekly', interval: 1 },
    });
    await dbA.workItems.put(recurring);
    await upsertOccurrenceException(dbA, recurring.id, '2026-06-08', {
      overrideDueTime: '',
      completed: true,
    });

    await dbA.financeMonthlyBudgets.put({
      id: createUuid(),
      yearMonth: '2026-06',
      category: 'Ăn uống',
      limitVnd: '3000000',
      serverVersion: 1,
      commitSeq: 1,
      localRev: 1,
      lastOpId: null,
      updatedAt: new Date().toISOString(),
    });

    const json = await exportBackupJson(dbA);

    // Import into a brand new workspace via Safe Merge
    const dbB = await makeFreshDb();
    const preview = await analyzeBackupImport(dbB, json, { cloudSyncEnabled: true });
    expect(preview.warnings.some((w) => w.includes('Cloud Sync'))).toBe(true);

    const mergeRes = await applyBackupImport(dbB, preview.parsed, 'merge', 'fork_copy');
    expect(mergeRes.importedCount).toBeGreaterThan(0);

    const mergedProjects = await dbB.projects.toArray();
    const mergedNodes = await dbB.projectNodes.toArray();
    const mergedBudgets = await dbB.financeMonthlyBudgets.toArray();
    const mergedExceptions = await dbB.workItemExceptions.toArray();

    expect(mergedProjects.map((p) => p.title)).toContain('Tide Roadmap');
    expect(mergedNodes.map((n) => n.id)).toEqual(expect.arrayContaining([rootNode.id, childNode.id]));
    expect(mergedBudgets).toHaveLength(1);
    expect(mergedBudgets[0]?.limitVnd).toBe('3000000');
    expect(mergedExceptions[0]?.overrideDueTime).toBe('');

    // Modify recurring item in dbB so second merge triggers a conflict fork; forked item must get its own exception UUID
    const dbBItem = await dbB.workItems.get(recurring.id);
    await dbB.workItems.put({ ...dbBItem!, title: 'Modified Locally' });

    const secondPreview = await analyzeBackupImport(dbB, json);
    expect(secondPreview.conflictingIdCount).toBeGreaterThanOrEqual(1);
    await applyBackupImport(dbB, secondPreview.parsed, 'merge', 'fork_copy');
    const allExAfterFork = await dbB.workItemExceptions.toArray();
    expect(allExAfterFork).toHaveLength(2);
    expect(new Set(allExAfterFork.map((e) => e.id)).size).toBe(2);

    // Replace mode clears stale syncOutbox
    await dbB.syncOutbox.put({
      opId: createUuid(),
      commandType: 'upsert_work_item',
      affectedEntities: [{ entityType: 'work_items', entityId: recurring.id, baseVersion: 1 }],
      payload: recurring,
      expectedLocalRevs: { [recurring.id]: 1 },
      dependsOnOpId: null,
      status: 'pending',
      attemptCount: 0,
      nextRetryAt: 0,
      lastError: null,
      createdAt: Date.now(),
    });
    expect(await dbB.syncOutbox.count()).toBe(1);

    await applyBackupImport(dbB, preview.parsed, 'replace', 'fork_copy');
    expect(await dbB.syncOutbox.count()).toBe(0);
  });
});
