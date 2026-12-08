import { z } from 'zod';
import {
  createUuid,
  ensureWorkspaceDefaults,
  resolveDefaultNoteGroupId,
  resolveDefaultTaskGroupId,
  type TideDatabase,
} from '../db/dexie';
import {
  DEFAULT_ACCOUNT_PREFERENCES,
  MAX_BACKUP_BYTES,
  MAX_SAFE_VND,
  MIN_OPENING_BALANCE_VND,
  type AccountPreferences,
  type FinanceFund,
  type FinanceMonthlyBudget,
  type FinanceTransaction,
  type NoteGroup,
  type Project,
  type ProjectNode,
  type QuickNote,
  type TaskGroup,
  type WorkItem,
  type WorkItemException,
} from '../types/models';

const nonEmptyTrimmed = z.string().refine((s) => s.trim().length > 0, 'Không được để trống');
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const intStrRe = /^-?[0-9]+$/;

const txAmountVndSchema = z.string().refine((s) => {
  if (!intStrRe.test(s.trim())) return false;
  const v = BigInt(s.trim());
  return v >= 1n && v <= MAX_SAFE_VND;
}, 'Số tiền giao dịch VND không hợp lệ');

const openingBalanceVndSchema = z.string().refine((s) => {
  if (!intStrRe.test(s.trim())) return false;
  const v = BigInt(s.trim());
  return v >= MIN_OPENING_BALANCE_VND && v <= MAX_SAFE_VND;
}, 'Số dư đầu kỳ VND không hợp lệ');

const budgetLimitVndSchema = z.string().refine((s) => {
  if (!intStrRe.test(s.trim())) return false;
  const v = BigInt(s.trim());
  return v >= 0n && v <= MAX_SAFE_VND;
}, 'Hạn mức ngân sách VND không hợp lệ');

const backupPreferencesSchema = z.object({
  bgMode: z.enum(['ocean', 'gradient', 'image']),
  gradientId: z.string(),
  oceanNight: z.boolean(),
  glassOpacity: z.number().int().min(20).max(90),
  glassBlur: z.number().int().min(0).max(24),
  glassStyle: z.enum(['frosted', 'liquid']).optional(),
  liquidRefraction: z.number().int().min(0).max(100).optional(),
  colorPalette: z.enum(['ocean', 'forest', 'sand', 'lavender', 'coral', 'mono']).optional(),
  fontFamily: z.enum(['jakarta', 'be-vietnam', 'source-serif', 'noto-serif', 'nunito', 'jetbrains-mono']).optional(),
  completedDisplay: z.enum(['hide', 'strike', 'flexible']),
  excludedReportIds: z.array(z.string()),
});

const backupTaskGroupSchema = z.object({
  id: z.string().min(1),
  name: nonEmptyTrimmed,
  color: nonEmptyTrimmed,
  sortOrder: z.number().int(),
  isDefault: z.boolean(),
  deletedAt: z.string().nullable(),
  deleteBatchId: z.string().nullable(),
  updatedAt: z.string(),
});

const backupNoteGroupSchema = backupTaskGroupSchema;

const backupWorkItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['task', 'reminder']),
  groupId: z.string().nullable(),
  originalGroupName: z.string().nullable(),
  title: nonEmptyTrimmed,
  notes: z.string(),
  anchorDate: z.string().regex(dateRe).nullable(),
  anchorDay: z.number().int().min(1).max(31).nullable(),
  dueDate: z.string().regex(dateRe).nullable(),
  dueTime: z.string().regex(timeRe).nullable(),
  seriesEndDate: z.string().regex(dateRe).nullable(),
  seriesRootId: z.string().nullable(),
  splitFromId: z.string().nullable(),
  advanceAlerts: z.array(z.enum(['1d', '2d', '3d', '1w'])),
  recurrenceRule: z
    .object({
      freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
      interval: z.number().int().min(1),
      byWeekday: z.array(z.number().int().min(0).max(6)).optional(),
    })
    .nullable(),
  isImportant: z.boolean(),
  completed: z.boolean(),
  completedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  deleteBatchId: z.string().nullable(),
  updatedAt: z.string(),
});

