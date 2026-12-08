import type { TaskGroup, WorkItem, WorkItemException } from '../types/models';
import { expandWorkItemOccurrences, todayLocalDate, type ExpandedOccurrence } from './recurrence';

export interface ReviewGroupStat {
  id: string;
  name: string;
  color: string;
  total: number;
  completed: number;
}

export interface ReviewHabitStat {
  workItemId: string;
  title: string;
  total: number;
  completed: number;
  percent: number;
  streak: number;
}

export interface ReviewSelectableItem {
  workItemId: string;
  title: string;
  kind: WorkItem['kind'];
  isRecurring: boolean;
  occurrenceCount: number;
  completedCount: number;
  excluded: boolean;
}

export interface PlanningReviewReport {
  rangeStart: string;
  rangeEnd: string;
  overall: {
    total: number;
    completed: number;
    percent: number;
  };
  byGroup: ReviewGroupStat[];
  recurringHabits: ReviewHabitStat[];
  selectableItems: ReviewSelectableItem[];
}

/**
 * Computes the 3-tab Planning Review ("Nhìn lại") analytics for [rangeStart, rangeEnd]:
 * - Tab 1: Overall completion % + Donut breakdown by TaskGroup / Reminder
 * - Tab 2: Recurring habit completion rate & streak
 * - Tab 3: Selectable item list supporting user exclusions without deleting items
 */
export function computePlanningReview(
  workItems: WorkItem[],
  exceptions: WorkItemException[],
  taskGroups: TaskGroup[],
  excludedReportIds: string[],
  rangeStart: string,
  rangeEnd: string,
  asOfDate: string = todayLocalDate()
): PlanningReviewReport {
  const excludedSet = new Set(excludedReportIds);
  const groupMap = new Map(taskGroups.map((g) => [g.id, g]));

  const allOccurrences: ExpandedOccurrence[] = [];
  const selectableMap = new Map<string, ReviewSelectableItem>();

  for (const item of workItems) {
    if (item.deletedAt !== null) continue;
    const occs = expandWorkItemOccurrences(item, exceptions, rangeStart, rangeEnd);
    if (occs.length === 0) continue;

    selectableMap.set(item.id, {
      workItemId: item.id,
      title: item.title,
      kind: item.kind,
      isRecurring: Boolean(item.recurrenceRule),
      occurrenceCount: occs.length,
      completedCount: occs.filter((o) => o.completed).length,
      excluded: excludedSet.has(item.id),
    });

    if (!excludedSet.has(item.id)) {
      allOccurrences.push(...occs);
    }
  }

  let total = 0;
  let completed = 0;
  const groupStats = new Map<string, ReviewGroupStat>();
  const habitOccurrences = new Map<string, ExpandedOccurrence[]>();

  for (const occ of allOccurrences) {
    total++;
    if (occ.completed) completed++;

    const src = occ.sourceItem;
    const gId = src.kind === 'reminder' ? '__reminders__' : (src.groupId ?? '__unassigned__');
    const grp = src.groupId ? groupMap.get(src.groupId) : undefined;
    const stat = groupStats.get(gId) ?? {
      id: gId,
      name: src.kind === 'reminder' ? 'Lời nhắc' : (grp?.name ?? 'Cá nhân'),
      color: src.kind === 'reminder' ? '#1d8a99' : (grp?.color ?? '#2563eb'),
      total: 0,
      completed: 0,
    };
    stat.total++;
    if (occ.completed) stat.completed++;
    groupStats.set(gId, stat);

    if (occ.isRecurring) {
      const list = habitOccurrences.get(src.id) ?? [];
      list.push(occ);
      habitOccurrences.set(src.id, list);
    }
  }

  const recurringHabits: ReviewHabitStat[] = [];
  for (const [workItemId, occs] of habitOccurrences.entries()) {
    const sorted = [...occs].sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate));
    const hTotal = sorted.length;
    const hDone = sorted.filter((o) => o.completed).length;
    // Trailing consecutive completion streak up through asOfDate (future incomplete days don't break active streaks)
    const streakPool = sorted.filter((o) => o.effectiveDueDate <= asOfDate || o.completed);
    let streak = 0;
    for (let i = streakPool.length - 1; i >= 0; i--) {
      if (streakPool[i]!.completed) streak++;
      else break;
    }
    recurringHabits.push({
      workItemId,
      title: sorted[0]!.sourceItem.title,
      total: hTotal,
      completed: hDone,
      percent: hTotal > 0 ? Math.round((hDone / hTotal) * 100) : 0,
      streak,
    });
  }

  recurringHabits.sort((a, b) => b.percent - a.percent || b.total - a.total);

  return {
    rangeStart,
    rangeEnd,
    overall: {
      total,
      completed,
      percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    },
    byGroup: [...groupStats.values()].sort((a, b) => b.total - a.total),
    recurringHabits,
    selectableItems: [...selectableMap.values()].sort((a, b) =>
      a.title.localeCompare(b.title, 'vi')
    ),
  };
}
