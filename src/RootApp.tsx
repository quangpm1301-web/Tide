import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  TideOpeningScreen,
  type OpeningAuthState,
} from './components/ui/KineticTextLoader';
import {
  consumePendingReturnPath,
  extractOAuthCallbackError,
  formatOAuthCallbackError,
  readPendingReturnPath,
  sanitizeInternalReturnPath,
  savePendingReturnPath,
  stripOAuthParamsFromUrl,
  type OAuthCallbackError,
} from './lib/authFlow';
import { useI18n } from './lib/i18n';
import { getSupabaseClient, signOutCloud } from './lib/supabase';
import {
  applyFontToDocument,
  applyPaletteToDocument,
  applyThemeToDocument,
  isValidTideBgMode,
  isValidTideFont,
  isValidTideGradientId,
  isValidTidePalette,
  readStoredTheme,
  resolveLoadingAppearance,
} from './lib/theme';
import { useUiStore } from './store/uiStore';

// Both routes are code-split so `/welcome` stays public & lightweight
// and Workspace only loads once the shared session gate confirms authentication.
const LazyWorkspaceApp = lazy(() => import('./App'));
const LazyWelcomeLandingPage = lazy(() => import('./features/welcome/WelcomeLandingPage'));
const LazyPublicFeedbackPage = lazy(() => import('./features/feedback/PublicFeedbackPage'));

function isWelcomePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/welcome';
}

function isFeedbackPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/feedback';
}

function captureInitialReturnPath(): string {
  if (typeof window === 'undefined') return '/';
  const current = sanitizeInternalReturnPath(
    `${window.location.pathname}${window.location.search}${window.location.hash}`
  );
  // If browser returned to '/' from Google OAuth, keep the previously stored deep link (e.g. '/finance')
  const stored = readPendingReturnPath();
  if (current === '/' && stored && stored !== '/') {
    return stored;
  }
  return savePendingReturnPath(current);
}

function isRecoveryUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const search = new URLSearchParams(window.location.search);
    if (search.get('recovery') === '1' || search.get('type') === 'recovery') return true;
    const hash = window.location.hash.toLowerCase();
    return hash.includes('type=recovery');
  } catch {
    return false;
  }
}