const backupExceptionSchema = z.object({
  id: z.string().min(1),
  workItemId: z.string().min(1),
  occurrenceDate: z.string().regex(dateRe),
  isSkipped: z.boolean(),
  completed: z.boolean(),
  completedAt: z.string().nullable(),
  overrideTitle: nonEmptyTrimmed.nullable(),
  overrideNotes: z.string().nullable(),
  overrideDueDate: z.string().regex(dateRe).nullable(),
  overrideDueTime: z.union([z.string().regex(timeRe), z.literal('')]).nullable(),
  overrideIsImportant: z.boolean().nullable(),
  updatedAt: z.string(),
});

const backupQuickNoteSchema = z.object({
  id: z.string().min(1),
  groupId: z.string().min(1),
  originalGroupName: z.string().nullable(),
  content: nonEmptyTrimmed,
  color: z.string().nullable(),
  links: z.array(z.object({ label: z.string(), url: z.string() })),
  sortOrder: z.number().int(),
  deletedAt: z.string().nullable(),
  deleteBatchId: z.string().nullable(),
  updatedAt: z.string(),
});

const backupProjectSchema = z.object({
  id: z.string().min(1),
  title: nonEmptyTrimmed,
  color: z.string(),
  orbitAngle: z.number(),
  deletedAt: z.string().nullable(),
  deleteBatchId: z.string().nullable(),
  updatedAt: z.string(),
});

const backupProjectNodeSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  parentId: z.string().nullable(),
  title: nonEmptyTrimmed,
  richNote: z.string(),
  x: z.number(),
  y: z.number(),
  isTodo: z.boolean(),
  completed: z.boolean(),
  deletedAt: z.string().nullable(),
  deleteBatchId: z.string().nullable(),
  updatedAt: z.string(),
});

const backupFinanceFundSchema = z.object({
  id: z.string().min(1),
  name: nonEmptyTrimmed,
  bankCode: z.string().nullable(),
  color: z.string(),
  openingBalanceVnd: openingBalanceVndSchema,
  isArchived: z.boolean(),
  updatedAt: z.string(),
});

const backupFinanceTxSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['income', 'expense', 'transfer', 'refund']),
  fundId: z.string().min(1),
  counterpartyFundId: z.string().nullable(),
  refundOfTxId: z.string().nullable(),
  category: nonEmptyTrimmed,
  title: nonEmptyTrimmed,
  amountVnd: txAmountVndSchema,
  txDate: z.string().regex(dateRe),
  notes: z.string(),
  deletedAt: z.string().nullable(),
  deleteBatchId: z.string().nullable(),
  updatedAt: z.string(),
});

const backupFinanceBudgetSchema = z.object({
  id: z.string().min(1),
  yearMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  category: nonEmptyTrimmed,
  limitVnd: budgetLimitVndSchema,
  updatedAt: z.string(),
});

export const tideBackupV1Schema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  appVersion: z.string(),
  includesWallpapers: z.literal(false),
  data: z.object({
    accountPreferences: backupPreferencesSchema,
    taskGroups: z.array(backupTaskGroupSchema),
    noteGroups: z.array(backupNoteGroupSchema),
    workItems: z.array(backupWorkItemSchema),
    workItemExceptions: z.array(backupExceptionSchema),
    quickNotes: z.array(backupQuickNoteSchema),
    projects: z.array(backupProjectSchema),
    projectNodes: z.array(backupProjectNodeSchema),
    financeFunds: z.array(backupFinanceFundSchema),
    financeTransactions: z.array(backupFinanceTxSchema),
    financeMonthlyBudgets: z.array(backupFinanceBudgetSchema),
  }),
});

export type TideBackupV1 = z.infer<typeof tideBackupV1Schema>;

/** Strips sync-internal metadata (serverVersion, commitSeq, localRev, lastOpId). */
function stripMeta<T extends { serverVersion?: number; commitSeq?: number; localRev?: number; lastOpId?: string | null }>(
  row: T
): Omit<T, 'serverVersion' | 'commitSeq' | 'localRev' | 'lastOpId'> {
  const { serverVersion: _sv, commitSeq: _cs, localRev: _lr, lastOpId: _lo, ...rest } = row;
  return rest;
}

