import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Waves, X } from 'lucide-react';
import { ensureWorkspaceDefaults, getActiveDb } from './db/dexie';
import { getSupabaseClient } from './lib/supabase';
import { SupabaseSyncTransport } from './lib/syncTransport';
import { runPlannerSyncCycle } from './lib/syncEngine';
import { inspectGuestPlannerData, type GuestPlannerSummary } from './lib/guestImport';
import { useUiStore } from './store/uiStore';
import {
  DEFAULT_ACCOUNT_PREFERENCES,
  DEFAULT_DEVICE_SETTINGS,
} from './types/models';
import { AppShell } from './components/layout/AppShell';
import { UndoToast } from './components/ui/UndoToast';
import { SyncStatusModal } from './components/sync/SyncStatusModal';
import { GuestImportModal } from './components/sync/GuestImportModal';
import { PlannerPage } from './features/planner/PlannerPage';
import { QuickNotesPage } from './features/notes/QuickNotesPage';
import { ProjectsPage } from './features/projects/ProjectsPage';
import { FinancePage } from './features/finance/FinancePage';
import { TrashPage } from './features/trash/TrashPage';
import { SettingsModal } from './features/settings/SettingsModal';

const PHASE_PLACEHOLDERS: Record<string, { title: string; phase: string; desc: string }> = {
  relax: {
    title: 'Relax',
    phase: 'Giai đoạn 6',
    desc: 'Biển động toàn màn hình với 5 mức mưa, gió, âm thanh sóng/mưa Web Audio độc lập với nút dừng chuyển động.',
  },
};

