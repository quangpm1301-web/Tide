import type { SupabaseClient } from '@supabase/supabase-js';
import type { TaskGroup, WorkItem, WorkItemException } from '../types/models';

export type PlannerEntityType = 'task_groups' | 'work_items' | 'work_item_exceptions';

export type PlannerSyncCommand =
  | {
      commandType: 'upsert_task_group';
      opId: string;
      opCreatedAt: string;
      expectedEpoch: number;
      baseVersion: number;
      payload: Omit<TaskGroup, 'localRev' | 'lastOpId' | 'serverVersion' | 'commitSeq'>;
    }
  | {
      commandType: 'delete_task_group_and_reassign';
      opId: string;
      opCreatedAt: string;
      expectedEpoch: number;
      groupId: string;
      baseVersion: number;
    }
  | {
      commandType: 'upsert_work_item';
      opId: string;
      opCreatedAt: string;
      expectedEpoch: number;
      baseVersion: number;
      payload: Omit<WorkItem, 'localRev' | 'lastOpId' | 'serverVersion' | 'commitSeq'>;
    }
  | {
      commandType: 'upsert_work_item_exception';
      opId: string;
      opCreatedAt: string;
      expectedEpoch: number;
      baseVersion: number;
      payload: Omit<WorkItemException, 'localRev' | 'lastOpId' | 'serverVersion' | 'commitSeq'>;
    };

export type SyncPushResponse =
  | {
      status: 'OK';
      commitSeq: number;
      workspaceEpoch: number;
      versions: Record<string, number>;
    }
  | {
      status: 'CONFLICT';
      conflictKind: 'edit_edit' | 'edit_delete';
      entityType: PlannerEntityType;
      entityId: string;
      serverVersion: number;
      serverSnapshot: Record<string, unknown> | null;
    }
  | { status: 'EPOCH_MISMATCH'; currentEpoch: number }
  | { status: 'RETRY_WINDOW_EXPIRED_RECONCILE'; minRetainedOpAt: string }
  | { status: 'AUTH_EXPIRED' }
  | { status: 'REJECTED'; message: string };

export interface PulledCommitEntry {
  entityType: PlannerEntityType;
  op: 'upsert' | 'tombstone';
  row?: Record<string, unknown>;
  entityId?: string;
}

export interface PulledCommit {
  commitSeq: number;
  commandType: string;
  entries: PulledCommitEntry[];
  createdAt: string;
}

export type SyncPullResponse =
  | {
      status: 'OK';
      workspaceEpoch: number;
      commits: PulledCommit[];
      nextCursor: number;
      hasMore: boolean;
    }
  | { status: 'EPOCH_MISMATCH'; currentEpoch: number }
  | { status: 'RESYNC_REQUIRED'; currentEpoch: number; minRetainedCommitSeq: number }
  | { status: 'AUTH_EXPIRED' };

export interface WorkspaceSnapshotResponse {
  status: 'OK';
  workspaceEpoch: number;
  snapshotCommitSeq: number;
  tables: {
    taskGroups: Omit<TaskGroup, 'localRev' | 'lastOpId'>[];
    workItems: Omit<WorkItem, 'localRev' | 'lastOpId'>[];
    workItemExceptions: Omit<WorkItemException, 'localRev' | 'lastOpId'>[];
  };
}

export interface SyncTransport {
  ensureDefaults(): Promise<{ workspaceEpoch: number; lastCommitSeq: number; defaultTaskGroupId: string }>;
  pushCommand(cmd: PlannerSyncCommand): Promise<SyncPushResponse>;
  pullChanges(cursor: number, expectedEpoch: number, maxCommits?: number): Promise<SyncPullResponse>;
  getWorkspaceSnapshot(): Promise<WorkspaceSnapshotResponse>;
}

/** Converts snake_case PostgreSQL row from Supabase RPC into camelCase TaskGroup/WorkItem/Exception */
export function normalizeServerTaskGroup(r: Record<string, unknown>): Omit<TaskGroup, 'localRev' | 'lastOpId'> {
  return {
    id: String(r.id),
    name: String(r.name),
    color: String(r.color),
    sortOrder: Number(r.sort_order ?? r.sortOrder ?? 0),
    isDefault: Boolean(r.is_default ?? r.isDefault ?? false),
    serverVersion: Number(r.server_version ?? r.serverVersion ?? 1),
    commitSeq: Number(r.commit_seq ?? r.commitSeq ?? 0),
    deletedAt: (r.deleted_at ?? r.deletedAt ?? null) as string | null,
    deleteBatchId: (r.delete_batch_id ?? r.deleteBatchId ?? null) as string | null,
    updatedAt: String(r.updated_at ?? r.updatedAt ?? new Date().toISOString()),
  };
}