/**
 * Exports strictly business domain data + exportable account preferences ONLY.
 * Explicitly excludes syncOutbox, syncConflicts, epochRecoveryStash, deviceSettings,
 * localWallpapers, serverVersion, commitSeq, and localRev.
 */
export async function exportBackupJson(db: TideDatabase): Promise<string> {
  await ensureWorkspaceDefaults(db);

  const [
    accountMeta,
    taskGroups,
    noteGroups,
    workItems,
    workItemExceptions,
    quickNotes,
    projects,
    projectNodes,
    financeFunds,
    financeTransactions,
    financeMonthlyBudgets,
  ] = await Promise.all([
    db.accountMeta.get('account'),
    db.taskGroups.toArray(),
    db.noteGroups.toArray(),
    db.workItems.toArray(),
    db.workItemExceptions.toArray(),
    db.quickNotes.toArray(),
    db.projects.toArray(),
    db.projectNodes.toArray(),
    db.financeFunds.toArray(),
    db.financeTransactions.toArray(),
    db.financeMonthlyBudgets.toArray(),
  ]);

  const payload: TideBackupV1 = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appVersion: '0.1.0',
    includesWallpapers: false,
    data: {
      accountPreferences: accountMeta?.preferences ?? DEFAULT_ACCOUNT_PREFERENCES,
      taskGroups: taskGroups.map(stripMeta),
      noteGroups: noteGroups.map(stripMeta),
      workItems: workItems.map(stripMeta),
      workItemExceptions: workItemExceptions.map(stripMeta),
      quickNotes: quickNotes.map(stripMeta),
      projects: projects.map(stripMeta),
      projectNodes: projectNodes.map(stripMeta),
      financeFunds: financeFunds.map(stripMeta),
      financeTransactions: financeTransactions.map(stripMeta),
      financeMonthlyBudgets: financeMonthlyBudgets.map(stripMeta),
    },
  };

  return JSON.stringify(payload, null, 2);
}

export interface BackupImportPreview {
  parsed: TideBackupV1;
  counts: {
    taskGroups: number;
    workItems: number;
    workItemExceptions: number;
    quickNotes: number;
    projects: number;
    projectNodes: number;
    financeFunds: number;
    financeTransactions: number;
  };
  identicalIdCount: number;
  conflictingIdCount: number;
  warnings: string[];
}

function canonicalContentHash(row: Record<string, unknown>): string {
  const { updatedAt: _u, serverVersion: _s, commitSeq: _c, localRev: _l, lastOpId: _o, ...rest } = row;
  return JSON.stringify(rest);
}

/**
 * Validates file size (<= 10MB), schemaVersion, Zod schema, referential integrity,
 * and computes exact duplicate vs conflict preview counts before importing.
 */
