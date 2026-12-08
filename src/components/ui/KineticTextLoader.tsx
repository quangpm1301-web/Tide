import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { AlertCircle, ArrowLeft, CheckCircle2, HardDrive, Loader2, LogOut, Moon, RefreshCw, Sun } from 'lucide-react';
import {
  exportGuestLocalBackupJson,
  inspectGuestPlannerData,
  type GuestPlannerSummary,
} from '../../lib/guestImport';
import { SOCIAL_LINKS, useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import {
  buildMorphParticles,
  canAdvanceFromWait,
  clamp01,
  easeInOutSine,
  easeOutCubic,
  evaluateKineticCycle,
  evaluateParticleFrame,
  KINETIC_CYCLE_MS,
  LOGO_HOLD_MS,
  MORPH_LOCKIN_START_RATIO,
  MORPH_SWEEP_MS,
  REDUCED_HOLD_MS,
  REVEAL_FALLBACK_MS,
  type KineticGeometry,
  type LoadingStage,
  type MorphParticle,
  type SampledPoint,
} from '../../lib/loadingSequence';
import { LoadingAuthCard } from '../auth/LoadingAuthCard';
import { TideLogo } from './TideLogo';

const NIGHT_PRIMARY_INK = '#f2f8fc';
const NIGHT_CAPTION_INK = '#b8d4e6';
const LIGHT_PRIMARY_INK = '#0c1d28';
const LIGHT_CAPTION_INK = '#2f4d60';
const PRIMARY_INK = NIGHT_PRIMARY_INK;
const CAPTION_INK = NIGHT_CAPTION_INK;
const DEFAULT_GEOM: KineticGeometry = {
  xL: 16,
  yL: 10,
  xI: 152,
  yI: 12,
  dotSize: 7.4,
  arcHeight: 34,
};

const AUTH_CARD_EXIT_MS = 240;
const LOADER_PROMOTE_MS = 480;
const LOADER_PROMOTE_REDUCED_MS = 140;

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.getAttribute('data-motion') === 'reduced'
  );
}

function computeCanvasBaseline(
  ctx: CanvasRenderingContext2D,
  font: string,
  sampleChar: string,
  domHeight: number
): number {
  ctx.font = font;
  ctx.textBaseline = 'alphabetic';
  const metrics = ctx.measureText(sampleChar);
  const pxFallback = Number.parseFloat(font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? '48');
  const ascent = metrics.fontBoundingBoxAscent || metrics.actualBoundingBoxAscent || pxFallback * 0.8;
  const descent = metrics.fontBoundingBoxDescent || metrics.actualBoundingBoxDescent || pxFallback * 0.2;
  const halfLeading = (domHeight - (ascent + descent)) / 2;
  return halfLeading + ascent;
}

/**
 * Pixel-scans the real rendered font ('i', 'ı', 'L') on a scratch canvas and combines
 * with scale-normalized live DOM span rectangles so the dot stays locked at 0.0px error
 * across all screen sizes AND during smooth scale transforms.
 */