export function normalizeServerWorkItem(r: Record<string, unknown>): Omit<WorkItem, 'localRev' | 'lastOpId'> {
  return {
    id: String(r.id),
    kind: (r.kind === 'reminder' ? 'reminder' : 'task'),
    groupId: (r.group_id ?? r.groupId ?? null) as string | null,
    originalGroupName: (r.original_group_name ?? r.originalGroupName ?? null) as string | null,
    title: String(r.title),
    notes: String(r.notes ?? ''),
    anchorDate: (r.anchor_date ?? r.anchorDate ?? null) as string | null,
    anchorDay: (r.anchor_day ?? r.anchorDay ?? null) as number | null,
    dueDate: (r.due_date ?? r.dueDate ?? null) as string | null,
    dueTime: (r.due_time ?? r.dueTime ?? null) as string | null,
    seriesEndDate: (r.series_end_date ?? r.seriesEndDate ?? null) as string | null,
    seriesRootId: (r.series_root_id ?? r.seriesRootId ?? null) as string | null,
    splitFromId: (r.split_from_id ?? r.splitFromId ?? null) as string | null,
    advanceAlerts: ((r.advance_alerts ?? r.advanceAlerts ?? []) as WorkItem['advanceAlerts']),
    recurrenceRule: (r.recurrence_rule ?? r.recurrenceRule ?? null) as WorkItem['recurrenceRule'],
    isImportant: Boolean(r.is_important ?? r.isImportant ?? false),
    completed: Boolean(r.completed ?? false),
    completedAt: (r.completed_at ?? r.completedAt ?? null) as string | null,
    serverVersion: Number(r.server_version ?? r.serverVersion ?? 1),
    commitSeq: Number(r.commit_seq ?? r.commitSeq ?? 0),
    deletedAt: (r.deleted_at ?? r.deletedAt ?? null) as string | null,
    deleteBatchId: (r.delete_batch_id ?? r.deleteBatchId ?? null) as string | null,
    updatedAt: String(r.updated_at ?? r.updatedAt ?? new Date().toISOString()),
  };
}

export function normalizeServerException(r: Record<string, unknown>): Omit<WorkItemException, 'localRev' | 'lastOpId'> {
  return {
    id: String(r.id),
    workItemId: String(r.work_item_id ?? r.workItemId),
    occurrenceDate: String(r.occurrence_date ?? r.occurrenceDate),
    isSkipped: Boolean(r.is_skipped ?? r.isSkipped ?? false),
    completed: Boolean(r.completed ?? false),
    completedAt: (r.completed_at ?? r.completedAt ?? null) as string | null,
    overrideTitle: (r.override_title ?? r.overrideTitle ?? null) as string | null,
    overrideNotes: (r.override_notes ?? r.overrideNotes ?? null) as string | null,
    overrideDueDate: (r.override_due_date ?? r.overrideDueDate ?? null) as string | null,
    overrideDueTime: (r.override_due_time ?? r.overrideDueTime ?? null) as string | null,
    overrideIsImportant: (r.override_is_important ?? r.overrideIsImportant ?? null) as boolean | null,
    serverVersion: Number(r.server_version ?? r.serverVersion ?? 1),
    commitSeq: Number(r.commit_seq ?? r.commitSeq ?? 0),
    updatedAt: String(r.updated_at ?? r.updatedAt ?? new Date().toISOString()),
  };
}

/**
 * Production Supabase RPC Transport calling the hardened SECURITY DEFINER functions in supabase/schema.sql.
 */
export class SupabaseSyncTransport implements SyncTransport {
  constructor(private readonly sb: SupabaseClient) {}

  async ensureDefaults() {
    const { data, error } = await this.sb.rpc('rpc_ensure_workspace_defaults');
    if (error) throw error;
    return {
      workspaceEpoch: Number(data.workspace_epoch),
      lastCommitSeq: Number(data.last_commit_seq),
      defaultTaskGroupId: String(data.default_task_group_id),
    };
  }

