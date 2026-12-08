import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useLiveQuery } from 'dexie-react-hooks';
import { X } from 'lucide-react';
import { ensureWorkspaceDefaults, getActiveDb } from './db/dexie';
import { TideOpeningScreen } from './components/ui/KineticTextLoader';
import { getSupabaseClient } from './lib/supabase';
import { SupabaseSyncTransport } from './lib/syncTransport';
import { runPlannerSyncCycle } from './lib/syncEngine';
import { inspectGuestPlannerData, type GuestPlannerSummary } from './lib/guestImport';
import { consumeReturnToRelaxSpotifyFlag } from './lib/spotifyAuth';
import {
  isValidTideFont,
  isValidTidePalette,
  readStoredFont,
  readStoredPalette,
  readStoredTheme,
} from './lib/theme';
import { useUiStore } from './store/uiStore';
import { useI18n } from './lib/i18n';
import { useAnimatedPresence } from './lib/useAnimatedPresence';
import {
  DEFAULT_ACCOUNT_PREFERENCES,
  DEFAULT_DEVICE_SETTINGS,
} from './types/models';
import { AppShell } from './components/layout/AppShell';
import { TopLayerToast } from './components/ui/TopLayerToast';
import { UndoToast } from './components/ui/UndoToast';
import { CommandPalette } from './components/command/CommandPalette';
import { SyncStatusModal } from './components/sync/SyncStatusModal';
import { GuestImportModal } from './components/sync/GuestImportModal';
import { PlannerPage } from './features/planner/PlannerPage';
import { QuickNotesPage } from './features/notes/QuickNotesPage';
import { ProjectsPage } from './features/projects/ProjectsPage';
import { FinancePage } from './features/finance/FinancePage';
import { RelaxPage } from './features/relax/RelaxPage';
import { TrashPage } from './features/trash/TrashPage';
import { FeedbackPage } from './features/feedback/FeedbackPage';
import { SettingsModal } from './features/settings/SettingsModal';

const MemoPlannerPage = memo(PlannerPage);
const MemoQuickNotesPage = memo(QuickNotesPage);
const MemoProjectsPage = memo(ProjectsPage);
const MemoFinancePage = memo(FinancePage);
const MemoTrashPage = memo(TrashPage);
const MemoFeedbackPage = memo(FeedbackPage);

const EMPTY_LIST: never[] = [];
const FOCUS_SYNC_COOLDOWN_MS = 15_000;

export interface AppProps {
  session?: Session | null;
  retryNonce?: number;
  onOpenWelcome?: () => void;
  onWorkspaceReady?: () => void;
  onWorkspaceInitError?: (message: string) => void;
  splashManaged?: boolean;
}

function extractUserAvatarUrl(user: { user_metadata?: Record<string, unknown> } | null | undefined): string | null {
  const meta = user?.user_metadata;
  const raw = meta?.avatar_url ?? meta?.picture;
  return typeof raw === 'string' && raw.startsWith('http') ? raw : null;
}

