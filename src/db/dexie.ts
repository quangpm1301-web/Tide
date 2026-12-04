import Dexie, { type Table } from 'dexie';
import { resolveInitialTheme } from '../lib/theme';
import {
  DEFAULT_ACCOUNT_PREFERENCES,
  DEFAULT_DEVICE_SETTINGS,
  type AccountMetaRow,
  type DeviceSettings,
  type EpochRecoveryItem,
  type FinanceFund,
  type FinanceMonthlyBudget,
  type FinanceTransaction,
  type LocalWallpaperRecord,
  type NoteGroup,
  type NotificationDispatch,
  type Project,
  type ProjectNode,
  type QuickNote,
  type SyncConflictRecord,
  type SyncCursorMeta,
  type SyncOutboxItem,
  type TaskGroup,
  type WorkItem,
  type WorkItemException,
} from '../types/models';

export class TideDatabase extends Dexie {
  accountMeta!: Table<AccountMetaRow, 'account'>;
  deviceSettings!: Table<DeviceSettings, 'device'>;
  taskGroups!: Table<TaskGroup, string>;
  noteGroups!: Table<NoteGroup, string>;
  workItems!: Table<WorkItem, string>;
  workItemExceptions!: Table<WorkItemException, string>;
  quickNotes!: Table<QuickNote, string>;
  projects!: Table<Project, string>;
  projectNodes!: Table<ProjectNode, string>;
  financeFunds!: Table<FinanceFund, string>;
  financeTransactions!: Table<FinanceTransaction, string>;
  financeMonthlyBudgets!: Table<FinanceMonthlyBudget, string>;
  syncOutbox!: Table<SyncOutboxItem, string>;
  syncConflicts!: Table<SyncConflictRecord, string>;
  epochRecoveryStash!: Table<EpochRecoveryItem, string>;
  syncCursorMeta!: Table<SyncCursorMeta, 'meta'>;
  notificationDispatches!: Table<NotificationDispatch, string>;
  localWallpapers!: Table<LocalWallpaperRecord, string>;

  public readonly namespace: string;

  constructor(namespace: string) {
    const dbName = namespace === 'guest' ? 'tide_db_guest' : `tide_db_user_${namespace}`;
    super(dbName);
    this.namespace = namespace;

    this.version(1).stores({
      accountMeta: 'id',
      deviceSettings: 'id',
      taskGroups: 'id, sortOrder, isDefault, deletedAt, deleteBatchId',
      noteGroups: 'id, sortOrder, isDefault, deletedAt, deleteBatchId',
      workItems: 'id, kind, groupId, dueDate, completed, deletedAt, deleteBatchId, seriesRootId',
      workItemExceptions: 'id, workItemId, occurrenceDate, [workItemId+occurrenceDate]',
      quickNotes: 'id, groupId, sortOrder, deletedAt, deleteBatchId',
      projects: 'id, deletedAt, deleteBatchId',
      projectNodes: 'id, projectId, parentId, deletedAt, deleteBatchId',
      financeFunds: 'id, isArchived',
      financeTransactions: 'id, kind, fundId, counterpartyFundId, refundOfTxId, txDate, deletedAt, deleteBatchId',
      financeMonthlyBudgets: 'id, yearMonth, [yearMonth+category]',
      syncOutbox: 'opId, status, nextRetryAt, createdAt',
      syncConflicts: 'conflictId, entityType, entityId, status, createdAt',
      epochRecoveryStash: 'id, oldEpoch, newEpoch, createdAt',
      syncCursorMeta: 'key',
      notificationDispatches: 'dispatchKey, workItemId, occurrenceDate',
    });

    this.version(2).stores({
      localWallpapers: 'key',
    });
  }
}

/**
 * Deterministic RFC4122-shaped UUID from (namespace, key) using FNV-1a 128-bit style mixing
 * so default groups have identical IDs across local/test initializations.
 */
export function deterministicUuid(namespace: string, key: string): string {
  const input = `${namespace}:${key}`;
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  const parts: number[] = seeds.map((seed, idx) => {
    let h = seed >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) + idx * 31;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  });
  const hex = parts.map((p) => p.toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function getDefaultTaskGroupId(namespace: string): string {
  return deterministicUuid(namespace, 'tide:default_task_group');
}

export function getDefaultNoteGroupId(namespace: string): string {
  return deterministicUuid(namespace, 'tide:default_note_group');
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return deterministicUuid('rand', `${Date.now()}-${Math.random()}`);
}

let activeDb: TideDatabase | null = null;

export function getActiveDb(namespace = 'guest'): TideDatabase {
  if (activeDb && activeDb.namespace === namespace && !activeDb.hasBeenClosed()) {
    return activeDb;
  }
  if (activeDb && activeDb.namespace !== namespace) {
    activeDb.close();
  }
  activeDb = new TideDatabase(namespace);
  return activeDb;
}

export function closeActiveDb(): void {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }
}

export async function resolveDefaultTaskGroupId(db: TideDatabase): Promise<string> {
  const existing = await db.taskGroups.filter((g) => g.isDefault && g.deletedAt === null).first();
  return existing?.id ?? getDefaultTaskGroupId(db.namespace);
}

export async function resolveDefaultNoteGroupId(db: TideDatabase): Promise<string> {
  const existing = await db.noteGroups.filter((g) => g.isDefault && g.deletedAt === null).first();
  return existing?.id ?? getDefaultNoteGroupId(db.namespace);
}

/**
 * Idempotently initializes workspace defaults (1 protected default task group,
 * 1 protected default note group, preferences, cursor meta) inside one transaction.
 */
