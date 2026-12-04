import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { TideOpeningScreen } from './components/ui/KineticTextLoader';

// Both routes are code-split so `/welcome` never downloads Workspace/Dexie/Supabase
// and `/` Workspace never downloads `/welcome` or its on-demand 3D demo!
const LazyWorkspaceApp = lazy(() => import('./App'));
const LazyWelcomeLandingPage = lazy(() => import('./features/welcome/WelcomeLandingPage'));

function isWelcomePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/welcome';
}

export function RootApp() {
  const [showWelcome, setShowWelcome] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isWelcomePath(window.location.pathname) : false
  );
  const showWelcomeRef = useRef<boolean>(showWelcome);
  showWelcomeRef.current = showWelcome;

  // Decoupled launch states:
  // 1. `workspaceReady`: true ONLY after LazyWorkspaceApp chunk + auth + Dexie + first paint finish.
  // 2. `splashSession`: stays mounted until TideOpeningScreen fires `onComplete` after finishing
  //    the complete Loading -> Particle Morph -> Real TideLogo -> Smooth Reveal sequence.
  const [splashSession, setSplashSession] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    return isWelcomePath(window.location.pathname) ? null : 1;
  });
  const [workspaceReady, setWorkspaceReady] = useState<boolean>(false);

  const startWorkspaceLaunch = useCallback(() => {
    setWorkspaceReady(false);
    setSplashSession((prev) => (prev ?? 0) + 1);
    setShowWelcome(false);
  }, []);

  const handleWorkspaceReady = useCallback(() => {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const delayMs = Number(new URLSearchParams(window.location.search).get('slowLoad') || '0');
      if (Number.isFinite(delayMs) && delayMs > 0) {
        window.setTimeout(() => setWorkspaceReady(true), Math.min(delayMs, 10_000));
        return;
      }
    }
    setWorkspaceReady(true);
  }, []);

  const handleSplashComplete = useCallback(() => {
    setSplashSession(null);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const nextWelcome = isWelcomePath(window.location.pathname);
      if (nextWelcome) {
        if (!showWelcomeRef.current) {
          setSplashSession(null);
          setWorkspaceReady(false);
          setShowWelcome(true);
        }
      } else if (showWelcomeRef.current) {
        // Only replay launch sequence when entering Workspace from /welcome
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
    startWorkspaceLaunch();
  }, [startWorkspaceLaunch]);

  const handleOpenWelcome = useCallback(() => {
    setSplashSession(null);
    setWorkspaceReady(false);
    if (window.location.pathname !== '/welcome') {
      window.history.pushState({}, '', '/welcome');
    }
    setShowWelcome(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const splashActive = !showWelcome && splashSession !== null;

  return (
    <>
      <Suspense
        fallback={
          showWelcome ? (
            <div
              className="min-h-dvh w-full"
              style={{ background: 'radial-gradient(circle at 50% 42%, #132d47 0%, #0b1929 74%)' }}
            />
          ) : null
        }
      >
        {showWelcome ? (
          <LazyWelcomeLandingPage onOpenApp={handleOpenApp} />
        ) : (
          <LazyWorkspaceApp
            onOpenWelcome={handleOpenWelcome}
            onWorkspaceReady={handleWorkspaceReady}
            splashManaged={splashActive}
          />
        )}
      </Suspense>

      {splashActive && (
        <TideOpeningScreen
          key={splashSession}
          overlay
          appReady={workspaceReady}
          onComplete={handleSplashComplete}
        />
      )}
    </>
  );
}
