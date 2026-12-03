import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createUuid, ensureWorkspaceDefaults, getDefaultTaskGroupId, TideDatabase } from '../../db/dexie';
import { evaluateDueAdvanceAlerts, runNotificationTick } from '../notifications';
import { computePlanningReview } from '../planningReview';
import {
  endRecurringSeriesFromDate,
  expandWorkItemOccurrences,
  upsertOccurrenceException,
} from '../recurrence';
import type { WorkItem, WorkItemException } from '../../types/models';

const createdDbs: TideDatabase[] = [];

async function makeFreshDb(): Promise<TideDatabase> {
  const db = new TideDatabase(`p3_${Math.random().toString(36).slice(2)}`);
  createdDbs.push(db);
  await ensureWorkspaceDefaults(db);
  return db;
}

afterEach(async () => {
  while (createdDbs.length > 0) {
    const db = createdDbs.pop()!;
    db.close();
    await db.delete();
  }
});

function makeItem(overrides: Partial<WorkItem>): WorkItem {
  const now = new Date().toISOString();
  return {
    id: createUuid(),
    kind: 'reminder',
    groupId: null,
    originalGroupName: null,
    title: 'Mục lặp',
    notes: '',
    anchorDate: '2026-06-01',
    anchorDay: 1,
    dueDate: '2026-06-01',
    dueTime: '09:00',
    seriesEndDate: null,
    seriesRootId: null,
    splitFromId: null,
    advanceAlerts: [],
    recurrenceRule: null,
    isImportant: false,
    completed: false,
    completedAt: null,
    serverVersion: 1,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
    ...overrides,
  };
}

