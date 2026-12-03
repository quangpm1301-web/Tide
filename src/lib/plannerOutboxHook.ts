import type { TideDatabase } from '../db/dexie';
import { enqueuePlannerOp } from './syncEngine';
import type { TaskGroup, WorkItem, WorkItemException } from '../types/models';

export async function maybeEnqueueTaskGroup(
  db: TideDatabase,
  group: TaskGroup,
  isCreate: boolean
): Promise<void> {
  if (db.namespace === 'guest') return;
  await enqueuePlannerOp(db, {
    commandType: 'upsert_task_group',
    entityType: 'task_groups',
    entityId: group.id,
    baseVersion: isCreate ? 0 : group.serverVersion,
    expectedLocalRev: group.localRev,
    payload: group,
  });
}

export async function maybeEnqueueDeleteTaskGroup(
  db: TideDatabase,
  groupId: string,
  baseVersion: number,
  expectedLocalRev: number
): Promise<void> {
  if (db.namespace === 'guest') return;
  await enqueuePlannerOp(db, {
    commandType: 'delete_task_group_and_reassign',
    entityType: 'task_groups',
    entityId: groupId,
    baseVersion,
    expectedLocalRev,
    payload: { id: groupId },
  });
}

export async function maybeEnqueueWorkItem(
  db: TideDatabase,
  item: WorkItem,
  isCreate: boolean
): Promise<void> {
  if (db.namespace === 'guest') return;
  await enqueuePlannerOp(db, {
    commandType: 'upsert_work_item',
    entityType: 'work_items',
    entityId: item.id,
    baseVersion: isCreate ? 0 : item.serverVersion,
    expectedLocalRev: item.localRev,
    payload: item,
  });
}

export async function maybeEnqueueException(
  db: TideDatabase,
  ex: WorkItemException,
  isCreate: boolean
): Promise<void> {
  if (db.namespace === 'guest') return;
  await enqueuePlannerOp(db, {
    commandType: 'upsert_work_item_exception',
    entityType: 'work_item_exceptions',
    entityId: ex.id,
    baseVersion: isCreate ? 0 : ex.serverVersion,
    expectedLocalRev: ex.localRev,
    payload: ex,
  });
}
