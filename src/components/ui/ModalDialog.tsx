import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  wide?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

/**
 * Native <dialog> modal following Modern Web Guidance:
 * - Uses showModal() for built-in top layer, focus containment, Esc, and focus restoration
 * - Keeps content mounted until the exit transition finishes so closing glides out instead of popping empty
 * - Animates entry/exit smoothly via @starting-style, overlay, allow-discrete + data-closing fallback
 * - Supports closedby="any" with pointerdown/pointerup geometry fallback for Safari
 */
export function ModalDialog({ open, onClose, titleId, wide = false, footer, children }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const [rendered, setRendered] = useState(open);
  const shouldRender = open || rendered;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    let cancelled = false;

    const finishUnmount = () => {
      if (!cancelled) {
        setRendered(false);
      }
    };

    const waitForDialogExit = async () => {
      const anims = typeof el.getAnimations === 'function' ? el.getAnimations({ subtree: false }) : [];
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => window.setTimeout(r, 260)),
        ]);
      }
    };

    if (open) {
      if (!rendered) setRendered(true);
      el.removeAttribute('data-closing');
      // Children are already mounted synchronously via `shouldRender`, so showModal() finds focusable controls & animates cleanly
      if (!el.open && el.isConnected) {
        el.showModal();
      }
      return () => {
        cancelled = true;
      };
    }

    if (el.open) {
      if (supportsTopLayerExit()) {
        el.close();
        void waitForDialogExit().then(finishUnmount);
      } else {
        el.setAttribute('data-closing', '');
        void waitForDialogExit().then(() => {
          if (cancelled) return;
          if (el.hasAttribute('data-closing')) {
            el.removeAttribute('data-closing');
            if (el.open) el.close();
          }
          finishUnmount();
        });
      }
    } else if (rendered) {
      void waitForDialogExit().then(finishUnmount);
    }

    return () => {
      cancelled = true;
    };
  }, [open, rendered]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handleCancel = (e: Event) => {
      if (!supportsTopLayerExit()) {
        e.preventDefault();
        onClose();
      }
    };

    const handleClose = () => {
      el.removeAttribute('data-closing');
      el.returnValue = '';
      if (!el.open && openRef.current) {
        onClose();
      }
    };

    el.addEventListener('cancel', handleCancel);
    el.addEventListener('close', handleClose);

    // Fallback for browsers without closedby="any"
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!('closedBy' in HTMLDialogElement.prototype)) {
        pressedOutside = isOutside(e);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutside && isOutside(e)) {
        onClose();
      }
      pressedOutside = false;
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointerup', onPointerUp);

    return () => {
      el.removeEventListener('cancel', handleCancel);
      el.removeEventListener('close', handleClose);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointerup', onPointerUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`tide-dialog ${wide ? 'tide-dialog-wide' : ''}`}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {shouldRender ? (
        <div className="glass-modal rounded-[24px] overflow-hidden max-h-[calc(100dvh-32px)] flex flex-col">
          <div className="overflow-y-auto tide-scroll p-6 sm:p-7 flex-1 min-h-0">
            {children}
          </div>
          {footer && (
            <div
              className="shrink-0 border-t px-6 sm:px-7 py-3.5 glass-modal-footer"
              style={{ borderColor: 'var(--line)' }}
            >
              {footer}
            </div>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