export async function ensureWorkspaceDefaults(db: TideDatabase): Promise<{
  defaultTaskGroupId: string;
  defaultNoteGroupId: string;
}> {
  let defaultTaskGroupId = getDefaultTaskGroupId(db.namespace);
  let defaultNoteGroupId = getDefaultNoteGroupId(db.namespace);
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [db.accountMeta, db.deviceSettings, db.syncCursorMeta, db.taskGroups, db.noteGroups, db.financeFunds],
    async () => {
      const existingMeta = await db.accountMeta.get('account');
      if (!existingMeta) {
        const initialNight = resolveInitialTheme() === 'night';
        await db.accountMeta.put({
          id: 'account',
          preferences: { ...DEFAULT_ACCOUNT_PREFERENCES, oceanNight: initialNight },
          serverVersion: 1,
          commitSeq: 0,
          localRev: 1,
          updatedAt: now,
        });
      }

      const existingDevice = await db.deviceSettings.get('device');
      if (!existingDevice) {
        await db.deviceSettings.put({ ...DEFAULT_DEVICE_SETTINGS });
      }

      const existingCursor = await db.syncCursorMeta.get('meta');
      if (!existingCursor) {
        await db.syncCursorMeta.put({
          key: 'meta',
          workspaceEpoch: 1,
          lastCommitSeq: 0,
          lastSyncedAt: null,
        });
      }

      // Check by isDefault flag (NOT hardcoded FNV-1a ID!) so server-reconciled UUIDs are never duplicated on reload
      const existingDefaultTaskGroup = await db.taskGroups
        .filter((g) => g.isDefault && g.deletedAt === null)
        .first();
      const totalTaskGroups = await db.taskGroups.count();
      if (existingDefaultTaskGroup) {
        defaultTaskGroupId = existingDefaultTaskGroup.id;
      } else {
        await db.taskGroups.put({
          id: defaultTaskGroupId,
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
          updatedAt: now,
        });

        // Seed starter non-default groups ONLY on first-ever empty initialization
        if (totalTaskGroups === 0) {
          const starters = [
            { key: 'work', name: 'Công việc', color: '#1d8a99', sortOrder: 1 },
            { key: 'learn', name: 'Học tập', color: '#8b5cf6', sortOrder: 2 },
            { key: 'buy', name: 'Mua sắm', color: '#f59e0b', sortOrder: 3 },
          ];
          for (const g of starters) {
            await db.taskGroups.put({
              id: deterministicUuid(db.namespace, `tide:starter_task_group:${g.key}`),
              name: g.name,
              color: g.color,
              sortOrder: g.sortOrder,
              isDefault: false,
              serverVersion: 0,
              commitSeq: 0,
              localRev: 1,
              lastOpId: null,
              deletedAt: null,
              deleteBatchId: null,
              updatedAt: now,
            });
          }
        }
      }

      const existingDefaultNoteGroup = await db.noteGroups
        .filter((g) => g.isDefault && g.deletedAt === null)
        .first();
      const totalNoteGroups = await db.noteGroups.count();
      if (existingDefaultNoteGroup) {
        defaultNoteGroupId = existingDefaultNoteGroup.id;
      } else {
        await db.noteGroups.put({
          id: defaultNoteGroupId,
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
          updatedAt: now,
        });
      }

      if (totalNoteGroups <= 1) {
        const starterNotes = [
          { key: 'personal', name: 'Cá nhân', color: '#2563eb', sortOrder: 1 },
          { key: 'work', name: 'Công việc', color: '#10b981', sortOrder: 2 },
          { key: 'meeting', name: 'Ghi chú họp', color: '#f59e0b', sortOrder: 3 },
        ];
        for (const ng of starterNotes) {
          const id = deterministicUuid(db.namespace, `tide:starter_note_group:${ng.key}`);
          if (!(await db.noteGroups.get(id))) {
            await db.noteGroups.put({
              id,
              name: ng.name,
              color: ng.color,
              sortOrder: ng.sortOrder,
              isDefault: false,
              serverVersion: 0,
              commitSeq: 0,
              localRev: 1,
              lastOpId: null,
              deletedAt: null,
              deleteBatchId: null,
              updatedAt: now,
            });
          }
        }
      }

      // Seed 2 default Finance funds ONLY if empty
      const totalFunds = await db.financeFunds.count();
      if (totalFunds === 0) {
        await db.financeFunds.bulkPut([
          {
            id: deterministicUuid(db.namespace, 'tide:starter_fund:cash'),
            name: 'Ví tiền mặt',
            bankCode: null,
            color: '#1d8a99',
            openingBalanceVnd: '0',
            isArchived: false,
            serverVersion: 0,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
            updatedAt: now,
          },
          {
            id: deterministicUuid(db.namespace, 'tide:starter_fund:bank'),
            name: 'Ngân hàng chính',
            bankCode: 'BANK',
            color: '#2563eb',
            openingBalanceVnd: '0',
            isArchived: false,
            serverVersion: 0,
            commitSeq: 0,
            localRev: 1,
            lastOpId: null,
            updatedAt: now,
          },
        ]);
      }
    }
  );

  return { defaultTaskGroupId, defaultNoteGroupId };
}

/**
 * v4.1 rule: Remote updates pulled from the server MUST ALSO increment `localRev`
 * so an active 8-second Undo toast detects changes arriving from another device
 * and refuses to overwrite them.
 */
export async function applyRemoteWorkItemUpdate(
  db: TideDatabase,
  remoteItem: Omit<WorkItem, 'localRev' | 'lastOpId'>
): Promise<WorkItem> {
  return db.transaction('rw', db.workItems, async () => {
    const existing = await db.workItems.get(remoteItem.id);
    const nextLocalRev = (existing?.localRev ?? 0) + 1;
    const merged: WorkItem = {
      ...remoteItem,
      localRev: nextLocalRev,
      lastOpId: null,
    };
    await db.workItems.put(merged);
    return merged;
  });
}
