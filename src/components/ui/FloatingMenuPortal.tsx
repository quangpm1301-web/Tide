import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEventHandler, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface FloatingMenuPortalProps {
  anchorEl: HTMLElement | null;
  mounted: boolean;
  closing?: boolean;
  onClose: () => void;
  align?: 'right' | 'left';
  offsetY?: number;
  role?: 'menu' | 'dialog';
  ariaLabel: string;
  className?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}

/**
 * Viewport-aware fixed portal for dropdown menus & popovers:
 * - Escapes ancestor `overflow-hidden` and `backdrop-filter` stacking contexts cleanly.
 * - Auto-flips upward when near the bottom viewport edge and clamps horizontally inside [12px, vw - 12px].
 * - Closes on outside click (excluding anchor trigger) or Escape, restoring focus to the trigger.
 */
export function FloatingMenuPortal({
  anchorEl,
  mounted,
  closing = false,
  onClose,
  align = 'right',
  offsetY = 6,
  role = 'menu',
  ariaLabel,
  className = '',
  onKeyDown,
  children,
}: FloatingMenuPortalProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!mounted || !anchorEl) return;

    const updatePosition = () => {
      const menu = menuRef.current;
      if (!menu || !anchorEl.isConnected) return;
      const aRect = anchorEl.getBoundingClientRect();
      const mRect = menu.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;

      const rawLeft = align === 'right' ? aRect.right - mRect.width : aRect.left;
      const left = Math.max(margin, Math.min(rawLeft, vw - mRect.width - margin));

      const spaceBelow = vh - aRect.bottom - offsetY - margin;
      const spaceAbove = aRect.top - offsetY - margin;
      let top: number;
      if (mRect.height <= spaceBelow || spaceBelow >= spaceAbove) {
        top = Math.min(aRect.bottom + offsetY, Math.max(margin, vh - mRect.height - margin));
      } else {
        top = Math.max(margin, aRect.top - mRect.height - offsetY);
      }

      setPos({ top: Math.round(top), left: Math.round(left), ready: true });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition, { passive: true });
    window.addEventListener('scroll', updatePosition, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, { capture: true });
    };
  }, [mounted, anchorEl, align, offsetY]);

  useEffect(() => {
    if (!mounted) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        if (anchorEl && anchorEl.isConnected) {
          anchorEl.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [mounted, anchorEl]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role={role}
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      data-closing={closing ? 'true' : undefined}
      className={`fixed z-[80] glass-popover tide-pop-in ${className}`}
      style={{
        top: `${pos.top}px`,
        left: `${pos.left}px`,
        visibility: pos.ready ? 'visible' : 'hidden',
        borderColor: 'var(--line-strong)',
      }}
    >
      {children}
    </div>,
    document.body
  );
}
