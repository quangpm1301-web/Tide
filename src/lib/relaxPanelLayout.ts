/**
 * Pure layout, clamping, keyboard-preset, and device-local persistence helpers
 * for draggable floating panels on Tide's Relax screen:
 *   1. `spotify` — Floating Spotify & vinyl player card
 *   2. `dock`    — Ocean rain / wind / waves / audio control dock
 *
 * Positions are stored separately for `desktop` (>= 768px) and `mobile` (< 768px)
 * under `tide_relax_panel_layout_v1` in device-local localStorage.
 */

export type RelaxPanelId = 'spotify' | 'dock';
export type RelaxViewportBucket = 'desktop' | 'mobile';
export type RelaxPanelPreset =
  | 'default'
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface PanelPoint {
  x: number;
  y: number;
}

export interface PanelSize {
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface StoredRelaxLayout {
  desktop: Partial<Record<RelaxPanelId, PanelPoint>>;
  mobile: Partial<Record<RelaxPanelId, PanelPoint>>;
}

export const RELAX_LAYOUT_STORAGE_KEY = 'tide_relax_panel_layout_v1';
export const MOBILE_BREAKPOINT_PX = 768;

export function getViewportBucket(viewportWidth: number): RelaxViewportBucket {
  return viewportWidth < MOBILE_BREAKPOINT_PX ? 'mobile' : 'desktop';
}

/**
 * Computes safe viewport margins so floating panels never overlap the top
 * navigation controls (`Trình đơn`, `Thoát Thư giãn`, clock/control toggles)
 * or clip off-screen edges.
 */
export function getRelaxSafeInsets(
  viewport: ViewportSize,
  topBarBottom?: number
): SafeInsets {
  const isMobile = viewport.width < 640;
  const edge = isMobile ? 12 : 16;
  const minTop = isMobile ? 58 : 62;
  const measuredTop =
    typeof topBarBottom === 'number' && Number.isFinite(topBarBottom) && topBarBottom > 0
      ? Math.ceil(topBarBottom) + 8
      : minTop;
  return {
    top: Math.max(minTop, measuredTop),
    right: edge,
    bottom: isMobile ? 12 : 16,
    left: edge,
  };
}

/**
 * Clamps a panel's top-left `(x, y)` inside the safe usable viewport region.
 * If the panel is taller than the usable height, `y` locks strictly to `insets.top`
 * so the top drag handle always remains reachable while internal content scrolls.
 */
export function clampPanelPosition(
  pos: PanelPoint,
  panelSize: PanelSize,
  viewport: ViewportSize,
  insets: SafeInsets
): PanelPoint {
  const safeW = Math.max(0, panelSize.width);
  const safeH = Math.max(0, panelSize.height);
  const minX = insets.left;
  const maxX = Math.max(minX, viewport.width - safeW - insets.right);
  const minY = insets.top;
  const maxY = Math.max(minY, viewport.height - safeH - insets.bottom);

  const clampedX = Math.min(maxX, Math.max(minX, Number.isFinite(pos.x) ? pos.x : minX));
  const clampedY = Math.min(maxY, Math.max(minY, Number.isFinite(pos.y) ? pos.y : minY));

  return {
    x: Math.round(clampedX),
    y: Math.round(clampedY),
  };
}

/**
 * Default first-visit positions matching the classic Tide Relax composition:
 * - `spotify`: top-right on desktop (>= 640px), full-width below top bar on mobile
 * - `dock`: horizontally centered along the bottom edge
 */
export function getDefaultPanelPosition(
  panelId: RelaxPanelId,
  panelSize: PanelSize,
  viewport: ViewportSize,
  insets: SafeInsets
): PanelPoint {
  if (panelId === 'spotify') {
    const raw: PanelPoint =
      viewport.width < 640
        ? { x: insets.left, y: insets.top }
        : { x: viewport.width - panelSize.width - insets.right, y: insets.top };
    return clampPanelPosition(raw, panelSize, viewport, insets);
  }

  // `dock`: centered at bottom with comfortable 20px breathing room
  const bottomPad = Math.max(insets.bottom, 20);
  const raw: PanelPoint = {
    x: (viewport.width - panelSize.width) / 2,
    y: viewport.height - panelSize.height - bottomPad,
  };
  return clampPanelPosition(raw, panelSize, viewport, insets);
}

/**
 * Computes a named preset position for keyboard and quick-placement users.
 */
export function getPresetPanelPosition(
  panelId: RelaxPanelId,
  preset: RelaxPanelPreset,
  panelSize: PanelSize,
  viewport: ViewportSize,
  insets: SafeInsets
): PanelPoint {
  if (preset === 'default') {
    return getDefaultPanelPosition(panelId, panelSize, viewport, insets);
  }

  const centerX = (viewport.width - panelSize.width) / 2;
  const centerY = insets.top + (viewport.height - insets.top - insets.bottom - panelSize.height) / 2;
  const rightX = viewport.width - panelSize.width - insets.right;
  const bottomY = viewport.height - panelSize.height - Math.max(insets.bottom, 20);

  let raw: PanelPoint;
  switch (preset) {
    case 'top-left':
      raw = { x: insets.left, y: insets.top };
      break;
    case 'top-center':
      raw = { x: centerX, y: insets.top };
      break;
    case 'top-right':
      raw = { x: rightX, y: insets.top };
      break;
    case 'center':
      raw = { x: centerX, y: centerY };
      break;
    case 'bottom-left':
      raw = { x: insets.left, y: bottomY };
      break;
    case 'bottom-center':
      raw = { x: centerX, y: bottomY };
      break;
    case 'bottom-right':
      raw = { x: rightX, y: bottomY };
      break;
  }

  return clampPanelPosition(raw, panelSize, viewport, insets);
}

/**
 * Nudges a panel position by `(dx, dy)` and immediately clamps inside safe bounds.
 */
export function nudgePanelPosition(
  current: PanelPoint,
  dx: number,
  dy: number,
  panelSize: PanelSize,
  viewport: ViewportSize,
  insets: SafeInsets
): PanelPoint {
  return clampPanelPosition(
    { x: current.x + dx, y: current.y + dy },
    panelSize,
    viewport,
    insets
  );
}

/**
 * Maximum outer height a panel may occupy so its drag handle stays reachable
 * below the top bar while allowing internal content scrolling.
 */
export function getMaxUsablePanelHeight(viewport: ViewportSize, insets: SafeInsets): number {
  return Math.max(160, Math.floor(viewport.height - insets.top - insets.bottom));
}

function sanitizePoint(raw: unknown): PanelPoint | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.x !== 'number' || typeof obj.y !== 'number') return undefined;
  if (!Number.isFinite(obj.x) || !Number.isFinite(obj.y)) return undefined;
  return { x: Math.round(obj.x), y: Math.round(obj.y) };
}

