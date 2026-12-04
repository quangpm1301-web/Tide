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

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.getAttribute('data-motion') === 'reduced'
  );
}

export function RootApp() {
  const [showWelcome, setShowWelcome] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isWelcomePath(window.location.pathname) : false
  );
  // Brief kinetic launch splash when opening Tide (skipped automatically under reduced motion)
  const [launchSplash, setLaunchSplash] = useState<'hidden' | 'visible' | 'fading'>(() => {
    if (typeof window === 'undefined') return 'hidden';
    if (isWelcomePath(window.location.pathname)) return 'hidden';
    return prefersReducedMotionNow() ? 'hidden' : 'visible';
  });
  const splashTimersRef = useRef<number[]>([]);

  const clearSplashTimers = useCallback(() => {
    for (const id of splashTimersRef.current) {
      window.clearTimeout(id);
    }
    splashTimersRef.current = [];
  }, []);

  const triggerLaunchSplash = useCallback(
    (holdMs: number) => {
      clearSplashTimers();
      if (prefersReducedMotionNow()) {
        setLaunchSplash('hidden');
        return;
      }
      setLaunchSplash('visible');
      const fadeTimer = window.setTimeout(() => {
        setLaunchSplash('fading');
      }, holdMs);
      const hideTimer = window.setTimeout(() => {
        setLaunchSplash('hidden');
      }, holdMs + 300);
      splashTimersRef.current = [fadeTimer, hideTimer];
    },
    [clearSplashTimers]
  );

  // Auto-clear initial cold-boot splash smoothly after 1.15s
  useEffect(() => {
    if (launchSplash === 'visible' && !showWelcome && splashTimersRef.current.length === 0) {
      triggerLaunchSplash(1150);
    }
    return clearSplashTimers;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onPopState = () => {
      const nextWelcome = isWelcomePath(window.location.pathname);
      setShowWelcome(nextWelcome);
      if (nextWelcome) {
        clearSplashTimers();
        setLaunchSplash('hidden');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [clearSplashTimers]);

  const handleOpenApp = useCallback(() => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setShowWelcome(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
    triggerLaunchSplash(1250);
  }, [triggerLaunchSplash]);

  const handleOpenWelcome = useCallback(() => {
    clearSplashTimers();
    setLaunchSplash('hidden');
    if (window.location.pathname !== '/welcome') {
      window.history.pushState({}, '', '/welcome');
    }
    setShowWelcome(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [clearSplashTimers]);

  return (
    <>
      <Suspense fallback={<TideOpeningScreen />}>
        {showWelcome ? (
          <LazyWelcomeLandingPage onOpenApp={handleOpenApp} />
        ) : (
          <LazyWorkspaceApp onOpenWelcome={handleOpenWelcome} />
        )}
      </Suspense>

      {launchSplash !== 'hidden' && (
        <TideOpeningScreen overlay fadingOut={launchSplash === 'fading'} />
      )}
    </>
  );
}