  async pushCommand(cmd: PlannerSyncCommand): Promise<SyncPushResponse> {
    let rpcName = '';
    let args: Record<string, unknown> = {};
    let entityType: PlannerEntityType = 'work_items';
    let entityId = '';

    if (cmd.commandType === 'upsert_task_group') {
      rpcName = 'rpc_upsert_task_group';
      entityType = 'task_groups';
      entityId = cmd.payload.id;
      args = {
        p_op_id: cmd.opId,
        p_op_created_at: cmd.opCreatedAt,
        p_expected_epoch: cmd.expectedEpoch,
        p_base_version: cmd.baseVersion,
        p_payload: cmd.payload,
      };
    } else if (cmd.commandType === 'delete_task_group_and_reassign') {
      rpcName = 'rpc_delete_task_group_atomic';
      entityType = 'task_groups';
      entityId = cmd.groupId;
      args = {
        p_op_id: cmd.opId,
        p_op_created_at: cmd.opCreatedAt,
        p_expected_epoch: cmd.expectedEpoch,
        p_group_id: cmd.groupId,
        p_group_base_version: cmd.baseVersion,
      };
    } else if (cmd.commandType === 'upsert_work_item') {
      rpcName = 'rpc_upsert_work_item';
      entityType = 'work_items';
      entityId = cmd.payload.id;
      args = {
        p_op_id: cmd.opId,
        p_op_created_at: cmd.opCreatedAt,
        p_expected_epoch: cmd.expectedEpoch,
        p_base_version: cmd.baseVersion,
        p_payload: cmd.payload,
      };
    } else {
      rpcName = 'rpc_upsert_work_item_exception';
      entityType = 'work_item_exceptions';
      entityId = cmd.payload.id;
      args = {
        p_op_id: cmd.opId,
        p_op_created_at: cmd.opCreatedAt,
        p_expected_epoch: cmd.expectedEpoch,
        p_base_version: cmd.baseVersion,
        p_payload: cmd.payload,
      };
    }

    const { data, error } = await this.sb.rpc(rpcName, args);
    if (error) {
      const msgLower = error.message.toLowerCase();
      if (
        (error.code === '42501' && (msgLower.includes('unauthenticated') || msgLower.includes('jwt'))) ||
        msgLower.includes('jwt expired') ||
        msgLower.includes('invalid jwt')
      ) {
        return { status: 'AUTH_EXPIRED' };
      }
      if (
        error.code === '42501' ||
        error.code === '23514' ||
        error.code === '23503' ||
        error.code === '22P02' ||
        error.code === 'P0001'
      ) {
        return { status: 'REJECTED', message: `${error.code}: ${error.message}` };
      }
      throw error;
    }

    if (data.status === 'OK') {
      return {
        status: 'OK',
        commitSeq: Number(data.commit_seq),
        workspaceEpoch: Number(data.workspace_epoch),
        versions: (data.versions ?? (data.group_server_version ? { [entityId]: Number(data.group_server_version) } : {})) as Record<string, number>,
      };
    }
    if (data.status === 'CONFLICT') {
      return {
        status: 'CONFLICT',
        conflictKind: data.conflict_kind === 'edit_delete' ? 'edit_delete' : 'edit_edit',
        entityType,
        entityId,
        serverVersion: Number(data.server_version ?? 0),
        serverSnapshot: (data.server_snapshot ?? null) as Record<string, unknown> | null,
      };
    }
    if (data.status === 'EPOCH_MISMATCH') {
      return { status: 'EPOCH_MISMATCH', currentEpoch: Number(data.current_epoch) };
    }
    if (data.status === 'RETRY_WINDOW_EXPIRED_RECONCILE') {
      return {
        status: 'RETRY_WINDOW_EXPIRED_RECONCILE',
        minRetainedOpAt: String(data.min_retained_op_at ?? ''),
      };
    }
    return { status: 'REJECTED', message: `Phản hồi không xác định: ${String(data.status)}` };
  }