export function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [guestPromptSummary, setGuestPromptSummary] = useState<GuestPlannerSummary | null>(null);

  // Strict multi-account IndexedDB isolation: tide_db_guest vs tide_db_user_<uid>
  const db = useMemo(() => getActiveDb(userId ?? 'guest'), [userId]);
  const [ready, setReady] = useState(false);
  const { activeSection, setActiveSection, notice, clearNotice, showNotice } = useUiStore();

  // Listen to Supabase Auth session when configured
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;

    void sb.auth.getSession().then(({ data }) => {
      const user = data.session?.user ?? null;
      setUserId(user?.id ?? null);
      setUserEmail(user?.email ?? null);
    });

    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      setUserId(user?.id ?? null);
      setUserEmail(user?.email ?? null);
      if (user) setAuthExpired(false);
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  // Initialize active DB defaults & check for Guest data when signing in
  useEffect(() => {
    let active = true;
    setReady(false);
    void ensureWorkspaceDefaults(db)
      .then(async () => {
        if (!active) return;
        setReady(true);

        if (userId) {
          const promptedKey = `tide_guest_prompted_${userId}`;
          if (!sessionStorage.getItem(promptedKey)) {
            const summary = await inspectGuestPlannerData();
            if (active && summary.hasData) {
              sessionStorage.setItem(promptedKey, '1');
              setGuestPromptSummary(summary);
            }
          }
        }
      })
      .catch((err) => {
        console.error('Failed to initialize workspace DB:', err);
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [db, userId]);

  // Trigger Cloud Sync cycle (only when authenticated & Supabase configured)
  const triggerSync = useCallback(
    async (opts?: { manual?: boolean }) => {
      const sb = getSupabaseClient();
      if (!sb || !userId) return;
      setSyncing(true);
      setLastSyncError(null);
      try {
        const transport = new SupabaseSyncTransport(sb);
        const res = await runPlannerSyncCycle(db, transport);
        if (res.authExpired) {
          setAuthExpired(true);
        } else {
          setAuthExpired(false);
          if (res.networkError) {
            setLastSyncError(res.networkError);
            if (opts?.manual) showNotice('error', `Lỗi đồng bộ: ${res.networkError}`);
          } else if (res.epochResetCount > 0) {
            showNotice(
              'info',
              'Workspace đã được cập nhật từ epoch mới. Thay đổi chưa gửi (nếu có) được lưu tại Vùng phục hồi.'
            );
          } else if (res.conflictsCreated > 0) {
            showNotice(
              'info',
              `Phát hiện ${res.conflictsCreated} xung đột cần đối chiếu (các dữ liệu khác vẫn đồng bộ bình thường).`
            );
          } else if (opts?.manual && (res.pushedCount > 0 || res.pulledCommitCount > 0)) {
            showNotice(
              'success',
              `Đồng bộ thành công (đẩy ${res.pushedCount}, nhận ${res.pulledCommitCount}).`
            );
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi không xác định khi đồng bộ';
        setLastSyncError(msg);
        if (opts?.manual) showNotice('error', `Lỗi đồng bộ: ${msg}`);
      } finally {
        setSyncing(false);
      }
    },
    [db, userId, showNotice]
  );

  // Periodic 30s + online/focus sync loop when authenticated
  useEffect(() => {
    if (!userId || !ready) return;
    void triggerSync();
    const timer = window.setInterval(() => void triggerSync(), 30_000);
    const onOnline = () => void triggerSync();
    const onFocus = () => void triggerSync();
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
    };
  }, [userId, ready, triggerSync]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(clearNotice, 4500);
    return () => window.clearTimeout(t);
  }, [notice, clearNotice]);

  const accountMeta = useLiveQuery(() => db.accountMeta.get('account'), [db]);
  const deviceSettings = useLiveQuery(() => db.deviceSettings.get('device'), [db]);
  const taskGroups = useLiveQuery(() => db.taskGroups.toArray(), [db]) ?? [];
  const workItems = useLiveQuery(() => db.workItems.toArray(), [db]) ?? [];
  const workItemExceptions = useLiveQuery(() => db.workItemExceptions.toArray(), [db]) ?? [];
  const noteGroups = useLiveQuery(() => db.noteGroups.toArray(), [db]) ?? [];
  const quickNotes = useLiveQuery(() => db.quickNotes.toArray(), [db]) ?? [];
  const projects = useLiveQuery(() => db.projects.toArray(), [db]) ?? [];
  const projectNodes = useLiveQuery(() => db.projectNodes.toArray(), [db]) ?? [];
  const financeFunds = useLiveQuery(() => db.financeFunds.toArray(), [db]) ?? [];
  const financeTransactions = useLiveQuery(() => db.financeTransactions.toArray(), [db]) ?? [];
  const financeMonthlyBudgets = useLiveQuery(() => db.financeMonthlyBudgets.toArray(), [db]) ?? [];
  const syncCursorMeta = useLiveQuery(() => db.syncCursorMeta.get('meta'), [db]);
  const syncOutbox = useLiveQuery(() => db.syncOutbox.toArray(), [db]) ?? [];
  const syncConflicts = useLiveQuery(() => db.syncConflicts.toArray(), [db]) ?? [];
  const epochStash = useLiveQuery(() => db.epochRecoveryStash.toArray(), [db]) ?? [];

  // Debounced 700ms AUTO-PUSH whenever any pending op enters syncOutbox
  const pendingAutoPushSignature = syncOutbox
    .filter((o) => o.status === 'pending')
    .map((o) => `${o.opId}:${JSON.stringify(o.expectedLocalRevs)}`)
    .join('|');

  useEffect(() => {
    if (!userId || !ready || !pendingAutoPushSignature) return;
    const timer = window.setTimeout(() => {
      void triggerSync({ manual: false });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [userId, ready, pendingAutoPushSignature, triggerSync]);

  const preferences = accountMeta?.preferences ?? DEFAULT_ACCOUNT_PREFERENCES;
  const device = deviceSettings ?? DEFAULT_DEVICE_SETTINGS;

  const trashCount =
    workItems.filter((w) => w.deletedAt !== null).length +
    taskGroups.filter((g) => g.deletedAt !== null).length +
    noteGroups.filter((g) => g.deletedAt !== null).length +
    quickNotes.filter((n) => n.deletedAt !== null).length +
    projects.filter((p) => p.deletedAt !== null).length +
    projectNodes.filter((n) => n.deletedAt !== null).length +
    financeTransactions.filter((t) => t.deletedAt !== null).length;
  const openConflictCount = syncConflicts.filter((c) => c.status === 'open').length;

  if (!ready) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#d8ebf0] text-[#0f1d24]">
        <div className="text-center space-y-2">
          <Waves className="w-8 h-8 mx-auto animate-pulse" />
          <div className="font-title font-bold text-lg">Đang mở Tide...</div>
        </div>
      </div>
    );
  }

  const placeholder = PHASE_PLACEHOLDERS[activeSection];

  return (
    <AppShell
      db={db}
      preferences={preferences}
      deviceSettings={device}
      trashCount={trashCount}
      userEmail={userEmail}
      pendingOutboxCount={syncOutbox.length}
      openConflictCount={openConflictCount}
      epochStashCount={epochStash.length}
      syncing={syncing}
      onOpenSyncModal={() => setSyncModalOpen(true)}
    >
      {notice && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl glass-panel-strong text-[13px] font-medium"
          style={
            notice.tone === 'error'
              ? { borderColor: 'var(--accent-coral)', color: 'var(--accent-coral)' }
              : undefined
          }
        >
          <span>{notice.message}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Đóng thông báo"
            className="p-1 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeSection === 'planner' && (
        <PlannerPage
          db={db}
          preferences={preferences}
          deviceSettings={device}
          taskGroups={taskGroups}
          workItems={workItems}
          exceptions={workItemExceptions}
        />
      )}

      {activeSection === 'quick-notes' && (
        <QuickNotesPage db={db} noteGroups={noteGroups} quickNotes={quickNotes} />
      )}

      {activeSection === 'projects' && (
        <ProjectsPage db={db} projects={projects} projectNodes={projectNodes} />
      )}

      {activeSection === 'finance' && (
        <FinancePage
          db={db}
          funds={financeFunds}
          transactions={financeTransactions}
          budgets={financeMonthlyBudgets}
        />
      )}

      {activeSection === 'trash' && (
        <TrashPage
          db={db}
          taskGroups={taskGroups}
          workItems={workItems}
          noteGroups={noteGroups}
          quickNotes={quickNotes}
          projects={projects}
          projectNodes={projectNodes}
          financeTransactions={financeTransactions}
        />
      )}

      {placeholder && (
        <div className="max-w-xl mx-auto mt-12 p-8 rounded-3xl glass-panel-strong text-center space-y-3">
          <span className="inline-block text-[11px] font-semibold uppercase tracking-[0.12em] px-3 py-1 rounded-full border border-current/20">
            {placeholder.phase}
          </span>
          <h1 className="font-title font-extrabold text-[28px] tracking-[-0.04em]">
            {placeholder.title}
          </h1>
          <p className="text-[14px] leading-relaxed" style={{ color: 'var(--muted)' }}>
            {placeholder.desc}
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setActiveSection('planner')}
              className="px-5 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
              style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
            >
              Quay lại Kế hoạch
            </button>
          </div>
        </div>
      )}

      <SettingsModal
        db={db}
        preferences={preferences}
        deviceSettings={device}
        taskGroups={taskGroups}
        workItems={workItems}
        noteGroups={noteGroups}
        quickNotes={quickNotes}
        projects={projects}
        projectNodes={projectNodes}
        financeFunds={financeFunds}
        financeTransactions={financeTransactions}
      />

      <SyncStatusModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        db={db}
        userEmail={userEmail}
        authExpired={authExpired}
        lastSyncError={lastSyncError}
        syncing={syncing}
        onTriggerSync={() => triggerSync({ manual: true })}
        cursorMeta={syncCursorMeta}
        outbox={syncOutbox}
        conflicts={syncConflicts}
        epochStash={epochStash}
      />

      {userId && guestPromptSummary && (
        <GuestImportModal
          open={true}
          onClose={() => setGuestPromptSummary(null)}
          targetDb={db}
          targetUserId={userId}
          summary={guestPromptSummary}
          onImported={() => triggerSync({ manual: true })}
        />
      )}

      <UndoToast db={db} />
    </AppShell>
  );
}

export default App;
