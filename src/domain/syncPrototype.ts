/**
 * Phase 1 In-Memory Sync Prototype (mirrors supabase/schema.sql v4.1 exact semantics)
 * Proves:
 * 1. Serialized per-workspace commit_seq (no sequence-commit inversion)
 * 2. Immutable sync_commit_log preserves full multi-row batch even if a later commit overwrites one row
 * 3. Order of checks: applied_ops (idempotent Replace retry!) -> RETRY_WINDOW_EXPIRED_RECONCILE -> EPOCH_MISMATCH -> version conflict
 * 4. Consistent snapshot + delta pull without split commits
 * 5. Late push response guarded by localRev (never overwrites newer offline edits)
 */

export interface ProtoRow {
  id: string;
  title: string;
  groupId: string;
  deletedAt: string | null;
  serverVersion: number;
  commitSeq: number;
}

export interface ProtoCommitEntry {
  entityType: 'work_items' | 'task_groups';
  row: ProtoRow;
}

export interface ProtoCommitLogRow {
  commitSeq: number;
  commandType: string;
  opId: string;
  entries: ProtoCommitEntry[];
}

export type ProtoPushResult =
  | { status: 'OK'; commitSeq: number; workspaceEpoch: number; versions: Record<string, number> }
  | { status: 'CONFLICT'; entityId: string; serverVersion: number; serverSnapshot: ProtoRow }
  | { status: 'EPOCH_MISMATCH'; currentEpoch: number }
  | { status: 'RETRY_WINDOW_EXPIRED_RECONCILE'; minRetainedOpAtMs: number };

export type ProtoPullResult =
  | { status: 'OK'; workspaceEpoch: number; commits: ProtoCommitLogRow[]; nextCursor: number; hasMore: boolean }
  | { status: 'EPOCH_MISMATCH'; currentEpoch: number }
  | { status: 'RESYNC_REQUIRED'; currentEpoch: number; minRetainedCommitSeq: number };

export class InMemorySyncServerPrototype {
  public workspaceEpoch = 1;
  public lastCommitSeq = 0;
  public minRetainedCommitSeq = 0;
  public minRetainedOpAtMs = 0;

  public rows = new Map<string, ProtoRow>();
  public commitLog: ProtoCommitLogRow[] = [];
  public appliedOps = new Map<string, ProtoPushResult>();

  public executeUpsertBatch(params: {
    opId: string;
    opCreatedAtMs: number;
    expectedEpoch: number;
    commandType: string;
    items: { id: string; baseVersion: number; title: string; groupId: string; deletedAt: string | null }[];
  }): ProtoPushResult {
    // 1. Check applied_ops FIRST (even before epoch check!)
    const prev = this.appliedOps.get(params.opId);
    if (prev) return prev;

    // 2. Check retry window expiry before mutating
    if (params.opCreatedAtMs < this.minRetainedOpAtMs) {
      return {
        status: 'RETRY_WINDOW_EXPIRED_RECONCILE',
        minRetainedOpAtMs: this.minRetainedOpAtMs,
      };
    }

    // 3. Check expected epoch
    if (params.expectedEpoch !== this.workspaceEpoch) {
      return { status: 'EPOCH_MISMATCH', currentEpoch: this.workspaceEpoch };
    }

    // 4. Validate all versions atomically before writing any row
    for (const item of params.items) {
      const existing = this.rows.get(item.id);
      const currentVersion = existing?.serverVersion ?? 0;
      if (currentVersion !== item.baseVersion) {
        return {
          status: 'CONFLICT',
          entityId: item.id,
          serverVersion: currentVersion,
          serverSnapshot: existing!,
        };
      }
    }

    // 5. Allocate ONE monotonic commit_seq for the entire atomic command
    this.lastCommitSeq += 1;
    const seq = this.lastCommitSeq;
    const entries: ProtoCommitEntry[] = [];
    const versions: Record<string, number> = {};

    for (const item of params.items) {
      const nextVersion = item.baseVersion + 1;
      const saved: ProtoRow = {
        id: item.id,
        title: item.title,
        groupId: item.groupId,
        deletedAt: item.deletedAt,
        serverVersion: nextVersion,
        commitSeq: seq,
      };
      this.rows.set(item.id, saved);
      versions[item.id] = nextVersion;
      entries.push({ entityType: 'work_items', row: { ...saved } });
    }

    this.commitLog.push({
      commitSeq: seq,
      commandType: params.commandType,
      opId: params.opId,
      entries,
    });

    const result: ProtoPushResult = {
      status: 'OK',
      commitSeq: seq,
      workspaceEpoch: this.workspaceEpoch,
      versions,
    };
    this.appliedOps.set(params.opId, result);
    return result;
  }