  async pullChanges(cursor: number, expectedEpoch: number, maxCommits = 50): Promise<SyncPullResponse> {
    const { data, error } = await this.sb.rpc('rpc_pull_changes', {
      p_cursor: cursor,
      p_expected_epoch: expectedEpoch,
      p_max_commits: maxCommits,
    });
    if (error) {
      const msgLower = error.message.toLowerCase();
      if (
        (error.code === '42501' && (msgLower.includes('unauthenticated') || msgLower.includes('jwt'))) ||
        msgLower.includes('jwt expired')
      ) {
        return { status: 'AUTH_EXPIRED' };
      }
      throw error;
    }
    if (data.status === 'EPOCH_MISMATCH') {
      return { status: 'EPOCH_MISMATCH', currentEpoch: Number(data.current_epoch) };
    }
    if (data.status === 'RESYNC_REQUIRED') {
      return {
        status: 'RESYNC_REQUIRED',
        currentEpoch: Number(data.current_epoch),
        minRetainedCommitSeq: Number(data.min_retained_commit_seq),
      };
    }
    const rawCommits = (data.commits ?? []) as {
      commit_seq: number;
      command_type: string;
      created_at: string;
      entries: { entity_type: PlannerEntityType; op: 'upsert' | 'tombstone'; row?: Record<string, unknown>; entity_id?: string }[];
    }[];
    return {
      status: 'OK',
      workspaceEpoch: Number(data.workspace_epoch),
      commits: rawCommits.map((c) => ({
        commitSeq: Number(c.commit_seq),
        commandType: c.command_type,
        createdAt: c.created_at,
        entries: (c.entries ?? []).map((e) => ({
          entityType: e.entity_type,
          op: e.op,
          row: e.row,
          entityId: e.entity_id,
        })),
      })),
      nextCursor: Number(data.next_cursor),
      hasMore: Boolean(data.has_more),
    };
  }

  async getWorkspaceSnapshot(): Promise<WorkspaceSnapshotResponse> {
    const { data, error } = await this.sb.rpc('rpc_get_workspace_snapshot');
    if (error) throw error;
    const t = data.tables ?? {};
    return {
      status: 'OK',
      workspaceEpoch: Number(data.workspace_epoch),
      snapshotCommitSeq: Number(data.snapshot_commit_seq),
      tables: {
        taskGroups: ((t.task_groups ?? []) as Record<string, unknown>[]).map(normalizeServerTaskGroup),
        workItems: ((t.work_items ?? []) as Record<string, unknown>[]).map(normalizeServerWorkItem),
        workItemExceptions: ((t.work_item_exceptions ?? []) as Record<string, unknown>[]).map(normalizeServerException),
      },
    };
  }
}

/**
 * Faithful in-memory cloud server transport implementing the exact v4.1 Planner RPC semantics
 * (used for deterministic 2-device sync, offline restart, conflict, and epoch-recovery tests).
 */
export class MockCloudSyncTransport implements SyncTransport {
  public workspaceEpoch = 1;
  public lastCommitSeq = 0;
  public minRetainedCommitSeq = 0;
  public minRetainedOpAtMs = 0;
  public simulateNetworkError = false;
  public simulateAuthExpired = false;

  public taskGroups = new Map<string, Omit<TaskGroup, 'localRev' | 'lastOpId'>>();
  public workItems = new Map<string, Omit<WorkItem, 'localRev' | 'lastOpId'>>();
  public workItemExceptions = new Map<string, Omit<WorkItemException, 'localRev' | 'lastOpId'>>();
  public commitLog: PulledCommit[] = [];
  public appliedOps = new Map<string, SyncPushResponse>();
  public readonly defaultTaskGroupId: string;

  constructor(defaultTaskGroupId: string) {
    this.defaultTaskGroupId = defaultTaskGroupId;
    this.taskGroups.set(defaultTaskGroupId, {
      id: defaultTaskGroupId,
      name: 'Cá nhân',
      color: '#2563eb',
      sortOrder: 0,
      isDefault: true,
      serverVersion: 1,
      commitSeq: 0,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: new Date().toISOString(),
    });
  }

  async ensureDefaults() {
    return {
      workspaceEpoch: this.workspaceEpoch,
      lastCommitSeq: this.lastCommitSeq,
      defaultTaskGroupId: this.defaultTaskGroupId,
    };
  }

