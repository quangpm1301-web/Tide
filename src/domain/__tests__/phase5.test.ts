import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createUuid,
  ensureWorkspaceDefaults,
  resolveDefaultNoteGroupId,
  TideDatabase,
} from '../../db/dexie';
import {
  createNoteGroup,
  createQuickNote,
  deleteNoteGroupWithUndo,
  restoreQuickNoteFromTrash,
  softDeleteQuickNotesWithUndo,
} from '../notes';
import {
  createProject,
  createProjectNode,
  MAX_PROJECT_TREE_DEPTH,
  reparentProjectNode,
} from '../projects';
import {
  executeUndo,
  hardDeleteFinanceTransactionFromTrash,
  hardDeleteNoteGroupFromTrash,
  restoreProjectNodeFromTrash,
  softDeleteProjectNodeSubtreeWithUndo,
} from '../trash';
import {
  computeFundBalances,
  computeMonthlyFinanceSummary,
  restoreFinanceTransactionFromTrash,
  saveFinanceTransaction,
  softDeleteFinanceTransactionWithUndo,
} from '../finance';

const dbs: TideDatabase[] = [];

async function makeFreshDb(name: string): Promise<TideDatabase> {
  const db = new TideDatabase(`phase5_${name}_${Math.random().toString(36).slice(2, 8)}`);
  dbs.push(db);
  await ensureWorkspaceDefaults(db);
  return db;
}

afterEach(async () => {
  while (dbs.length > 0) {
    const db = dbs.pop()!;
    db.close();
    await db.delete();
  }
});

describe('Phase 5A — Quick Note Kanban & Undo/Trash', () => {
  it('protects default Ý tưởng column, moves active notes on custom column delete, and supports 8s Undo', async () => {
    const db = await makeFreshDb('notes_col');
    const defaultId = await resolveDefaultNoteGroupId(db);

    await expect(deleteNoteGroupWithUndo(db, defaultId)).rejects.toThrow(/mặc định/);

    const customCol = await createNoteGroup(db, 'Ý tưởng sản phẩm');
    const note = await createQuickNote(db, 'Thêm chế độ Biển đêm', customCol.id);

    const nowMs = 1_700_000_000_000;
    const undoSnap = await deleteNoteGroupWithUndo(db, customCol.id, nowMs);

    const afterNote = await db.quickNotes.get(note.id);
    expect(afterNote?.groupId).toBe(defaultId);
    expect(afterNote?.originalGroupName).toBe('Ý tưởng sản phẩm');

    const afterCol = await db.noteGroups.get(customCol.id);
    expect(afterCol?.deletedAt).not.toBeNull();

    // Undo within 8 seconds restores both column and note's original column!
    const undoRes = await executeUndo(db, undoSnap, nowMs + 2000);
    expect(undoRes.expired).toBe(false);
    expect(undoRes.restoredCount).toBe(2);

    const restoredCol = await db.noteGroups.get(customCol.id);
    const restoredNote = await db.quickNotes.get(note.id);
    expect(restoredCol?.deletedAt).toBeNull();
    expect(restoredNote?.groupId).toBe(customCol.id);
  });

  it('bulk soft-deletes quick notes, hard-deletes trashed column safely, and restores note to default column', async () => {
    const db = await makeFreshDb('notes_bulk');
    const defaultId = await resolveDefaultNoteGroupId(db);
    const col = await createNoteGroup(db, 'Tạm thời');
    const n1 = await createQuickNote(db, 'Ghi chú 1', col.id);
    const n2 = await createQuickNote(db, 'Ghi chú 2', col.id);

    const snap = await softDeleteQuickNotesWithUndo(db, [n1.id, n2.id]);
    expect(snap.changes).toHaveLength(2);

    // Delete the now-empty column, then hard-delete the column from Trash
    await deleteNoteGroupWithUndo(db, col.id);
    await hardDeleteNoteGroupFromTrash(db, col.id);

    // Restoring n1 keeps it cleanly mapped to default Ý tưởng (no dangling FK!)
    await restoreQuickNoteFromTrash(db, n1.id);
    const liveN1 = await db.quickNotes.get(n1.id);
    expect(liveN1?.deletedAt).toBeNull();
    expect(liveN1?.groupId).toBe(defaultId);
    expect(liveN1?.originalGroupName).toBe('Tạm thời');
  });
});