export async function analyzeBackupImport(
  db: TideDatabase,
  rawText: string,
  options?: { cloudSyncEnabled?: boolean }
): Promise<BackupImportPreview> {
  const byteSize = new TextEncoder().encode(rawText).byteLength;
  if (byteSize > MAX_BACKUP_BYTES) {
    throw new Error('File sao lưu vượt quá giới hạn 10 MB.');
  }

  let rawObj: unknown;
  try {
    rawObj = JSON.parse(rawText);
  } catch {
    throw new Error('File không phải JSON hợp lệ.');
  }

  const parsedResult = tideBackupV1Schema.safeParse(rawObj);
  if (!parsedResult.success) {
    const firstIssue = parsedResult.error.issues[0];
    throw new Error(
      `Cấu trúc sao lưu không hợp lệ (${firstIssue?.path.join('.') ?? 'root'}): ${firstIssue?.message ?? ''}`
    );
  }

  const parsed = parsedResult.data;
  const d = parsed.data;

  // Referential integrity validation
  const taskGroupIds = new Set(d.taskGroups.map((g) => g.id));
  for (const w of d.workItems) {
    if (w.kind === 'task' && !w.groupId) {
      throw new Error(`Task "${w.title}" thiếu groupId.`);
    }
    if (w.kind === 'reminder' && !w.dueDate) {
      throw new Error(`Reminder "${w.title}" thiếu dueDate.`);
    }
    if (w.groupId && !taskGroupIds.has(w.groupId)) {
      throw new Error(`WorkItem "${w.title}" trỏ tới nhóm không tồn tại (${w.groupId}).`);
    }
  }

  const workItemIds = new Set(d.workItems.map((w) => w.id));
  for (const ex of d.workItemExceptions) {
    if (!workItemIds.has(ex.workItemId)) {
      throw new Error(`Exception trỏ tới workItem không tồn tại (${ex.workItemId}).`);
    }
  }

  const noteGroupIds = new Set(d.noteGroups.map((g) => g.id));
  for (const n of d.quickNotes) {
    if (!noteGroupIds.has(n.groupId)) {
      throw new Error(`QuickNote trỏ tới cột không tồn tại (${n.groupId}).`);
    }
  }

  const projectIds = new Set(d.projects.map((p) => p.id));
  const nodeMap = new Map(d.projectNodes.map((n) => [n.id, n]));
  for (const pn of d.projectNodes) {
    if (!projectIds.has(pn.projectId)) {
      throw new Error(`ProjectNode "${pn.title}" trỏ tới dự án không tồn tại.`);
    }
    if (pn.parentId) {
      const parent = nodeMap.get(pn.parentId);
      if (!parent || parent.projectId !== pn.projectId) {
        throw new Error(`ProjectNode "${pn.title}" trỏ tới nhánh cha không hợp lệ.`);
      }
    }
  }

  const fundIds = new Set(d.financeFunds.map((f) => f.id));
  const txMap = new Map(d.financeTransactions.map((t) => [t.id, t]));
  for (const tx of d.financeTransactions) {
    if (!fundIds.has(tx.fundId)) {
      throw new Error(`Giao dịch "${tx.title}" trỏ tới quỹ không tồn tại.`);
    }
    if (tx.kind === 'transfer') {
      if (!tx.counterpartyFundId || tx.counterpartyFundId === tx.fundId || !fundIds.has(tx.counterpartyFundId)) {
        throw new Error(`Giao dịch chuyển quỹ "${tx.title}" có quỹ đích không hợp lệ.`);
      }
    }
    if (tx.kind === 'refund') {
      const orig = tx.refundOfTxId ? txMap.get(tx.refundOfTxId) : undefined;
      if (!orig || orig.kind !== 'expense') {
        throw new Error(`Giao dịch hoàn tiền "${tx.title}" không trỏ tới khoản chi hợp lệ.`);
      }
    }
  }

  // Count identical vs conflicting IDs against current workspace across all entity tables
  let identicalIdCount = 0;
  let conflictingIdCount = 0;

  const [
    existingItems,
    existingNotes,
    existingProjects,
    existingProjectNodes,
    existingFunds,
    existingTx,
    existingBudgets,
  ] = await Promise.all([
    db.workItems.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
    db.quickNotes.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
    db.projects.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
    db.projectNodes.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
    db.financeFunds.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
    db.financeTransactions.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
    db.financeMonthlyBudgets.toArray().then((rows) => new Map(rows.map((x) => [x.id, x]))),
  ]);

  const countDiffs = <T extends { id: string }>(incoming: T[], existingMap: Map<string, unknown>) => {
    for (const row of incoming) {
      const ex = existingMap.get(row.id);
      if (!ex) continue;
      if (
        canonicalContentHash(ex as Record<string, unknown>) ===
        canonicalContentHash(row as unknown as Record<string, unknown>)
      ) {
        identicalIdCount++;
      } else {
        conflictingIdCount++;
      }
    }
  };

  countDiffs(d.workItems, existingItems);
  countDiffs(d.quickNotes, existingNotes);
  countDiffs(d.projects, existingProjects);
  countDiffs(d.projectNodes, existingProjectNodes);
  countDiffs(d.financeFunds, existingFunds);
  countDiffs(d.financeTransactions, existingTx);
  countDiffs(d.financeMonthlyBudgets, existingBudgets);

  const warnings: string[] = [
    'Bản sao lưu JSON không bao gồm ảnh nền cá nhân tải lên từ máy.',
  ];
  if (options?.cloudSyncEnabled) {
    warnings.push(
      'Cloud Sync đang bật: Thay thế sẽ nâng workspace_epoch và ảnh hưởng dữ liệu đám mây trên các thiết bị khác.'
    );
  }
  if (conflictingIdCount > 0) {
    warnings.push(
      `Phát hiện ${conflictingIdCount} bản ghi trùng ID nhưng khác nội dung (sẽ không âm thầm ghi đè khi Gộp).`
    );
  }

  return {
    parsed,
    counts: {
      taskGroups: d.taskGroups.length,
      workItems: d.workItems.length,
      workItemExceptions: d.workItemExceptions.length,
      quickNotes: d.quickNotes.length,
      projects: d.projects.length,
      projectNodes: d.projectNodes.length,
      financeFunds: d.financeFunds.length,
      financeTransactions: d.financeTransactions.length,
    },
    identicalIdCount,
    conflictingIdCount,
    warnings,
  };
}

