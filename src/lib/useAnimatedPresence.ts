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

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }

    if (!mounted) return;

    if (prefersReducedMotionNow() || durationMs <= 0) {
      setMounted(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setMounted(false);
    }, durationMs);

    return () => window.clearTimeout(timer);
  }, [open, mounted, durationMs]);

  return {
    mounted: open || mounted,
    closing: !open && mounted,
  };
}
