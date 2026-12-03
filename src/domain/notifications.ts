import type { TideDatabase } from '../db/dexie';
import type { AdvanceAlertOffset, WorkItem, WorkItemException } from '../types/models';
import {
  addDaysLocal,
  alertOffsetDays,
  buildNotificationDispatchKey,
  expandWorkItemOccurrences,
  parseLocalDate,
  todayLocalDate,
} from './recurrence';

export interface ActiveAdvanceAlert {
  dispatchKey: string;
  workItemId: string;
  title: string;
  occurrenceDate: string;
  effectiveDueDate: string;
  effectiveDueTime: string | null;
  alertOffset: AdvanceAlertOffset;
  offsetLabel: string;
}

const OFFSET_LABELS: Record<AdvanceAlertOffset, string> = {
  '1d': '1 ngày',
  '2d': '2 ngày',
  '3d': '3 ngày',
  '1w': '1 tuần',
};

function makeLocalWallClockDate(dateStr: string, timeStr: string): Date {
  const { year, month, day } = parseLocalDate(dateStr);
  const [hStr, mStr] = timeStr.split(':');
  return new Date(year, month - 1, day, Number(hStr ?? 0), Number(mStr ?? 0), 0, 0);
}

/**
 * Pure evaluator for in-app advance alerts:
 * - Expands upcoming occurrences in [today, today + 8 days].
 * - Fires when `now >= triggerTime && now < dueTime` and not already dispatched.
 * - Never spams notifications for already past-due items (those belong in "Quá hạn").
 */
export function evaluateDueAdvanceAlerts(
  items: WorkItem[],
  exceptions: WorkItemException[],
  dispatchedKeys: Set<string>,
  now: Date = new Date()
): ActiveAdvanceAlert[] {
  const today = todayLocalDate(now);
  const windowEnd = addDaysLocal(today, 8);
  const dueAlerts: ActiveAdvanceAlert[] = [];

  for (const item of items) {
    if (item.deletedAt !== null) continue;
    if (!item.advanceAlerts || item.advanceAlerts.length === 0) continue;

    const occs = expandWorkItemOccurrences(item, exceptions, today, windowEnd);
    for (const occ of occs) {
      if (occ.completed) continue;

      const dueInstant = makeLocalWallClockDate(
        occ.effectiveDueDate,
        occ.effectiveDueTime ?? '23:59'
      );
      // Past-due items stay in "Quá hạn", do not spam late advance alerts
      if (now >= dueInstant) continue;

      for (const offset of item.advanceAlerts) {
        const dispatchKey = buildNotificationDispatchKey(
          occ.workItemId,
          occ.occurrenceDate,
          offset
        );
        if (dispatchedKeys.has(dispatchKey)) continue;

        const triggerDateStr = addDaysLocal(occ.effectiveDueDate, -alertOffsetDays(offset));
        const triggerInstant = makeLocalWallClockDate(
          triggerDateStr,
          occ.effectiveDueTime ?? '08:00'
        );

        if (now >= triggerInstant) {
          dueAlerts.push({
            dispatchKey,
            workItemId: occ.workItemId,
            title: occ.title,
            occurrenceDate: occ.occurrenceDate,
            effectiveDueDate: occ.effectiveDueDate,
            effectiveDueTime: occ.effectiveDueTime,
            alertOffset: offset,
            offsetLabel: OFFSET_LABELS[offset],
          });
        }
      }
    }
  }

  return dueAlerts.sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate));
}

/**
 * Executes 1 notification scan coordinated across tabs via Web Locks (`tide-notify-tick`).
 * Records dispatched keys in Dexie so 60s ticks and multiple open tabs never duplicate alerts.
 */
export async function runNotificationTick(
  db: TideDatabase,
  now: Date = new Date()
): Promise<ActiveAdvanceAlert[]> {
  const work = async (): Promise<ActiveAdvanceAlert[]> => {
    const [items, exceptions, dispatches] = await Promise.all([
      db.workItems.toArray(),
      db.workItemExceptions.toArray(),
      db.notificationDispatches.toArray(),
    ]);
    const dispatchedSet = new Set(dispatches.map((d) => d.dispatchKey));
    const alerts = evaluateDueAdvanceAlerts(items, exceptions, dispatchedSet, now);

    if (alerts.length > 0) {
      const nowMs = now.getTime();
      await db.notificationDispatches.bulkPut(
        alerts.map((a) => ({
          dispatchKey: a.dispatchKey,
          workItemId: a.workItemId,
          occurrenceDate: a.occurrenceDate,
          alertOffset: a.alertOffset,
          dispatchedAt: nowMs,
        }))
      );

      // Fire native browser Notification only while app is open & permission granted
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        if (alerts.length === 1) {
          const first = alerts[0]!;
          new Notification(`Tide — Sắp đến hạn (${first.offsetLabel})`, {
            body: `${first.title} — hạn ${first.effectiveDueDate}${first.effectiveDueTime ? ` lúc ${first.effectiveDueTime}` : ''}`,
          });
        } else {
          new Notification(`Tide — ${alerts.length} mục sắp đến hạn`, {
            body: alerts.slice(0, 3).map((a) => a.title).join(', '),
          });
        }
      }
    }

    return alerts;
  };

  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(
      'tide-notify-tick',
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return [];
        return work();
      }
    );
  }

  return work();
}
