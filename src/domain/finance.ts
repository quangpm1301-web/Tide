import { createUuid, type TideDatabase } from '../db/dexie';
import { parseLocalDate } from './recurrence';
import {
  MAX_SAFE_VND,
  MIN_OPENING_BALANCE_VND,
  UNDO_TTL_MS,
  type FinanceFund,
  type FinanceTransaction,
  type UndoRecordChange,
  type UndoSnapshot,
} from '../types/models';

const INT_STR_RE = /^-?[0-9]+$/;

/**
 * Strict BigInt parsers with separate bounds per field kind (v4.1 spec):
 * - transaction amount: [1, 999_999_999_999_999]
 * - opening balance:    [-999_999_999_999_999, 999_999_999_999_999]
 * - budget limit:       [0, 999_999_999_999_999]
 */
export function parseVndString(raw: string, fieldName: string): bigint {
  const trimmed = raw.trim();
  if (!INT_STR_RE.test(trimmed)) {
    throw new Error(`${fieldName} phải là chuỗi số nguyên VND hợp lệ.`);
  }
  return BigInt(trimmed);
}

export function parseTransactionAmountVnd(raw: string): bigint {
  const v = parseVndString(raw, 'Số tiền giao dịch');
  if (v < 1n || v > MAX_SAFE_VND) {
    throw new Error(`Số tiền giao dịch phải nằm trong [1 .. ${MAX_SAFE_VND.toString()}] VND.`);
  }
  return v;
}

export function parseOpeningBalanceVnd(raw: string): bigint {
  const v = parseVndString(raw, 'Số dư đầu kỳ');
  if (v < MIN_OPENING_BALANCE_VND || v > MAX_SAFE_VND) {
    throw new Error(
      `Số dư đầu kỳ phải nằm trong [${MIN_OPENING_BALANCE_VND.toString()} .. ${MAX_SAFE_VND.toString()}] VND.`
    );
  }
  return v;
}

export function parseBudgetLimitVnd(raw: string): bigint {
  const v = parseVndString(raw, 'Hạn mức ngân sách');
  if (v < 0n || v > MAX_SAFE_VND) {
    throw new Error(`Hạn mức ngân sách phải nằm trong [0 .. ${MAX_SAFE_VND.toString()}] VND.`);
  }
  return v;
}

