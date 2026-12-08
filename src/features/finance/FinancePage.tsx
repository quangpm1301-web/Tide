import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { createUuid, type TideDatabase } from '../../db/dexie';
import {
  computeFundBalances,
  computeMonthlyFinanceSummary,
  deleteOrArchiveFinanceFund,
  formatVnd,
  parseBudgetLimitVnd,
  parseOpeningBalanceVnd,
  parseTransactionAmountVnd,
  saveFinanceTransaction,
  softDeleteFinanceTransactionWithUndo,
} from '../../domain/finance';
import { useUiStore } from '../../store/uiStore';
import { handleTabListKeyDown } from '../../lib/a11y';
import { formatYearMonthLabel, localizeDefaultName, useI18n } from '../../lib/i18n';
import {
  STAGE_SWATCHES,
  type FinanceFund,
  type FinanceMonthlyBudget,
  type FinanceTransaction,
  type FinanceTxKind,
} from '../../types/models';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { FinanceChartsPanel } from './FinanceChartsPanel';

type FinanceTab = 'overview' | 'monthly' | 'funds';

interface FinancePageProps {
  db: TideDatabase;
  funds: FinanceFund[];
  transactions: FinanceTransaction[];
  budgets: FinanceMonthlyBudget[];
}

const EXPENSE_CATEGORIES = [
  'Ăn uống',
  'Di chuyển',
  'Nhà ở & Hóa đơn',
  'Mua sắm',
  'Học tập & Công việc',
  'Sức khỏe',
  'Giải trí',
  'Khác',
];

const INCOME_CATEGORIES = ['Lương', 'Thưởng', 'Freelance', 'Đầu tư', 'Khác'];

function currentYearMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftYearMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function normalizeVndInput(raw: string): string {
  return raw.replace(/[\s.,_₫]/g, '');
}

const KIND_META: Record<
  FinanceTxKind,
  { label: string; labelEn: string; sign: string; color: string; bg: string }
> = {
  income: {
    label: 'Thu nhập',
    labelEn: 'Income',
    sign: '+',
    color: '#0f766e',
    bg: 'rgba(20, 184, 166, 0.14)',
  },
  expense: {
    label: 'Chi tiêu',
    labelEn: 'Expense',
    sign: '-',
    color: '#dc2626',
    bg: 'rgba(239, 68, 68, 0.13)',
  },
  transfer: {
    label: 'Chuyển quỹ',
    labelEn: 'Transfer',
    sign: '⇄',
    color: '#2563eb',
    bg: 'rgba(37, 99, 235, 0.13)',
  },
  refund: {
    label: 'Hoàn tiền',
    labelEn: 'Refund',
    sign: '↩',
    color: '#d97706',
    bg: 'rgba(245, 158, 11, 0.15)',
  },
};

