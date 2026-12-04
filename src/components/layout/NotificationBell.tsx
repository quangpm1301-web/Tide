import { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Check } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { runNotificationTick, type ActiveAdvanceAlert } from '../../domain/notifications';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';

interface NotificationBellProps {
  db: TideDatabase;
}

export function NotificationBell({ db }: NotificationBellProps) {
  const { openWorkItemModal } = useUiStore();
  const { pick } = useI18n();
  const [open, setOpen] = useState(false);
  const popover = useAnimatedPresence(open, 160);
  const [alerts, setAlerts] = useState<ActiveAdvanceAlert[]>([]);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const scan = async () => {
      const newlyTriggered = await runNotificationTick(db);
      if (active && newlyTriggered.length > 0) {
        setAlerts((prev) => {
          const seen = new Set(prev.map((a) => a.dispatchKey));
          const merged = [...prev];
          for (const item of newlyTriggered) {
            if (!seen.has(item.dispatchKey)) merged.unshift(item);
          }
          return merged.slice(0, 20);
        });
      }
    };

    void scan();
    const intervalId = window.setInterval(() => void scan(), 60_000);
    const onFocus = () => void scan();
    window.addEventListener('focus', onFocus);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [db]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const requestBrowserPermission = async () => {
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission();
    setPermission(result);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={pick(`Thông báo sắp đến hạn (${alerts.length})`, `Upcoming alerts (${alerts.length})`)}
        className="relative w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center glass-panel cursor-pointer hover:scale-[1.03] transition-transform"
      >
        {alerts.length > 0 ? <BellRing className="w-4 h-4 text-amber-500" /> : <Bell className="w-4 h-4" />}
        {alerts.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {alerts.length}
          </span>
        )}
      </button>

      {popover.mounted && (
        <div
          data-closing={popover.closing ? 'true' : undefined}
          className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-24px)] rounded-2xl p-3 glass-popover z-50 space-y-2.5 tide-pop-in"
        >
          <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--line)' }}>
            <div className="font-semibold text-[13.5px]">{pick('Báo trước hạn', 'Advance Alerts')}</div>
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={() => setAlerts([])}
                className="text-[11.5px] font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--muted)' }}
              >
                {pick('Đã xem hết', 'Mark all read')}
              </button>
            )}
          </div>

          {alerts.length === 0 ? (
            <div className="py-4 text-center text-[12.5px]" style={{ color: 'var(--muted)' }}>
              {pick('Hiện chưa có lời nhắc sắp đến hạn mới.', 'No upcoming reminders right now.')}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {alerts.map((a) => (
                <button
                  key={a.dispatchKey}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    openWorkItemModal({
                      editingId: a.workItemId,
                      editingOccurrenceDate: a.occurrenceDate,
                    });
                  }}
                  className="w-full text-left p-2.5 rounded-xl border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
                >
                  <div className="text-[13px] font-semibold truncate">{a.title}</div>
                  <div className="text-[11.5px] mt-0.5 tabular-nums" style={{ color: 'var(--muted)' }}>
                    {pick(`Còn ${a.offsetLabel}, hạn ${a.effectiveDueDate}`, `In ${a.offsetLabel}, due ${a.effectiveDueDate}`)}
                    {a.effectiveDueTime ? (pick(` lúc ${a.effectiveDueTime}`, ` at ${a.effectiveDueTime}`)) : ''}
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="pt-2 border-t text-[11.5px] space-y-1.5" style={{ borderColor: 'var(--line)' }}>
            {permission === 'default' && (
              <button
                type="button"
                onClick={() => void requestBrowserPermission()}
                className="w-full py-1.5 px-3 rounded-xl font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                {pick('Bật thông báo trình duyệt', 'Enable browser notifications')}
              </button>
            )}
            {permission === 'granted' && (
              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                <Check className="w-3.5 h-3.5" />
                {pick('Thông báo trình duyệt đang bật', 'Browser notifications enabled')}
              </div>
            )}
            <div style={{ color: 'var(--muted)' }}>
              {pick(
                'Phạm vi: hoạt động khi ứng dụng đang mở (không gửi Push khi đã đóng trình duyệt).',
                'Scope: active while Tide is open (no background Push when closed).'
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