export function formatVnd(amount: bigint | string): string {
  const val = typeof amount === 'bigint' ? amount : BigInt(amount);
  const negative = val < 0n;
  const digits = (negative ? -val : val).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped} ₫`;
}

/**
 * Computes exact fund balances using BigInt.
 * - Only considers active transactions (`deletedAt === null`) present in `financeTransactions`.
 * - Conflicting drafts sitting in `syncConflicts` are NEVER passed in here, while the
 *   effective server transaction in `financeTransactions` REMAINS included in balances!
 * - `transfer`: subtracts from `fundId`, adds to `counterpartyFundId` (net worth invariant).
 * - `refund`: credits `fundId` (which may be a different fund in the same account!).
 */
export function computeFundBalances(
  funds: FinanceFund[],
  transactions: FinanceTransaction[]
): {
  byFundId: Map<string, bigint>;
  totalNetWorthVnd: bigint;
} {
  const byFundId = new Map<string, bigint>();
  for (const f of funds) {
    byFundId.set(f.id, parseOpeningBalanceVnd(f.openingBalanceVnd));
  }

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    const amt = parseTransactionAmountVnd(tx.amountVnd);

    if (tx.kind === 'income' || tx.kind === 'refund') {
      byFundId.set(tx.fundId, (byFundId.get(tx.fundId) ?? 0n) + amt);
    } else if (tx.kind === 'expense') {
      byFundId.set(tx.fundId, (byFundId.get(tx.fundId) ?? 0n) - amt);
    } else if (tx.kind === 'transfer') {
      byFundId.set(tx.fundId, (byFundId.get(tx.fundId) ?? 0n) - amt);
      if (tx.counterpartyFundId) {
        byFundId.set(
          tx.counterpartyFundId,
          (byFundId.get(tx.counterpartyFundId) ?? 0n) + amt
        );
      }
    }
  }

  let totalNetWorthVnd = 0n;
  for (const bal of byFundId.values()) {
    totalNetWorthVnd += bal;
  }

  return { byFundId, totalNetWorthVnd };
}

export interface MonthlyFinanceSummary {
  yearMonth: string;
  totalIncomeVnd: bigint;
  grossExpenseVnd: bigint;
  totalRefundVnd: bigint;
  netExpenseVnd: bigint;
  netSavingsVnd: bigint;
}

/**
 * Monthly report formula (exact BigInt):
 * - Transfers excluded from both Income and Expense.
 * - Refunds accounted in the month of `refund.txDate` (kỳ nhận hoàn tiền),
 *   reducing Net Expense and NOT inflating Income.
 * - Net Savings = Total Income - (Gross Expense - Total Refund).
 */
export function computeMonthlyFinanceSummary(
  yearMonth: string,
  transactions: FinanceTransaction[]
): MonthlyFinanceSummary {
  let totalIncomeVnd = 0n;
  let grossExpenseVnd = 0n;
  let totalRefundVnd = 0n;

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    if (!tx.txDate.startsWith(yearMonth)) continue;
    const amt = parseTransactionAmountVnd(tx.amountVnd);

    if (tx.kind === 'income') {
      totalIncomeVnd += amt;
    } else if (tx.kind === 'expense') {
      grossExpenseVnd += amt;
    } else if (tx.kind === 'refund') {
      totalRefundVnd += amt;
    }
  }

  const rawNetExpense = grossExpenseVnd - totalRefundVnd;
  const netExpenseVnd = rawNetExpense > 0n ? rawNetExpense : 0n;
  const netSavingsVnd = totalIncomeVnd - rawNetExpense;

  return {
    yearMonth,
    totalIncomeVnd,
    grossExpenseVnd,
    totalRefundVnd,
    netExpenseVnd,
    netSavingsVnd,
  };
}

/**
 * Validates and saves a FinanceTransaction atomically in Dexie:
 * - Enforces transfer requires distinct counterpartyFundId
 * - Enforces refund references an active expense and cumulative active refunds <= expense.amountVnd
 * - Enforces editing an expense does not drop below cumulative active refunds
 */
export async function saveFinanceTransaction(
  db: TideDatabase,
  input: Omit<FinanceTransaction, 'serverVersion' | 'commitSeq' | 'localRev' | 'lastOpId' | 'deletedAt' | 'deleteBatchId' | 'updatedAt'>
): Promise<FinanceTransaction> {
  const amt = parseTransactionAmountVnd(input.amountVnd);
  if (!input.title.trim()) throw new Error('Tiêu đề giao dịch không được để trống.');
  if (!input.category.trim()) throw new Error('Danh mục giao dịch không được để trống.');
  try {
    parseLocalDate(input.txDate);
  } catch {
    throw new Error('Ngày giao dịch không hợp lệ (định dạng YYYY-MM-DD).');
  }

  if (input.kind === 'transfer') {
    if (!input.counterpartyFundId || input.counterpartyFundId === input.fundId) {
      throw new Error('Giao dịch chuyển quỹ phải chọn quỹ đích khác quỹ nguồn.');
    }
  } else if (input.counterpartyFundId !== null) {
    throw new Error('Chỉ giao dịch chuyển quỹ mới được có quỹ đối ứng.');
  }

  if (input.kind === 'refund' && !input.refundOfTxId) {
    throw new Error('Giao dịch hoàn tiền phải liên kết với một khoản chi gốc.');
  }
  if (input.kind !== 'refund' && input.refundOfTxId !== null) {
    throw new Error('Chỉ giao dịch hoàn tiền mới được liên kết khoản chi gốc.');
  }

  const nowIso = new Date().toISOString();

  return db.transaction('rw', [db.financeFunds, db.financeTransactions], async () => {
    const fund = await db.financeFunds.get(input.fundId);
    if (!fund) throw new Error('Quỹ nguồn không tồn tại.');
    if (input.counterpartyFundId) {
      const targetFund = await db.financeFunds.get(input.counterpartyFundId);
      if (!targetFund) throw new Error('Quỹ đích không tồn tại.');
    }

    const existing = await db.financeTransactions.get(input.id);

    if (input.kind === 'refund' && input.refundOfTxId) {
      const parentExpense = await db.financeTransactions.get(input.refundOfTxId);
      if (!parentExpense || parentExpense.kind !== 'expense' || parentExpense.deletedAt !== null) {
        throw new Error('Khoản chi gốc không hợp lệ hoặc đã bị xóa.');
      }
      const otherRefunds = await db.financeTransactions
        .where('refundOfTxId')
        .equals(input.refundOfTxId)
        .and((r) => r.deletedAt === null && r.id !== input.id)
        .toArray();
      const refundedSoFar = otherRefunds.reduce(
        (acc, r) => acc + parseTransactionAmountVnd(r.amountVnd),
        0n
      );
      const originalAmt = parseTransactionAmountVnd(parentExpense.amountVnd);
      if (refundedSoFar + amt > originalAmt) {
        throw new Error(
          `Tổng hoàn tiền (${formatVnd(refundedSoFar + amt)}) vượt quá khoản chi gốc (${formatVnd(originalAmt)}).`
        );
      }
    }

    if (existing && existing.kind === 'expense') {
      const activeRefunds = await db.financeTransactions
        .where('refundOfTxId')
        .equals(input.id)
        .and((r) => r.deletedAt === null)
        .toArray();
      if (activeRefunds.length > 0 && input.kind !== 'expense') {
        throw new Error(
          `Không thể đổi loại khoản chi đang có ${activeRefunds.length} khoản hoàn tiền liên kết.`
        );
      }
      if (input.kind === 'expense') {
        const refundedSoFar = activeRefunds.reduce(
          (acc, r) => acc + parseTransactionAmountVnd(r.amountVnd),
          0n
        );
        if (amt < refundedSoFar) {
          throw new Error(
            `Không thể giảm khoản chi xuống thấp hơn tổng đã hoàn tiền (${formatVnd(refundedSoFar)}).`
          );
        }
      }
    }

    const saved: FinanceTransaction = {
      ...input,
      title: input.title.trim(),
      category: input.category.trim(),
      amountVnd: amt.toString(),
      serverVersion: existing?.serverVersion ?? 0,
      commitSeq: existing?.commitSeq ?? 0,
      localRev: (existing?.localRev ?? 0) + 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: nowIso,
    };

    await db.financeTransactions.put(saved);
    return saved;
  });
}

/**
 * Deletes an Expense:
 * - If active linked refunds exist and `includeLinkedRefunds` is false, throws an explicit guard error
 *   so the UI can ask the user to delete the expense + linked refunds together in one `deleteBatchId`.
 */
export async function softDeleteFinanceTransactionWithUndo(
  db: TideDatabase,
  txId: string,
  options?: { includeLinkedRefunds?: boolean; nowMs?: number }
): Promise<UndoSnapshot> {
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  const title = await db.transaction('rw', db.financeTransactions, async () => {
    const tx = await db.financeTransactions.get(txId);
    if (!tx || tx.deletedAt !== null) {
      throw new Error('Không tìm thấy giao dịch để xóa.');
    }

    const linkedRefunds =
      tx.kind === 'expense'
        ? await db.financeTransactions
            .where('refundOfTxId')
            .equals(tx.id)
            .and((r) => r.deletedAt === null)
            .toArray()
        : [];

    if (linkedRefunds.length > 0 && !options?.includeLinkedRefunds) {
      throw new Error(
        `Khoản chi này có ${linkedRefunds.length} khoản hoàn tiền liên kết. Hãy xác nhận xóa cả đợt để giữ toàn vẹn số liệu.`
      );
    }

    for (const r of linkedRefunds) {
      const nextRev = r.localRev + 1;
      changes.push({
        table: 'financeTransactions',
        id: r.id,
        expectedLocalRev: nextRev,
        previousRecord: { ...r },
      });
      await db.financeTransactions.put({
        ...r,
        deletedAt: nowIso,
        deleteBatchId: batchId,
        localRev: nextRev,
        updatedAt: nowIso,
      });
    }

    const nextTxRev = tx.localRev + 1;
    changes.push({
      table: 'financeTransactions',
      id: tx.id,
      expectedLocalRev: nextTxRev,
      previousRecord: { ...tx },
    });
    await db.financeTransactions.put({
      ...tx,
      deletedAt: nowIso,
      deleteBatchId: batchId,
      localRev: nextTxRev,
      updatedAt: nowIso,
    });

    return tx.title;
  });

  return {
    id: batchId,
    label: `Đã xóa giao dịch "${title}"`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

/**
 * Restores a deleted FinanceTransaction (and if it's an expense deleted in a batch with refunds,
 * restores the whole batch atomically so expense-refund links stay valid!).
 */
export async function restoreFinanceTransactionFromTrash(
  db: TideDatabase,
  txId: string
): Promise<number> {
  const nowIso = new Date().toISOString();

  return db.transaction('rw', db.financeTransactions, async () => {
    const tx = await db.financeTransactions.get(txId);
    if (!tx || tx.deletedAt === null) {
      throw new Error('Giao dịch không nằm trong Thùng rác.');
    }

    // If restoring a refund whose parent expense is deleted, require parent to be restored first
    if (tx.kind === 'refund' && tx.refundOfTxId) {
      const parent = await db.financeTransactions.get(tx.refundOfTxId);
      if (!parent || parent.deletedAt !== null) {
        throw new Error('Cần khôi phục khoản chi gốc trước khi khôi phục khoản hoàn tiền này.');
      }
    }

    const batchItems = tx.deleteBatchId
      ? await db.financeTransactions.where('deleteBatchId').equals(tx.deleteBatchId).toArray()
      : [tx];

    // Enforce cumulative refund <= parent expense amount when restoring refunds
    const batchIds = new Set(batchItems.map((i) => i.id));
    const refundsByParent = new Map<string, bigint>();
    for (const item of batchItems) {
      if (item.kind === 'refund' && item.refundOfTxId) {
        refundsByParent.set(
          item.refundOfTxId,
          (refundsByParent.get(item.refundOfTxId) ?? 0n) + parseTransactionAmountVnd(item.amountVnd)
        );
      }
    }
    for (const [parentId, batchRefundAmt] of refundsByParent.entries()) {
      const parent =
        batchItems.find((i) => i.id === parentId) ??
        (await db.financeTransactions.get(parentId));
      if (!parent || (parent.deletedAt !== null && !batchIds.has(parent.id))) {
        throw new Error('Cần khôi phục khoản chi gốc trước khi khôi phục khoản hoàn tiền này.');
      }
      const otherActiveRefunds = await db.financeTransactions
        .where('refundOfTxId')
        .equals(parentId)
        .and((r) => r.deletedAt === null && !batchIds.has(r.id))
        .toArray();
      const existingAmt = otherActiveRefunds.reduce(
        (acc, r) => acc + parseTransactionAmountVnd(r.amountVnd),
        0n
      );
      const originalAmt = parseTransactionAmountVnd(parent.amountVnd);
      if (existingAmt + batchRefundAmt > originalAmt) {
        throw new Error(
          `Không thể khôi phục hoàn tiền vì tổng hoàn tiền (${formatVnd(existingAmt + batchRefundAmt)}) vượt quá khoản chi gốc (${formatVnd(originalAmt)}).`
        );
      }
    }

    for (const item of batchItems) {
      await db.financeTransactions.put({
        ...item,
        deletedAt: null,
        deleteBatchId: null,
        localRev: item.localRev + 1,
        updatedAt: nowIso,
      });
    }
    return batchItems.length;
  });
}

/**
 * Funds with any transaction history (active or trashed) may only be archived, never deleted.
 */
export async function deleteOrArchiveFinanceFund(
  db: TideDatabase,
  fundId: string,
  action: 'archive' | 'delete'
): Promise<void> {
  const nowIso = new Date().toISOString();

  await db.transaction('rw', [db.financeFunds, db.financeTransactions], async () => {
    const fund = await db.financeFunds.get(fundId);
    if (!fund) throw new Error('Không tìm thấy quỹ.');

    if (action === 'archive') {
      await db.financeFunds.put({
        ...fund,
        isArchived: true,
        localRev: fund.localRev + 1,
        updatedAt: nowIso,
      });
      return;
    }

    const txCount = await db.financeTransactions
      .filter((t) => t.fundId === fundId || t.counterpartyFundId === fundId)
      .count();
    if (txCount > 0) {
      throw new Error('Quỹ đã có lịch sử giao dịch — chỉ có thể lưu trữ/ẩn, không thể xóa.');
    }
    await db.financeFunds.delete(fundId);
  });
}
