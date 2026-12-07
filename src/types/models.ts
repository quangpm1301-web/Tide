import type { TideFont, TidePalette } from '../lib/theme';

export type WorkItemKind = 'task' | 'reminder';
export type CompletedDisplayMode = 'hide' | 'strike' | 'flexible';
export type BackgroundMode = 'ocean' | 'gradient' | 'image';
export type GlassStyle = 'frosted' | 'liquid';
export type RainMode = 'off' | 'drizzle' | 'moderate' | 'heavy' | 'random';
export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type FinanceTxKind = 'income' | 'expense' | 'transfer' | 'refund';
export type AdvanceAlertOffset = '1d' | '2d' | '3d' | '1w';

export const MAX_SAFE_VND = 999_999_999_999_999n;
export const MIN_OPENING_BALANCE_VND = -999_999_999_999_999n;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const UNDO_TTL_MS = 8_000;

export const STAGE_SWATCHES = [
  '#2563eb', // Ocean Cobalt
  '#0ea5e9', // Sky Surf
  '#1d8a99', // Lagoon Teal
  '#0f766e', // Deep Reef
  '#10b981', // Seafoam Mint
  '#65a30d', // Coastal Moss
  '#eab308', // Warm Sand
  '#f59e0b', // Amber Sun
  '#ea580c', // Sunset Coral
  '#e05a47', // Terracotta
  '#e11d48', // Rose Tide
  '#8b5cf6', // Dusk Lavender
  '#6366f1', // Indigo Wave
  '#475569', // Driftwood Slate
] as const;

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number; // >= 1
  byWeekday?: number[]; // 0=Sun..6=Sat
}

export interface AccountPreferences {
  bgMode: BackgroundMode;
  gradientId: string;
  oceanNight: boolean;
  glassOpacity: number; // 20..90
  glassBlur: number; // 0..24
  glassStyle?: GlassStyle; // 'frosted' | 'liquid' (defaults to 'frosted')
  liquidRefraction?: number; // 0..100 (defaults to 68)
  colorPalette?: TidePalette; // defaults to 'ocean'
  fontFamily?: TideFont; // defaults to 'jakarta'
  completedDisplay: CompletedDisplayMode;
  excludedReportIds: string[];
}

export interface DeviceSettings {
  id: 'device';
  motionEnabled: boolean;
  canvasDprCap: number;
  audioEnabled: boolean;
  audioVolume: number;
  sidebarCollapsed: boolean;
  localWallpaperKey: string | null;
}

export interface LocalWallpaperRecord {
  key: string;
  mimeType: string;
  fileName: string;
  blob: Blob;
  updatedAt: string;
}

export interface SyncMetaFields {
  serverVersion: number;
  commitSeq: number;
  localRev: number;
  lastOpId: string | null;
  updatedAt: string; // ISO instant
}

export interface SoftDeleteFields {
  deletedAt: string | null;
  deleteBatchId: string | null;
}

export interface TaskGroup extends SyncMetaFields, SoftDeleteFields {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  isDefault: boolean;
}

export interface NoteGroup extends SyncMetaFields, SoftDeleteFields {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  isDefault: boolean;
}

export interface WorkItem extends SyncMetaFields, SoftDeleteFields {
  id: string;
  kind: WorkItemKind;
  groupId: string | null;
  originalGroupName: string | null;
  title: string;
  notes: string;
  anchorDate: string | null; // YYYY-MM-DD floating local date
  anchorDay: number | null; // 1..31 preserved across splits
  dueDate: string | null; // YYYY-MM-DD floating local date
  dueTime: string | null; // HH:mm floating wall-clock
  seriesEndDate: string | null; // YYYY-MM-DD inclusive
  seriesRootId: string | null;
  splitFromId: string | null;
  advanceAlerts: AdvanceAlertOffset[];
  recurrenceRule: RecurrenceRule | null;
  isImportant: boolean;
  completed: boolean;
  completedAt: string | null;
}

export interface WorkItemException extends SyncMetaFields {
  id: string;
  workItemId: string;
  occurrenceDate: string; // YYYY-MM-DD
  isSkipped: boolean;
  completed: boolean;
  completedAt: string | null;
  overrideTitle: string | null;
  overrideNotes: string | null;
  overrideDueDate: string | null;
  overrideDueTime: string | null;
  overrideIsImportant: boolean | null;
}