  public executeReplaceWorkspace(params: {
    opId: string;
    opCreatedAtMs: number;
    expectedEpoch: number;
    newRows: Omit<ProtoRow, 'serverVersion' | 'commitSeq'>[];
  }): ProtoPushResult {
    // 1. applied_ops FIRST so retrying Replace after dropped HTTP response succeeds cleanly!
    const prev = this.appliedOps.get(params.opId);
    if (prev) return prev;

    if (params.opCreatedAtMs < this.minRetainedOpAtMs) {
      return {
        status: 'RETRY_WINDOW_EXPIRED_RECONCILE',
        minRetainedOpAtMs: this.minRetainedOpAtMs,
      };
    }

    if (params.expectedEpoch !== this.workspaceEpoch) {
      return { status: 'EPOCH_MISMATCH', currentEpoch: this.workspaceEpoch };
    }

    this.workspaceEpoch += 1;
    this.lastCommitSeq += 1;
    this.minRetainedCommitSeq = this.lastCommitSeq;
    const seq = this.lastCommitSeq;

    this.rows.clear();
    const versions: Record<string, number> = {};
    for (const r of params.newRows) {
      this.rows.set(r.id, { ...r, serverVersion: 1, commitSeq: seq });
      versions[r.id] = 1;
    }

    this.commitLog.push({
      commitSeq: seq,
      commandType: 'replace_workspace',
      opId: params.opId,
      entries: [],
    });

    const result: ProtoPushResult = {
      status: 'OK',
      commitSeq: seq,
      workspaceEpoch: this.workspaceEpoch,
      versions,
    };
    this.appliedOps.set(params.opId, result);
    return result;
  }

  public pullChanges(cursor: number, expectedEpoch: number, maxCommits = 50): ProtoPullResult {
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

    const matching = this.commitLog.filter((c) => c.commitSeq > cursor);
    const page = matching.slice(0, maxCommits);
    const nextCursor = page.length > 0 ? page[page.length - 1]!.commitSeq : cursor;
    return {
      status: 'OK',
      workspaceEpoch: this.workspaceEpoch,
      commits: page,
      nextCursor,
      hasMore: matching.length > page.length,
    };
  }

  public getConsistentSnapshot(): {
    workspaceEpoch: number;
    snapshotCommitSeq: number;
    rows: ProtoRow[];
  } {
    return {
      workspaceEpoch: this.workspaceEpoch,
      snapshotCommitSeq: this.lastCommitSeq,
      rows: [...this.rows.values()].map((r) => ({ ...r })),
    };
  }
}

/**
 * Late push response guard: only updates payload if localRev has not advanced while in flight.
 */
export function applyLatePushAck<T extends { localRev: number; serverVersion: number }>(
  currentLocal: T,
  ackServerVersion: number,
  expectedLocalRev: number,
  ackedPayload: Partial<T>
): T {
  if (currentLocal.localRev > expectedLocalRev) {
    // Newer offline edit happened while request was in flight: keep newer payload, advance serverVersion only!
    return {
      ...currentLocal,
      serverVersion: ackServerVersion,
    };
  }
  return {
    ...currentLocal,
    ...ackedPayload,
    serverVersion: ackServerVersion,
  };
}