function sanitizeBucket(raw: unknown): Partial<Record<RelaxPanelId, PanelPoint>> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<Record<RelaxPanelId, PanelPoint>> = {};
  const spotify = sanitizePoint(obj.spotify);
  const dock = sanitizePoint(obj.dock);
  if (spotify) out.spotify = spotify;
  if (dock) out.dock = dock;
  return out;
}

export function emptyStoredRelaxLayout(): StoredRelaxLayout {
  return { desktop: {}, mobile: {} };
}

export function parseStoredRelaxLayout(raw: string | null): StoredRelaxLayout {
  if (!raw) return emptyStoredRelaxLayout();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return emptyStoredRelaxLayout();
    return {
      desktop: sanitizeBucket(parsed.desktop),
      mobile: sanitizeBucket(parsed.mobile),
    };
  } catch {
    return emptyStoredRelaxLayout();
  }
}

export function loadRelaxPanelLayout(): StoredRelaxLayout {
  if (typeof window === 'undefined') return emptyStoredRelaxLayout();
  try {
    return parseStoredRelaxLayout(window.localStorage.getItem(RELAX_LAYOUT_STORAGE_KEY));
  } catch {
    return emptyStoredRelaxLayout();
  }
}

export function saveRelaxPanelLayout(layout: StoredRelaxLayout): void {
  if (typeof window === 'undefined') return;
  try {
    const hasAny =
      Object.keys(layout.desktop).length > 0 || Object.keys(layout.mobile).length > 0;
    if (!hasAny) {
      window.localStorage.removeItem(RELAX_LAYOUT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(RELAX_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    }
  } catch {
    // ignore storage quota / privacy mode restrictions
  }
}
