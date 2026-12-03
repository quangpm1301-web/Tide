import { useEffect, useRef, type ReactNode } from 'react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  wide?: boolean;
  children: ReactNode;
}

/**
 * Native <dialog> modal following Modern Web Guidance:
 * - Uses showModal() for built-in top layer, focus containment, Esc, and focus restoration
 * - Supports closedby="any" with pointerdown/pointerup geometry fallback for Safari
 */
export function ModalDialog({ open, onClose, titleId, wide = false, children }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handleClose = () => {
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
        <div className="glass-panel-strong rounded-[24px] p-6 max-h-[calc(100dvh-32px)] overflow-y-auto">
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