export interface BackupApplyResult {
  mode: 'merge' | 'replace';
  preReplaceBackupJson: string | null;
  importedCount: number;
  skippedIdenticalCount: number;
  forkedConflictCount: number;
}

/**
 * Applies a validated backup in either:
 * - `merge`: identical ID + identical content -> no-op; identical ID + different content ->
 *   never silently overwrites (either keeps existing or forks a copy with new UUID).
 * - `replace`: creates pre-replace safety backup FIRST, maps imported default groups into
 *   protected deterministic default groups, and replaces domain tables atomically in 1 transaction.
 */
export async function applyBackupImport(
  db: TideDatabase,
  parsed: TideBackupV1,
  mode: 'merge' | 'replace',
  conflictPolicy: 'keep_existing' | 'fork_copy' = 'fork_copy'
): Promise<BackupApplyResult> {
  await ensureWorkspaceDefaults(db);
  const [defTaskGroupId, defNoteGroupId] = await Promise.all([
    resolveDefaultTaskGroupId(db),
    resolveDefaultNoteGroupId(db),
  ]);
  const d = parsed.data;
  const nowIso = new Date().toISOString();

  let preReplaceBackupJson: string | null = null;
  if (mode === 'replace') {
    preReplaceBackupJson = await exportBackupJson(db);
  }

  let importedCount = 0;
  let skippedIdenticalCount = 0;
  let forkedConflictCount = 0;

  await db.transaction(
    'rw',
    [
      db.accountMeta,
      db.taskGroups,
      db.noteGroups,
      db.workItems,
      db.workItemExceptions,
      db.quickNotes,
      db.projects,
      db.projectNodes,
      db.financeFunds,
      db.financeTransactions,
      db.financeMonthlyBudgets,
      db.syncOutbox,
      db.syncConflicts,
      db.notificationDispatches,
    ],
    async () => {
      // Map imported default group IDs onto the protected deterministic default group IDs
      const taskGroupIdMap = new Map<string, string>();
      for (const g of d.taskGroups) {
        taskGroupIdMap.set(g.id, g.isDefault ? defTaskGroupId : g.id);
      }
      const noteGroupIdMap = new Map<string, string>();
      for (const g of d.noteGroups) {
        noteGroupIdMap.set(g.id, g.isDefault ? defNoteGroupId : g.id);
      }

      if (mode === 'replace') {
        await Promise.all([
          db.workItemExceptions.clear(),
          db.workItems.clear(),
          db.quickNotes.clear(),
          db.projectNodes.clear(),
          db.projects.clear(),
          db.financeTransactions.clear(),
          db.financeMonthlyBudgets.clear(),
          db.financeFunds.clear(),
          db.taskGroups.clear(),
          db.noteGroups.clear(),
          db.syncOutbox.clear(),
          db.syncConflicts.clear(),
          db.notificationDispatches.clear(),
        ]);

        const meta = await db.accountMeta.get('account');
        const nextPrefs: AccountPreferences = {
          ...DEFAULT_ACCOUNT_PREFERENCES,
          ...d.accountPreferences,
        };
        await db.accountMeta.put({
          id: 'account',
          preferences: nextPrefs,
          serverVersion: 1,
          commitSeq: 0,
          localRev: (meta?.localRev ?? 0) + 1,
          updatedAt: nowIso,
        });

        let hasDefaultTaskGroup = false;
        for (const g of d.taskGroups) {
          const mappedId = taskGroupIdMap.get(g.id)!;
          if (mappedId === defTaskGroupId) hasDefaultTaskGroup = true;
          const row: TaskGroup = {
            ...g,
            id: mappedId,
            isDefault: mappedId === defTaskGroupId,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          };
          await db.taskGroups.put(row);
          importedCount++;
        }
        if (!hasDefaultTaskGroup) {
          await db.taskGroups.put({
            id: defTaskGroupId,
            name: 'Cá nhân',
            color: '#2563eb',
            sortOrder: 0,
            isDefault: true,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
            deletedAt: null,
            deleteBatchId: null,
            updatedAt: nowIso,
          });
        }

        let hasDefaultNoteGroup = false;
        for (const g of d.noteGroups) {
          const mappedId = noteGroupIdMap.get(g.id)!;
          if (mappedId === defNoteGroupId) hasDefaultNoteGroup = true;
          const row: NoteGroup = {
            ...g,
            id: mappedId,
            isDefault: mappedId === defNoteGroupId,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          };
          await db.noteGroups.put(row);
          importedCount++;
        }
        if (!hasDefaultNoteGroup) {
          await db.noteGroups.put({
            id: defNoteGroupId,
            name: 'Ý tưởng',
            color: '#1d8a99',
            sortOrder: 0,
            isDefault: true,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
            deletedAt: null,
            deleteBatchId: null,
            updatedAt: nowIso,
          });
        }

        for (const w of d.workItems) {
          const row: WorkItem = {
            ...w,
            groupId: w.groupId ? (taskGroupIdMap.get(w.groupId) ?? defTaskGroupId) : null,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          };
          await db.workItems.put(row);
          importedCount++;
        }

        for (const ex of d.workItemExceptions) {
          const row: WorkItemException = {
            ...ex,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          };
          await db.workItemExceptions.put(row);
          importedCount++;
        }

        for (const qn of d.quickNotes) {
          const row: QuickNote = {
            ...qn,
            groupId: noteGroupIdMap.get(qn.groupId) ?? defNoteGroupId,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          };
          await db.quickNotes.put(row);
          importedCount++;
        }

        for (const p of d.projects) {
          const row: Project = { ...p, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null };
          await db.projects.put(row);
          importedCount++;
        }

        for (const pn of d.projectNodes) {
          const row: ProjectNode = { ...pn, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null };
          await db.projectNodes.put(row);
          importedCount++;
        }

        for (const f of d.financeFunds) {
          const row: FinanceFund = { ...f, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null };
          await db.financeFunds.put(row);
          importedCount++;
        }

        for (const tx of d.financeTransactions) {
          const row: FinanceTransaction = { ...tx, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null };
          await db.financeTransactions.put(row);
          importedCount++;
        }

        for (const b of d.financeMonthlyBudgets) {
          const row: FinanceMonthlyBudget = { ...b, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null };
          await db.financeMonthlyBudgets.put(row);
          importedCount++;
        }

        return;
      }

      // MERGE MODE: idempotent on identical content, never silently overwrites differing content
      for (const g of d.taskGroups) {
        const mappedId = taskGroupIdMap.get(g.id)!;
        const existing = await db.taskGroups.get(mappedId);
        if (!existing) {
          await db.taskGroups.put({
            ...g,
            id: mappedId,
            isDefault: false,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
        }
      }

      for (const g of d.noteGroups) {
        const mappedId = noteGroupIdMap.get(g.id)!;
        const existing = await db.noteGroups.get(mappedId);
        if (!existing) {
          await db.noteGroups.put({
            ...g,
            id: mappedId,
            isDefault: false,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
        }
      }

      const workItemIdRemap = new Map<string, string>();
      for (const w of d.workItems) {
        const mappedGroupId = w.groupId ? (taskGroupIdMap.get(w.groupId) ?? defTaskGroupId) : null;
        const normalized = { ...w, groupId: mappedGroupId };
        const existing = await db.workItems.get(w.id);

        if (!existing) {
          workItemIdRemap.set(w.id, w.id);
          await db.workItems.put({
            ...normalized,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
        } else if (
          canonicalContentHash(existing as unknown as Record<string, unknown>) ===
          canonicalContentHash(normalized as unknown as Record<string, unknown>)
        ) {
          workItemIdRemap.set(w.id, w.id);
          skippedIdenticalCount++;
        } else {
          forkedConflictCount++;
          if (conflictPolicy === 'fork_copy') {
            const newId = createUuid();
            workItemIdRemap.set(w.id, newId);
            await db.workItems.put({
              ...normalized,
              id: newId,
              title: `${normalized.title} (Bản nhập)`,
              serverVersion: 1,
              commitSeq: 0,
              localRev: 1,
              lastOpId: null,
            });
            importedCount++;
          }
        }
      }

      for (const ex of d.workItemExceptions) {
        const targetItemId = workItemIdRemap.get(ex.workItemId);
        if (!targetItemId) continue;
        const wasForked = targetItemId !== ex.workItemId;
        if (wasForked) {
          await db.workItemExceptions.put({
            ...ex,
            id: createUuid(),
            workItemId: targetItemId,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
          continue;
        }
        const existing = await db.workItemExceptions.get(ex.id);
        if (!existing) {
          await db.workItemExceptions.put({
            ...ex,
            workItemId: targetItemId,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
        } else {
          skippedIdenticalCount++;
        }
      }

      for (const qn of d.quickNotes) {
        const mappedGroupId = noteGroupIdMap.get(qn.groupId) ?? defNoteGroupId;
        const existing = await db.quickNotes.get(qn.id);
        if (!existing) {
          await db.quickNotes.put({
            ...qn,
            groupId: mappedGroupId,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
        } else if (existing.content === qn.content && existing.groupId === mappedGroupId) {
          skippedIdenticalCount++;
        } else {
          forkedConflictCount++;
          if (conflictPolicy === 'fork_copy') {
            await db.quickNotes.put({
              ...qn,
              id: createUuid(),
              groupId: mappedGroupId,
              serverVersion: 1,
              commitSeq: 0,
              localRev: 1,
              lastOpId: null,
            });
            importedCount++;
          }
        }
      }

      // Safe Merge for Projects & ProjectNodes (remaps IDs cleanly on conflict fork)
      const projectIdRemap = new Map<string, string>();
      const forkedProjectIds = new Set<string>();
      for (const p of d.projects) {
        const existing = await db.projects.get(p.id);
        if (!existing) {
          projectIdRemap.set(p.id, p.id);
          await db.projects.put({
            ...p,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          });
          importedCount++;
        } else if (
          canonicalContentHash(existing as unknown as Record<string, unknown>) ===
          canonicalContentHash(p as unknown as Record<string, unknown>)
        ) {
          projectIdRemap.set(p.id, p.id);
          skippedIdenticalCount++;
        } else {
          forkedConflictCount++;
          if (conflictPolicy === 'fork_copy') {
            const newProjId = createUuid();
            projectIdRemap.set(p.id, newProjId);
            forkedProjectIds.add(p.id);
            await db.projects.put({
              ...p,
              id: newProjId,
              title: `${p.title} (Bản nhập)`,
              serverVersion: 1,
              commitSeq: 0,
              localRev: 1,
              lastOpId: null,
            });
            importedCount++;
          }
        }
      }

      // Pass 1: determine target IDs for every imported ProjectNode so parentId remaps stay valid
      const nodeIdRemap = new Map<string, string>();
      const nodesToWrite: {
        source: (typeof d.projectNodes)[number];
        targetId: string;
        targetProjectId: string;
      }[] = [];
      for (const pn of d.projectNodes) {
        const targetProjectId = projectIdRemap.get(pn.projectId);
        if (!targetProjectId) continue;

        if (forkedProjectIds.has(pn.projectId)) {
          const newNodeId = createUuid();
          nodeIdRemap.set(pn.id, newNodeId);
          nodesToWrite.push({ source: pn, targetId: newNodeId, targetProjectId });
          continue;
        }

        const existing = await db.projectNodes.get(pn.id);
        if (!existing) {
          nodeIdRemap.set(pn.id, pn.id);
          nodesToWrite.push({ source: pn, targetId: pn.id, targetProjectId });
        } else if (
          canonicalContentHash(existing as unknown as Record<string, unknown>) ===
          canonicalContentHash(pn as unknown as Record<string, unknown>)
        ) {
          nodeIdRemap.set(pn.id, pn.id);
          skippedIdenticalCount++;
        } else {
          forkedConflictCount++;
          if (conflictPolicy === 'fork_copy') {
            const newNodeId = createUuid();
            nodeIdRemap.set(pn.id, newNodeId);
            nodesToWrite.push({ source: pn, targetId: newNodeId, targetProjectId });
          } else {
            nodeIdRemap.set(pn.id, pn.id);
          }
        }
      }

      // Pass 2: persist ProjectNodes with remapped projectId & parentId
      for (const entry of nodesToWrite) {
        const pn = entry.source;
        const mappedParentId = pn.parentId ? (nodeIdRemap.get(pn.parentId) ?? null) : null;
        await db.projectNodes.put({
          ...pn,
          id: entry.targetId,
          projectId: entry.targetProjectId,
          parentId: mappedParentId,
          serverVersion: 1,
          commitSeq: 0,
          localRev: 1,
          lastOpId: null,
        });
        importedCount++;
      }

      for (const f of d.financeFunds) {
        const existing = await db.financeFunds.get(f.id);
        if (!existing) {
          await db.financeFunds.put({ ...f, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null });
          importedCount++;
        } else {
          skippedIdenticalCount++;
        }
      }

      for (const tx of d.financeTransactions) {
        const existing = await db.financeTransactions.get(tx.id);
        if (!existing) {
          await db.financeTransactions.put({ ...tx, serverVersion: 1, commitSeq: 0, localRev: 1, lastOpId: null });
          importedCount++;
        } else if (
          canonicalContentHash(existing as unknown as Record<string, unknown>) ===
          canonicalContentHash(tx as unknown as Record<string, unknown>)
        ) {
          skippedIdenticalCount++;
        } else {
          // Finance: never duplicate silently on merge conflict; leave existing untouched and count conflict
          forkedConflictCount++;
        }
      }

      // Safe Merge for Finance Monthly Budgets (deduplicated by id AND yearMonth+category)
      const existingBudgets = await db.financeMonthlyBudgets.toArray();
      const existingBudgetByKey = new Map(
        existingBudgets.map((b) => [`${b.yearMonth}|${b.category.trim().toLowerCase()}`, b])
      );
      for (const b of d.financeMonthlyBudgets) {
        const key = `${b.yearMonth}|${b.category.trim().toLowerCase()}`;
        const existing = (await db.financeMonthlyBudgets.get(b.id)) ?? existingBudgetByKey.get(key);
        if (!existing) {
          const row: FinanceMonthlyBudget = {
            ...b,
            serverVersion: 1,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
          };
          await db.financeMonthlyBudgets.put(row);
          existingBudgetByKey.set(key, row);
          importedCount++;
        } else if (existing.limitVnd === b.limitVnd) {
          skippedIdenticalCount++;
        } else {
          forkedConflictCount++;
        }
      }
    }
  );

  return {
    mode,
    preReplaceBackupJson,
    importedCount,
    skippedIdenticalCount,
    forkedConflictCount,
  };
}

/**
 * Neutralizes CSV formula injection:
 * Any cell starting (raw or after leading whitespace) with =, +, -, @, \t, or \r
 * is prefixed with a single quote `'` before RFC 4180 escaping.
 */
export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  const firstRaw = str[0];
  const firstTrimmed = str.trimStart()[0];
  const dangerous = new Set(['=', '+', '-', '@', '\t', '\r']);
  if ((firstRaw && dangerous.has(firstRaw)) || (firstTrimmed && dangerous.has(firstTrimmed))) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports rows as UTF-8 with BOM (`\uFEFF`) so Excel renders Vietnamese diacritics cleanly
 * and formula-injection payloads are neutralized.
 */
export function buildSafeCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const headerLine = headers.map(sanitizeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(sanitizeCsvCell).join(','));
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}