export function RootApp() {
  const [showWelcome, setShowWelcome] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isWelcomePath(window.location.pathname) : false
  );
  const [showPublicFeedback, setShowPublicFeedback] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isFeedbackPath(window.location.pathname) : false
  );
  const showWelcomeRef = useRef<boolean>(showWelcome);
  showWelcomeRef.current = showWelcome;
  const showPublicFeedbackRef = useRef<boolean>(showPublicFeedback);
  showPublicFeedbackRef.current = showPublicFeedback;

  // Shared Supabase session state (checked at the root entry point before rendering any workspace)
  const { lang } = useI18n();
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const colorPalette = useUiStore((s) => s.colorPalette);
  const setColorPalette = useUiStore((s) => s.setColorPalette);
  const fontFamily = useUiStore((s) => s.fontFamily);
  const setFontFamily = useUiStore((s) => s.setFontFamily);
  const setBgPreference = useUiStore((s) => s.setBgPreference);

  // Keep DOM <html data-theme data-palette data-font> + <meta name="color-scheme"> + document title & lang synced across Welcome, Loading, and Workspace
  useEffect(() => {
    applyThemeToDocument(theme, colorPalette);
  }, [theme, colorPalette]);

  useEffect(() => {
    applyPaletteToDocument(colorPalette, theme);
  }, [colorPalette, theme]);

  useEffect(() => {
    applyFontToDocument(fontFamily);
  }, [fontFamily]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? 'Personal Planner, Notes & Finance Workspace | Tide'
        : 'Lập kế hoạch, ghi chú và tài chính cá nhân | Tide';
  }, [lang]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'tide_theme' && (e.newValue === 'light' || e.newValue === 'night')) {
        setTheme(e.newValue, { persist: false });
      } else if (e.key === 'tide_palette' && isValidTidePalette(e.newValue)) {
        setColorPalette(e.newValue, { persist: false });
      } else if (e.key === 'tide_font' && isValidTideFont(e.newValue)) {
        setFontFamily(e.newValue, { persist: false });
      } else if (e.key === 'tide_bg_mode' && isValidTideBgMode(e.newValue)) {
        setBgPreference(e.newValue, useUiStore.getState().gradientId, { persist: false });
      } else if (e.key === 'tide_gradient_id' && isValidTideGradientId(e.newValue)) {
        setBgPreference(useUiStore.getState().bgMode, e.newValue, { persist: false });
      }
    };
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onOsChange = () => {
      // Only follow OS theme changes when the user has NOT explicitly pinned a choice on this device
      if (!readStoredTheme()) {
        setTheme(mq.matches ? 'night' : 'light', { persist: false });
      }
    };
    window.addEventListener('storage', onStorage);
    mq?.addEventListener('change', onOsChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      mq?.removeEventListener('change', onOsChange);
    };
  }, [setTheme, setColorPalette, setFontFamily, setBgPreference]);
  const [authState, setAuthState] = useState<OpeningAuthState>('checking');
  const [session, setSession] = useState<Session | null>(null);
  const [recoveryPending, setRecoveryPending] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    !isWelcomePath(window.location.pathname) &&
    !isFeedbackPath(window.location.pathname)
      ? isRecoveryUrl()
      : false
  );
  const recoveryPendingRef = useRef<boolean>(recoveryPending);
  recoveryPendingRef.current = recoveryPending;
  const [oauthCallbackError, setOauthCallbackError] = useState<OAuthCallbackError | null>(() => {
    if (
      typeof window === 'undefined' ||
      isWelcomePath(window.location.pathname) ||
      isFeedbackPath(window.location.pathname)
    ) {
      return null;
    }
    return extractOAuthCallbackError(window.location.search, window.location.hash);
  });

  // Clean transient OAuth error query/hash from address bar in effect (React StrictMode safe)
  useEffect(() => {
    if (oauthCallbackError) {
      stripOAuthParamsFromUrl();
    }
  }, [oauthCallbackError]);

  const initialAuthError = oauthCallbackError
    ? formatOAuthCallbackError(oauthCallbackError, lang)
    : null;

  // Remember valid internal workspace destination across auth / OAuth redirect
  const [returnPath, setReturnPath] = useState<string>(() => {
    if (
      typeof window === 'undefined' ||
      isWelcomePath(window.location.pathname) ||
      isFeedbackPath(window.location.pathname)
    ) {
      return '/';
    }
    return captureInitialReturnPath();
  });
  const returnPathRef = useRef<string>(returnPath);
  returnPathRef.current = returnPath;

  // Decoupled launch states:
  // 1. `workspaceReady`: true ONLY after LazyWorkspaceApp chunk + Dexie init + first paint complete.
  // 2. `splashSession`: stays mounted until TideOpeningScreen fires `onComplete` after finishing
  //    Auth (if needed) -> Loading promotion -> Particle Morph -> Real TideLogo -> Smooth Reveal.
  const [splashSession, setSplashSession] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    return isWelcomePath(window.location.pathname) || isFeedbackPath(window.location.pathname) ? null : 1;
  });
  const [workspaceReady, setWorkspaceReady] = useState<boolean>(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceRetryNonce, setWorkspaceRetryNonce] = useState<number>(0);

  const authStateRef = useRef<OpeningAuthState>(authState);
  authStateRef.current = authState;

  const restoreDestinationAfterAuth = useCallback(() => {
    if (typeof window === 'undefined' || showWelcomeRef.current || showPublicFeedbackRef.current) return;
    const pending = consumePendingReturnPath();
    const target = pending || sanitizeInternalReturnPath(returnPathRef.current);
    stripOAuthParamsFromUrl();
    const currentFull = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (target && currentFull !== target) {
      window.history.replaceState({}, '', target);
    }
    useUiStore.getState().syncSectionFromLocation();
  }, []);

  // Single root-level session bootstrap & auth state listener
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) {
      setSession(null);
      setAuthState('unauthenticated');
      return;
    }

    let active = true;

    void sb.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setSession(null);
          setAuthState('unauthenticated');
          return;
        }
        const activeSession = data.session ?? null;
        if (activeSession) {
          if (recoveryPendingRef.current) {
            setSession(activeSession);
            setAuthState('recovery');
            setOauthCallbackError(null);
          } else {
            setSession(activeSession);
            setAuthState('authenticated');
            setOauthCallbackError(null);
            restoreDestinationAfterAuth();
          }
        } else {
          setRecoveryPending(false);
          setSession(null);
          setAuthState('unauthenticated');
        }
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setAuthState('unauthenticated');
      });

    const { data: sub } = sb.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryPending(true);
        setSession(nextSession ?? null);
        setAuthState('recovery');
        setOauthCallbackError(null);
        setWorkspaceReady(false);
        setWorkspaceError(null);
        if (!showWelcomeRef.current && !showPublicFeedbackRef.current) {
          setSplashSession((prev) => (prev ?? 0) + 1);
        }
        return;
      }

      if (nextSession) {
        if (recoveryPendingRef.current) {
          setSession(nextSession);
          setAuthState('recovery');
          return;
        }
        const wasSignedOut = authStateRef.current !== 'authenticated';
        setSession(nextSession);
        setAuthState('authenticated');
        setOauthCallbackError(null);
        if (wasSignedOut) {
          setWorkspaceReady(false);
          setWorkspaceError(null);
          restoreDestinationAfterAuth();
        }
      } else if (event === 'SIGNED_OUT') {
        setRecoveryPending(false);
        setSession(null);
        setAuthState('unauthenticated');
        setWorkspaceReady(false);
        setWorkspaceError(null);
        if (!showWelcomeRef.current && !showPublicFeedbackRef.current) {
          const current = sanitizeInternalReturnPath(
            `${window.location.pathname}${window.location.search}${window.location.hash}`
          );
          setReturnPath(savePendingReturnPath(current));
          setSplashSession((prev) => (prev ?? 0) + 1);
        }
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [restoreDestinationAfterAuth]);

  const startWorkspaceLaunch = useCallback((explicitTargetPath?: string) => {
    const target = explicitTargetPath
      ? savePendingReturnPath(explicitTargetPath)
      : captureInitialReturnPath();
    setReturnPath(target);
    setWorkspaceReady(false);
    setWorkspaceError(null);
    setSplashSession((prev) => (prev ?? 0) + 1);
    setShowWelcome(false);
    setShowPublicFeedback(false);
  }, []);

  const handleAuthenticatedFromForm = useCallback(
    (nextSession: Session) => {
      recoveryPendingRef.current = false;
      setRecoveryPending(false);
      setSession(nextSession);
      setAuthState('authenticated');
      setOauthCallbackError(null);
      setWorkspaceReady(false);
      setWorkspaceError(null);
      restoreDestinationAfterAuth();
    },
    [restoreDestinationAfterAuth]
  );

  const handleWorkspaceReady = useCallback(() => {
    setWorkspaceError(null);
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const delayMs = Number(new URLSearchParams(window.location.search).get('slowLoad') || '0');
      if (Number.isFinite(delayMs) && delayMs > 0) {
        window.setTimeout(() => setWorkspaceReady(true), Math.min(delayMs, 10_000));
        return;
      }
    }
    setWorkspaceReady(true);
  }, []);

  const handleWorkspaceInitError = useCallback((message: string) => {
    setWorkspaceReady(false);
    setWorkspaceError(message);
  }, []);

  const handleRetryWorkspace = useCallback(() => {
    setWorkspaceError(null);
    setWorkspaceReady(false);
    setWorkspaceRetryNonce((n) => n + 1);
  }, []);

  const handleSignOutFromSplash = useCallback(() => {
    void signOutCloud().catch(() => {
      setSession(null);
      setAuthState('unauthenticated');
      setWorkspaceError(null);
    });
  }, []);

  const handleSplashComplete = useCallback(() => {
    setSplashSession(null);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const nextWelcome = isWelcomePath(window.location.pathname);
      const nextFeedback = isFeedbackPath(window.location.pathname);
      if (nextWelcome) {
        if (!showWelcomeRef.current || showPublicFeedbackRef.current) {
          setSplashSession(null);
          setWorkspaceReady(false);
          setWorkspaceError(null);
          setShowPublicFeedback(false);
          setShowWelcome(true);
        }
      } else if (nextFeedback && (showWelcomeRef.current || showPublicFeedbackRef.current || authStateRef.current !== 'authenticated')) {
        setSplashSession(null);
        setWorkspaceReady(false);
        setWorkspaceError(null);
        setShowWelcome(false);
        setShowPublicFeedback(true);
      } else if (showWelcomeRef.current || showPublicFeedbackRef.current) {
        startWorkspaceLaunch();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [startWorkspaceLaunch]);

  const handleOpenApp = useCallback(() => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
    startWorkspaceLaunch('/');
  }, [startWorkspaceLaunch]);

  const handleOpenWelcome = useCallback(() => {
    setSplashSession(null);
    setWorkspaceReady(false);
    setWorkspaceError(null);
    setShowPublicFeedback(false);
    if (window.location.pathname !== '/welcome') {
      window.history.pushState({}, '', '/welcome');
    }
    setShowWelcome(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleOpenPublicFeedback = useCallback(() => {
    setSplashSession(null);
    setWorkspaceReady(false);
    setWorkspaceError(null);
    setShowWelcome(false);
    if (window.location.pathname !== '/feedback') {
      window.history.pushState({}, '', '/feedback');
    }
    setShowPublicFeedback(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const isPublicPage = showWelcome || showPublicFeedback;
  const splashActive =
    !isPublicPage && (splashSession !== null || authState !== 'authenticated' || Boolean(workspaceError));
  const canMountWorkspace = !isPublicPage && authState === 'authenticated' && session !== null;

  return (
    <>
      <Suspense
        fallback={
          isPublicPage ? (
            <div
              className="min-h-dvh w-full"
              style={{
                background: resolveLoadingAppearance(theme, colorPalette).welcomeFallback,
              }}
            />
          ) : null
        }
      >
        {showWelcome ? (
          <LazyWelcomeLandingPage onOpenApp={handleOpenApp} onOpenFeedback={handleOpenPublicFeedback} />
        ) : showPublicFeedback ? (
          <LazyPublicFeedbackPage onOpenApp={handleOpenApp} onOpenWelcome={handleOpenWelcome} />
        ) : canMountWorkspace ? (
          <LazyWorkspaceApp
            session={session}
            retryNonce={workspaceRetryNonce}
            onOpenWelcome={handleOpenWelcome}
            onWorkspaceReady={handleWorkspaceReady}
            onWorkspaceInitError={handleWorkspaceInitError}
            splashManaged={splashActive}
          />
        ) : null}
      </Suspense>

      {splashActive && (
        <TideOpeningScreen
          key={splashSession ?? 0}
          overlay
          authState={authState}
          appReady={workspaceReady}
          initialAuthError={initialAuthError}
          returnPath={returnPath}
          workspaceError={workspaceError}
          onAuthenticated={handleAuthenticatedFromForm}
          onOpenWelcome={handleOpenWelcome}
          onOpenFeedback={handleOpenPublicFeedback}
          onRetryWorkspace={handleRetryWorkspace}
          onSignOut={handleSignOutFromSplash}
          onComplete={handleSplashComplete}
        />
      )}
    </>
  );
}