export function App({
  session: initialSession = null,
  retryNonce = 0,
  onOpenWelcome,
  onWorkspaceReady,
  onWorkspaceInitError,
  splashManaged = false,
}: AppProps = {}) {
  const [userId, setUserId] = useState<string | null>(() => initialSession?.user?.id ?? null);
  const [userEmail, setUserEmail] = useState<string | null>(() => initialSession?.user?.email ?? null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(() =>
    extractUserAvatarUrl(initialSession?.user)
  );
  const [authChecked, setAuthChecked] = useState<boolean>(
    () => Boolean(initialSession) || !getSupabaseClient()
  );
  const [authExpired, setAuthExpired] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [guestPromptSummary, setGuestPromptSummary] = useState<GuestPlannerSummary | null>(null);
  const [displayGuestSummary, setDisplayGuestSummary] = useState<GuestPlannerSummary | null>(null);

  useEffect(() => {
    if (guestPromptSummary) {
      setDisplayGuestSummary(guestPromptSummary);
    }
  }, [guestPromptSummary]);

  // Keep local auth identity synchronized with root-owned Supabase session
  useEffect(() => {
    if (!initialSession) return;
    setUserId(initialSession.user.id);
    setUserEmail(initialSession.user.email ?? null);
    setUserAvatarUrl(extractUserAvatarUrl(initialSession.user));
    setAuthChecked(true);
    setAuthExpired(false);
  }, [initialSession]);

  // Strict multi-account IndexedDB isolation: tide_db_guest vs tide_db_user_<uid>
  const db = useMemo(() => getActiveDb(userId ?? 'guest'), [userId]);
  const [ready, setReady] = useState(false);
  const readyNotifiedRef = useRef(false);
  const {
    activeSection,
    setActiveSection,
    syncSectionFromLocation,
    notice,
    clearNotice,
    showNotice,
    toggleCommand,
    theme: uiTheme,
    colorPalette: uiPalette,
    fontFamily: uiFont,
  } = useUiStore();
  const { lang, pick } = useI18n();
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const [relaxMounted, setRelaxMounted] = useState(activeSection === 'relax');
  const [relaxLeaving, setRelaxLeaving] = useState(false);
  const [initialOpenSpotifyNowPlaying, setInitialOpenSpotifyNowPlaying] = useState(false);
  const [displayNotice, setDisplayNotice] = useState(notice);
  const noticePresence = useAnimatedPresence(Boolean(notice), 160);

  useEffect(() => {
    if (notice) setDisplayNotice(notice);
  }, [notice]);

  // Sync active workspace section with browser URL & Back/Forward history
  useEffect(() => {
    syncSectionFromLocation();
    const onPopState = () => {
      syncSectionFromLocation();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [syncSectionFromLocation]);

  // Return cleanly to Relax + Spotify Now Playing after Spotify PKCE OAuth redirect
  useEffect(() => {
    if (consumeReturnToRelaxSpotifyFlag()) {
      setInitialOpenSpotifyNowPlaying(true);
      setActiveSection('relax');
    }
  }, [setActiveSection]);

  // Global Ctrl/Cmd + K shortcut to open Tide Command Palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleCommand();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleCommand]);

  // Keep RelaxPage mounted briefly during exit so Sidebar glides back in & HUD fades smoothly
  useEffect(() => {
    if (activeSection === 'relax') {
      setRelaxMounted(true);
      setRelaxLeaving(false);
      return;
    }
    if (relaxMounted) {
      setRelaxLeaving(true);
      setInitialOpenSpotifyNowPlaying(false);
      const t = window.setTimeout(() => {
        setRelaxMounted(false);
        setRelaxLeaving(false);
      }, 290);
      return () => window.clearTimeout(t);
    }
  }, [activeSection, relaxMounted]);

  // Keep html lang & descriptive browser tab title synchronized (10-70 chars)
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? 'Personal Planner, Notes & Finance Workspace | Tide'
        : 'Lập kế hoạch, ghi chú và tài chính cá nhân | Tide';
  }, [lang]);

  // Listen to Supabase Auth session when configured (fallback if App mounts without root session)
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;

    if (!initialSession) {
      void sb.auth
        .getSession()
        .then(({ data }) => {
          const user = data.session?.user ?? null;
          setUserId(user?.id ?? null);
          setUserEmail(user?.email ?? null);
          setUserAvatarUrl(extractUserAvatarUrl(user));
        })
        .finally(() => {
          setAuthChecked(true);
        });
    }

    const { data: sub } = sb.auth.onAuthStateChange((_event, nextSession) => {
      const user = nextSession?.user ?? null;
      setUserId(user?.id ?? null);
      setUserEmail(user?.email ?? null);
      setUserAvatarUrl(extractUserAvatarUrl(user));
      if (user) setAuthExpired(false);
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [initialSession]);

  // Initialize active DB defaults only after auth session check completes (prevents guest -> user double-flash)
  useEffect(() => {
    if (!authChecked) return;
    let active = true;
    readyNotifiedRef.current = false;
    setReady(false);

    const runInit = async () => {
      if (
        import.meta.env.DEV &&
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('simInitError') === '1' &&
        retryNonce === 0
      ) {
        throw new Error('Mô phỏng lỗi khởi tạo kho dữ liệu cục bộ.');
      }
      await ensureWorkspaceDefaults(db);
      // Reconcile active device theme, palette & font with Dexie BEFORE first workspace paint so Welcome -> Loading -> Workspace -> Welcome NEVER flips unexpectedly!
      const storedTheme = readStoredTheme();
      const storedPalette = readStoredPalette();
      const storedFont = readStoredFont();
      const activeTheme = storedTheme ?? useUiStore.getState().theme;
      const meta = await db.accountMeta.get('account');
      if (meta) {
        const expectedNight = activeTheme === 'night';
        let nextPalette = storedPalette;
        if (!nextPalette && isValidTidePalette(meta.preferences.colorPalette)) {
          useUiStore.getState().setColorPalette(meta.preferences.colorPalette, { persist: false });
          nextPalette = meta.preferences.colorPalette;
        }
        const resolvedPalette = nextPalette ?? useUiStore.getState().colorPalette;

        let nextFont = storedFont;
        if (!nextFont && isValidTideFont(meta.preferences.fontFamily)) {
          useUiStore.getState().setFontFamily(meta.preferences.fontFamily, { persist: false });
          nextFont = meta.preferences.fontFamily;
        }
        const resolvedFont = nextFont ?? useUiStore.getState().fontFamily;

        // Keep boot/loading background cache synchronized with active workspace background
        useUiStore
          .getState()
          .setBgPreference(meta.preferences.bgMode, meta.preferences.gradientId);

        if (
          meta.preferences.oceanNight !== expectedNight ||
          meta.preferences.colorPalette !== resolvedPalette ||
          meta.preferences.fontFamily !== resolvedFont
        ) {
          await db.accountMeta.put({
            ...meta,
            preferences: {
              ...meta.preferences,
              oceanNight: expectedNight,
              colorPalette: resolvedPalette,
              fontFamily: resolvedFont,
            },
            updatedAt: new Date().toISOString(),
          });
        }
      }
    };

    void runInit()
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
        if (!active) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : pickRef.current(
                'Không thể mở cơ sở dữ liệu trình duyệt. Vui lòng thử lại.',
                'Could not open local browser database. Please try again.'
              );
        if (onWorkspaceInitError) {
          onWorkspaceInitError(msg);
        } else {
          setReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [db, userId, authChecked, retryNonce, onWorkspaceInitError]);

  const syncInFlightRef = useRef(false);
  const lastSyncCompletedAtRef = useRef(0);

  const handleOpenSyncModal = useCallback(() => {
    setSyncModalOpen(true);
  }, []);

  // Trigger Cloud Sync cycle (only when authenticated & Supabase configured)
  const triggerSync = useCallback(
    async (opts?: { manual?: boolean; fromFocus?: boolean }) => {
      const sb = getSupabaseClient();
      if (!sb || !userId) return;
      if (syncInFlightRef.current) return;
      if (opts?.fromFocus && Date.now() - lastSyncCompletedAtRef.current < FOCUS_SYNC_COOLDOWN_MS) {
        return;
      }
      syncInFlightRef.current = true;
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
            if (opts?.manual) showNotice('error', pickRef.current(`Lỗi đồng bộ: ${res.networkError}`, `Sync error: ${res.networkError}`));
          } else if (res.epochResetCount > 0) {
            showNotice(
              'info',
              pickRef.current(
                'Workspace đã được cập nhật từ epoch mới. Thay đổi chưa gửi (nếu có) được lưu tại Vùng phục hồi.',
                'Workspace updated from a newer epoch. Any unsent local edits were saved in the Recovery Stash.'
              )
            );
          } else if (res.conflictsCreated > 0) {
            showNotice(
              'info',
              pickRef.current(
                `Phát hiện ${res.conflictsCreated} xung đột cần đối chiếu (các dữ liệu khác vẫn đồng bộ bình thường).`,
                `Detected ${res.conflictsCreated} conflict(s) to review (other items synced normally).`
              )
            );
          } else if (opts?.manual && (res.pushedCount > 0 || res.pulledCommitCount > 0)) {
            showNotice(
              'success',
              pickRef.current(
                `Đồng bộ thành công (đẩy ${res.pushedCount}, nhận ${res.pulledCommitCount}).`,
                `Synced successfully (pushed ${res.pushedCount}, pulled ${res.pulledCommitCount}).`
              )
            );
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : pickRef.current('Lỗi không xác định khi đồng bộ', 'Unknown sync error');
        setLastSyncError(msg);
        if (opts?.manual) showNotice('error', pickRef.current(`Lỗi đồng bộ: ${msg}`, `Sync error: ${msg}`));
      } finally {
        syncInFlightRef.current = false;
        lastSyncCompletedAtRef.current = Date.now();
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
    const onFocus = () => void triggerSync({ fromFocus: true });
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

  const accountMetaQuery = useLiveQuery(() => db.accountMeta.get('account'), [db], 'loading' as const);
  const deviceSettingsQuery = useLiveQuery(() => db.deviceSettings.get('device'), [db], 'loading' as const);
  const metaLoaded = accountMetaQuery !== 'loading' && deviceSettingsQuery !== 'loading';
  const accountMeta = accountMetaQuery === 'loading' ? undefined : accountMetaQuery;
  const deviceSettings = deviceSettingsQuery === 'loading' ? undefined : deviceSettingsQuery;
  const taskGroups = useLiveQuery(() => db.taskGroups.toArray(), [db]) ?? EMPTY_LIST;
  const workItems = useLiveQuery(() => db.workItems.toArray(), [db]) ?? EMPTY_LIST;
  const workItemExceptions = useLiveQuery(() => db.workItemExceptions.toArray(), [db]) ?? EMPTY_LIST;
  const noteGroups = useLiveQuery(() => db.noteGroups.toArray(), [db]) ?? EMPTY_LIST;
  const quickNotes = useLiveQuery(() => db.quickNotes.toArray(), [db]) ?? EMPTY_LIST;
  const projects = useLiveQuery(() => db.projects.toArray(), [db]) ?? EMPTY_LIST;
  const projectNodes = useLiveQuery(() => db.projectNodes.toArray(), [db]) ?? EMPTY_LIST;
  const financeFunds = useLiveQuery(() => db.financeFunds.toArray(), [db]) ?? EMPTY_LIST;
  const financeTransactions = useLiveQuery(() => db.financeTransactions.toArray(), [db]) ?? EMPTY_LIST;
  const financeMonthlyBudgets = useLiveQuery(() => db.financeMonthlyBudgets.toArray(), [db]) ?? EMPTY_LIST;
  const syncCursorMeta = useLiveQuery(() => db.syncCursorMeta.get('meta'), [db]);
  const syncOutbox = useLiveQuery(() => db.syncOutbox.toArray(), [db]) ?? EMPTY_LIST;
  const syncConflicts = useLiveQuery(() => db.syncConflicts.toArray(), [db]) ?? EMPTY_LIST;
  const epochStash = useLiveQuery(() => db.epochRecoveryStash.toArray(), [db]) ?? EMPTY_LIST;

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

  const rawPreferences = accountMeta?.preferences ?? DEFAULT_ACCOUNT_PREFERENCES;
  const preferences = useMemo(
    () => ({
      ...rawPreferences,
      oceanNight: uiTheme === 'night',
      colorPalette: uiPalette,
      fontFamily: uiFont,
    }),
    [rawPreferences, uiTheme, uiPalette, uiFont]
  );

  // Sync bgMode & gradientId changes (from Settings, Cloud Sync, or Backup Restore) to boot cache
  useEffect(() => {
    if (!metaLoaded || !accountMeta) return;
    useUiStore
      .getState()
      .setBgPreference(accountMeta.preferences.bgMode, accountMeta.preferences.gradientId);
  }, [metaLoaded, accountMeta?.preferences.bgMode, accountMeta?.preferences.gradientId]);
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

  const workspaceDataReady = ready && authChecked && metaLoaded;

  // Synchronously resync WebGL Liquid Glass quads BEFORE browser paint on section switch (zero ghost cards)
  useLayoutEffect(() => {
    window.dispatchEvent(new Event('tide:panel-layout-changed'));
  }, [activeSection]);

  // Signal RootApp strictly after the workspace has mounted and committed its first paint frame
  useEffect(() => {
    if (!workspaceDataReady || readyNotifiedRef.current) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        readyNotifiedRef.current = true;
        onWorkspaceReady?.();
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [workspaceDataReady, onWorkspaceReady]);

  if (!workspaceDataReady) {
    return splashManaged ? null : <TideOpeningScreen appReady={false} overlay={false} />;
  }

  return (
    <AppShell
      db={db}
      preferences={preferences}
      deviceSettings={device}
      trashCount={trashCount}
      userEmail={userEmail}
      userAvatarUrl={userAvatarUrl}
      pendingOutboxCount={syncOutbox.length}
      openConflictCount={openConflictCount}
      epochStashCount={epochStash.length}
      lastSyncedAt={syncCursorMeta?.lastSyncedAt ?? null}
      syncing={syncing}
      onOpenSyncModal={handleOpenSyncModal}
      onOpenWelcome={onOpenWelcome}
    >
      {/* Floating Notice Toast — Top Layer popover so it always renders above Sidebar & open <dialog> modals */}
      {displayNotice && (
        <TopLayerToast
          mounted={noticePresence.mounted}
          closing={noticePresence.closing}
          position="top"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl glass-popover text-[0.9375rem] font-medium shadow-lg max-w-[min(520px,calc(100vw-24px))]"
          style={
            displayNotice.tone === 'error'
              ? { borderColor: 'var(--accent-coral)', color: 'var(--accent-coral)' }
              : undefined
          }
        >
          <span>{displayNotice.message}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label={pick('Đóng thông báo', 'Dismiss notification')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </TopLayerToast>
      )}

      {/* Full-Viewport Relax Sanctuary — smooth enter & exit choreography while Sidebar glides left/right */}
      {relaxMounted && (
        <RelaxPage
          db={db}
          preferences={preferences}
          deviceSettings={device}
          leaving={relaxLeaving}
          initialOpenSpotifyNowPlaying={initialOpenSpotifyNowPlaying}
        />
      )}

      {/* Active View Container — gentle fade without snapping when entering/exiting Relax */}
      {activeSection !== 'relax' && (
        <div key={activeSection} className="tide-view-enter">
          {activeSection === 'planner' && (
            <MemoPlannerPage
              db={db}
              preferences={preferences}
              deviceSettings={device}
              taskGroups={taskGroups}
              workItems={workItems}
              exceptions={workItemExceptions}
            />
          )}

          {activeSection === 'quick-notes' && (
            <MemoQuickNotesPage db={db} noteGroups={noteGroups} quickNotes={quickNotes} />
          )}

          {activeSection === 'projects' && (
            <MemoProjectsPage
              db={db}
              projects={projects}
              projectNodes={projectNodes}
              motionEnabled={device.motionEnabled}
            />
          )}

          {activeSection === 'finance' && (
            <MemoFinancePage
              db={db}
              funds={financeFunds}
              transactions={financeTransactions}
              budgets={financeMonthlyBudgets}
            />
          )}

          {activeSection === 'trash' && (
            <MemoTrashPage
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

          {activeSection === 'feedback' && <MemoFeedbackPage userEmail={userEmail} />}
        </div>
      )}

      <SettingsModal
        db={db}
        preferences={preferences}
        deviceSettings={device}
        userId={userId}
        userEmail={userEmail}
        userAvatarUrl={userAvatarUrl}
        onGuestDataImported={() => triggerSync({ manual: true })}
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

      {userId && displayGuestSummary && (
        <GuestImportModal
          open={Boolean(guestPromptSummary && !splashManaged)}
          onClose={() => setGuestPromptSummary(null)}
          targetDb={db}
          targetUserId={userId}
          summary={displayGuestSummary}
          onImported={() => triggerSync({ manual: true })}
        />
      )}

      <CommandPalette
        db={db}
        preferences={preferences}
        workItems={workItems}
        quickNotes={quickNotes}
        projects={projects}
        financeTransactions={financeTransactions}
      />

      <UndoToast db={db} />
    </AppShell>
  );
}

export default App;