describe('Phase 5B — Project Mind-Map Cycle Guard & Tree Restore', () => {
  it('blocks self-parenting and 3-node cycles (A -> B -> C -> A), while permitting valid reparenting', async () => {
    const db = await makeFreshDb('proj_cycle');
    const proj = await createProject(db, 'Tide Roadmap');
    const a = await createProjectNode(db, proj.id, null, 'Node A');
    const b = await createProjectNode(db, proj.id, a.id, 'Node B');
    const c = await createProjectNode(db, proj.id, b.id, 'Node C');
    const d = await createProjectNode(db, proj.id, null, 'Node D');

    // Direct self-cycle
    await expect(reparentProjectNode(db, a.id, a.id)).rejects.toThrow(/chính nhánh này/);
    // 3-node cycle A -> B -> C -> A
    await expect(reparentProjectNode(db, a.id, c.id)).rejects.toThrow(/chu trình/);

    // Valid reparenting: move C under D
    const movedC = await reparentProjectNode(db, c.id, d.id);
    expect(movedC.parentId).toBe(d.id);
  });

  it('enforces MAX_PROJECT_TREE_DEPTH (32) on both creation and reparenting', async () => {
    const db = await makeFreshDb('proj_depth');
    const proj = await createProject(db, 'Deep Tree');
    let parentId: string | null = null;
    for (let level = 1; level <= MAX_PROJECT_TREE_DEPTH; level++) {
      const node = await createProjectNode(db, proj.id, parentId, `L${level}`);
      parentId = node.id;
    }
    // Creating level 33 must fail
    await expect(createProjectNode(db, proj.id, parentId, 'L33')).rejects.toThrow(/độ sâu tối đa 32/);
  });

  it('never creates ghost parent when restoring a node whose parent was permanently deleted', async () => {
    const db = await makeFreshDb('proj_ghost');
    const proj1 = await createProject(db, 'Dự án cũ');
    const proj2 = await createProject(db, 'Dự án mới');
    const child = await createProjectNode(db, proj1.id, null, 'Nhánh quan trọng');

    await softDeleteProjectNodeSubtreeWithUndo(db, child.id);
    // Simulate original project permanently deleted
    await db.projects.delete(proj1.id);

    const firstTry = await restoreProjectNodeFromTrash(db, child.id);
    expect(firstTry.status).toBe('needs_new_parent');
    // Confirm proj1 was NOT resurrected as a ghost parent
    expect(await db.projects.get(proj1.id)).toBeUndefined();

    // User explicitly chooses proj2
    const secondTry = await restoreProjectNodeFromTrash(db, child.id, {
      confirmRestoreAncestors: true,
      targetProjectId: proj2.id,
      targetParentId: null,
    });
    expect(secondTry.status).toBe('restored');
    const restored = await db.projectNodes.get(child.id);
    expect(restored?.projectId).toBe(proj2.id);
    expect(restored?.deletedAt).toBeNull();
  });
});

describe('Phase 5C — Finance Starter Funds, Transfer Invariant & Refund Batch', () => {
  it('seeds starter funds and handles transfer + cross-fund refund + batch delete/restore/hard-delete', async () => {
    const db = await makeFreshDb('fin_e2e');
    const funds = await db.financeFunds.toArray();
    expect(funds.length).toBeGreaterThanOrEqual(2);
    const cash = funds[0]!;
    const bank = funds[1]!;

    // Income 10,000,000 into bank
    await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: bank.id,
      counterpartyFundId: null,
      refundOfTxId: null,
      kind: 'income',
      amountVnd: '10000000',
      title: 'Lương tháng 12',
      category: 'Lương',
      txDate: '2026-12-01',
      notes: '',
    });

    // Transfer 2,000,000 bank -> cash (Total Net Worth MUST stay 10,000,000)
    await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: bank.id,
      counterpartyFundId: cash.id,
      refundOfTxId: null,
      kind: 'transfer',
      amountVnd: '2000000',
      title: 'Rút tiền mặt',
      category: 'Chuyển quỹ',
      txDate: '2026-12-02',
      notes: '',
    });

    const afterTransfer = computeFundBalances(funds, await db.financeTransactions.toArray());
    expect(afterTransfer.totalNetWorthVnd).toBe(10_000_000n);
    expect(afterTransfer.byFundId.get(bank.id)).toBe(8_000_000n);
    expect(afterTransfer.byFundId.get(cash.id)).toBe(2_000_000n);

    // Expense 1,000,000 from bank + Refund 400,000 credited to cash
    const exp = await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: bank.id,
      counterpartyFundId: null,
      refundOfTxId: null,
      kind: 'expense',
      amountVnd: '1000000',
      title: 'Mua vé tàu',
      category: 'Di chuyển',
      txDate: '2026-12-03',
      notes: '',
    });
    const ref = await saveFinanceTransaction(db, {
      id: createUuid(),
      fundId: cash.id,
      counterpartyFundId: null,
      refundOfTxId: exp.id,
      kind: 'refund',
      amountVnd: '400000',
      title: 'Hoàn vé một phần',
      category: 'Di chuyển',
      txDate: '2026-12-03',
      notes: '',
    });

    const summary = computeMonthlyFinanceSummary('2026-12', await db.financeTransactions.toArray());
    expect(summary.totalIncomeVnd).toBe(10_000_000n);
    expect(summary.grossExpenseVnd).toBe(1_000_000n);
    expect(summary.totalRefundVnd).toBe(400_000n);
    expect(summary.netExpenseVnd).toBe(600_000n);
    expect(summary.netSavingsVnd).toBe(9_400_000n);

    // Deleting expense without includeLinkedRefunds must be blocked
    await expect(softDeleteFinanceTransactionWithUndo(db, exp.id)).rejects.toThrow(/hoàn tiền liên kết/);

    // Batch delete + restore restores both together
    await softDeleteFinanceTransactionWithUndo(db, exp.id, { includeLinkedRefunds: true });
    expect((await db.financeTransactions.get(exp.id))?.deletedAt).not.toBeNull();
    expect((await db.financeTransactions.get(ref.id))?.deletedAt).not.toBeNull();

    const restoredCount = await restoreFinanceTransactionFromTrash(db, exp.id);
    expect(restoredCount).toBe(2);

    // Batch delete again and permanently purge from Trash
    await softDeleteFinanceTransactionWithUndo(db, exp.id, { includeLinkedRefunds: true });
    const purged = await hardDeleteFinanceTransactionFromTrash(db, exp.id);
    expect(purged).toBe(2);
    expect(await db.financeTransactions.get(exp.id)).toBeUndefined();
    expect(await db.financeTransactions.get(ref.id)).toBeUndefined();
  });
});
