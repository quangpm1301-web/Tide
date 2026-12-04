import { useEffect, useState } from 'react';

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.getAttribute('data-motion') === 'reduced'
  );
}

/**
 * Keeps a conditionally rendered overlay (drawer, popover, toast) mounted briefly
 * while its CSS exit transition runs (`data-closing="true"`), and skips the wait
 * immediately when reduced motion is active.
 */
export function useAnimatedPresence(open: boolean, durationMs = 200): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }

    if (!mounted) return;

    if (prefersReducedMotionNow() || durationMs <= 0) {
      setClosing(false);
      setMounted(false);
      return;
    }

    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, durationMs);

    return () => window.clearTimeout(timer);
  }, [open, mounted, durationMs]);

  return { mounted, closing };
}
