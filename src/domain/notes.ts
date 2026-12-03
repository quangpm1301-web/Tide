import {
  createUuid,
  resolveDefaultNoteGroupId,
  type TideDatabase,
} from '../db/dexie';
import {
  STAGE_SWATCHES,
  UNDO_TTL_MS,
  type NoteGroup,
  type QuickNote,
  type UndoRecordChange,
  type UndoSnapshot,
} from '../types/models';

export async function createNoteGroup(
  db: TideDatabase,
  name: string,
  color?: string
): Promise<NoteGroup> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Tên cột ghi chú không được để trống.');
  const existing = await db.noteGroups.filter((g) => g.deletedAt === null).toArray();
  const maxOrder = existing.reduce((m, g) => Math.max(m, g.sortOrder), 0);
  const now = new Date().toISOString();
  const group: NoteGroup = {
    id: createUuid(),
    name: trimmed,
    color: color ?? STAGE_SWATCHES[(existing.length + 3) % STAGE_SWATCHES.length] ?? '#1d8a99',
    sortOrder: maxOrder + 1,
    isDefault: false,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
  };
  await db.noteGroups.put(group);
  return group;
}

export async function createQuickNote(
  db: TideDatabase,
  content: string,
  groupId?: string,
  links: { label: string; url: string }[] = []
): Promise<QuickNote> {
  const trimmed = content.trim();
  if (!trimmed) throw new Error('Nội dung ghi chú không được để trống.');
  const targetGroupId = groupId ?? (await resolveDefaultNoteGroupId(db));
  const now = new Date().toISOString();
  const existingInCol = await db.quickNotes
    .where('groupId')
    .equals(targetGroupId)
    .and((n) => n.deletedAt === null)
    .count();

  const note: QuickNote = {
    id: createUuid(),
    groupId: targetGroupId,
    originalGroupName: null,
    content: trimmed,
    color: null,
    links,
    sortOrder: existingInCol,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
  };
  await db.quickNotes.put(note);
  return note;
}

/**
 * Deletes a custom NoteGroup atomically:
 * - Rejects deleting default column (`isDefault === true`)
 * - Moves active child notes to default NoteGroup (saving `originalGroupName`)
 * - Returns an 8-second localRev-guarded UndoSnapshot
 */
export async function deleteNoteGroupWithUndo(
  db: TideDatabase,
  groupId: string,
  nowMs: number = Date.now()
): Promise<UndoSnapshot> {
  const defaultGroupId = await resolveDefaultNoteGroupId(db);
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  const groupName = await db.transaction('rw', [db.noteGroups, db.quickNotes], async () => {
    const group = await db.noteGroups.get(groupId);
    if (!group || group.deletedAt !== null) {
      throw new Error('Không tìm thấy cột ghi chú.');
    }
    if (group.isDefault) {
      throw new Error('Không thể xóa cột mặc định.');
    }

    const activeNotes = await db.quickNotes
      .where('groupId')
      .equals(groupId)
      .and((n) => n.deletedAt === null)
      .toArray();

    for (const note of activeNotes) {
      const nextRev = note.localRev + 1;
      changes.push({
        table: 'quickNotes',
        id: note.id,
        expectedLocalRev: nextRev,
        previousRecord: { ...note },
      });
      await db.quickNotes.put({
        ...note,
        groupId: defaultGroupId,
        originalGroupName: group.name,
        localRev: nextRev,
        updatedAt: nowIso,
      });
    }

    const nextGrpRev = group.localRev + 1;
    changes.push({
      table: 'noteGroups',
      id: group.id,
      expectedLocalRev: nextGrpRev,
      previousRecord: { ...group },
    });
    await db.noteGroups.put({
      ...group,
      deletedAt: nowIso,
      deleteBatchId: batchId,
      localRev: nextGrpRev,
      updatedAt: nowIso,
    });

    return group.name;
  });

  return {
    id: batchId,
    label: `Đã xóa cột "${groupName}"`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

/**
 * Soft-deletes one or more QuickNotes atomically under a shared `deleteBatchId` with 8s Undo.
 */
export async function softDeleteQuickNotesWithUndo(
  db: TideDatabase,
  noteIds: string[],
  nowMs: number = Date.now()
): Promise<UndoSnapshot> {
  if (noteIds.length === 0) throw new Error('Chưa chọn ghi chú để xóa.');
  const nowIso = new Date(nowMs).toISOString();
  const batchId = createUuid();
  const changes: UndoRecordChange[] = [];

  await db.transaction('rw', db.quickNotes, async () => {
    for (const id of noteIds) {
      const note = await db.quickNotes.get(id);
      if (!note || note.deletedAt !== null) continue;
      const nextRev = note.localRev + 1;
      changes.push({
        table: 'quickNotes',
        id: note.id,
        expectedLocalRev: nextRev,
        previousRecord: { ...note },
      });
      await db.quickNotes.put({
        ...note,
        deletedAt: nowIso,
        deleteBatchId: batchId,
        localRev: nextRev,
        updatedAt: nowIso,
      });
    }
  });

  return {
    id: batchId,
    label:
      changes.length === 1
        ? 'Đã chuyển ghi chú vào Thùng rác'
        : `Đã chuyển ${changes.length} ghi chú vào Thùng rác`,
    createdAt: nowMs,
    expiresAt: nowMs + UNDO_TTL_MS,
    changes,
  };
}

export async function restoreQuickNoteFromTrash(
  db: TideDatabase,
  noteId: string
): Promise<{ reassignedToDefault: boolean; originalGroupName: string | null }> {
  const defaultGroupId = await resolveDefaultNoteGroupId(db);
  const nowIso = new Date().toISOString();

  return db.transaction('rw', [db.quickNotes, db.noteGroups], async () => {
    const note = await db.quickNotes.get(noteId);
    if (!note || note.deletedAt === null) {
      throw new Error('Ghi chú không nằm trong Thùng rác.');
    }
    const group = await db.noteGroups.get(note.groupId);
    const reassignedToDefault = !group || group.deletedAt !== null;
    await db.quickNotes.put({
      ...note,
      groupId: reassignedToDefault ? defaultGroupId : note.groupId,
      deletedAt: null,
      deleteBatchId: null,
      localRev: note.localRev + 1,
      updatedAt: nowIso,
    });
    return { reassignedToDefault, originalGroupName: note.originalGroupName };
  });
}

export async function hardDeleteQuickNoteFromTrash(db: TideDatabase, noteId: string): Promise<void> {
  const note = await db.quickNotes.get(noteId);
  if (!note || note.deletedAt === null) {
    throw new Error('Ghi chú phải nằm trong Thùng rác mới có thể xóa vĩnh viễn.');
  }
  await db.quickNotes.delete(noteId);
}