function measureCalibratedGeometry(
  wordEl: HTMLElement,
  lEl: HTMLElement,
  iEl: HTMLElement
): KineticGeometry | null {
  const wordRect = wordEl.getBoundingClientRect();
  const lRect = lEl.getBoundingClientRect();
  const iRect = iEl.getBoundingClientRect();
  if (wordRect.width <= 0 || lRect.width <= 0 || iRect.width <= 0) return null;

  // Normalize out any active ancestor CSS transform scale so dot coordinates stay invariant
  const scaleX = wordEl.offsetWidth > 0 ? wordRect.width / wordEl.offsetWidth : 1;
  const scaleY = wordEl.offsetHeight > 0 ? wordRect.height / wordEl.offsetHeight : 1;
  if (scaleX <= 0.05 || scaleY <= 0.05) return null;

  const cs = window.getComputedStyle(wordEl);
  const fontSize = Number.parseFloat(cs.fontSize) || 52;
  const font = `${cs.fontWeight || '600'} ${fontSize}px ${cs.fontFamily || "'Plus Jakarta Sans', sans-serif"}`;

  const lLeft = (lRect.left - wordRect.left) / scaleX;
  const lTop = (lRect.top - wordRect.top) / scaleY;
  const lWidth = lRect.width / scaleX;
  const lHeight = lRect.height / scaleY;

  const iLeft = (iRect.left - wordRect.left) / scaleX;
  const iTop = (iRect.top - wordRect.top) / scaleY;
  const iWidth = iRect.width / scaleX;
  const iHeight = iRect.height / scaleY;

  let xL = lLeft + lWidth * 0.24;
  let yL = lTop + lHeight * 0.08;
  let xI = iLeft + iWidth * 0.5;
  let yI = iTop + iHeight * 0.14;
  let dotSize = Math.max(5.5, Math.min(9.5, fontSize * 0.135));

  const scratch = document.createElement('canvas');
  const box = Math.max(96, Math.ceil(fontSize * 2.2));
  scratch.width = box;
  scratch.height = box;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });

  if (ctx) {
    const padX = Math.round(fontSize * 0.45);
    const baseY = Math.round(box * 0.72);
    const lBaseline = computeCanvasBaseline(ctx, font, 'L', lHeight);
    const iBaseline = computeCanvasBaseline(ctx, font, 'i', iHeight);

    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';

    // 1. Scan real 'i' to locate its native tittle (top disconnected ink cluster)
    ctx.clearRect(0, 0, box, box);
    ctx.fillText('i', padX, baseY);
    const iImg = ctx.getImageData(0, 0, box, box).data;

    let bandStart = -1;
    let bandEnd = -1;
    let hasStemBelow = false;

    for (let y = 0; y < box; y++) {
      let rowHasInk = false;
      for (let x = 0; x < box; x++) {
        if (iImg[(y * box + x) * 4 + 3]! >= 48) {
          rowHasInk = true;
          break;
        }
      }
      if (bandStart === -1) {
        if (rowHasInk) bandStart = y;
      } else if (bandEnd === -1) {
        if (!rowHasInk) bandEnd = y;
      } else if (rowHasInk) {
        hasStemBelow = true;
        break;
      }
    }

    let tittleAboveBaseline = fontSize * 0.69;
    if (bandStart !== -1 && bandEnd !== -1 && hasStemBelow) {
      let sumY = 0;
      let sumW = 0;
      let minX = box;
      let maxX = 0;
      for (let y = bandStart; y < bandEnd; y++) {
        for (let x = 0; x < box; x++) {
          const a = iImg[(y * box + x) * 4 + 3]!;
          if (a >= 48) {
            sumY += y * a;
            sumW += a;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      if (sumW > 0) {
        const tittleCenterY = sumY / sumW;
        tittleAboveBaseline = baseY - tittleCenterY;
        const tittleW = maxX - minX + 1;
        const tittleH = bandEnd - bandStart;
        dotSize = Math.max(5.4, Math.min(10, ((tittleW + tittleH) * 0.5) * 0.96));
      }
    }

    // 2. Scan dotless 'ı' to center dead-on its vertical stem
    ctx.clearRect(0, 0, box, box);
    ctx.fillText('ı', padX, baseY);
    const dotlessImg = ctx.getImageData(0, 0, box, box).data;
    let iSumX = 0;
    let iSumW = 0;
    for (let y = 0; y < box; y++) {
      for (let x = 0; x < box; x++) {
        const a = dotlessImg[(y * box + x) * 4 + 3]!;
        if (a >= 48) {
          iSumX += x * a;
          iSumW += a;
        }
      }
    }
    if (iSumW > 0) {
      const stemOffsetX = iSumX / iSumW - padX;
      xI = iLeft + stemOffsetX;
    }
    yI = iTop + iBaseline - tittleAboveBaseline;

    // 3. Scan upper 45% of 'L' to locate its exact vertical stem center & cap top
    ctx.clearRect(0, 0, box, box);
    ctx.fillText('L', padX, baseY);
    const lImg = ctx.getImageData(0, 0, box, box).data;
    let lMinY = box;
    let lMaxY = 0;
    for (let y = 0; y < box; y++) {
      for (let x = 0; x < box; x++) {
        if (lImg[(y * box + x) * 4 + 3]! >= 48) {
          if (y < lMinY) lMinY = y;
          if (y > lMaxY) lMaxY = y;
        }
      }
    }
    if (lMinY < lMaxY) {
      const upperCutoff = lMinY + Math.max(4, Math.floor((lMaxY - lMinY) * 0.45));
      let lSumX = 0;
      let lSumW = 0;
      for (let y = lMinY; y <= upperCutoff; y++) {
        for (let x = 0; x < box; x++) {
          const a = lImg[(y * box + x) * 4 + 3]!;
          if (a >= 48) {
            lSumX += x * a;
            lSumW += a;
          }
        }
      }
      if (lSumW > 0) {
        xL = lLeft + (lSumX / lSumW - padX);
      }
      const lCapAboveBaseline = baseY - lMinY;
      yL = lTop + lBaseline - lCapAboveBaseline - dotSize * 0.56;
    }
  }

  const horizontalSpan = Math.abs(xI - xL);
  const arcHeight = Math.max(24, Math.min(44, horizontalSpan * 0.24));

  return {
    xL: Number(xL.toFixed(2)),
    yL: Number(yL.toFixed(2)),
    xI: Number(xI.toFixed(2)),
    yI: Number(yI.toFixed(2)),
    dotSize: Number(dotSize.toFixed(2)),
    arcHeight: Number(arcHeight.toFixed(2)),
  };
}

function drawRealLogoSvgToCanvas(
  ctx: CanvasRenderingContext2D,
  svgEl: SVGSVGElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  preloadedImg: HTMLImageElement | null,
  fillInk: string = PRIMARY_INK
) {
  if (preloadedImg && preloadedImg.complete && preloadedImg.naturalWidth > 0) {
    ctx.drawImage(preloadedImg, dx, dy, dw, dh);
    return;
  }

  const vb = (svgEl.getAttribute('viewBox') ?? '0 0 26 26').split(/\s+/).map(Number);
  const vbW = vb[2] || 26;
  const vbH = vb[3] || 26;

  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(dw / vbW, dh / vbH);
  ctx.fillStyle = fillInk;

  for (const child of Array.from(svgEl.children)) {
    const tag = child.tagName.toLowerCase();
    const opacity = Number.parseFloat(child.getAttribute('opacity') ?? '1');
    ctx.globalAlpha = Number.isFinite(opacity) ? opacity : 1;

    if (tag === 'rect') {
      const x = Number.parseFloat(child.getAttribute('x') ?? '0');
      const y = Number.parseFloat(child.getAttribute('y') ?? '0');
      const w = Number.parseFloat(child.getAttribute('width') ?? '0');
      const h = Number.parseFloat(child.getAttribute('height') ?? '0');
      const rx = Number.parseFloat(child.getAttribute('rx') ?? '0');
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, rx);
      } else {
        ctx.rect(x, y, w, h);
      }
      ctx.fill();
    } else if (tag === 'circle') {
      const cx = Number.parseFloat(child.getAttribute('cx') ?? '0');
      const cy = Number.parseFloat(child.getAttribute('cy') ?? '0');
      const r = Number.parseFloat(child.getAttribute('r') ?? '0');
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (tag === 'path') {
      const d = child.getAttribute('d');
      if (d && typeof Path2D !== 'undefined') {
        ctx.fill(new Path2D(d));
      }
    }
  }

  ctx.restore();
}

function sampleCanvasPixelsInRegion(
  canvas: HTMLCanvasElement,
  step: number,
  region: { minX: number; minY: number; maxX: number; maxY: number },
  alphaThreshold = 68
): SampledPoint[] {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return [];

  const sx = Math.max(0, Math.floor(region.minX));
  const sy = Math.max(0, Math.floor(region.minY));
  const ex = Math.min(width, Math.ceil(region.maxX));
  const ey = Math.min(height, Math.ceil(region.maxY));
  const rw = ex - sx;
  const rh = ey - sy;
  if (rw <= 0 || rh <= 0) return [];

  const data = ctx.getImageData(sx, sy, rw, rh).data;
  const pts: SampledPoint[] = [];

  for (let y = 0; y < rh; y += step) {
    for (let x = 0; x < rw; x += step) {
      const idx = (y * rw + x) * 4;
      const a = data[idx + 3]!;
      if (a >= alphaThreshold) {
        pts.push({
          x: sx + x,
          y: sy + y,
          r: data[idx]!,
          g: data[idx + 1]!,
          b: data[idx + 2]!,
          a: a / 255,
        });
      }
    }
  }
  return pts;
}

export interface KineticTextLoaderProps extends HTMLAttributes<HTMLDivElement> {
  text?: string;
  caption?: string;
  reducedMotion?: boolean;
}

/**
 * Standalone kinetic loader with calibrated typography and sub-pixel dot arc.
 */
export function KineticTextLoader({
  className = '',
  text = 'Loading',
  caption,
  reducedMotion: reducedProp,
  ...props
}: KineticTextLoaderProps) {
  const letters = text.split('');
  const wordRef = useRef<HTMLParagraphElement>(null);
  const firstLetterRef = useRef<HTMLSpanElement>(null);
  const iLetterRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const geomRef = useRef<KineticGeometry>(DEFAULT_GEOM);
  const [dotSize, setDotSize] = useState(DEFAULT_GEOM.dotSize);

  const reduced = reducedProp ?? prefersReducedMotionNow();

  useLayoutEffect(() => {
    const syncMeasure = () => {
      if (!wordRef.current || !firstLetterRef.current || !iLetterRef.current) return;
      const measured = measureCalibratedGeometry(
        wordRef.current,
        firstLetterRef.current,
        iLetterRef.current
      );
      if (measured) {
        geomRef.current = measured;
        setDotSize(measured.dotSize);
      }
    };

    syncMeasure();
    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) syncMeasure();
      });
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncMeasure) : null;
    if (ro && wordRef.current) ro.observe(wordRef.current);

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [text]);

  useEffect(() => {
    let rafId = 0;
    const start = performance.now();

    const applyPose = (cycleT: number) => {
      const g = geomRef.current;
      const pose = evaluateKineticCycle(cycleT, g);
      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${(pose.dotX - g.dotSize / 2).toFixed(2)}px, ${(
          pose.dotY -
          g.dotSize / 2
        ).toFixed(2)}px, 0) scale(${pose.dotScaleX.toFixed(3)}, ${pose.dotScaleY.toFixed(3)})`;
      }
      if (firstLetterRef.current) {
        firstLetterRef.current.style.transform = `scaleY(${pose.lScaleY.toFixed(3)})`;
      }
      if (iLetterRef.current) {
        iLetterRef.current.style.transform = `scaleY(${pose.iScaleY.toFixed(3)})`;
      }
    };

    if (reduced) {
      applyPose(1);
      return;
    }

    const tick = (now: number) => {
      const elapsed = now - start;
      const cycleT = (elapsed % KINETIC_CYCLE_MS) / KINETIC_CYCLE_MS;
      applyPose(cycleT);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reduced, dotSize]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`relative flex flex-col items-center justify-center select-none ${className}`}
      {...props}
    >
      <progress aria-label={caption ?? text} className="sr-only" />

      <div className="relative inline-flex flex-col items-center">
        <p
          ref={wordRef}
          aria-hidden="true"
          className="relative m-0 inline-flex items-baseline whitespace-nowrap font-title font-semibold text-[clamp(2.55rem,5.4vw,3.625rem)] leading-[1.06] gap-[0.055em]"
          style={{ color: PRIMARY_INK }}
        >
          <span
            ref={dotRef}
            className="pointer-events-none absolute top-0 left-0 z-10 rounded-full will-change-transform"
            style={{
              width: `${dotSize}px`,
              height: `${dotSize}px`,
              backgroundColor: PRIMARY_INK,
              boxShadow: '0 0 8px rgba(125, 211, 252, 0.32)',
              transform: `translate3d(${(geomRef.current.xI - dotSize / 2).toFixed(2)}px, ${(
                geomRef.current.yI -
                dotSize / 2
              ).toFixed(2)}px, 0)`,
            }}
          />

          {letters.map((char, index) => {
            if (index === 0 && char.toUpperCase() === 'L') {
              return (
                <span
                  key={index}
                  ref={firstLetterRef}
                  className="inline-block relative will-change-transform"
                  style={{ transformOrigin: '50% 82%' }}
                >
                  {char}
                </span>
              );
            }
            if (index === 4 && char.toLowerCase() === 'i') {
              return (
                <span
                  key={index}
                  ref={iLetterRef}
                  className="inline-block relative will-change-transform"
                  style={{ transformOrigin: '50% 82%' }}
                >
                  {char === 'i' ? 'ı' : char}
                </span>
              );
            }
            return (
              <span key={index} className="inline-block relative">
                {char}
              </span>
            );
          })}
        </p>

        {caption && (
          <div
            className="mt-3.5 font-title font-medium text-[clamp(0.875rem,1.35vw,0.975rem)] tracking-[0.025em]"
            style={{ color: CAPTION_INK }}
          >
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}

export type OpeningAuthState = 'checking' | 'unauthenticated' | 'recovery' | 'authenticated';

type AuthPanelPhase = 'hidden' | 'visible' | 'exiting' | 'promoting';

export interface TideOpeningScreenProps {
  /** Shared session gate status owned by RootApp */
  authState?: OpeningAuthState;
  /** True once the authenticated workspace chunk + DB + first paint finished behind this overlay */
  appReady?: boolean;
  /** Render as fixed top-layer splash over the mounting app */
  overlay?: boolean;
  /** Optional inline error carried over from cancelled/failed OAuth callback */
  initialAuthError?: string | null;
  /** Sanitized internal destination preserved across OAuth redirect */
  returnPath?: string;
  /** Non-null if workspace DB initialization failed after authentication */
  workspaceError?: string | null;
  /** Called immediately when Tide email/password auth returns a valid Session */
  onAuthenticated?: (session: Session) => void;
  /** Navigate back to public /welcome landing page */
  onOpenWelcome?: () => void;
  /** Retry workspace initialization after an error */
  onRetryWorkspace?: () => void;
  /** Sign out from error recovery state */
  onSignOut?: () => void;
  /** Fired strictly AFTER both `appReady` and the complete Loading -> Particles -> TideLogo -> Reveal sequence finish */
  onComplete?: () => void;
}

/**
 * Unified Tide startup, authentication, and reveal screen:
 * - While `authState === 'checking'`: shows centered living Loading (never flashes auth form).
 * - If `authState === 'unauthenticated'`: smoothly lifts the SAME running Loading above a steady glass auth card.
 * - After auth succeeds: fades out the auth card, promotes the SAME living Loading to dead-center and enlarges it
 *   smoothly (reduced-motion safe), then finishes Loading -> Glyph-to-Logo Particle Morph -> Real TideLogo -> App Reveal.
 */
export function TideOpeningScreen({
  authState = 'authenticated',
  appReady = false,
  overlay = true,
  initialAuthError = null,
  returnPath,
  workspaceError = null,
  onAuthenticated,
  onOpenWelcome,
  onRetryWorkspace,
  onSignOut,
  onComplete,
}: TideOpeningScreenProps) {
  const { pick } = useI18n();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const isNight = theme === 'night';
  const activePrimaryInk = isNight ? NIGHT_PRIMARY_INK : LIGHT_PRIMARY_INK;
  const activeCaptionInk = isNight ? NIGHT_CAPTION_INK : LIGHT_CAPTION_INK;
  const activePrimaryInkRef = useRef<string>(activePrimaryInk);
  const activeCaptionInkRef = useRef<string>(activeCaptionInk);
  activePrimaryInkRef.current = activePrimaryInk;
  activeCaptionInkRef.current = activeCaptionInk;

  const captionText = pick('Đang mở Tide...', 'Opening Tide...');
  const headlineText = 'Loading';
  const letters = headlineText.split('');

  const [stage, setStage] = useState<LoadingStage>('kinetic_wait');
  const [authPanelPhase, setAuthPanelPhase] = useState<AuthPanelPhase>(() =>
    authState === 'unauthenticated' || authState === 'recovery' ? 'visible' : 'hidden'
  );
  const [dotSize, setDotSize] = useState(DEFAULT_GEOM.dotSize);
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReducedMotionNow);
  const [compactOffsetY, setCompactOffsetY] = useState<number>(-220);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [guestSummary, setGuestSummary] = useState<GuestPlannerSummary | null>(null);
  const [exportingLocal, setExportingLocal] = useState(false);
  const [localExported, setLocalExported] = useState(false);

  const overlayRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const authScrollRef = useRef<HTMLDivElement>(null);
  const authStackRef = useRef<HTMLDivElement>(null);
  const authHeaderSlotRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const wordRef = useRef<HTMLParagraphElement>(null);
  const letterSpanRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const captionRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const logoLayerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const geomRef = useRef<KineticGeometry>(DEFAULT_GEOM);
  const authStateRef = useRef<OpeningAuthState>(authState);
  const authPanelPhaseRef = useRef<AuthPanelPhase>(authPanelPhase);
  const appReadyRef = useRef<boolean>(appReady);
  const workspaceErrorRef = useRef<string | null>(workspaceError);
  const onCompleteRef = useRef(onComplete);
  const fontsReadyRef = useRef<boolean>(false);
  const logoSvgImgRef = useRef<HTMLImageElement | null>(null);
  const finishedRef = useRef<boolean>(false);
  const hadAuthFormRef = useRef<boolean>(authState === 'unauthenticated' || authState === 'recovery');

  authStateRef.current = authState;
  authPanelPhaseRef.current = authPanelPhase;
  appReadyRef.current = appReady;
  workspaceErrorRef.current = workspaceError;
  onCompleteRef.current = onComplete;

  // Listen to live reduced-motion media changes & viewport width
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => setReducedMotion(prefersReducedMotionNow());
    mq?.addEventListener('change', onMq);

    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      mq?.removeEventListener('change', onMq);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Coordinate auth card fade-out -> smooth Loading center promotion
  useEffect(() => {
    if (authState === 'unauthenticated' || authState === 'recovery') {
      hadAuthFormRef.current = true;
      setAuthPanelPhase('visible');
      return;
    }

    if (authState === 'checking') {
      if (!hadAuthFormRef.current) {
        setAuthPanelPhase('hidden');
      }
      return;
    }

    // authState === 'authenticated'
    if (hadAuthFormRef.current && (authPanelPhase === 'visible' || authPanelPhase === 'exiting')) {
      setAuthPanelPhase('exiting');
      const exitMs = reducedMotion ? 110 : AUTH_CARD_EXIT_MS;
      const promoteMs = reducedMotion ? LOADER_PROMOTE_REDUCED_MS : LOADER_PROMOTE_MS;

      const tPromote = window.setTimeout(() => {
        setAuthPanelPhase('promoting');
      }, exitMs);

      const tDone = window.setTimeout(() => {
        setAuthPanelPhase('hidden');
      }, exitMs + promoteMs);

      return () => {
        window.clearTimeout(tPromote);
        window.clearTimeout(tDone);
      };
    }

    setAuthPanelPhase('hidden');
  }, [authState, reducedMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  const isCompactAboveCard =
    authPanelPhase === 'visible' ||
    authPanelPhase === 'exiting' ||
    Boolean(workspaceError && authState === 'authenticated');

  // Keep Loading visibly recessed (smaller + dimmer) while the auth form is open
  // so "Đăng nhập vào Tide" commands primary visual hierarchy; after auth succeeds,
  // this same living Loading glides to dead-center, brightens to 100%, and enlarges smoothly.
  const compactScale = reducedMotion ? 0.72 : viewportWidth < 520 ? 0.5 : 0.54;

  // Measure the exact slot Y coordinate above the Auth Card (or Error Card) so Loading stays cleanly above
  // with guaranteed clearance across Sign-In, Sign-Up, Error alerts, desktop, and mobile viewports.
  const measureCompactSlot = useCallback(() => {
    const stageEl = stageRef.current;
    const slotEl = authHeaderSlotRef.current;
    const textEl = textLayerRef.current;
    if (!stageEl || !slotEl) return;
    const stageRect = stageEl.getBoundingClientRect();
    const slotRect = slotEl.getBoundingClientRect();
    if (stageRect.height <= 0 || slotRect.height <= 0) return;

    const stageCenterY = stageRect.top + stageRect.height / 2;
    const rawTextHeight = textEl?.offsetHeight || 56;
    const visualHalfH = (rawTextHeight * compactScale) / 2;
    // Place visual bottom of "Loading" 4px above slot bottom (slot has mb-3 = 12px -> >= 16px total clearance above card)
    const desiredCenterY = slotRect.bottom - 4 - visualHalfH;
    const deltaY = desiredCenterY - stageCenterY;
    setCompactOffsetY(Math.round(deltaY));
  }, [compactScale]);

  useLayoutEffect(() => {
    if (!isCompactAboveCard) return;
    measureCompactSlot();

    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measureCompactSlot();
      });
    }

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureCompactSlot) : null;
    if (ro && stageRef.current) ro.observe(stageRef.current);
    // Observe the full authStackRef so ANY card height change (Sign-In <-> Sign-Up, error banners) recalculates immediately!
    if (ro && authStackRef.current) ro.observe(authStackRef.current);
    if (ro && authHeaderSlotRef.current) ro.observe(authHeaderSlotRef.current);
    if (ro && textLayerRef.current) ro.observe(textLayerRef.current);
    window.addEventListener('resize', measureCompactSlot, { passive: true });
    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener('resize', measureCompactSlot);
    };
  }, [isCompactAboveCard, authPanelPhase, workspaceError, measureCompactSlot]);

  // Preload exact serialized <TideLogo /> SVG image & wait for fonts once on mount
  useEffect(() => {
    let cancelled = false;

    const preloadSvg = () => {
      const svgEl = logoLayerRef.current?.querySelector('svg');
      if (!svgEl) return;
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const rect = svgEl.getBoundingClientRect();
      clone.setAttribute('width', String(Math.round(rect.width || 54)));
      clone.setAttribute('height', String(Math.round(rect.height || 54)));
      const serialized = new XMLSerializer()
        .serializeToString(clone)
        .replace(/currentColor/g, activePrimaryInk);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!cancelled) logoSvgImgRef.current = img;
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
    };

    preloadSvg();

    const fallbackTimer = window.setTimeout(() => {
      fontsReadyRef.current = true;
    }, 650);

    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) {
          fontsReadyRef.current = true;
          window.clearTimeout(fallbackTimer);
        }
      });
    } else {
      fontsReadyRef.current = true;
    }

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [activePrimaryInk]);

  // Calibrate dot coordinates from exact rendered glyphs + live ResizeObserver (invariant to CSS scale!)
  useLayoutEffect(() => {
    const syncMeasure = () => {
      const wordEl = wordRef.current;
      const lEl = letterSpanRefs.current[0];
      const iEl = letterSpanRefs.current[4];
      if (!wordEl || !lEl || !iEl) return;
      const measured = measureCalibratedGeometry(wordEl, lEl, iEl);
      if (measured) {
        geomRef.current = measured;
        setDotSize(measured.dotSize);
        if (dotRef.current) {
          dotRef.current.style.transform = `translate3d(${(measured.xI - measured.dotSize / 2).toFixed(2)}px, ${(
            measured.yI -
            measured.dotSize / 2
          ).toFixed(2)}px, 0)`;
        }
      }
    };

    syncMeasure();
    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) syncMeasure();
      });
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncMeasure) : null;
    if (ro && stageRef.current) ro.observe(stageRef.current);
    if (ro && wordRef.current) ro.observe(wordRef.current);

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [captionText]);

  // Unified uninterrupted rAF choreography engine:
  // Keeps Loading dot running continuously across checking -> auth_form -> promotion -> morph -> logo -> reveal!
  useEffect(() => {
    if (stage === 'revealing' || stage === 'done') return;

    let rafId = 0;
    let activeStage: LoadingStage = 'kinetic_wait';
    let lastNow = performance.now();
    let waitElapsedMs = 0;
    let centerHoldElapsedMs = 0;
    let cycleElapsedMs = 0;
    let completedCycles = 0;

    let morphElapsedMs = 0;
    let morphTotalMs = 1050;
    let morphMinX = 0;
    let morphMaxX = 1;
    let morphParticles: MorphParticle[] = [];
    let sourceSnapshot: HTMLCanvasElement | null = null;
    let holdElapsedMs = 0;
    let stageW = 0;
    let stageH = 0;
    let canvasCtx: CanvasRenderingContext2D | null = null;

    const applyKineticPose = (cycleT: number) => {
      const g = geomRef.current;
      const pose = evaluateKineticCycle(cycleT, g);
      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${(pose.dotX - g.dotSize / 2).toFixed(2)}px, ${(
          pose.dotY -
          g.dotSize / 2
        ).toFixed(2)}px, 0) scale(${pose.dotScaleX.toFixed(3)}, ${pose.dotScaleY.toFixed(3)})`;
      }
      const lEl = letterSpanRefs.current[0];
      const iEl = letterSpanRefs.current[4];
      if (lEl) lEl.style.transform = `scaleY(${pose.lScaleY.toFixed(3)})`;
      if (iEl) iEl.style.transform = `scaleY(${pose.iScaleY.toFixed(3)})`;
    };

    const beginParticleMorph = (): boolean => {
      const stageEl = stageRef.current;
      const wordEl = wordRef.current;
      const capEl = captionRef.current;
      const logoLayer = logoLayerRef.current;
      const canvas = canvasRef.current;
      if (!stageEl || !wordEl || !capEl || !logoLayer || !canvas) return false;

      const stageRect = stageEl.getBoundingClientRect();
      stageW = Math.max(1, Math.round(stageRect.width));
      stageH = Math.max(1, Math.round(stageRect.height));
      if (stageW < 40 || stageH < 40) return false;

      // Re-calibrate at pure 1:1 center scale right before sampling
      const lEl = letterSpanRefs.current[0];
      const iEl = letterSpanRefs.current[4];
      if (lEl && iEl) {
        const freshGeom = measureCalibratedGeometry(wordEl, lEl, iEl);
        if (freshGeom) geomRef.current = freshGeom;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(stageW * dpr);
      canvas.height = Math.round(stageH * dpr);
      canvasCtx = canvas.getContext('2d');
      if (!canvasCtx) return false;
      canvasCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = stageW;
      srcCanvas.height = stageH;
      const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (!sCtx) return false;

      // 1. Draw each letter of "Loading" at its exact centered DOM span rectangle
      const wordCs = window.getComputedStyle(wordEl);
      const wordFontSize = Number.parseFloat(wordCs.fontSize) || 52;
      const wordFont = `${wordCs.fontWeight || '600'} ${wordFontSize}px ${wordCs.fontFamily}`;
      const wordRect = wordEl.getBoundingClientRect();
      const firstSpan = letterSpanRefs.current[0];
      const wordBaseline = computeCanvasBaseline(
        sCtx,
        wordFont,
        'L',
        firstSpan?.getBoundingClientRect().height || wordRect.height
      );

      sCtx.font = wordFont;
      sCtx.textBaseline = 'alphabetic';
      sCtx.textAlign = 'left';
      sCtx.fillStyle = activePrimaryInkRef.current;

      letters.forEach((char, idx) => {
        const span = letterSpanRefs.current[idx];
        if (!span) return;
        const r = span.getBoundingClientRect();
        const glyph = idx === 4 && char === 'i' ? 'ı' : char;
        sCtx.fillText(glyph, r.left - stageRect.left, r.top - stageRect.top + wordBaseline);
      });

      const g = geomRef.current;
      const dotCenterX = wordRect.left - stageRect.left + g.xI;
      const dotCenterY = wordRect.top - stageRect.top + g.yI;
      sCtx.beginPath();
      sCtx.arc(dotCenterX, dotCenterY, g.dotSize / 2, 0, Math.PI * 2);
      sCtx.fill();

      // 2. Draw caption ("Đang mở Tide...") at its exact DOM bounding rectangle
      const capCs = window.getComputedStyle(capEl);
      const capRect = capEl.getBoundingClientRect();
      const capFontSize = Number.parseFloat(capCs.fontSize) || 15;
      const capFont = `${capCs.fontWeight || '500'} ${capFontSize}px ${capCs.fontFamily}`;
      const capBaseline = computeCanvasBaseline(sCtx, capFont, 'Đ', capRect.height);

      sCtx.save();
      sCtx.font = capFont;
      sCtx.textBaseline = 'alphabetic';
      sCtx.textAlign = 'center';
      sCtx.fillStyle = activeCaptionInkRef.current;
      if ('letterSpacing' in sCtx && capCs.letterSpacing && capCs.letterSpacing !== 'normal') {
        (sCtx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = capCs.letterSpacing;
      }
      sCtx.fillText(
        captionText,
        capRect.left - stageRect.left + capRect.width / 2,
        capRect.top - stageRect.top + capBaseline
      );
      sCtx.restore();

      // 3. Draw REAL mounted <TideLogo size="hero" /> onto target snapshot
      const tgtCanvas = document.createElement('canvas');
      tgtCanvas.width = stageW;
      tgtCanvas.height = stageH;
      const tCtx = tgtCanvas.getContext('2d', { willReadFrequently: true });
      if (!tCtx) return false;

      const svgEl = logoLayer.querySelector('svg');
      const wordmarkEl = logoLayer.querySelector<HTMLElement>('[data-tide-wordmark="true"]');
      if (!svgEl || !wordmarkEl) return false;

      const svgRect = svgEl.getBoundingClientRect();
      drawRealLogoSvgToCanvas(
        tCtx,
        svgEl,
        svgRect.left - stageRect.left,
        svgRect.top - stageRect.top,
        svgRect.width,
        svgRect.height,
        logoSvgImgRef.current,
        activePrimaryInkRef.current
      );

      const wmCs = window.getComputedStyle(wordmarkEl);
      const wmRect = wordmarkEl.getBoundingClientRect();
      const wmFontSize = Number.parseFloat(wmCs.fontSize) || 52;
      const wmFont = `${wmCs.fontWeight || '800'} ${wmFontSize}px ${wmCs.fontFamily}`;
      const wmBaseline = computeCanvasBaseline(tCtx, wmFont, 'T', wmRect.height);

      tCtx.save();
      tCtx.font = wmFont;
      tCtx.textBaseline = 'alphabetic';
      tCtx.textAlign = 'center';
      tCtx.fillStyle = activePrimaryInkRef.current;
      if ('letterSpacing' in tCtx && wmCs.letterSpacing && wmCs.letterSpacing !== 'normal') {
        (tCtx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = wmCs.letterSpacing;
      }
      tCtx.fillText(
        'Tide',
        wmRect.left - stageRect.left + wmRect.width / 2,
        wmRect.top - stageRect.top + wmBaseline
      );
      tCtx.restore();

      // Tight centered bounding region keeps pixel sampling < 1ms on full-viewport canvas
      const cx = stageW / 2;
      const cy = stageH / 2;
      const scanRegion = {
        minX: cx - 340,
        minY: cy - 180,
        maxX: cx + 340,
        maxY: cy + 180,
      };

      const sampleStep = 2;
      const sources = sampleCanvasPixelsInRegion(srcCanvas, sampleStep, scanRegion, 68);
      const targets = sampleCanvasPixelsInRegion(tgtCanvas, sampleStep, scanRegion, 68);
      if (sources.length < 30 || targets.length < 30) return false;

      const isCompactViewport = stageW < 520;
      const built = buildMorphParticles(sources, targets, {
        maxParticles: isCompactViewport ? 900 : 1280,
        baseRadius: isCompactViewport ? 1.28 : 1.44,
      });
      if (built.particles.length === 0) return false;

      sourceSnapshot = srcCanvas;
      morphParticles = built.particles;
      morphTotalMs = built.totalDurationMs;
      morphMinX = built.minSourceX;
      morphMaxX = built.maxSourceX;
      morphElapsedMs = 0;

      if (textLayerRef.current) textLayerRef.current.style.opacity = '0';
      if (logoLayerRef.current) logoLayerRef.current.style.opacity = '0';
      return true;
    };

    applyKineticPose(reducedMotion ? 1 : 0);

    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(0, now - lastNow));
      lastNow = now;

      if (activeStage === 'kinetic_wait') {
        waitElapsedMs += dt;

        // Only eligible to morph once authenticated, auth card + center promotion finished, and no init error
        const readyToConclude =
          authStateRef.current === 'authenticated' &&
          authPanelPhaseRef.current === 'hidden' &&
          !workspaceErrorRef.current &&
          appReadyRef.current;

        if (readyToConclude) {
          centerHoldElapsedMs += dt;
        } else {
          centerHoldElapsedMs = 0;
        }

        if (reducedMotion) {
          applyKineticPose(1);
          const minCenterBeat = hadAuthFormRef.current ? 180 : 0;
          if (
            readyToConclude &&
            centerHoldElapsedMs >= minCenterBeat &&
            canAdvanceFromWait({
              appReady: true,
              completedCycles: 1,
              elapsedWaitMs: waitElapsedMs,
              reducedMotion: true,
            })
          ) {
            activeStage = 'logo_hold';
            holdElapsedMs = 0;
            if (textLayerRef.current) textLayerRef.current.style.opacity = '0';
            if (logoLayerRef.current) logoLayerRef.current.style.opacity = '1';
            setStage('logo_hold');
          }
        } else {
          cycleElapsedMs += dt;
          if (cycleElapsedMs >= KINETIC_CYCLE_MS) {
            completedCycles += 1;
            const postAuthMinBeatMet = !hadAuthFormRef.current || centerHoldElapsedMs >= 260;
            const canAdvance =
              fontsReadyRef.current &&
              readyToConclude &&
              postAuthMinBeatMet &&
              canAdvanceFromWait({
                appReady: true,
                completedCycles,
                elapsedWaitMs: waitElapsedMs,
                reducedMotion: false,
              });

            if (canAdvance) {
              applyKineticPose(1);
              const started = beginParticleMorph();
              if (started) {
                activeStage = 'particle_morph';
                setStage('particle_morph');
              } else {
                activeStage = 'logo_hold';
                holdElapsedMs = 0;
                if (textLayerRef.current) textLayerRef.current.style.opacity = '0';
                if (logoLayerRef.current) logoLayerRef.current.style.opacity = '1';
                setStage('logo_hold');
              }
            } else {
              cycleElapsedMs %= KINETIC_CYCLE_MS;
              applyKineticPose(cycleElapsedMs / KINETIC_CYCLE_MS);
            }
          } else {
            applyKineticPose(cycleElapsedMs / KINETIC_CYCLE_MS);
          }
        }
      } else if (activeStage === 'particle_morph') {
        morphElapsedMs += dt;
        const ctx = canvasCtx;
        if (ctx) {
          ctx.clearRect(0, 0, stageW, stageH);

          const sweepProgress = clamp01(morphElapsedMs / MORPH_SWEEP_MS);
          if (sourceSnapshot && sweepProgress < 1) {
            const sweepX =
              morphMinX - 14 + (morphMaxX - morphMinX + 36) * easeInOutSine(sweepProgress);
            ctx.save();
            ctx.beginPath();
            ctx.rect(sweepX, 0, Math.max(0, stageW - sweepX), stageH);
            ctx.clip();
            ctx.drawImage(sourceSnapshot, 0, 0, stageW, stageH);
            ctx.restore();
          }

          const lockStartMs = morphTotalMs * MORPH_LOCKIN_START_RATIO;
          const lockT =
            morphElapsedMs >= lockStartMs
              ? easeOutCubic((morphElapsedMs - lockStartMs) / Math.max(1, morphTotalMs - lockStartMs))
              : 0;

          if (logoLayerRef.current) {
            logoLayerRef.current.style.opacity = lockT.toFixed(3);
          }

          const particleFadeOut = 1 - lockT * 0.94;
          if (particleFadeOut > 0.01) {
            for (let i = 0; i < morphParticles.length; i++) {
              const p = morphParticles[i]!;
              const frame = evaluateParticleFrame(p, morphElapsedMs);
              if (!frame.detached) continue;

              const finalAlpha = frame.alpha * particleFadeOut;
              if (finalAlpha <= 0.01) continue;

              ctx.fillStyle = `rgba(${frame.r},${frame.g},${frame.b},${finalAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(frame.x, frame.y, frame.radius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        if (morphElapsedMs >= morphTotalMs) {
          if (canvasCtx) canvasCtx.clearRect(0, 0, stageW, stageH);
          if (logoLayerRef.current) logoLayerRef.current.style.opacity = '1';
          sourceSnapshot = null;
          activeStage = 'logo_hold';
          holdElapsedMs = 0;
          setStage('logo_hold');
        }
      } else if (activeStage === 'logo_hold') {
        holdElapsedMs += dt;
        const holdTarget = reducedMotion ? REDUCED_HOLD_MS : LOGO_HOLD_MS;
        if (holdElapsedMs >= holdTarget) {
          activeStage = 'revealing';
          setStage('revealing');
          return;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion, captionText]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drive final exit completion strictly from real CSS opacity transitionend (with failsafe guard)
  useEffect(() => {
    if (stage !== 'revealing') return;
    const el = overlayRef.current;

    const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setStage('done');
      onCompleteRef.current?.();
    };

    if (!el) {
      finish();
      return;
    }

    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target === el && e.propertyName === 'opacity') {
        finish();
      }
    };
    el.addEventListener('transitionend', onTransitionEnd);

    const failsafe = window.setTimeout(
      finish,
      reducedMotion ? 220 : REVEAL_FALLBACK_MS
    );

    return () => {
      el.removeEventListener('transitionend', onTransitionEnd);
      window.clearTimeout(failsafe);
    };
  }, [stage, reducedMotion]);

  const showAuthOverlay = authPanelPhase === 'visible' || authPanelPhase === 'exiting';

  // Passively detect legacy local browser data (tide_db_guest) for the top-left utility icon
  useEffect(() => {
    if (!showAuthOverlay || authState === 'recovery') return;
    let active = true;
    void inspectGuestPlannerData().then((summary) => {
      if (active) setGuestSummary(summary.hasData ? summary : null);
    });
    return () => {
      active = false;
    };
  }, [showAuthOverlay, authState]);

  const handleExportLegacyLocal = useCallback(async () => {
    if (exportingLocal) return;
    setExportingLocal(true);
    try {
      const json = await exportGuestLocalBackupJson();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tide-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLocalExported(true);
      window.setTimeout(() => setLocalExported(false), 3200);
    } finally {
      setExportingLocal(false);
    }
  }, [exportingLocal]);

  if (stage === 'done') return null;

  const isRevealing = stage === 'revealing';
  const isLogoVisible = stage === 'logo_hold' || stage === 'revealing';
  const showWorkspaceErrorOverlay = Boolean(workspaceError && authState === 'authenticated' && !showAuthOverlay);
  const showCaptionNow = !isCompactAboveCard && stage === 'kinetic_wait';

  const localCountLabel = guestSummary
    ? guestSummary.totalItems > 0
      ? pick(`${guestSummary.totalItems} mục`, `${guestSummary.totalItems} items`)
      : pick(`${guestSummary.customGroupCount} nhóm`, `${guestSummary.customGroupCount} groups`)
    : '';
  const localBackupLabel = pick(
    `Sao lưu ${localCountLabel} dữ liệu cũ (.json)`,
    `Backup ${localCountLabel} local data (.json)`
  );

  const utilityBtnBg = isNight ? 'rgba(12, 29, 46, 0.62)' : 'rgba(244, 249, 252, 0.72)';
  const utilityBtnBorder = isNight ? 'rgba(186, 230, 253, 0.2)' : 'rgba(255, 255, 255, 0.85)';
  const utilityBtnShadow = isNight
    ? '0 8px 24px rgba(2, 10, 20, 0.35)'
    : 'inset 0 1px 0.5px rgba(255, 255, 255, 0.92), 0 0 0 1px rgba(14, 38, 54, 0.12), 0 8px 22px rgba(12, 38, 56, 0.10)';
  const utilityBtnInk = isNight ? '#cbe3f4' : '#0c1d28';

  return (
    <div
      ref={overlayRef}
      role={showAuthOverlay || showWorkspaceErrorOverlay ? undefined : 'status'}
      aria-live={showAuthOverlay || showWorkspaceErrorOverlay ? undefined : 'polite'}
      data-tide-opening-screen="true"
      data-opening-theme={theme}
      data-loading-stage={stage}
      data-auth-state={authState}
      data-auth-panel={authPanelPhase}
      data-app-ready={appReady ? 'true' : 'false'}
      className={`${
        overlay ? 'fixed inset-0 z-[90]' : 'min-h-dvh w-full'
      } flex items-center justify-center overflow-hidden select-none transition-[opacity,transform,background,color] ${
        reducedMotion ? 'duration-150' : 'duration-[380ms]'
      } ${
        isRevealing
          ? reducedMotion
            ? 'opacity-0 pointer-events-none'
            : 'opacity-0 scale-[1.016] pointer-events-none'
          : 'opacity-100 scale-100'
      }`}
      style={{
        background: isNight
          ? 'radial-gradient(circle at 50% 42%, #132d47 0%, #0b1929 74%)'
          : 'radial-gradient(circle at 50% 34%, #e2eef3 0%, #c9dde7 52%, #b0cbd8 100%)',
        color: activePrimaryInk,
        transitionTimingFunction: 'var(--ease-tide)',
      }}
    >
      {!showAuthOverlay && !showWorkspaceErrorOverlay && (
        <progress aria-label={captionText} className="sr-only" />
      )}

      {/* Full-viewport animation stage so Loading glides seamlessly without clipping */}
      <div
        ref={stageRef}
        className="relative w-full h-full flex items-center justify-center"
      >
        {/* High-DPI particle canvas (takes over seamlessly from DOM text on morph frame 0) */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full z-30"
        />

        {/* Top-left utility controls outside the auth card: back to /welcome + optional legacy local data backup */}
        {showAuthOverlay && (onOpenWelcome || (guestSummary?.hasData && authState !== 'recovery')) && (
          <div
            className={`absolute top-4 left-4 sm:top-6 sm:left-6 z-[30] flex items-center gap-2.5 transition-opacity ${
              reducedMotion ? 'duration-150' : 'duration-[220ms]'
            } ${
              authPanelPhase === 'exiting'
                ? 'opacity-0 pointer-events-none'
                : 'opacity-100'
            }`}
          >
            {onOpenWelcome && (
              <a
                href="/welcome"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onOpenWelcome();
                  }
                }}
                data-auth-back-welcome="true"
                aria-label={pick('Về trang giới thiệu Tide', 'Back to Tide welcome page')}
                title={pick('Về trang giới thiệu Tide', 'Back to Tide welcome page')}
                className="w-11 h-11 shrink-0 rounded-full border flex items-center justify-center transition-[transform,background-color,border-color,color] focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-95"
                style={{
                  background: utilityBtnBg,
                  borderColor: utilityBtnBorder,
                  boxShadow: utilityBtnShadow,
                  backdropFilter: 'blur(14px) saturate(150%)',
                  WebkitBackdropFilter: 'blur(14px) saturate(150%)',
                  color: utilityBtnInk,
                }}
              >
                <ArrowLeft className="w-[18px] h-[18px]" aria-hidden="true" />
              </a>
            )}

            {guestSummary?.hasData && authState !== 'recovery' && (
              <button
                type="button"
                disabled={exportingLocal}
                onClick={() => void handleExportLegacyLocal()}
                data-auth-local-data-btn="true"
                aria-label={localBackupLabel}
                title={localBackupLabel}
                className="group h-11 min-w-11 max-w-[calc(100vw-142px)] rounded-full border inline-flex items-center px-[12px] cursor-pointer overflow-hidden transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98] disabled:opacity-60"
                style={{
                  background: localExported
                    ? isNight
                      ? 'rgba(16, 185, 129, 0.18)'
                      : 'rgba(16, 185, 129, 0.16)'
                    : utilityBtnBg,
                  borderColor: localExported
                    ? 'rgba(16, 185, 129, 0.45)'
                    : isNight
                      ? 'rgba(125, 211, 252, 0.28)'
                      : utilityBtnBorder,
                  boxShadow: utilityBtnShadow,
                  backdropFilter: 'blur(14px) saturate(150%)',
                  WebkitBackdropFilter: 'blur(14px) saturate(150%)',
                  color: localExported
                    ? isNight
                      ? '#a7f3d0'
                      : '#065f46'
                    : isNight
                      ? '#7dd3fc'
                      : '#0b6b7c',
                  transitionTimingFunction: 'var(--ease-tide)',
                }}
              >
                <span className="relative inline-flex items-center justify-center shrink-0">
                  {exportingLocal ? (
                    <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                  ) : localExported ? (
                    <CheckCircle2 className="w-[18px] h-[18px]" aria-hidden="true" />
                  ) : (
                    <>
                      <HardDrive className="w-[18px] h-[18px]" aria-hidden="true" />
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full"
                        style={{
                          background: isNight ? '#38bdf8' : '#0e7490',
                          boxShadow: isNight ? '0 0 0 2px #0c1d2e' : '0 0 0 2px #eef5f9',
                        }}
                      />
                    </>
                  )}
                </span>
                <span
                  data-auth-local-data-label="true"
                  className={`whitespace-nowrap overflow-hidden text-[0.8125rem] font-semibold transition-all duration-200 ${
                    localExported || exportingLocal
                      ? 'max-w-[260px] opacity-100 ml-2.5 pr-1'
                      : 'max-w-0 opacity-0 ml-0 group-hover:max-w-[260px] group-hover:opacity-100 group-hover:ml-2.5 group-hover:pr-1 group-focus-visible:max-w-[260px] group-focus-visible:opacity-100 group-focus-visible:ml-2.5 group-focus-visible:pr-1'
                  }`}
                  style={{ transitionTimingFunction: 'var(--ease-tide)' }}
                >
                  {exportingLocal
                    ? pick('Đang xuất sao lưu...', 'Exporting backup...')
                    : localExported
                      ? pick('Đã tải sao lưu (.json)', 'Backup downloaded (.json)')
                      : localBackupLabel}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Top-right subtle theme toggle so users can also switch Biển Sáng / Biển Đêm on the auth screen */}
        {showAuthOverlay && (
          <button
            type="button"
            onClick={() => toggleTheme()}
            data-auth-theme-toggle="true"
            aria-pressed={isNight}
            aria-label={
              isNight
                ? pick('Chuyển sang Biển Sáng', 'Switch to Ocean Day')
                : pick('Chuyển sang Biển Đêm', 'Switch to Ocean Night')
            }
            title={isNight ? pick('Biển Sáng', 'Ocean Day') : pick('Biển Đêm', 'Ocean Night')}
            className={`absolute top-4 right-4 sm:top-6 sm:right-6 z-[30] w-11 h-11 rounded-full border flex items-center justify-center cursor-pointer transition-[opacity,transform,background-color,border-color,color] focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-95 ${
              reducedMotion ? 'duration-150' : 'duration-[220ms]'
            } ${
              authPanelPhase === 'exiting'
                ? 'opacity-0 pointer-events-none'
                : 'opacity-100'
            }`}
            style={{
              background: utilityBtnBg,
              borderColor: utilityBtnBorder,
              boxShadow: utilityBtnShadow,
              backdropFilter: 'blur(14px) saturate(150%)',
              WebkitBackdropFilter: 'blur(14px) saturate(150%)',
              color: isNight ? '#fde047' : '#0c1d28',
            }}
          >
            {isNight ? (
              <Sun className="w-[18px] h-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
          </button>
        )}

        {/* Layer 1: Continuous Living Kinetic "Loading" + "Đang mở Tide..." */}
        <div
          ref={textLayerRef}
          data-tide-loader-focal="true"
          data-loader-compact={isCompactAboveCard ? 'true' : 'false'}
          className={`pointer-events-none relative z-[26] flex flex-col items-center justify-center will-change-transform ${
            reducedMotion
              ? 'transition-[opacity,transform] duration-150'
              : isCompactAboveCard
                ? 'transition-[opacity,transform] duration-[180ms]'
                : 'transition-[opacity,transform] duration-[480ms]'
          }`}
          style={{
            opacity: stage === 'kinetic_wait' ? (isCompactAboveCard ? 0.58 : 1) : 0,
            transform: isCompactAboveCard
              ? `translate3d(0, ${compactOffsetY}px, 0) scale(${compactScale})`
              : 'translate3d(0, 0, 0) scale(1)',
            transitionTimingFunction: 'var(--ease-tide)',
          }}
        >
          <p
            ref={wordRef}
            aria-hidden="true"
            className="relative m-0 inline-flex items-baseline whitespace-nowrap font-title font-semibold text-[clamp(2.55rem,5.4vw,3.625rem)] leading-[1.06] gap-[0.055em]"
            style={{ color: activePrimaryInk }}
          >
            {/* Precision-calibrated kinetic dot */}
            <span
              ref={dotRef}
              data-kinetic-dot="true"
              className="pointer-events-none absolute top-0 left-0 z-10 rounded-full will-change-transform"
              style={{
                width: `${dotSize}px`,
                height: `${dotSize}px`,
                backgroundColor: activePrimaryInk,
                boxShadow: isNight
                  ? isCompactAboveCard
                    ? '0 0 5px rgba(125, 211, 252, 0.22)'
                    : '0 0 8px rgba(125, 211, 252, 0.34)'
                  : isCompactAboveCard
                    ? '0 0 5px rgba(14, 116, 144, 0.16)'
                    : '0 0 8px rgba(14, 116, 144, 0.24)',
              }}
            />

            {letters.map((char, index) => {
              const isL = index === 0;
              const isI = index === 4;
              return (
                <span
                  key={index}
                  ref={(el) => {
                    letterSpanRefs.current[index] = el;
                  }}
                  data-kinetic-letter={char}
                  className={`inline-block relative ${isL || isI ? 'will-change-transform' : ''}`}
                  style={isL || isI ? { transformOrigin: '50% 82%' } : undefined}
                >
                  {isI ? 'ı' : char}
                </span>
              );
            })}
          </p>

          <div
            ref={captionRef}
            className={`absolute top-full left-1/2 -translate-x-1/2 whitespace-nowrap mt-3.5 font-title font-medium text-[clamp(0.875rem,1.35vw,0.975rem)] tracking-[0.025em] transition-opacity ${
              reducedMotion ? 'duration-100' : 'duration-300'
            }`}
            style={{
              color: activeCaptionInk,
              opacity: showCaptionNow ? 1 : 0,
            }}
          >
            {captionText}
          </div>
        </div>

        {/* Layer 2: Real Tide Logo Asset (exact TideLogo component — pixel-matched target for particle lock-in) */}
        <div
          ref={logoLayerRef}
          data-tide-opening-logo="true"
          aria-hidden={!isLogoVisible}
          className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center ${
            reducedMotion ? 'transition-opacity duration-150 delay-100' : ''
          }`}
          style={{
            ...(stage === 'particle_morph' ? {} : { opacity: isLogoVisible ? 1 : 0 }),
            color: activePrimaryInk,
          }}
        >
          <TideLogo size="hero" />
        </div>

        {/* Layer 3: Interactive Auth Card (stays rock-steady while Loading animates smoothly above) */}
        {showAuthOverlay && onAuthenticated && (
          <div
            ref={authScrollRef}
            onScroll={measureCompactSlot}
            className={`absolute inset-0 z-[25] overflow-y-auto px-4 py-5 sm:py-6 flex flex-col items-center transition-[opacity,transform] ${
              reducedMotion ? 'duration-150' : 'duration-[240ms]'
            } ${
              authPanelPhase === 'exiting'
                ? reducedMotion
                  ? 'opacity-0 pointer-events-none'
                  : 'opacity-0 translate-y-2 pointer-events-none'
                : 'opacity-100 translate-y-0'
            }`}
            style={{ transitionTimingFunction: 'var(--ease-tide)' }}
          >
            <div ref={authStackRef} className="w-full max-w-[404px] flex flex-col items-center my-auto">
              {/* Reserved header slot where the recessed Loading word floats calmly above the form */}
              <div
                ref={authHeaderSlotRef}
                aria-hidden="true"
                className="w-full h-[46px] sm:h-[54px] mb-3 shrink-0 pointer-events-none"
              />
              <div className="w-full select-text">
                <LoadingAuthCard
                  initialError={initialAuthError}
                  initialMode={authState === 'recovery' ? 'recovery' : 'signin'}
                  onAuthenticated={onAuthenticated}
                  returnPath={returnPath}
                />
              </div>
              <footer
                role="contentinfo"
                aria-label={pick('Liên hệ và pháp lý Tide', 'Tide contact and legal links')}
                className="w-full mt-4 select-text"
              >
                <nav
                  aria-label={pick('Liên kết liên hệ và điều khoản', 'Contact and terms links')}
                  className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 text-[0.78rem] font-medium"
                  style={{ color: activeCaptionInk }}
                >
                  <a href="/help#contact" className="tide-line-link hover:opacity-100 opacity-90">
                    {pick('Liên hệ', 'Contact')}
                  </a>
                  <a
                    href={SOCIAL_LINKS.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tide-line-link hover:opacity-100 opacity-90"
                  >
                    Facebook
                  </a>
                  <a
                    href={SOCIAL_LINKS.instagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tide-line-link hover:opacity-100 opacity-90"
                  >
                    Instagram
                  </a>
                  <a href="/terms" className="tide-line-link hover:opacity-100 opacity-90">
                    {pick('Điều khoản sử dụng', 'Terms of Use')}
                  </a>
                  <a href="/privacy" className="tide-line-link hover:opacity-100 opacity-90">
                    {pick('Quyền riêng tư', 'Privacy')}
                  </a>
                </nav>
              </footer>
            </div>
          </div>
        )}

        {/* Layer 4: Workspace Initialization Failure Recovery Card */}
        {showWorkspaceErrorOverlay && (
          <div
            onScroll={measureCompactSlot}
            className="absolute inset-0 z-[25] overflow-y-auto px-4 py-5 sm:py-6 flex flex-col items-center tide-fade-soft"
          >
            <div ref={authStackRef} className="w-full max-w-[404px] flex flex-col items-center my-auto">
              <div
                ref={authHeaderSlotRef}
                aria-hidden="true"
                className="w-full h-[46px] sm:h-[54px] mb-3 shrink-0 pointer-events-none"
              />
              <div
                role="alert"
                data-workspace-error-card="true"
                className="w-full rounded-[24px] border p-5 sm:p-6 text-center space-y-4 select-text"
                style={
                  isNight
                    ? {
                        background: 'rgba(12, 29, 46, 0.82)',
                        borderColor: 'rgba(251, 113, 133, 0.34)',
                        backdropFilter: 'blur(18px)',
                        WebkitBackdropFilter: 'blur(18px)',
                        color: '#f2f8fc',
                      }
                    : {
                        background: 'rgba(244, 249, 252, 0.82)',
                        borderColor: 'rgba(225, 29, 72, 0.28)',
                        boxShadow:
                          'inset 0 1px 0 rgba(255,255,255,0.9), 0 20px 50px rgba(12,38,56,0.14)',
                        backdropFilter: 'blur(18px) saturate(160%)',
                        WebkitBackdropFilter: 'blur(18px) saturate(160%)',
                        color: '#0c1d28',
                      }
                }
              >
                <div
                  className={`w-11 h-11 rounded-2xl mx-auto flex items-center justify-center border ${
                    isNight
                      ? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
                      : 'bg-rose-500/10 text-rose-600 border-rose-500/25'
                  }`}
                >
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-title font-bold text-[1.1rem]">
                    {pick('Không thể khởi tạo không gian làm việc', 'Could not initialize your workspace')}
                  </h2>
                  <p
                    className="text-[0.84rem] leading-relaxed"
                    style={{ color: activeCaptionInk }}
                  >
                    {workspaceError}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                  {onRetryWorkspace && (
                    <button
                      type="button"
                      onClick={onRetryWorkspace}
                      data-workspace-retry-btn="true"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-[0.9rem] font-bold cursor-pointer"
                      style={
                        isNight
                          ? { background: '#f2f8fc', color: '#0b1929' }
                          : { background: '#0f1d24', color: '#ffffff' }
                      }
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{pick('Thử lại', 'Retry')}</span>
                    </button>
                  )}
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-[0.875rem] font-semibold border cursor-pointer"
                      style={
                        isNight
                          ? { borderColor: 'rgba(186, 230, 253, 0.25)', color: '#d4e8f5' }
                          : { borderColor: 'rgba(14, 38, 54, 0.22)', color: '#0c1d28' }
                      }
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{pick('Đăng xuất', 'Sign out')}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