  async pushCommand(cmd: PlannerSyncCommand): Promise<SyncPushResponse> {
    if (this.simulateNetworkError) throw new Error('Network offline');
    if (this.simulateAuthExpired) return { status: 'AUTH_EXPIRED' };

    const prev = this.appliedOps.get(cmd.opId);
    if (prev) return prev;

    if (Date.parse(cmd.opCreatedAt) < this.minRetainedOpAtMs) {
      return {
        status: 'RETRY_WINDOW_EXPIRED_RECONCILE',
        minRetainedOpAt: new Date(this.minRetainedOpAtMs).toISOString(),
      };
    }

    if (cmd.expectedEpoch !== this.workspaceEpoch) {
      return { status: 'EPOCH_MISMATCH', currentEpoch: this.workspaceEpoch };
    }

    const now = new Date().toISOString();

    if (cmd.commandType === 'upsert_task_group') {
      const existing = this.taskGroups.get(cmd.payload.id);
      const currV = existing?.serverVersion ?? 0;
      if (currV !== cmd.baseVersion) {
        return {
          status: 'CONFLICT',
          conflictKind: existing?.deletedAt ? 'edit_delete' : 'edit_edit',
          entityType: 'task_groups',
          entityId: cmd.payload.id,
          serverVersion: currV,
          serverSnapshot: existing ? ({ ...existing } as unknown as Record<string, unknown>) : null,
        };
      }
      this.lastCommitSeq += 1;
      const saved: Omit<TaskGroup, 'localRev' | 'lastOpId'> = {
        ...cmd.payload,
        serverVersion: currV + 1,
        commitSeq: this.lastCommitSeq,
        updatedAt: now,
      };
      this.taskGroups.set(saved.id, saved);
      this.commitLog.push({
        commitSeq: this.lastCommitSeq,
        commandType: cmd.commandType,
        createdAt: now,
        entries: [{ entityType: 'task_groups', op: 'upsert', row: { ...saved } as unknown as Record<string, unknown> }],
      });
      const res: SyncPushResponse = {
        status: 'OK',
        commitSeq: this.lastCommitSeq,
        workspaceEpoch: this.workspaceEpoch,
        versions: { [saved.id]: saved.serverVersion },
      };
      this.appliedOps.set(cmd.opId, res);
      return res;
    }

    if (cmd.commandType === 'delete_task_group_and_reassign') {
      const existing = this.taskGroups.get(cmd.groupId);
      const currV = existing?.serverVersion ?? 0;
      if (!existing || currV !== cmd.baseVersion) {
        return {
          status: 'CONFLICT',
          conflictKind: existing?.deletedAt ? 'edit_delete' : 'edit_edit',
          entityType: 'task_groups',
          entityId: cmd.groupId,
          serverVersion: currV,
          serverSnapshot: existing ? ({ ...existing } as unknown as Record<string, unknown>) : null,
        };
      }
      this.lastCommitSeq += 1;
      const seq = this.lastCommitSeq;
      const entries: PulledCommitEntry[] = [];
      const versions: Record<string, number> = {};

      for (const item of this.workItems.values()) {
        if (item.groupId === cmd.groupId && item.deletedAt === null) {
          const updatedItem = {
            ...item,
            groupId: this.defaultTaskGroupId,
            originalGroupName: existing.name,
            serverVersion: item.serverVersion + 1,
            commitSeq: seq,
            updatedAt: now,
          };
          this.workItems.set(item.id, updatedItem);
          versions[item.id] = updatedItem.serverVersion;
          entries.push({ entityType: 'work_items', op: 'upsert', row: { ...updatedItem } as unknown as Record<string, unknown> });
        }
      }

      const deletedGroup = {
        ...existing,
        deletedAt: now,
        serverVersion: existing.serverVersion + 1,
        commitSeq: seq,
        updatedAt: now,
      };
      this.taskGroups.set(existing.id, deletedGroup);
      versions[existing.id] = deletedGroup.serverVersion;
      entries.push({ entityType: 'task_groups', op: 'upsert', row: { ...deletedGroup } as unknown as Record<string, unknown> });

      this.commitLog.push({ commitSeq: seq, commandType: cmd.commandType, createdAt: now, entries });
      const res: SyncPushResponse = { status: 'OK', commitSeq: seq, workspaceEpoch: this.workspaceEpoch, versions };
      this.appliedOps.set(cmd.opId, res);
      return res;
    }

    if (cmd.commandType === 'upsert_work_item') {
      const existing = this.workItems.get(cmd.payload.id);
      const currV = existing?.serverVersion ?? 0;
      if (currV !== cmd.baseVersion) {
        return {
          status: 'CONFLICT',
          conflictKind: existing?.deletedAt ? 'edit_delete' : 'edit_edit',
          entityType: 'work_items',
          entityId: cmd.payload.id,
          serverVersion: currV,
          serverSnapshot: existing ? ({ ...existing } as unknown as Record<string, unknown>) : null,
        };
      }
      this.lastCommitSeq += 1;
      const saved: Omit<WorkItem, 'localRev' | 'lastOpId'> = {
        ...cmd.payload,
        serverVersion: currV + 1,
        commitSeq: this.lastCommitSeq,
        updatedAt: now,
      };
      this.workItems.set(saved.id, saved);
      this.commitLog.push({
        commitSeq: this.lastCommitSeq,
        commandType: cmd.commandType,
        createdAt: now,
        entries: [{ entityType: 'work_items', op: 'upsert', row: { ...saved } as unknown as Record<string, unknown> }],
      });
      const res: SyncPushResponse = {
        status: 'OK',
        commitSeq: this.lastCommitSeq,
        workspaceEpoch: this.workspaceEpoch,
        versions: { [saved.id]: saved.serverVersion },
      };
      this.appliedOps.set(cmd.opId, res);
      return res;
    }

    // upsert_work_item_exception
    const existing = this.workItemExceptions.get(cmd.payload.id);
    const currV = existing?.serverVersion ?? 0;
    if (currV !== cmd.baseVersion) {
      return {
        status: 'CONFLICT',
        conflictKind: 'edit_edit',
        entityType: 'work_item_exceptions',
        entityId: cmd.payload.id,
        serverVersion: currV,
        serverSnapshot: existing ? ({ ...existing } as unknown as Record<string, unknown>) : null,
      };
    }
    this.lastCommitSeq += 1;
    const saved: Omit<WorkItemException, 'localRev' | 'lastOpId'> = {
      ...cmd.payload,
      serverVersion: currV + 1,
      commitSeq: this.lastCommitSeq,
      updatedAt: now,
    };
    this.workItemExceptions.set(saved.id, saved);
    this.commitLog.push({
      commitSeq: this.lastCommitSeq,
      commandType: cmd.commandType,
      createdAt: now,
      entries: [{ entityType: 'work_item_exceptions', op: 'upsert', row: { ...saved } as unknown as Record<string, unknown> }],
    });
    const res: SyncPushResponse = {
      status: 'OK',
      commitSeq: this.lastCommitSeq,
      workspaceEpoch: this.workspaceEpoch,
      versions: { [saved.id]: saved.serverVersion },
    };
    this.appliedOps.set(cmd.opId, res);
    return res;
  }