describe('Phase 3: Advance Notifications, Planning Review & Multi-Month Recurrence Benchmark', () => {
  it('fires advance alerts before due time, deduplicates across ticks, and does not spam past-due items', async () => {
    const db = await makeFreshDb();
    const upcoming = makeItem({
      title: 'Đóng học phí',
      dueDate: '2026-06-10',
      anchorDate: '2026-06-10',
      anchorDay: 10,
      dueTime: '18:00',
      advanceAlerts: ['1d'],
    });
    const pastDue = makeItem({
      title: 'Việc đã quá hạn',
      dueDate: '2026-06-08',
      anchorDate: '2026-06-08',
      anchorDay: 8,
      dueTime: '08:00',
      advanceAlerts: ['1d'],
    });
    await db.workItems.bulkPut([upcoming, pastDue]);

    // Check at 2026-06-09 19:00 (past 1d trigger 2026-06-09 18:00, before due 2026-06-10 18:00)
    const now = new Date(2026, 5, 9, 19, 0, 0);
    const firstTick = await runNotificationTick(db, now);
    expect(firstTick).toHaveLength(1);
    expect(firstTick[0]?.title).toBe('Đóng học phí');

    // Second tick 60 seconds later must NOT duplicate!
    const secondTick = await runNotificationTick(db, new Date(2026, 5, 9, 19, 1, 0));
    expect(secondTick).toHaveLength(0);

    // Pure evaluator also ignores past-due items
    const pastOnly = evaluateDueAdvanceAlerts([pastDue], [], new Set(), now);
    expect(pastOnly).toHaveLength(0);
  });

  it('computes Planning Review (Nhìn lại) overall Donut, habit streaks, and respects excludedReportIds', async () => {
    const db = await makeFreshDb();
    const defGroupId = getDefaultTaskGroupId(db.namespace);
    const groups = await db.taskGroups.toArray();

    const habit = makeItem({
      kind: 'task',
      groupId: defGroupId,
      title: 'Chạy bộ sáng',
      anchorDate: '2026-06-01',
      anchorDay: 1,
      dueDate: '2026-06-01',
      recurrenceRule: { freq: 'daily', interval: 1 },
    });
    const excludedTask = makeItem({
      kind: 'task',
      groupId: defGroupId,
      title: 'Việc không tính báo cáo',
      dueDate: '2026-06-02',
      anchorDate: '2026-06-02',
      completed: false,
    });
    await db.workItems.bulkPut([habit, excludedTask]);

    // Mark 2026-06-02 and 2026-06-03 completed (streak = 2 out of 3 days: Jun 1..3)
    await upsertOccurrenceException(db, habit.id, '2026-06-02', { completed: true });
    await upsertOccurrenceException(db, habit.id, '2026-06-03', { completed: true });

    const allItems = await db.workItems.toArray();
    const allEx = await db.workItemExceptions.toArray();

    const reportWithExcluded = computePlanningReview(
      allItems,
      allEx,
      groups,
      [excludedTask.id],
      '2026-06-01',
      '2026-06-03'
    );

    expect(reportWithExcluded.overall.total).toBe(3);
    expect(reportWithExcluded.overall.completed).toBe(2);
    expect(reportWithExcluded.overall.percent).toBe(67);
    expect(reportWithExcluded.recurringHabits[0]?.streak).toBe(2);
    expect(reportWithExcluded.selectableItems).toHaveLength(2);
    expect(reportWithExcluded.selectableItems.find((s) => s.workItemId === excludedTask.id)?.excluded).toBe(true);
  });

  it('ends recurring series from date while preserving completed history before that date', async () => {
    const db = await makeFreshDb();
    const series = makeItem({
      title: 'Uống vitamin',
      anchorDate: '2026-06-01',
      anchorDay: 1,
      dueDate: '2026-06-01',
      recurrenceRule: { freq: 'daily', interval: 1 },
    });
    await db.workItems.put(series);
    await upsertOccurrenceException(db, series.id, '2026-06-02', { completed: true });
    await upsertOccurrenceException(db, series.id, '2026-06-05', { overrideTitle: 'Tương lai chưa xong' });

    const ended = await endRecurringSeriesFromDate(db, series.id, '2026-06-04');
    expect(ended.seriesEndDate).toBe('2026-06-03');

    const ex = await db.workItemExceptions.where('workItemId').equals(series.id).toArray();
    expect(ex).toHaveLength(1);
    expect(ex[0]?.occurrenceDate).toBe('2026-06-02');
    expect(ex[0]?.completed).toBe(true);
  });

  it('Mốc 2 Benchmark: expands 50 active recurring series over 6 months (1,500+ virtual occurrences) in < 100ms', () => {
    const items: WorkItem[] = [];
    const exceptions: WorkItemException[] = [];

    // 10 daily series (~1,810 occurrences across 6 months)
    for (let i = 0; i < 10; i++) {
      items.push(
        makeItem({
          title: `Thói quen hằng ngày #${i + 1}`,
          anchorDate: '2026-01-01',
          anchorDay: 1,
          dueDate: '2026-01-01',
          recurrenceRule: { freq: 'daily', interval: 1 },
        })
      );
    }
    // 20 weekly multi-day series (~1,040 occurrences)
    for (let i = 0; i < 20; i++) {
      items.push(
        makeItem({
          title: `Lịch tuần #${i + 1}`,
          anchorDate: '2026-01-05',
          anchorDay: 5,
          dueDate: '2026-01-05',
          recurrenceRule: { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] },
        })
      );
    }
    // 20 monthly day-31 series (~120 occurrences)
    for (let i = 0; i < 20; i++) {
      items.push(
        makeItem({
          title: `Hóa đơn cuối tháng #${i + 1}`,
          anchorDate: '2026-01-31',
          anchorDay: 31,
          dueDate: '2026-01-31',
          recurrenceRule: { freq: 'monthly', interval: 1 },
        })
      );
    }

    // Add 100 exceptions across series
    for (let i = 0; i < 100; i++) {
      const target = items[i % items.length]!;
      exceptions.push({
        id: createUuid(),
        workItemId: target.id,
        occurrenceDate: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`,
        isSkipped: false,
        completed: i % 2 === 0,
        completedAt: i % 2 === 0 ? '2026-03-15T10:00:00.000Z' : null,
        overrideTitle: i % 3 === 0 ? `Sửa lần #${i}` : null,
        overrideNotes: null,
        overrideDueDate: null,
        overrideDueTime: null,
        overrideIsImportant: null,
        serverVersion: 1,
        commitSeq: 0,
        localRev: 1,
        lastOpId: null,
        updatedAt: '2026-03-15T10:00:00.000Z',
      });
    }

    const t0 = performance.now();
    let totalOccurrences = 0;
    const byDate = new Map<string, number>();

    for (const item of items) {
      const occs = expandWorkItemOccurrences(item, exceptions, '2026-01-01', '2026-06-30');
      totalOccurrences += occs.length;
      for (const o of occs) {
        byDate.set(o.effectiveDueDate, (byDate.get(o.effectiveDueDate) ?? 0) + 1);
      }
    }
    const elapsedMs = performance.now() - t0;

    expect(totalOccurrences).toBeGreaterThanOrEqual(1500);
    expect(elapsedMs).toBeLessThan(100);
  });
});