export function FinancePage({ db, funds, transactions, budgets }: FinancePageProps) {
  const { setActiveUndo, showNotice } = useUiStore();
  const { lang, pick } = useI18n();
  const [tab, setTab] = useState<FinanceTab>('overview');
  const [yearMonth, setYearMonth] = useState(currentYearMonth);

  // Filters on tab 3
  const [showArchivedFunds, setShowArchivedFunds] = useState(false);
  const [filterFundId, setFilterFundId] = useState<string>('all');
  const [filterKind, setFilterKind] = useState<'all' | FinanceTxKind>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Transaction Modal
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [txKind, setTxKind] = useState<FinanceTxKind>('expense');
  const [txTitle, setTxTitle] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(todayDateStr);
  const [txFundId, setTxFundId] = useState('');
  const [txCounterpartyFundId, setTxCounterpartyFundId] = useState('');
  const [txRefundOfId, setTxRefundOfId] = useState('');
  const [txCategory, setTxCategory] = useState('Ăn uống');
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState<string | null>(null);

  // Fund Modal
  const [fundModalOpen, setFundModalOpen] = useState(false);
  const [editingFund, setEditingFund] = useState<FinanceFund | null>(null);
  const [fundName, setFundName] = useState('');
  const [fundBankCode, setFundBankCode] = useState('');
  const [fundColor, setFundColor] = useState('#1d8a99');
  const [fundOpening, setFundOpening] = useState('0');
  const [fundError, setFundError] = useState<string | null>(null);

  // Budget inline composer (Tab 2)
  const [budgetCategory, setBudgetCategory] = useState('Ăn uống');
  const [budgetLimit, setBudgetLimit] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);

  // Linked-refund batch delete confirmation modal
  const [confirmBatchDeleteTx, setConfirmBatchDeleteTx] = useState<{
    tx: FinanceTransaction;
    linkedCount: number;
  } | null>(null);

  const activeFunds = useMemo(() => funds.filter((f) => !f.isArchived), [funds]);
  const visibleFunds = useMemo(
    () => (showArchivedFunds ? funds : activeFunds),
    [funds, activeFunds, showArchivedFunds]
  );
  const fundMap = useMemo(() => new Map(funds.map((f) => [f.id, f])), [funds]);

  const activeTransactions = useMemo(
    () =>
      transactions
        .filter((t) => t.deletedAt === null)
        .sort((a, b) => b.txDate.localeCompare(a.txDate) || b.updatedAt.localeCompare(a.updatedAt)),
    [transactions]
  );

  const monthTransactions = useMemo(
    () => activeTransactions.filter((t) => t.txDate.startsWith(yearMonth)),
    [activeTransactions, yearMonth]
  );

  const { byFundId, totalNetWorthVnd } = useMemo(
    () => computeFundBalances(funds, transactions),
    [funds, transactions]
  );

  const monthSummary = useMemo(
    () => computeMonthlyFinanceSummary(yearMonth, transactions),
    [yearMonth, transactions]
  );

  // Active expenses available as parent for refund
  const activeExpenses = useMemo(
    () => activeTransactions.filter((t) => t.kind === 'expense'),
    [activeTransactions]
  );

  const refundedByExpenseId = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const t of activeTransactions) {
      if (t.kind === 'refund' && t.refundOfTxId && t.id !== editingTxId) {
        map.set(t.refundOfTxId, (map.get(t.refundOfTxId) ?? 0n) + BigInt(t.amountVnd));
      }
    }
    return map;
  }, [activeTransactions, editingTxId]);

  // Daily net cashflow points for SVG Sparkline in selected month
  const sparkline = useMemo(() => {
    const [yStr, mStr] = yearMonth.split('-');
    const daysInMonth = new Date(Number(yStr), Number(mStr), 0).getDate();
    const dailyDelta = new Array<bigint>(daysInMonth).fill(0n);

    for (const tx of monthTransactions) {
      const day = Number(tx.txDate.slice(8, 10));
      if (day < 1 || day > daysInMonth) continue;
      const amt = BigInt(tx.amountVnd);
      if (tx.kind === 'income' || tx.kind === 'refund') {
        dailyDelta[day - 1] = (dailyDelta[day - 1] ?? 0n) + amt;
      } else if (tx.kind === 'expense') {
        dailyDelta[day - 1] = (dailyDelta[day - 1] ?? 0n) - amt;
      }
    }

    // Cumulative net flow across the month
    const cumulative: bigint[] = [];
    let running = 0n;
    for (const d of dailyDelta) {
      running += d;
      cumulative.push(running);
    }

    let minVal = 0n;
    let maxVal = 0n;
    for (const v of cumulative) {
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }

    const span = maxVal - minVal;
    const width = 480;
    const height = 104;
    const padX = 8;
    const padY = 12;

    const coords = cumulative.map((val, idx) => {
      const x =
        daysInMonth <= 1
          ? width / 2
          : padX + (idx / (daysInMonth - 1)) * (width - padX * 2);
      const ratio =
        span === 0n ? 0.5 : Number(((val - minVal) * 1000n) / span) / 1000;
      const y = height - padY - ratio * (height - padY * 2);
      return { x, y, val, day: idx + 1 };
    });

    const linePath = coords
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');

    const firstCoord = coords[0];
    const lastCoord = coords[coords.length - 1];
    const areaPath =
      firstCoord && lastCoord
        ? `${linePath} L ${lastCoord.x.toFixed(1)} ${height} L ${firstCoord.x.toFixed(1)} ${height} Z`
        : '';

    const zeroY =
      span === 0n
        ? height / 2
        : height - padY - (Number(((0n - minVal) * 1000n) / span) / 1000) * (height - padY * 2);

    return {
      width,
      height,
      linePath,
      areaPath,
      zeroY,
      lastPoint: coords[coords.length - 1] ?? null,
      minVal,
      maxVal,
    };
  }, [yearMonth, monthTransactions]);

  // Net spend per category in selected month (expenses minus refunds in that category)
  const monthlyCategorySpend = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const tx of monthTransactions) {
      if (tx.kind === 'expense') {
        map.set(tx.category, (map.get(tx.category) ?? 0n) + BigInt(tx.amountVnd));
      } else if (tx.kind === 'refund') {
        map.set(tx.category, (map.get(tx.category) ?? 0n) - BigInt(tx.amountVnd));
      }
    }
    return map;
  }, [monthTransactions]);

  const monthBudgets = useMemo(
    () => budgets.filter((b) => b.yearMonth === yearMonth),
    [budgets, yearMonth]
  );

  // Filtered ledger for Tab 3
  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeTransactions.filter((t) => {
      if (filterFundId !== 'all' && t.fundId !== filterFundId && t.counterpartyFundId !== filterFundId) {
        return false;
      }
      if (filterKind !== 'all' && t.kind !== filterKind) return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q) && !t.notes.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeTransactions, filterFundId, filterKind, searchQuery]);

  // Open create/edit Transaction Modal
  const openCreateTx = (defaultKind: FinanceTxKind = 'expense') => {
    setEditingTxId(null);
    setTxKind(defaultKind);
    setTxTitle('');
    setTxAmount('');
    setTxDate(todayDateStr());
    const primaryFund = activeFunds[0]?.id ?? funds[0]?.id ?? '';
    const secondaryFund = activeFunds[1]?.id ?? funds[1]?.id ?? '';
    setTxFundId(primaryFund);
    setTxCounterpartyFundId(secondaryFund !== primaryFund ? secondaryFund : '');
    setTxRefundOfId(activeExpenses[0]?.id ?? '');
    setTxCategory(
      defaultKind === 'income'
        ? (INCOME_CATEGORIES[0] ?? 'Lương')
        : defaultKind === 'transfer'
          ? 'Chuyển quỹ'
          : (EXPENSE_CATEGORIES[0] ?? 'Ăn uống')
    );
    setTxNote('');
    setTxError(null);
    setTxModalOpen(true);
  };

  const openEditTx = (tx: FinanceTransaction) => {
    setEditingTxId(tx.id);
    setTxKind(tx.kind);
    setTxTitle(tx.title);
    setTxAmount(tx.amountVnd);
    setTxDate(tx.txDate);
    setTxFundId(tx.fundId);
    setTxCounterpartyFundId(tx.counterpartyFundId ?? '');
    setTxRefundOfId(tx.refundOfTxId ?? '');
    setTxCategory(tx.category);
    setTxNote(tx.notes);
    setTxError(null);
    setTxModalOpen(true);
  };

  const handleSelectKind = (nextKind: FinanceTxKind) => {
    setTxKind(nextKind);
    setTxError(null);
    if (nextKind === 'transfer') {
      setTxCategory('Chuyển quỹ');
      if (!txCounterpartyFundId || txCounterpartyFundId === txFundId) {
        const other = activeFunds.find((f) => f.id !== txFundId) ?? funds.find((f) => f.id !== txFundId);
        setTxCounterpartyFundId(other?.id ?? '');
      }
    } else if (nextKind === 'income') {
      if (!INCOME_CATEGORIES.includes(txCategory)) setTxCategory(INCOME_CATEGORIES[0] ?? 'Lương');
    } else if (nextKind === 'refund') {
      const parent = activeExpenses.find((e) => e.id === txRefundOfId) ?? activeExpenses[0];
      if (parent) {
        setTxRefundOfId(parent.id);
        setTxCategory(parent.category);
        if (!txTitle.trim()) setTxTitle(pick(`Hoàn tiền: ${parent.title}`, `Refund: ${parent.title}`));
      }
    } else {
      if (!EXPENSE_CATEGORIES.includes(txCategory)) setTxCategory(EXPENSE_CATEGORIES[0] ?? 'Ăn uống');
    }
  };

  const handleSaveTx = async () => {
    setTxError(null);
    try {
      const cleaned = normalizeVndInput(txAmount);
      parseTransactionAmountVnd(cleaned);
      if (!txFundId) {
        throw new Error(pick('Hãy tạo ít nhất một quỹ trước khi ghi giao dịch.', 'Create at least one fund before recording a transaction.'));
      }
      const saved = await saveFinanceTransaction(db, {
        id: editingTxId ?? createUuid(),
        fundId: txFundId,
        counterpartyFundId: txKind === 'transfer' ? txCounterpartyFundId || null : null,
        refundOfTxId: txKind === 'refund' ? txRefundOfId || null : null,
        kind: txKind,
        amountVnd: cleaned,
        title: txTitle,
        category: txKind === 'transfer' ? 'Chuyển quỹ' : txCategory,
        txDate,
        notes: txNote.trim(),
      });
      setTxModalOpen(false);
      showNotice(
        'success',
        editingTxId
          ? pick(`Đã cập nhật giao dịch "${saved.title}".`, `Updated transaction "${saved.title}".`)
          : pick(
              `Đã ghi giao dịch "${saved.title}" (${formatVnd(saved.amountVnd)}).`,
              `Recorded "${saved.title}" (${formatVnd(saved.amountVnd)}).`
            )
      );
    } catch (err) {
      setTxError(err instanceof Error ? err.message : pick('Không thể lưu giao dịch.', 'Could not save transaction.'));
    }
  };

  const handleRequestDeleteTx = async (tx: FinanceTransaction) => {
    const linked =
      tx.kind === 'expense'
        ? activeTransactions.filter((t) => t.kind === 'refund' && t.refundOfTxId === tx.id)
        : [];
    if (linked.length > 0) {
      setConfirmBatchDeleteTx({ tx, linkedCount: linked.length });
      return;
    }
    try {
      const snap = await softDeleteFinanceTransactionWithUndo(db, tx.id);
      setActiveUndo(snap);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa giao dịch.', 'Could not delete transaction.'));
    }
  };

  const handleConfirmBatchDeleteTx = async () => {
    if (!confirmBatchDeleteTx) return;
    try {
      const snap = await softDeleteFinanceTransactionWithUndo(db, confirmBatchDeleteTx.tx.id, {
        includeLinkedRefunds: true,
      });
      setActiveUndo(snap);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa đợt giao dịch.', 'Could not delete transaction batch.'));
    } finally {
      setConfirmBatchDeleteTx(null);
    }
  };

  // Fund CRUD
  const openCreateFund = () => {
    setEditingFund(null);
    setFundName('');
    setFundBankCode('');
    setFundColor(STAGE_SWATCHES[(funds.length + 1) % STAGE_SWATCHES.length] ?? '#1d8a99');
    setFundOpening('0');
    setFundError(null);
    setFundModalOpen(true);
  };

  const openEditFund = (fund: FinanceFund) => {
    setEditingFund(fund);
    setFundName(fund.name);
    setFundBankCode(fund.bankCode ?? '');
    setFundColor(fund.color);
    setFundOpening(fund.openingBalanceVnd);
    setFundError(null);
    setFundModalOpen(true);
  };

  const handleSaveFund = async () => {
    setFundError(null);
    try {
      const trimmed = fundName.trim();
      if (!trimmed) throw new Error(pick('Tên quỹ không được để trống.', 'Fund name cannot be empty.'));
      const cleanedOpening = normalizeVndInput(fundOpening || '0');
      const parsed = parseOpeningBalanceVnd(cleanedOpening);
      const now = new Date().toISOString();

      if (editingFund) {
        await db.financeFunds.put({
          ...editingFund,
          name: trimmed,
          bankCode: fundBankCode.trim().toUpperCase().slice(0, 12),
          color: fundColor,
          openingBalanceVnd: parsed.toString(),
          localRev: editingFund.localRev + 1,
          updatedAt: now,
        });
        showNotice('success', pick(`Đã cập nhật quỹ "${trimmed}".`, `Updated fund "${trimmed}".`));
      } else {
        await db.financeFunds.put({
          id: createUuid(),
          name: trimmed,
          bankCode: fundBankCode.trim().toUpperCase().slice(0, 12),
          color: fundColor,
          openingBalanceVnd: parsed.toString(),
          isArchived: false,
          serverVersion: 0,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
          updatedAt: now,
        });
        showNotice('success', pick(`Đã thêm quỹ "${trimmed}".`, `Added fund "${trimmed}".`));
      }
      setFundModalOpen(false);
    } catch (err) {
      setFundError(err instanceof Error ? err.message : pick('Không thể lưu quỹ.', 'Could not save fund.'));
    }
  };

  const handleFundAction = async (fund: FinanceFund, action: 'archive' | 'unarchive' | 'delete') => {
    try {
      const displayFund = localizeDefaultName(fund.name, lang);
      if (action === 'unarchive') {
        await db.financeFunds.put({
          ...fund,
          isArchived: false,
          localRev: fund.localRev + 1,
          updatedAt: new Date().toISOString(),
        });
        showNotice('success', pick(`Đã bỏ lưu trữ quỹ "${fund.name}".`, `Unarchived fund "${displayFund}".`));
        return;
      }
      await deleteOrArchiveFinanceFund(db, fund.id, action);
      showNotice(
        'info',
        action === 'archive'
          ? pick(`Đã lưu trữ/ẩn quỹ "${fund.name}".`, `Archived fund "${displayFund}".`)
          : pick(`Đã xóa quỹ "${fund.name}".`, `Deleted fund "${displayFund}".`)
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể thực hiện thao tác trên quỹ.', 'Could not update fund.'));
    }
  };

  // Monthly Budget Save
  const handleSaveBudget = async () => {
    setBudgetError(null);
    try {
      const cleaned = normalizeVndInput(budgetLimit);
      const parsed = parseBudgetLimitVnd(cleaned);
      const existing = monthBudgets.find((b) => b.category === budgetCategory);
      const now = new Date().toISOString();
      await db.financeMonthlyBudgets.put({
        id: existing?.id ?? createUuid(),
        yearMonth,
        category: budgetCategory,
        limitVnd: parsed.toString(),
        serverVersion: existing?.serverVersion ?? 0,
        commitSeq: existing?.commitSeq ?? 0,
        localRev: (existing?.localRev ?? 0) + 1,
        lastOpId: null,
        updatedAt: now,
      });
      setBudgetLimit('');
      showNotice(
        'success',
        pick(
          `Đã đặt hạn mức ${formatVnd(parsed)} cho "${budgetCategory}" (${formatYearMonthLabel(yearMonth, lang)}).`,
          `Set ${formatVnd(parsed)} budget for "${localizeDefaultName(budgetCategory, lang)}" (${formatYearMonthLabel(yearMonth, lang)}).`
        )
      );
    } catch (err) {
      setBudgetError(err instanceof Error ? err.message : pick('Hạn mức không hợp lệ.', 'Invalid budget limit.'));
    }
  };

  const handleDeleteBudget = async (b: FinanceMonthlyBudget) => {
    await db.financeMonthlyBudgets.delete(b.id);
    showNotice(
      'info',
      pick(`Đã xóa hạn mức "${b.category}".`, `Deleted budget for "${localizeDefaultName(b.category, lang)}".`)
    );
  };

  const savingsRatePct =
    monthSummary.totalIncomeVnd > 0n
      ? Number((monthSummary.netSavingsVnd * 100n) / monthSummary.totalIncomeVnd)
      : 0;

  const previewAmountText = useMemo(() => {
    const cleaned = normalizeVndInput(txAmount);
    if (!cleaned || !/^-?[0-9]+$/.test(cleaned)) return null;
    try {
      return formatVnd(BigInt(cleaned));
    } catch {
      return null;
    }
  }, [txAmount]);

  const selectedRefundParent = activeExpenses.find((e) => e.id === txRefundOfId) ?? null;
  const selectedRefundRemaining = selectedRefundParent
    ? BigInt(selectedRefundParent.amountVnd) - (refundedByExpenseId.get(selectedRefundParent.id) ?? 0n)
    : 0n;

  return (
    <div className="space-y-6">
      {/* Header & Month Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="tide-page-title">{pick('Tài chính', 'Finance')}</h1>
          <p className="text-[0.9375rem] mt-1.5" style={{ color: 'var(--muted)' }}>
            {pick('Theo dõi quỹ, thu chi và tiết kiệm theo tháng.', 'Track funds, cashflow, and monthly savings.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full glass-panel border"
            style={{ borderColor: 'var(--line-strong)' }}
          >
            <button
              type="button"
              onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
              aria-label={pick('Tháng trước', 'Previous month')}
              className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-[0.9375rem] font-semibold tabular-nums min-w-[120px] text-center">
              {formatYearMonthLabel(yearMonth, lang)}
            </span>
            <button
              type="button"
              onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
              aria-label={pick('Tháng sau', 'Next month')}
              className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setYearMonth(currentYearMonth())}
            className="px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold border glass-panel cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ borderColor: 'var(--line-strong)' }}
          >
            {pick('Tháng này', 'This Month')}
          </button>

          <button
            type="button"
            onClick={() => openCreateTx('expense')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[1rem] font-semibold cursor-pointer shadow-sm"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <Plus className="w-[18px] h-[18px]" />
            {pick('Ghi giao dịch', 'New Entry')}
          </button>
        </div>
      </div>

      {/* 3 Sub-Tabs */}
      <div
        className="inline-flex flex-wrap p-1 rounded-2xl sm:rounded-full border gap-1"
        style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
        role="tablist"
        aria-label={pick('Phân mục Tài chính', 'Finance sections')}
        onKeyDown={(e) =>
          handleTabListKeyDown(e, ['overview', 'monthly', 'funds'] as const, tab, setTab)
        }
      >
        {(
          [
            { id: 'overview', label: pick('Tổng quan', 'Overview') },
            { id: 'monthly', label: pick('Kế hoạch tháng', 'Monthly Plan') },
            { id: 'funds', label: pick('Quỹ & Sổ giao dịch', 'Funds & Ledger') },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            type="button"
            onClick={() => setTab(t.id)}
            className="px-4 py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
            style={
              tab === t.id
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div key="fin-overview" className="space-y-5 tide-view-enter">
          {/* 4 Color-Blocked KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div
              className="rounded-3xl p-5 text-white shadow-sm"
              style={{ background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)' }}
            >
              <div className="text-[11.5px] uppercase tracking-[0.1em] opacity-85 font-semibold">
                {pick('Tổng tài sản', 'Total Net Worth')}
              </div>
              <div className="font-title font-extrabold text-[24px] tracking-[-0.03em] mt-2 tabular-nums">
                <AnimatedNumber value={formatVnd(totalNetWorthVnd)} />
              </div>
              <div className="text-[12px] mt-1.5 opacity-85">
                {pick(`${funds.length} quỹ (${activeFunds.length} đang dùng)`, `${funds.length} funds (${activeFunds.length} active)`)}
              </div>
            </div>

            <div
              className="rounded-3xl p-5 text-white shadow-sm"
              style={{ background: 'linear-gradient(135deg, #0f766e 0%, #1d8a99 100%)' }}
            >
              <div className="text-[11.5px] uppercase tracking-[0.1em] opacity-85 font-semibold">
                {pick('Thu', 'Income')} {formatYearMonthLabel(yearMonth, lang)}
              </div>
              <div className="font-title font-extrabold text-[24px] tracking-[-0.03em] mt-2 tabular-nums">
                <AnimatedNumber value={formatVnd(monthSummary.totalIncomeVnd)} />
              </div>
              <div className="text-[12px] mt-1.5 opacity-85">
                {pick('Tổng thu nhập trong tháng', 'Total income this month')}
              </div>
            </div>

            <div
              className="rounded-3xl p-5 text-white shadow-sm"
              style={{ background: 'linear-gradient(135deg, #ca8a04 0%, #d97706 100%)' }}
            >
              <div className="text-[11.5px] uppercase tracking-[0.1em] opacity-90 font-semibold">
                {pick('Chi ròng tháng này', 'Net Expense')}
              </div>
              <div className="font-title font-extrabold text-[24px] tracking-[-0.03em] mt-2 tabular-nums">
                <AnimatedNumber value={formatVnd(monthSummary.netExpenseVnd)} />
              </div>
              <div className="text-[12px] mt-1.5 opacity-95 tabular-nums">
                {monthSummary.totalRefundVnd > 0n
                  ? pick(
                      `Chi tiêu trừ hoàn tiền (${formatVnd(monthSummary.grossExpenseVnd)} − ${formatVnd(monthSummary.totalRefundVnd)})`,
                      `Expenses minus refunds (${formatVnd(monthSummary.grossExpenseVnd)} − ${formatVnd(monthSummary.totalRefundVnd)})`
                    )
                  : pick('Tổng chi trừ các khoản hoàn tiền trong tháng', 'Total expenses minus refunds this month')}
              </div>
            </div>

            <div
              className="rounded-3xl p-5 text-white shadow-sm"
              style={{ background: 'linear-gradient(135deg, #0f1d24 0%, #1e3a48 100%)' }}
            >
              <div className="text-[11.5px] uppercase tracking-[0.1em] opacity-85 font-semibold">
                {pick('Tiết kiệm ròng', 'Net Savings')}
              </div>
              <div className="font-title font-extrabold text-[24px] tracking-[-0.03em] mt-2 tabular-nums">
                <AnimatedNumber value={formatVnd(monthSummary.netSavingsVnd)} />
              </div>
              <div className="text-[12px] mt-1.5 opacity-90 tabular-nums">
                {monthSummary.totalIncomeVnd > 0n
                  ? pick(
                      `Thu nhập − Chi ròng (${savingsRatePct}% thu nhập)`,
                      `Income − Net expense (${savingsRatePct}% of income)`
                    )
                  : pick('Thu nhập − Chi ròng trong tháng', 'Income minus net expense this month')}
              </div>
            </div>
          </div>

          {/* Interactive Charts OR Clear 2-Step Onboarding when no transactions exist yet */}
          {activeTransactions.length === 0 ? (
            <div className="rounded-3xl p-5 sm:p-6 glass-panel-strong space-y-4">
              <div className="space-y-1">
                <h2 className="font-title font-bold text-[1.0625rem]">
                  {pick('Bắt đầu theo dõi tài chính trong 2 bước', 'Start tracking your finances in 2 steps')}
                </h2>
                <p className="text-[0.875rem]" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Biểu đồ dòng tiền, biểu đồ tròn và so sánh 6 tháng sẽ tự động hiển thị ngay khi bạn có giao dịch đầu tiên.',
                    'Cashflow, category pie, and 6-month bar charts will appear automatically as soon as you record your first entry.'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div
                  className="rounded-2xl p-4 border flex flex-col justify-between gap-3"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                >
                  <div className="space-y-1">
                    <div className="font-title font-bold text-[0.9375rem]">
                      {pick('1. Thiết lập số dư ban đầu', '1. Set opening fund balances')}
                    </div>
                    <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Nhập số tiền hiện có trong Ví tiền mặt hoặc Ngân hàng chính để Tổng tài sản phản ánh đúng thực tế.',
                        'Enter your current balance for Cash Wallet or Main Bank so Total Net Worth starts accurately.'
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeFunds[0] && (
                      <button
                        type="button"
                        onClick={() => openEditFund(activeFunds[0]!)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.8125rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ borderColor: 'var(--line-strong)', background: 'var(--paper)' }}
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        {pick(
                          `Đặt số dư ${localizeDefaultName(activeFunds[0].name, lang)}`,
                          `Set ${localizeDefaultName(activeFunds[0].name, lang)} balance`
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTab('funds')}
                      className="px-3 py-2 rounded-full text-[0.8125rem] font-semibold hover:underline cursor-pointer"
                      style={{ color: 'var(--accent-teal)' }}
                    >
                      {pick('Quản lý tất cả quỹ →', 'Manage all funds →')}
                    </button>
                  </div>
                </div>

                <div
                  className="rounded-2xl p-4 border flex flex-col justify-between gap-3"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                >
                  <div className="space-y-1">
                    <div className="font-title font-bold text-[0.9375rem]">
                      {pick('2. Ghi giao dịch đầu tiên', '2. Record your first transaction')}
                    </div>
                    <p className="text-[0.8125rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
                      {pick(
                        'Thử ghi một khoản chi ăn uống hoặc khoản thu nhập tháng này để xem dòng tiền cập nhật tức thì.',
                        'Add a quick expense or income entry for this month to see your live cashflow update.'
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openCreateTx('expense')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.8125rem] font-semibold cursor-pointer"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {pick('Ghi chi tiêu', 'Add Expense')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateTx('income')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.8125rem] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ borderColor: 'var(--line-strong)', background: 'var(--paper)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {pick('Ghi thu nhập', 'Add Income')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <FinanceChartsPanel
              yearMonth={yearMonth}
              transactions={transactions}
              sparkline={sparkline}
              onSelectYearMonth={setYearMonth}
            />
          )}

          {/* Recent Transactions in Month */}
          <div className="rounded-3xl p-5 glass-panel-strong">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <h2 className="font-title font-bold text-[16px]">
                {pick('Giao dịch trong', 'Transactions in')} {formatYearMonthLabel(yearMonth, lang)} ({monthTransactions.length})
              </h2>
              <button
                type="button"
                onClick={() => setTab('funds')}
                className="text-[12.5px] font-semibold underline-offset-2 hover:underline cursor-pointer"
                style={{ color: 'var(--accent-teal)' }}
              >
                {pick('Xem toàn bộ sổ →', 'View full ledger →')}
              </button>
            </div>

            {monthTransactions.length === 0 ? (
              <div key={`empty-${yearMonth}`} className="py-8 text-center tide-fade-soft">
                <div className="text-[14px] font-medium">
                  {pick('Chưa có giao dịch nào trong tháng này', 'No transactions this month yet')}
                </div>
                <div className="text-[12.5px] mt-1 mb-4" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Ghi khoản thu, chi, chuyển quỹ hoặc hoàn tiền để theo dõi dòng tiền tức thì.',
                    'Record income, expenses, transfers, or refunds to track your cashflow live.'
                  )}
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openCreateTx('income')}
                    className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ borderColor: 'var(--line-strong)' }}
                  >
                    + {pick('Ghi thu nhập', 'Add Income')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateTx('expense')}
                    className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    + {pick('Ghi chi tiêu', 'Add Expense')}
                  </button>
                </div>
              </div>
            ) : (
              <div key={`txs-${yearMonth}`} className="divide-y tide-fade-soft" style={{ borderColor: 'var(--line)' }}>
                {monthTransactions.slice(0, 8).map((tx) => {
                  const meta = KIND_META[tx.kind];
                  const fromFund = fundMap.get(tx.fundId);
                  const toFund = tx.counterpartyFundId ? fundMap.get(tx.counterpartyFundId) : null;
                  return (
                    <div
                      key={tx.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0"
                          style={{ background: meta.bg, color: meta.color }}
                        >
                          {tx.kind === 'income' && <ArrowDownLeft className="w-4 h-4" />}
                          {tx.kind === 'expense' && <ArrowUpRight className="w-4 h-4" />}
                          {tx.kind === 'transfer' && <ArrowLeftRight className="w-4 h-4" />}
                          {tx.kind === 'refund' && <RotateCcw className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[14px] truncate">{tx.title}</div>
                          <div className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>
                            {tx.txDate} — {localizeDefaultName(tx.category, lang)} (
                            {tx.kind === 'transfer'
                              ? `${fromFund ? localizeDefaultName(fromFund.name, lang) : '?'} → ${toFund ? localizeDefaultName(toFund.name, lang) : '?'}`
                              : fromFund ? localizeDefaultName(fromFund.name, lang) : pick('Quỹ', 'Fund')}
                            )
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="font-semibold text-[14px] tabular-nums"
                          style={{ color: meta.color }}
                        >
                          {meta.sign}
                          {formatVnd(tx.amountVnd)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditTx(tx)}
                          aria-label={pick(`Sửa ${tx.title}`, `Edit ${tx.title}`)}
                          title={pick('Sửa giao dịch', 'Edit transaction')}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRequestDeleteTx(tx)}
                          aria-label={pick(`Xóa ${tx.title}`, `Delete ${tx.title}`)}
                          title={pick('Xóa giao dịch', 'Delete transaction')}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MONTHLY PLAN & BUDGETS */}
      {tab === 'monthly' && (
        <div key="fin-monthly" className="space-y-5 tide-view-enter">
          {/* Monthly Ratio Card */}
          <div className="rounded-3xl p-5 glass-panel-strong grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
                {pick('Tổng thu', 'Total Income')} ({formatYearMonthLabel(yearMonth, lang)})
              </div>
              <div className="font-title font-bold text-[22px] mt-1 tabular-nums text-teal-700 dark:text-teal-300">
                {formatVnd(monthSummary.totalIncomeVnd)}
              </div>
            </div>
            <div>
              <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
                {pick('Chi ròng (đã trừ hoàn tiền)', 'Net Expense (after refunds)')}
              </div>
              <div className="font-title font-bold text-[22px] mt-1 tabular-nums text-amber-700 dark:text-amber-300">
                {formatVnd(monthSummary.netExpenseVnd)}
              </div>
            </div>
            <div>
              <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
                {pick('Tiết kiệm ròng & Tỷ lệ', 'Net Savings & Rate')}
              </div>
              <div className="font-title font-bold text-[22px] mt-1 tabular-nums">
                {formatVnd(monthSummary.netSavingsVnd)}{' '}
                <span className="text-[13px] font-semibold opacity-70">({savingsRatePct}%)</span>
              </div>
            </div>
          </div>

          {/* Add / Update Category Budget */}
          <div className="rounded-3xl p-5 glass-panel-strong space-y-4">
            <h2 className="font-title font-bold text-[16px]">
              {pick('Hạn mức ngân sách theo danh mục', 'Category Budgets')} ({formatYearMonthLabel(yearMonth, lang)})
            </h2>

            <div className="flex flex-wrap items-end gap-2.5">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[11.5px] font-semibold mb-1 opacity-75">
                  {pick('Danh mục chi tiêu', 'Expense Category')}
                </label>
                <select
                  value={budgetCategory}
                  onChange={(e) => setBudgetCategory(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/80 dark:bg-slate-900/80"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {localizeDefaultName(c, lang)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-1 min-w-[180px]">
                <label className="block text-[11.5px] font-semibold mb-1 opacity-75">
                  {pick('Hạn mức (VND)', 'Budget Limit (VND)')}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={budgetLimit}
                  onChange={(e) => setBudgetLimit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleSaveBudget();
                    }
                  }}
                  placeholder={pick('VD: 5000000', 'e.g. 5000000')}
                  className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/80 dark:bg-slate-900/80 tabular-nums"
                  style={{ borderColor: 'var(--line-strong)' }}
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSaveBudget()}
                className="px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                {pick('Lưu hạn mức', 'Save Limit')}
              </button>
            </div>

            {budgetError && (
              <div role="alert" className="text-[12.5px] font-medium text-red-600 dark:text-red-400 tide-expand-panel">
                {budgetError}
              </div>
            )}

            {monthBudgets.length === 0 ? (
              <p key={`budgets-empty-${yearMonth}`} className="text-[13px] py-4 tide-fade-soft" style={{ color: 'var(--muted)' }}>
                {pick(
                  `Chưa đặt hạn mức nào cho ${formatYearMonthLabel(yearMonth, lang)}. Chọn danh mục và nhập số tiền VND ở trên để bắt đầu theo dõi.`,
                  `No budgets set for ${formatYearMonthLabel(yearMonth, lang)} yet. Pick a category and enter a VND limit above to start tracking.`
                )}
              </p>
            ) : (
              <div key={`budgets-${yearMonth}`} className="space-y-3 pt-1 tide-fade-soft">
                {monthBudgets.map((b) => {
                  const rawSpent = monthlyCategorySpend.get(b.category) ?? 0n;
                  const spent = rawSpent > 0n ? rawSpent : 0n;
                  const limit = BigInt(b.limitVnd);
                  const over = spent > limit;
                  const pct =
                    limit === 0n
                      ? spent > 0n
                        ? 100
                        : 0
                      : Math.min(100, Number((spent * 100n) / limit));

                  return (
                    <div
                      key={b.id}
                      className="p-3.5 rounded-2xl border"
                      style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[13px] mb-1.5">
                        <span className="font-semibold">{localizeDefaultName(b.category, lang)}</span>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className={over ? 'font-bold text-red-600 dark:text-red-400' : 'font-semibold'}>
                            {formatVnd(spent)} / {formatVnd(limit)}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteBudget(b)}
                            aria-label={pick(`Xóa hạn mức ${b.category}`, `Delete budget ${localizeDefaultName(b.category, lang)}`)}
                            className="p-1 rounded-full hover:bg-red-500/12 text-red-600 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden bg-black/10 dark:bg-white/12">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            background: over ? 'var(--accent-coral)' : 'var(--accent-teal)',
                          }}
                        />
                      </div>
                      {over && (
                        <div className="text-[11.5px] mt-1 font-medium text-red-600 dark:text-red-400 tabular-nums">
                          {pick(`Vượt ngân sách ${formatVnd(spent - limit)}`, `Over budget by ${formatVnd(spent - limit)}`)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: FUNDS & LEDGER */}
      {tab === 'funds' && (
        <div key="fin-funds" className="space-y-5 tide-view-enter">
          {/* Funds Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="font-title font-bold text-[18px]">
                {pick(`Danh sách quỹ (${visibleFunds.length})`, `Funds (${visibleFunds.length})`)}
              </h2>
              <label className="inline-flex items-center gap-1.5 text-[12.5px] cursor-pointer" style={{ color: 'var(--muted)' }}>
                <input
                  type="checkbox"
                  checked={showArchivedFunds}
                  onChange={(e) => setShowArchivedFunds(e.target.checked)}
                />
                {pick('Hiện quỹ đã lưu trữ', 'Show archived funds')}
              </label>
            </div>
            <button
              type="button"
              onClick={openCreateFund}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold border glass-panel cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              style={{ borderColor: 'var(--line-strong)' }}
            >
              <Wallet className="w-3.5 h-3.5" />
              {pick('Thêm quỹ mới', 'Add Fund')}
            </button>
          </div>

          {/* Fund Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {visibleFunds.map((f) => {
              const bal = byFundId.get(f.id) ?? 0n;
              const fundLabel = localizeDefaultName(f.name, lang);
              return (
                <div
                  key={f.id}
                  className="rounded-3xl p-4 glass-panel-strong flex flex-col justify-between gap-3"
                  style={f.isArchived ? { opacity: 0.68 } : undefined}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ background: f.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[14.5px] truncate">{fundLabel}</div>
                        <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                          {f.bankCode || pick('QUỸ', 'FUND')} {f.isArchived ? pick('(Đã lưu trữ)', '(Archived)') : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditFund(f)}
                        aria-label={pick(`Sửa quỹ ${f.name}`, `Edit fund ${fundLabel}`)}
                        title={pick('Sửa quỹ', 'Edit fund')}
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {f.isArchived ? (
                        <button
                          type="button"
                          onClick={() => void handleFundAction(f, 'unarchive')}
                          aria-label={pick(`Bỏ lưu trữ quỹ ${f.name}`, `Unarchive fund ${fundLabel}`)}
                          title={pick('Bỏ lưu trữ', 'Unarchive')}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <ArchiveRestore className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleFundAction(f, 'archive')}
                          aria-label={pick(`Lưu trữ quỹ ${f.name}`, `Archive fund ${fundLabel}`)}
                          title={pick('Lưu trữ/Ẩn quỹ', 'Archive / Hide fund')}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleFundAction(f, 'delete')}
                        aria-label={pick(`Xóa quỹ ${f.name}`, `Delete fund ${fundLabel}`)}
                        title={pick('Xóa quỹ (chỉ khi chưa có giao dịch)', 'Delete fund (only if empty)')}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="font-title font-extrabold text-[21px] tabular-nums tracking-[-0.02em]">
                      {formatVnd(bal)}
                    </div>
                    <div className="text-[11.5px] mt-0.5 tabular-nums" style={{ color: 'var(--muted)' }}>
                      {pick('Số dư đầu kỳ:', 'Opening balance:')} {formatVnd(f.openingBalanceVnd)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Full Ledger */}
          <div className="rounded-3xl p-5 glass-panel-strong space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-title font-bold text-[16px]">
                {pick(`Sổ giao dịch (${filteredLedger.length})`, `Transaction Ledger (${filteredLedger.length})`)}
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={pick('Lọc theo quỹ', 'Filter by fund')}
                  value={filterFundId}
                  onChange={(e) => setFilterFundId(e.target.value)}
                  className="rounded-full px-3 py-1.5 text-[12.5px] border bg-white/80 dark:bg-slate-900/80"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <option value="all">{pick('Tất cả quỹ', 'All funds')}</option>
                  {funds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {localizeDefaultName(f.name, lang)}
                    </option>
                  ))}
                </select>

                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none opacity-65"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={pick('Tìm giao dịch...', 'Search transactions...')}
                    className="pl-8 pr-3 py-1.5 rounded-full text-[12.5px] border bg-white/80 dark:bg-slate-900/80 w-44"
                    style={{ borderColor: 'var(--line-strong)' }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: pick('Tất cả', 'All') },
                  { id: 'income', label: pick('Thu nhập', 'Income') },
                  { id: 'expense', label: pick('Chi tiêu', 'Expense') },
                  { id: 'transfer', label: pick('Chuyển quỹ', 'Transfer') },
                  { id: 'refund', label: pick('Hoàn tiền', 'Refund') },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setFilterKind(k.id)}
                  className="px-3 py-1 rounded-full text-[12px] font-semibold border cursor-pointer"
                  style={
                    filterKind === k.id
                      ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                      : { borderColor: 'var(--line-strong)', color: 'var(--muted)' }
                  }
                >
                  {k.label}
                </button>
              ))}
            </div>

            {filteredLedger.length === 0 ? (
              <div
                key={`ledger-empty-${filterKind}-${filterFundId}`}
                className="py-8 text-center text-[13px] tide-fade-soft"
                style={{ color: 'var(--muted)' }}
              >
                {pick('Không có giao dịch nào khớp bộ lọc hiện tại.', 'No transactions match your current filter.')}
              </div>
            ) : (
              <div
                key={`ledger-${filterKind}-${filterFundId}`}
                className="divide-y tide-fade-soft"
                style={{ borderColor: 'var(--line)' }}
              >
                {filteredLedger.map((tx) => {
                  const meta = KIND_META[tx.kind];
                  const fromFund = fundMap.get(tx.fundId);
                  const toFund = tx.counterpartyFundId ? fundMap.get(tx.counterpartyFundId) : null;
                  const parentExp = tx.refundOfTxId
                    ? activeTransactions.find((e) => e.id === tx.refundOfTxId)
                    : null;
                  return (
                    <div
                      key={tx.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{ background: meta.bg, color: meta.color }}
                          >
                            {pick(meta.label, meta.labelEn)}
                          </span>
                          <span className="font-semibold text-[14px]">{tx.title}</span>
                        </div>
                        <div className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                          {tx.txDate} — {localizeDefaultName(tx.category, lang)} (
                          {tx.kind === 'transfer'
                            ? `${fromFund ? localizeDefaultName(fromFund.name, lang) : '?'} → ${toFund ? localizeDefaultName(toFund.name, lang) : '?'}`
                            : fromFund ? localizeDefaultName(fromFund.name, lang) : pick('Quỹ', 'Fund')}
                          )
                          {parentExp && pick(` — Hoàn cho "${parentExp.title}"`, ` — Refund for "${parentExp.title}"`)}
                          {tx.notes && ` — ${tx.notes}`}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="font-semibold text-[14px] tabular-nums"
                          style={{ color: meta.color }}
                        >
                          {meta.sign}
                          {formatVnd(tx.amountVnd)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditTx(tx)}
                          aria-label={pick(`Sửa ${tx.title}`, `Edit ${tx.title}`)}
                          title={pick('Sửa giao dịch', 'Edit transaction')}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRequestDeleteTx(tx)}
                          aria-label={pick(`Xóa ${tx.title}`, `Delete ${tx.title}`)}
                          title={pick('Xóa giao dịch', 'Delete transaction')}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TRANSACTION MODAL */}
      <ModalDialog
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        titleId="finance-tx-modal-title"
        wide
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTxModalOpen(false)}
              className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              {pick('Hủy', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleSaveTx()}
              className="px-5 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
              style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
            >
              {editingTxId ? pick('Lưu thay đổi', 'Save Changes') : pick('Lưu giao dịch', 'Save Entry')}
            </button>
          </div>
        }
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="finance-tx-modal-title" className="font-title font-bold text-[19px]">
            {editingTxId ? pick('Chỉnh sửa giao dịch', 'Edit Transaction') : pick('Ghi giao dịch mới', 'New Transaction')}
          </h2>
          <button
            type="button"
            onClick={() => setTxModalOpen(false)}
            aria-label={pick('Đóng', 'Close')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Kind Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-4">
          {(['expense', 'income', 'transfer', 'refund'] as const).map((k) => (
            <button
              key={k}
              type="button"
              disabled={editingTxId !== null && editingTxId !== '' && txKind !== k}
              onClick={() => handleSelectKind(k)}
              className="py-2 px-2.5 rounded-xl text-[12.5px] font-semibold border cursor-pointer disabled:opacity-45"
              style={
                txKind === k
                  ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                  : { borderColor: 'var(--line-strong)' }
              }
            >
              {pick(KIND_META[k].label, KIND_META[k].labelEn)}
            </button>
          ))}
        </div>

        <div className="space-y-3.5">
          {txKind === 'refund' && (
            <div className="tide-expand-panel">
              <label className="block text-[12px] font-semibold mb-1">
                {pick('Khoản chi gốc cần hoàn tiền', 'Original Expense to Refund')}
              </label>
              {activeExpenses.length === 0 ? (
                <div className="text-[12.5px] text-amber-700 dark:text-amber-300">
                  {pick('Chưa có khoản chi nào đang hoạt động để liên kết hoàn tiền.', 'No active expenses available to link a refund.')}
                </div>
              ) : (
                <select
                  value={txRefundOfId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTxRefundOfId(id);
                    const p = activeExpenses.find((x) => x.id === id);
                    if (p) {
                      setTxCategory(p.category);
                      if (!editingTxId && !txTitle.trim()) {
                        setTxTitle(pick(`Hoàn tiền: ${p.title}`, `Refund: ${p.title}`));
                      }
                    }
                  }}
                  className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  {activeExpenses.map((e) => {
                    const refunded = refundedByExpenseId.get(e.id) ?? 0n;
                    const remain = BigInt(e.amountVnd) - refunded;
                    return (
                      <option key={e.id} value={e.id}>
                        {e.txDate} — {e.title} ({formatVnd(e.amountVnd)}, {pick('còn hoàn tối đa', 'refundable up to')} {formatVnd(remain)})
                      </option>
                    );
                  })}
                </select>
              )}
              {selectedRefundParent && (
                <div className="text-[11.5px] mt-1 tabular-nums" style={{ color: 'var(--muted)' }}>
                  {pick('Hạn mức còn được hoàn cho khoản chi này:', 'Remaining refundable balance:')}{' '}
                  <strong>{formatVnd(selectedRefundRemaining)}</strong>{' '}
                  {pick('(có thể nhận về quỹ khác trong cùng tài khoản).', '(can be credited to any fund).')}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold mb-1">{pick('Tiêu đề', 'Title')}</label>
              <input
                type="text"
                value={txTitle}
                onChange={(e) => setTxTitle(e.target.value)}
                placeholder={
                  txKind === 'transfer'
                    ? pick('VD: Chuyển sang ngân hàng', 'e.g. Move to bank')
                    : txKind === 'income'
                      ? pick('VD: Lương tháng', 'e.g. Monthly salary')
                      : pick('VD: Ăn trưa, Tiền điện...', 'e.g. Lunch, Utility bill...')
                }
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                style={{ borderColor: 'var(--line-strong)' }}
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1">{pick('Số tiền (VND)', 'Amount (VND)')}</label>
              <input
                type="text"
                inputMode="numeric"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder={pick('VD: 250000', 'e.g. 250000')}
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85 tabular-nums"
                style={{ borderColor: 'var(--line-strong)' }}
              />
              {previewAmountText && (
                <div className="text-[11.5px] mt-0.5 font-semibold tabular-nums" style={{ color: 'var(--accent-teal)' }}>
                  = {previewAmountText}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold mb-1">
                {txKind === 'transfer'
                  ? pick('Từ quỹ (nguồn)', 'From Fund (Source)')
                  : txKind === 'refund'
                    ? pick('Quỹ nhận hoàn tiền', 'Refund Receiving Fund')
                    : pick('Quỹ', 'Fund')}
              </label>
              <select
                value={txFundId}
                onChange={(e) => {
                  const nextFundId = e.target.value;
                  setTxFundId(nextFundId);
                  if (txKind === 'transfer' && nextFundId === txCounterpartyFundId) {
                    const other = activeFunds.find((f) => f.id !== nextFundId) ?? funds.find((f) => f.id !== nextFundId);
                    setTxCounterpartyFundId(other?.id ?? '');
                  }
                }}
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                {funds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {localizeDefaultName(f.name, lang)} {f.isArchived ? pick('(Đã lưu trữ)', '(Archived)') : ''}
                  </option>
                ))}
              </select>
            </div>

            {txKind === 'transfer' ? (
              <div className="tide-expand-panel">
                <label className="block text-[12px] font-semibold mb-1">{pick('Sang quỹ (đích)', 'To Fund (Destination)')}</label>
                <select
                  value={txCounterpartyFundId}
                  onChange={(e) => setTxCounterpartyFundId(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <option value="">{pick('-- Chọn quỹ đích --', '-- Select destination fund --')}</option>
                  {funds
                    .filter((f) => f.id !== txFundId)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {localizeDefaultName(f.name, lang)} {f.isArchived ? pick('(Đã lưu trữ)', '(Archived)') : ''}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-[12px] font-semibold mb-1">{pick('Danh mục', 'Category')}</label>
                <select
                  value={txCategory}
                  onChange={(e) => setTxCategory(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  {(txKind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => (
                    <option key={c} value={c}>
                      {localizeDefaultName(c, lang)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold mb-1">{pick('Ngày giao dịch', 'Transaction Date')}</label>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85 tabular-nums"
                style={{ borderColor: 'var(--line-strong)' }}
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1">{pick('Ghi chú (tùy chọn)', 'Notes (optional)')}</label>
              <input
                type="text"
                value={txNote}
                onChange={(e) => setTxNote(e.target.value)}
                placeholder={pick('Ghi chú thêm...', 'Additional details...')}
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                style={{ borderColor: 'var(--line-strong)' }}
              />
            </div>
          </div>

          {txError && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium tide-expand-panel"
              style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
            >
              {txError}
            </div>
          )}
        </div>
      </ModalDialog>

      {/* FUND MODAL */}
      <ModalDialog
        open={fundModalOpen}
        onClose={() => setFundModalOpen(false)}
        titleId="finance-fund-modal-title"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFundModalOpen(false)}
              className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              {pick('Hủy', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleSaveFund()}
              className="px-5 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
              style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
            >
              {pick('Lưu quỹ', 'Save Fund')}
            </button>
          </div>
        }
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="finance-fund-modal-title" className="font-title font-bold text-[18px]">
            {editingFund ? pick('Chỉnh sửa quỹ', 'Edit Fund') : pick('Thêm quỹ mới', 'Add Fund')}
          </h2>
          <button
            type="button"
            onClick={() => setFundModalOpen(false)}
            aria-label={pick('Đóng', 'Close')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="block text-[12px] font-semibold mb-1">{pick('Tên quỹ', 'Fund Name')}</label>
            <input
              type="text"
              value={fundName}
              onChange={(e) => setFundName(e.target.value)}
              placeholder={pick('VD: Vietcombank, Quỹ dự phòng...', 'e.g. Checking, Emergency Fund...')}
              className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
              style={{ borderColor: 'var(--line-strong)' }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold mb-1">{pick('Mã viết tắt / Ngân hàng', 'Code / Bank')}</label>
              <input
                type="text"
                value={fundBankCode}
                onChange={(e) => setFundBankCode(e.target.value)}
                placeholder={pick('VD: VCB, CASH...', 'e.g. VCB, CASH...')}
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85"
                style={{ borderColor: 'var(--line-strong)' }}
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold mb-1">{pick('Số dư đầu kỳ (VND)', 'Opening Balance (VND)')}</label>
              <input
                type="text"
                inputMode="numeric"
                value={fundOpening}
                onChange={(e) => setFundOpening(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl px-3 py-2 text-[13px] border bg-white/85 dark:bg-slate-900/85 tabular-nums"
                style={{ borderColor: 'var(--line-strong)' }}
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold mb-1.5">{pick('Màu đại diện', 'Accent Color')}</label>
            <div className="flex flex-wrap gap-2">
              {STAGE_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFundColor(c)}
                  aria-label={pick(`Chọn màu ${c}`, `Select color ${c}`)}
                  className="w-7 h-7 rounded-full cursor-pointer border-2"
                  style={{
                    background: c,
                    borderColor: fundColor === c ? 'var(--ink)' : 'transparent',
                  }}
                />
              ))}
            </div>
          </div>

          {fundError && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium tide-expand-panel"
              style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
            >
              {fundError}
            </div>
          )}
        </div>
      </ModalDialog>

      {/* LINKED-REFUND BATCH DELETE CONFIRMATION */}
      <ModalDialog
        open={confirmBatchDeleteTx !== null}
        onClose={() => setConfirmBatchDeleteTx(null)}
        titleId="confirm-batch-delete-tx-title"
      >
        <h2 id="confirm-batch-delete-tx-title" className="font-title font-bold text-[18px] mb-2">
          {pick('Khoản chi có hoàn tiền liên kết', 'Expense has linked refunds')}
        </h2>
        <p className="text-[13.5px] mb-5 leading-relaxed" style={{ color: 'var(--muted)' }}>
          {pick('Khoản chi ', 'Expense ')}
          <strong>{confirmBatchDeleteTx?.tx.title}</strong>
          {pick(' đang gắn với ', ' is linked to ')}
          <strong>
            {pick(
              `${confirmBatchDeleteTx?.linkedCount} khoản hoàn tiền`,
              `${confirmBatchDeleteTx?.linkedCount} active refund(s)`
            )}
          </strong>
          {pick(
            ' đang hoạt động. Bạn có muốn xóa cả khoản chi và các khoản hoàn tiền liên kết theo cùng một đợt (có thể hoàn tác trong 8 giây hoặc khôi phục lại cùng nhau từ Thùng rác)?',
            '. Delete this expense and its linked refunds together (undoable for 8 seconds or restorable together from Trash)?'
          )}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmBatchDeleteTx(null)}
            className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            {pick('Giữ lại', 'Keep')}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmBatchDeleteTx()}
            className="px-4 py-2 rounded-full text-[13px] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
          >
            {pick(
              `Xóa cả đợt (${(confirmBatchDeleteTx?.linkedCount ?? 0) + 1} mục)`,
              `Delete batch (${(confirmBatchDeleteTx?.linkedCount ?? 0) + 1} items)`
            )}
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
