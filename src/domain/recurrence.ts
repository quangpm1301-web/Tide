import { createUuid, type TideDatabase } from '../db/dexie';
import type {
  AdvanceAlertOffset,
  RecurrenceRule,
  WorkItem,
  WorkItemException,
} from '../types/models';

export interface ExpandedOccurrence {
  workItemId: string;
  occurrenceDate: string; // YYYY-MM-DD original slot date
  effectiveDueDate: string; // YYYY-MM-DD (overrideDueDate ?? occurrenceDate)
  effectiveDueTime: string | null;
  title: string;
  notes: string;
  isImportant: boolean;
  completed: boolean;
  completedAt: string | null;
  isRecurring: boolean;
  hasException: boolean;
  sourceItem: WorkItem;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseLocalDate(dateStr: string): { year: number; month: number; day: number } {
  const m = DATE_RE.exec(dateStr);
  if (!m) throw new Error(`Invalid floating date: ${dateStr}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) throw new Error(`Invalid month in date: ${dateStr}`);
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) throw new Error(`Invalid day in date: ${dateStr}`);
  return { year, month, day };
}

export function formatLocalDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayLocalDate(now: Date = new Date()): string {
  return formatLocalDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function addDaysLocal(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseLocalDate(dateStr);
  // Use UTC calendar math purely for civil date arithmetic (immune to DST jumps!)
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatLocalDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonthsAnchored(
  anchorYear: number,
  anchorMonth: number,
  anchorDay: number,
  monthsToAdd: number
): string {
  const totalMonths = (anchorYear * 12 + (anchorMonth - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const clampedDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
  return formatLocalDate(targetYear, targetMonth, clampedDay);
}

export function dayOfWeekLocal(dateStr: string): number {
  const { year, month, day } = parseLocalDate(dateStr);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun..6=Sat
}

export function diffDaysLocal(a: string, b: string): number {
  const pa = parseLocalDate(a);
  const pb = parseLocalDate(b);
  const ua = Date.UTC(pa.year, pa.month - 1, pa.day);
  const ub = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((ub - ua) / 86_400_000);
}

/**
 * Expands a single WorkItem (non-recurring or recurring) into concrete occurrences
 * within [rangeStart, rangeEnd] inclusive, obeying:
 * - Fixed schedule from anchorDate & anchorDay (e.g., 31 -> 28/29 -> 31)
 * - interval >= 1 (e.g., every 2 weeks / every 2 months)
 * - seriesEndDate cap
 * - Orthogonal WorkItemException (isSkipped, completed, override_*)
 */
export function expandWorkItemOccurrences(
  item: WorkItem,
  exceptions: WorkItemException[],
  rangeStart: string,
  rangeEnd: string
): ExpandedOccurrence[] {
  if (item.deletedAt !== null) return [];
  if (!item.dueDate) return [];

  const exByDate = new Map<string, WorkItemException>();
  for (const ex of exceptions) {
    if (ex.workItemId === item.id) {
      exByDate.set(ex.occurrenceDate, ex);
    }
  }

  // Non-recurring item
  if (!item.recurrenceRule) {
    const d = item.dueDate;
    if (d < rangeStart || d > rangeEnd) return [];
    return [
      {
        workItemId: item.id,
        occurrenceDate: d,
        effectiveDueDate: d,
        effectiveDueTime: item.dueTime,
        title: item.title,
        notes: item.notes,
        isImportant: item.isImportant,
        completed: item.completed,
        completedAt: item.completedAt,
        isRecurring: false,
        hasException: false,
        sourceItem: item,
      },
    ];
  }

  const rule = item.recurrenceRule;
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const anchorStr = item.anchorDate ?? item.dueDate;
  const anchor = parseLocalDate(anchorStr);
  const anchorDay = item.anchorDay ?? anchor.day;
  const effectiveEnd =
    item.seriesEndDate && item.seriesEndDate < rangeEnd ? item.seriesEndDate : rangeEnd;

  const candidateDates: string[] = [];

  if (effectiveEnd >= anchorStr) {
    if (rule.freq === 'daily') {
      const startDelta = Math.max(0, diffDaysLocal(anchorStr, rangeStart));
      const firstStep = Math.ceil(startDelta / interval);
      for (let step = firstStep; ; step++) {
        const occ = addDaysLocal(anchorStr, step * interval);
        if (occ > effectiveEnd) break;
        if (occ >= rangeStart) candidateDates.push(occ);
      }
    } else if (rule.freq === 'weekly') {
      const weekdays =
        rule.byWeekday && rule.byWeekday.length > 0
          ? [...new Set(rule.byWeekday)].sort((a, b) => a - b)
          : [dayOfWeekLocal(anchorStr)];
      const anchorDow = dayOfWeekLocal(anchorStr);
      const weekStartAnchor = addDaysLocal(anchorStr, -anchorDow);
      const daysSinceWeekStart = Math.max(0, diffDaysLocal(weekStartAnchor, rangeStart));
      const firstWeekIdx = Math.max(0, Math.floor(daysSinceWeekStart / (7 * interval)) - 1);

      for (let weekStep = firstWeekIdx; ; weekStep++) {
        const weekBase = addDaysLocal(weekStartAnchor, weekStep * interval * 7);
        if (weekBase > effectiveEnd) break;
        for (const wd of weekdays) {
          const occ = addDaysLocal(weekBase, wd);
          if (occ < anchorStr) continue;
          if (occ > effectiveEnd) continue;
          if (occ >= rangeStart) candidateDates.push(occ);
        }
      }
    } else if (rule.freq === 'monthly') {
      const startP = parseLocalDate(rangeStart);
      const approxMonthDiff = Math.max(
        0,
        (startP.year - anchor.year) * 12 + (startP.month - anchor.month)
      );
      const firstStep = Math.max(0, Math.floor(approxMonthDiff / interval) - 1);
      for (let step = firstStep; ; step++) {
        const occ = addMonthsAnchored(anchor.year, anchor.month, anchorDay, step * interval);
        if (occ > effectiveEnd) break;
        if (occ >= anchorStr && occ >= rangeStart) {
          candidateDates.push(occ);
        }
      }
    } else if (rule.freq === 'yearly') {
      const startP = parseLocalDate(rangeStart);
      const approxYearDiff = Math.max(0, startP.year - anchor.year);
      const firstStep = Math.max(0, Math.floor(approxYearDiff / interval) - 1);
      for (let step = firstStep; ; step++) {
        const occ = addMonthsAnchored(anchor.year, anchor.month, anchorDay, step * interval * 12);
        if (occ > effectiveEnd) break;
        if (occ >= anchorStr && occ >= rangeStart) {
          candidateDates.push(occ);
        }
      }
    }
  }

  // Also include exceptions whose overrideDueDate moved into [rangeStart, rangeEnd] (even before anchorDate)
  // and preserved completed history exceptions (e.g. completed past seriesEndDate after a schedule-change split).
  const seenOccurrenceDates = new Set(candidateDates);
  for (const ex of exByDate.values()) {
    const effectiveDate = ex.overrideDueDate ?? ex.occurrenceDate;
    const withinSeriesEnd = !item.seriesEndDate || ex.occurrenceDate <= item.seriesEndDate;
    if (
      !seenOccurrenceDates.has(ex.occurrenceDate) &&
      !ex.isSkipped &&
      effectiveDate >= rangeStart &&
      effectiveDate <= rangeEnd &&
      (ex.completed || (Boolean(ex.overrideDueDate) && withinSeriesEnd))
    ) {
      candidateDates.push(ex.occurrenceDate);
      seenOccurrenceDates.add(ex.occurrenceDate);
    }
  }

  const results: ExpandedOccurrence[] = [];
  for (const occDate of candidateDates) {
    const ex = exByDate.get(occDate);
    if (ex?.isSkipped) continue;

    const effectiveDueDate = ex?.overrideDueDate ?? occDate;
    if (effectiveDueDate < rangeStart || effectiveDueDate > rangeEnd) continue;

    const effectiveDueTime =
      ex?.overrideDueTime !== undefined && ex.overrideDueTime !== null
        ? ex.overrideDueTime === ''
          ? null
          : ex.overrideDueTime
        : item.dueTime;

    results.push({
      workItemId: item.id,
      occurrenceDate: occDate,
      effectiveDueDate,
      effectiveDueTime,
      title: ex?.overrideTitle ?? item.title,
      notes: ex?.overrideNotes ?? item.notes,
      isImportant: ex?.overrideIsImportant ?? item.isImportant,
      completed: ex?.completed ?? false,
      completedAt: ex?.completedAt ?? null,
      isRecurring: true,
      hasException: Boolean(ex),
      sourceItem: item,
    });
  }

  return results.sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate));
}

export interface SplitSeriesChanges {
  title?: string;
  notes?: string;
  groupId?: string | null;
  dueTime?: string | null;
  seriesEndDate?: string | null;
  advanceAlerts?: AdvanceAlertOffset[];
  isImportant?: boolean;
  recurrenceRule?: RecurrenceRule | null;
  newAnchorDate?: string;
  newAnchorDay?: number;
}

/**
 * Implements "Lần này và các lần sau" (Series Split) atomically:
 * - Closes old series at `splitDate - 1 day` (preserving all historical occurrences & completions).
 * - Preserves original `anchorDay` and `interval > 1` cadence when schedule did not change.
 * - Migrates future exceptions (`occurrenceDate >= splitDate`) to new series if cadence unchanged;
 *   if cadence changed, only removes non-completed future exceptions (preserving all completed history).
 */
export async function splitRecurringSeries(
  db: TideDatabase,
  workItemId: string,
  splitDate: string,
  changes: SplitSeriesChanges
): Promise<{
  oldSeries: WorkItem;
  newSeries: WorkItem;
  migratedExceptions: number;
  migratedExceptionRows: WorkItemException[];
  droppedUncompletedExceptions: number;
}> {
  return db.transaction('rw', [db.workItems, db.workItemExceptions], async () => {
    const item = await db.workItems.get(workItemId);
    if (!item || item.deletedAt !== null) {
      throw new Error('Không tìm thấy chuỗi công việc để tách.');
    }

    const now = new Date().toISOString();
    const prevDay = addDaysLocal(splitDate, -1);

    const scheduleChanged =
      changes.recurrenceRule !== undefined &&
      JSON.stringify(changes.recurrenceRule) !== JSON.stringify(item.recurrenceRule);
    const anchorDateChanged =
      changes.newAnchorDate !== undefined && changes.newAnchorDate !== splitDate;

    const nextAnchorDate = changes.newAnchorDate ?? splitDate;
    const nextAnchorDay =
      changes.newAnchorDay ??
      (!scheduleChanged && !anchorDateChanged
        ? (item.anchorDay ?? parseLocalDate(item.anchorDate ?? item.dueDate ?? splitDate).day)
        : parseLocalDate(nextAnchorDate).day);
    const nextRule = changes.recurrenceRule !== undefined ? changes.recurrenceRule : item.recurrenceRule;

    // Close old series the day before splitDate
    const updatedOld: WorkItem = {
      ...item,
      seriesEndDate: prevDay,
      localRev: item.localRev + 1,
      updatedAt: now,
    };
    await db.workItems.put(updatedOld);

    const newId = createUuid();
    const newSeries: WorkItem = {
      ...item,
      id: newId,
      groupId: changes.groupId !== undefined ? changes.groupId : item.groupId,
      title: changes.title !== undefined ? changes.title.trim() : item.title,
      notes: changes.notes !== undefined ? changes.notes : item.notes,
      dueTime: changes.dueTime !== undefined ? changes.dueTime : item.dueTime,
      advanceAlerts: changes.advanceAlerts !== undefined ? changes.advanceAlerts : item.advanceAlerts,
      isImportant: changes.isImportant !== undefined ? changes.isImportant : item.isImportant,
      anchorDate: nextAnchorDate,
      anchorDay: nextAnchorDay,
      dueDate: nextAnchorDate,
      seriesEndDate: nextRule
        ? (changes.seriesEndDate !== undefined ? changes.seriesEndDate : item.seriesEndDate)
        : null,
      seriesRootId: item.seriesRootId ?? item.id,
      splitFromId: item.id,
      recurrenceRule: nextRule,
      completed: false,
      completedAt: null,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    };
    await db.workItems.put(newSeries);

    const futureExceptions = await db.workItemExceptions
      .where('workItemId')
      .equals(item.id)
      .and((ex) => ex.occurrenceDate >= splitDate)
      .toArray();

    let migratedExceptions = 0;
    const migratedExceptionRows: WorkItemException[] = [];
    let droppedUncompletedExceptions = 0;

    for (const ex of futureExceptions) {
      if (!scheduleChanged && !anchorDateChanged) {
        const migratedRow: WorkItemException = {
          ...ex,
          workItemId: newSeries.id,
          localRev: ex.localRev + 1,
          updatedAt: now,
        };
        await db.workItemExceptions.put(migratedRow);
        migratedExceptionRows.push(migratedRow);
        migratedExceptions++;
      } else if (!ex.completed) {
        // Schedule changed: drop non-completed future overrides, preserve any already-completed history on old series!
        await db.workItemExceptions.delete(ex.id);
        droppedUncompletedExceptions++;
      }
    }

    return {
      oldSeries: updatedOld,
      newSeries,
      migratedExceptions,
      migratedExceptionRows,
      droppedUncompletedExceptions,
    };
  });
}

export function buildNotificationDispatchKey(
  workItemId: string,
  occurrenceDate: string,
  alertOffset: AdvanceAlertOffset
): string {
  return `${workItemId}|${occurrenceDate}|${alertOffset}`;
}

export function alertOffsetDays(offset: AdvanceAlertOffset): number {
  switch (offset) {
    case '1d':
      return 1;
    case '2d':
      return 2;
    case '3d':
      return 3;
    case '1w':
      return 7;
  }
}

/**
 * Clears future notification dispatch keys when an item's due date/time is rescheduled
 * so the new schedule fires cleanly while avoiding duplicate alerts.
 */
export async function clearFutureNotificationDispatches(
  db: TideDatabase,
  workItemId: string,
  fromDate: string
): Promise<number> {
  const rows = await db.notificationDispatches
    .where('workItemId')
    .equals(workItemId)
    .and((r) => r.occurrenceDate >= fromDate)
    .toArray();
  await db.notificationDispatches.bulkDelete(rows.map((r) => r.dispatchKey));
  return rows.length;
}

/**
 * Upserts a single-occurrence exception ("Chỉ lần này"), keeping `isSkipped`, `completed`,
 * and `override_*` orthogonal so a user can simultaneously edit AND complete an occurrence.
 */
export async function upsertOccurrenceException(
  db: TideDatabase,
  workItemId: string,
  occurrenceDate: string,
  patch: Partial<
    Pick<
      WorkItemException,
      | 'isSkipped'
      | 'completed'
      | 'completedAt'
      | 'overrideTitle'
      | 'overrideNotes'
      | 'overrideDueDate'
      | 'overrideDueTime'
      | 'overrideIsImportant'
    >
  >
): Promise<WorkItemException> {
  const now = new Date().toISOString();
  return db.transaction('rw', db.workItemExceptions, async () => {
    const existing = await db.workItemExceptions
      .where('[workItemId+occurrenceDate]')
      .equals([workItemId, occurrenceDate])
      .first();

    const nextIsSkipped = patch.isSkipped ?? existing?.isSkipped ?? false;
    const nextCompleted = nextIsSkipped ? false : (patch.completed ?? existing?.completed ?? false);
    const nextCompletedAt = nextCompleted
      ? (patch.completedAt ?? existing?.completedAt ?? now)
      : null;

    const record: WorkItemException = {
      id: existing?.id ?? createUuid(),
      workItemId,
      occurrenceDate,
      isSkipped: nextIsSkipped,
      completed: nextCompleted,
      completedAt: nextCompletedAt,
      overrideTitle:
        patch.overrideTitle !== undefined ? patch.overrideTitle : (existing?.overrideTitle ?? null),
      overrideNotes:
        patch.overrideNotes !== undefined ? patch.overrideNotes : (existing?.overrideNotes ?? null),
      overrideDueDate:
        patch.overrideDueDate !== undefined
          ? patch.overrideDueDate
          : (existing?.overrideDueDate ?? null),
      overrideDueTime:
        patch.overrideDueTime !== undefined
          ? patch.overrideDueTime
          : (existing?.overrideDueTime ?? null),
      overrideIsImportant:
        patch.overrideIsImportant !== undefined
          ? patch.overrideIsImportant
          : (existing?.overrideIsImportant ?? null),
      serverVersion: existing?.serverVersion ?? 0,
      commitSeq: existing?.commitSeq ?? 0,
      localRev: (existing?.localRev ?? 0) + 1,
      lastOpId: null,
      updatedAt: now,
    };

    await db.workItemExceptions.put(record);
    return record;
  });
}

/**
 * Deletes "Lần này và các lần sau" for a recurring series:
 * - Closes the series at `fromDate - 1 day` (keeping all prior completed occurrences intact).
 * - Drops future non-completed exceptions >= `fromDate`.
 */
export async function endRecurringSeriesFromDate(
  db: TideDatabase,
  workItemId: string,
  fromDate: string
): Promise<WorkItem> {
  const now = new Date().toISOString();
  return db.transaction('rw', [db.workItems, db.workItemExceptions], async () => {
    const item = await db.workItems.get(workItemId);
    if (!item || item.deletedAt !== null) {
      throw new Error('Không tìm thấy chuỗi công việc.');
    }

    const updated: WorkItem = {
      ...item,
      seriesEndDate: addDaysLocal(fromDate, -1),
      localRev: item.localRev + 1,
      updatedAt: now,
    };
    await db.workItems.put(updated);

    const futureEx = await db.workItemExceptions
      .where('workItemId')
      .equals(workItemId)
      .and((ex) => ex.occurrenceDate >= fromDate && !ex.completed)
      .toArray();
    await db.workItemExceptions.bulkDelete(futureEx.map((e) => e.id));

    return updated;
  });
}
