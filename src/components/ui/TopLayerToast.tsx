import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface TopLayerToastProps {
  mounted: boolean;
  closing?: boolean;
  position: 'top' | 'bottom';
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

/**
 * Renders global toasts via `popover="manual"` on `document.body` so they promote into the
 * browser Top Layer above both Desktop Sidebar (z-45) and active native `<dialog>.showModal()` modals.
 */
export function TopLayerToast({
  mounted,
  closing = false,
  position,
  className = '',
  style,
  children,
}: TopLayerToastProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!mounted || !el) return;
    if (typeof el.showPopover === 'function') {
      try {
        if (!el.matches(':popover-open')) {
          el.showPopover();
        }
      } catch {
        // Fallback to fixed z-[90] positioning if popover API is unavailable
      }
    }
    return () => {
      if (typeof el.hidePopover === 'function') {
        try {
          if (el.matches(':popover-open')) {
            el.hidePopover();
          }
        } catch {
          // ignore
        }
      }
    };
  }, [mounted]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={ref}
      {...({ popover: 'manual' } as Record<string, string>)}
      role="status"
      aria-live="polite"
      data-closing={closing ? 'true' : undefined}
      className={`tide-top-toast fixed left-1/2 -translate-x-1/2 z-[90] ${
        position === 'top' ? 'top-4' : 'bottom-5 md:bottom-[92px]'
      } tide-toast-enter`}
    >
      <div className={className} style={style}>
        {children}
      </div>
    </div>,
    document.body
  );
}