  /** Simulates another device performing a Cloud Replace (incrementing workspace_epoch). */
  public triggerRemoteReplace(newItems: Omit<WorkItem, 'localRev' | 'lastOpId' | 'serverVersion' | 'commitSeq'>[]) {
    const now = new Date().toISOString();
    this.workspaceEpoch += 1;
    this.lastCommitSeq += 1;
    this.minRetainedCommitSeq = this.lastCommitSeq;
    this.workItems.clear();
    this.workItemExceptions.clear();
    for (const item of newItems) {
      this.workItems.set(item.id, { ...item, serverVersion: 1, commitSeq: this.lastCommitSeq, updatedAt: now });
    }
    this.commitLog.push({
      commitSeq: this.lastCommitSeq,
      commandType: 'replace_workspace',
      createdAt: now,
      entries: [],
    });
  }

  async pullChanges(cursor: number, expectedEpoch: number, maxCommits = 50): Promise<SyncPullResponse> {
    if (this.simulateNetworkError) throw new Error('Network offline');
    if (this.simulateAuthExpired) return { status: 'AUTH_EXPIRED' };
    if (expectedEpoch !== this.workspaceEpoch) {
      return { status: 'EPOCH_MISMATCH', currentEpoch: this.workspaceEpoch };
    }
    if (cursor > 0 && cursor < this.minRetainedCommitSeq) {
      return {
        status: 'RESYNC_REQUIRED',
        currentEpoch: this.workspaceEpoch,
        minRetainedCommitSeq: this.minRetainedCommitSeq,
      };
    }
    const pending = this.commitLog.filter((c) => c.commitSeq > cursor);
    const page = pending.slice(0, maxCommits);
    const nextCursor = page.length > 0 ? page[page.length - 1]!.commitSeq : cursor;
    return {
      status: 'OK',
      workspaceEpoch: this.workspaceEpoch,
      commits: page,
      nextCursor,
      hasMore: pending.length > page.length,
    };
  }

  async getWorkspaceSnapshot(): Promise<WorkspaceSnapshotResponse> {
    if (this.simulateNetworkError) throw new Error('Network offline');
    return {
      status: 'OK',
      workspaceEpoch: this.workspaceEpoch,
      snapshotCommitSeq: this.lastCommitSeq,
      tables: {
        taskGroups: [...this.taskGroups.values()].map((g) => ({ ...g })),
        workItems: [...this.workItems.values()].map((w) => ({ ...w })),
        workItemExceptions: [...this.workItemExceptions.values()].map((e) => ({ ...e })),
      },
    };
  }
}