export interface QuickNote extends SyncMetaFields, SoftDeleteFields {
  id: string;
  groupId: string;
  originalGroupName: string | null;
  content: string;
  color: string | null;
  links: { label: string; url: string }[];
  sortOrder: number;
}

export interface Project extends SyncMetaFields, SoftDeleteFields {
  id: string;
  title: string;
  color: string;
  orbitAngle: number;
}

export interface ProjectNode extends SyncMetaFields, SoftDeleteFields {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
  richNote: string;
  x: number;
  y: number;
  isTodo: boolean;
  completed: boolean;
}

export interface FinanceFund extends SyncMetaFields {
  id: string;
  name: string;
  bankCode: string | null;
  color: string;
  openingBalanceVnd: string; // BigInt integer string
  isArchived: boolean;
}

export interface FinanceTransaction extends SyncMetaFields, SoftDeleteFields {
  id: string;
  kind: FinanceTxKind;
  fundId: string;
  counterpartyFundId: string | null;
  refundOfTxId: string | null;
  category: string;
  title: string;
  amountVnd: string; // BigInt integer string (> 0)
  txDate: string; // YYYY-MM-DD
  notes: string;
}

export interface FinanceMonthlyBudget extends SyncMetaFields {
  id: string;
  yearMonth: string; // YYYY-MM
  category: string;
  limitVnd: string; // BigInt integer string (>= 0)
}

export interface SyncOutboxItem {
  opId: string;
  commandType: string;
  affectedEntities: { entityType: string; entityId: string; baseVersion: number }[];
  payload: unknown;
  expectedLocalRevs: Record<string, number>;
  dependsOnOpId: string | null;
  status: 'pending' | 'syncing' | 'retry_wait' | 'rejected';
  attemptCount: number;
  nextRetryAt: number;
  lastError: string | null;
  createdAt: number;
}

export interface SyncConflictRecord {
  conflictId: string;
  entityType: string;
  entityId: string;
  conflictKind: 'edit_edit' | 'edit_delete';
  baseVersion: number;
  serverVersion: number;
  serverSnapshot: unknown;
  localSnapshot: unknown;
  status: 'open' | 'resolved';
  createdAt: number;
}

export interface EpochRecoveryItem {
  id: string;
  oldEpoch: number;
  newEpoch: number;
  opId: string;
  commandType: string;
  localSnapshot: unknown;
  createdAt: number;
}

export interface NotificationDispatch {
  dispatchKey: string; // workItemId|occurrenceDate|alertOffset
  workItemId: string;
  occurrenceDate: string;
  alertOffset: AdvanceAlertOffset;
  dispatchedAt: number;
}

export interface SyncCursorMeta {
  key: 'meta';
  workspaceEpoch: number;
  lastCommitSeq: number;
  lastSyncedAt: string | null;
}

export interface AccountMetaRow {
  id: 'account';
  preferences: AccountPreferences;
  serverVersion: number;
  commitSeq: number;
  localRev: number;
  updatedAt: string;
}

export type UndoEntityTable =
  | 'taskGroups'
  | 'noteGroups'
  | 'workItems'
  | 'quickNotes'
  | 'projects'
  | 'projectNodes'
  | 'financeTransactions';

export interface UndoRecordChange {
  table: UndoEntityTable;
  id: string;
  expectedLocalRev: number;
  previousRecord: unknown;
}

export interface UndoSnapshot {
  id: string;
  label: string;
  createdAt: number;
  expiresAt: number;
  changes: UndoRecordChange[];
}

export const DEFAULT_ACCOUNT_PREFERENCES: AccountPreferences = {
  bgMode: 'ocean',
  gradientId: 'coastal-mist',
  oceanNight: false,
  glassOpacity: 52,
  glassBlur: 10,
  glassStyle: 'frosted',
  liquidRefraction: 68,
  colorPalette: 'ocean',
  fontFamily: 'jakarta',
  completedDisplay: 'strike',
  excludedReportIds: [],
};

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  id: 'device',
  motionEnabled: true,
  canvasDprCap: 1.5,
  audioEnabled: false,
  audioVolume: 60,
  sidebarCollapsed: false,
  localWallpaperKey: null,
};
