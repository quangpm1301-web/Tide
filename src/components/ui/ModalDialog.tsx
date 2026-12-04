import { useEffect, useRef, type ReactNode } from 'react';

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
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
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
 * - Animates entry/exit smoothly via @starting-style, overlay, allow-discrete + data-closing fallback
 * - Supports closedby="any" with pointerdown/pointerup geometry fallback for Safari
 */
export function ModalDialog({ open, onClose, titleId, wide = false, footer, children }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (open) {
      el.removeAttribute('data-closing');
      if (!el.open) {
        el.showModal();
      }
      return;
    }

    if (el.open) {
      if (supportsTopLayerExit()) {
        el.close();
      } else {
        el.setAttribute('data-closing', '');
        const anims = typeof el.getAnimations === 'function' ? el.getAnimations({ subtree: true }) : [];
        if (anims.length === 0) {
          el.removeAttribute('data-closing');
          el.close();
        } else {
          void Promise.race([
            Promise.allSettled(anims.map((a) => a.finished)),
            new Promise((r) => setTimeout(r, 260)),
          ]).then(() => {
            if (el.hasAttribute('data-closing')) {
              el.removeAttribute('data-closing');
              if (el.open) el.close();
            }
          });
        }
      }
    }
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handleClose = () => {
      el.removeAttribute('data-closing');
      el.returnValue = '';
      onClose();
    };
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
        el.close();
      }
      pressedOutside = false;
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointerup', onPointerUp);

    return () => {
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
      {open ? (
        <div className="glass-panel-strong rounded-[24px] overflow-hidden max-h-[calc(100dvh-32px)] flex flex-col">
          <div className="overflow-y-auto tide-scroll p-6 sm:p-7 flex-1 min-h-0">
            {children}
          </div>
          {footer && (
            <div
              className="shrink-0 border-t px-6 sm:px-7 py-3.5"
              style={{ borderColor: 'var(--line)', background: 'var(--glass-surface-strong)' }}
            >
              {footer}
            </div>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
