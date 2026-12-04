import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  clampPanelPosition,
  getDefaultPanelPosition,
  getPresetPanelPosition,
  nudgePanelPosition,
  type PanelPoint,
  type PanelSize,
  type RelaxPanelId,
  type RelaxPanelPreset,
  type SafeInsets,
  type ViewportSize,
} from '../../lib/relaxPanelLayout';

interface UseRelaxDraggablePanelOptions {
  panelId: RelaxPanelId;
  savedPos: PanelPoint | undefined;
  viewport: ViewportSize;
  insets: SafeInsets;
  fallbackSize: PanelSize;
  onCommitPosition: (panelId: RelaxPanelId, pos: PanelPoint) => void;
  onResetPanel: (panelId: RelaxPanelId) => void;
  onBringToFront: (panelId: RelaxPanelId) => void;
  onDraggingChange: (panelId: RelaxPanelId, dragging: boolean) => void;
}

function notifyLiquidGlassLayout() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('tide:panel-layout-changed'));
  }
}

/**
 * Zero-lag, zero-inertia pointer dragging + ResizeObserver auto-clamping + keyboard nudging
 * for Relax floating panels.
 *
 * Performance & Stability:
 * - During `pointermove`, writes `translate3d(x, y, 0)` straight to the outer shell DOM node
 *   without triggering React re-renders of internal players (Spotify iframe stays untouched).
 * - Commits final clamped `(x, y)` to state & localStorage once on `pointerup` / `pointercancel`.
 * - Automatically re-clamps whenever panel dimensions or viewport change (resize, rotate, expand).
 */
export function useRelaxDraggablePanel({
  panelId,
  savedPos,
  viewport,
  insets,
  fallbackSize,
  onCommitPosition,
  onResetPanel,
  onBringToFront,
  onDraggingChange,
}: UseRelaxDraggablePanelOptions) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [measuredSize, setMeasuredSize] = useState<PanelSize>(fallbackSize);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    latestPos: PanelPoint;
    moved: boolean;
  } | null>(null);

  // Measure live panel size synchronously before paint and react to expand/collapse/content changes
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nextW = Math.round(rect.width);
        const nextH = Math.round(rect.height);
        setMeasuredSize((prev) =>
          Math.abs(prev.width - nextW) <= 1 && Math.abs(prev.height - nextH) <= 1
            ? prev
            : { width: nextW, height: nextH }
        );
      }
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute live clamped position from saved position (or default on first visit)
  const effectivePos = useMemo<PanelPoint>(() => {
    const base =
      savedPos ?? getDefaultPanelPosition(panelId, measuredSize, viewport, insets);
    return clampPanelPosition(base, measuredSize, viewport, insets);
  }, [savedPos, panelId, measuredSize, viewport, insets]);

  // Keep DOM transform synchronized whenever effectivePos changes outside active drag
  useLayoutEffect(() => {
    if (dragStateRef.current) return;
    const el = panelRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${effectivePos.x}px, ${effectivePos.y}px, 0)`;
    notifyLiquidGlassLayout();
  }, [effectivePos.x, effectivePos.y]);

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const el = panelRef.current;
      if (!el) return;

      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // synthetic pointer events without active capture id
      }

      const rect = el.getBoundingClientRect();
      const liveW = rect.width > 0 ? rect.width : measuredSize.width;
      const liveH = rect.height > 0 ? rect.height : measuredSize.height;
      const startClamped = clampPanelPosition(effectivePos, { width: liveW, height: liveH }, viewport, insets);

      dragStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startX: startClamped.x,
        startY: startClamped.y,
        width: liveW,
        height: liveH,
        latestPos: startClamped,
        moved: false,
      };

      onBringToFront(panelId);
      setIsDragging(true);
      onDraggingChange(panelId, true);
    },
    [effectivePos, insets, measuredSize.height, measuredSize.width, onBringToFront, onDraggingChange, panelId, viewport]
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const d = dragStateRef.current;
      const el = panelRef.current;
      if (!d || !el || d.pointerId !== e.pointerId) return;

      e.preventDefault();
      const dx = e.clientX - d.startClientX;
      const dy = e.clientY - d.startClientY;
      if (!d.moved && (Math.abs(dx) >= 1 || Math.abs(dy) >= 1)) {
        d.moved = true;
      }

      const next = clampPanelPosition(
        { x: d.startX + dx, y: d.startY + dy },
        { width: d.width, height: d.height },
        viewport,
        insets
      );
      d.latestPos = next;
      el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
      notifyLiquidGlassLayout();
    },
    [insets, viewport]
  );

  const finishDrag = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const d = dragStateRef.current;
      if (!d || d.pointerId !== e.pointerId) return;

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore capture release error
      }

      dragStateRef.current = null;
      setIsDragging(false);
      onDraggingChange(panelId, false);

      if (d.moved) {
        onCommitPosition(panelId, d.latestPos);
      }
      notifyLiquidGlassLayout();
    },
    [onCommitPosition, onDraggingChange, panelId]
  );

  const handleSelectPreset = useCallback(
    (preset: RelaxPanelPreset) => {
      onBringToFront(panelId);
      if (preset === 'default') {
        onResetPanel(panelId);
        return;
      }
      const el = panelRef.current;
      const rect = el?.getBoundingClientRect();
      const size =
        rect && rect.width > 0 && rect.height > 0
          ? { width: rect.width, height: rect.height }
          : measuredSize;
      const target = getPresetPanelPosition(panelId, preset, size, viewport, insets);
      onCommitPosition(panelId, target);
    },
    [insets, measuredSize, onBringToFront, onCommitPosition, onResetPanel, panelId, viewport]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 48 : 16;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else if (e.key === 'Home' || e.key === '0') {
        e.preventDefault();
        onBringToFront(panelId);
        onResetPanel(panelId);
        return;
      } else {
        return;
      }

      e.preventDefault();
      onBringToFront(panelId);
      const el = panelRef.current;
      const rect = el?.getBoundingClientRect();
      const size =
        rect && rect.width > 0 && rect.height > 0
          ? { width: rect.width, height: rect.height }
          : measuredSize;
      const next = nudgePanelPosition(effectivePos, dx, dy, size, viewport, insets);
      onCommitPosition(panelId, next);
    },
    [effectivePos, insets, measuredSize, onBringToFront, onCommitPosition, onResetPanel, panelId, viewport]
  );

  // Anchor menu direction to the TOP HANDLE position (not tall panel midpoint!) so expanded cards never clip upward
  const handleBottomY = effectivePos.y + 40;
  const spaceBelowHandle = viewport.height - handleBottomY;
  const spaceAboveHandle = effectivePos.y;
  const openMenuUpward = spaceBelowHandle < 260 && spaceAboveHandle > spaceBelowHandle;

  return {
    panelRef,
    effectivePos,
    measuredSize,
    isDragging,
    openMenuUpward,
    handleProps: {
      isDragging,
      openMenuUpward,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
      onKeyDown: handleKeyDown,
      onSelectPreset: handleSelectPreset,
    },
  };
}
