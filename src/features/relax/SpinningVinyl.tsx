import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Disc3 } from 'lucide-react';
import {
  clampVinylVelocity,
  normalizeAngle,
  pointerAngleDeg,
  shortestAngleDelta,
  stepVinylPhysics,
  VINYL_AUTO_SPIN_DEG_PER_SEC,
} from '../../lib/vinylPhysics';

interface SpinningVinylProps {
  /** Currently playing track artwork (preferred). */
  artworkUrl: string | null;
  /** Playlist artwork fallback when track artwork is unavailable. */
  fallbackArtworkUrl?: string | null;
  artworkAlt: string;
  isPlaying: boolean;
}

function readReducedMotionPreference(): boolean {
  if (typeof window === 'undefined') return false;
  const osReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tideReduced = document.documentElement.getAttribute('data-motion') === 'reduced';
  return osReduced || tideReduced;
}

/**
 * Interactive decorative vinyl record nested inside Tide's Spotify card.
 * - Soft charcoal finish, fine subtle grooves, minimal satin sheen (no glow or heavy shadow).
 * - Single `requestAnimationFrame` loop mutating `transform: rotate(...)` directly (0 per-frame React re-renders).
 * - Drag-to-spin via mouse or touch with seamless 0°/360° wrapping, release inertia, and zero impact on audio.
 * - Stops rAF when idle or when tab is hidden (`document.hidden`), preventing angle jumps on return.
 * - Respects `prefers-reduced-motion` and Tide's `data-motion="reduced"` (disables auto-spin & inertia while still allowing direct drag).
 */
export function SpinningVinyl({
  artworkUrl,
  fallbackArtworkUrl = null,
  artworkAlt,
  isPlaying,
}: SpinningVinylProps) {
  const discRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [imgFailedUrl, setImgFailedUrl] = useState<string | null>(null);

  // Physics & pointer refs — kept out of React state so 60fps animation never re-renders parent/siblings
  const angleRef = useRef(0);
  const velocityRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);

  const isPlayingRef = useRef(isPlaying);
  const reducedMotionRef = useRef(readReducedMotionPreference());

  const draggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastPointerAngleRef = useRef(0);
  const lastPointerTsRef = useRef(0);
  const dragVelocityRef = useRef(0);

  const resolvedArtwork =
    artworkUrl && artworkUrl !== imgFailedUrl
      ? artworkUrl
      : fallbackArtworkUrl && fallbackArtworkUrl !== imgFailedUrl
      ? fallbackArtworkUrl
      : null;

  const applyTransform = useCallback(() => {
    const el = discRef.current;
    if (el) {
      el.style.transform = `rotate(${angleRef.current.toFixed(3)}deg)`;
    }
  }, []);

  const stopLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastFrameTsRef.current = null;
  }, []);

  const startLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (draggingRef.current) return;

    const tick = (now: number) => {
      if (draggingRef.current || (typeof document !== 'undefined' && document.hidden)) {
        rafIdRef.current = null;
        lastFrameTsRef.current = null;
        return;
      }

      const prevTs = lastFrameTsRef.current ?? now;
      lastFrameTsRef.current = now;
      const dtSec = Math.max(0, (now - prevTs) / 1000);

      const stepped = stepVinylPhysics({
        angle: angleRef.current,
        velocity: velocityRef.current,
        dtSec,
        isPlaying: isPlayingRef.current,
        reducedMotion: reducedMotionRef.current,
      });

      angleRef.current = stepped.angle;
      velocityRef.current = stepped.velocity;
      applyTransform();

      if (stepped.shouldContinue) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
        lastFrameTsRef.current = null;
      }
    };

    lastFrameTsRef.current = null;
    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [applyTransform]);

  // Sync play/pause prop without resetting current angle
  useEffect(() => {
    isPlayingRef.current = isPlaying;

    if (draggingRef.current) return;

    if (isPlaying && !reducedMotionRef.current) {
      if (Math.abs(velocityRef.current) < 0.01) {
        velocityRef.current = VINYL_AUTO_SPIN_DEG_PER_SEC;
      }
      startLoop();
    } else if (!isPlaying) {
      if (reducedMotionRef.current || Math.abs(velocityRef.current) < 0.8) {
        velocityRef.current = 0;
        stopLoop();
      } else {
        startLoop();
      }
    }
  }, [isPlaying, startLoop, stopLoop]);

  // Observe OS prefers-reduced-motion, Tide data-motion="reduced", tab visibility, and window blur
  useEffect(() => {
    const syncMotionPref = () => {
      const reduced = readReducedMotionPreference();
      reducedMotionRef.current = reduced;
      if (reduced) {
        velocityRef.current = 0;
        stopLoop();
      } else if (isPlayingRef.current && !draggingRef.current && !document.hidden) {
        if (Math.abs(velocityRef.current) < 0.01) {
          velocityRef.current = VINYL_AUTO_SPIN_DEG_PER_SEC;
        }
        startLoop();
      }
    };

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    mql?.addEventListener?.('change', syncMotionPref);

    const observer = new MutationObserver(syncMotionPref);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion'],
    });

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else if (!draggingRef.current && !reducedMotionRef.current) {
        if (isPlayingRef.current || Math.abs(velocityRef.current) >= 0.8) {
          startLoop();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Apply initial angle cleanly on mount
    applyTransform();
    syncMotionPref();

    return () => {
      stopLoop();
      mql?.removeEventListener?.('change', syncMotionPref);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [applyTransform, startLoop, stopLoop]);

  const finishDrag = useCallback(
    (cancelled: boolean) => {
      if (!draggingRef.current) return;
      const el = discRef.current;
      const pointerId = activePointerIdRef.current;
      if (el && pointerId !== null && el.hasPointerCapture?.(pointerId)) {
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          // ignore if capture already released
        }
      }

      draggingRef.current = false;
      activePointerIdRef.current = null;
      setIsDragging(false);

      if (reducedMotionRef.current) {
        velocityRef.current = 0;
        stopLoop();
        return;
      }

      // If pointer paused before release (> 90ms idle) or drag was cancelled, avoid phantom flick velocity
      const idleMs = performance.now() - lastPointerTsRef.current;
      const releaseVelocity = cancelled || idleMs > 90 ? 0 : clampVinylVelocity(dragVelocityRef.current);
      velocityRef.current = releaseVelocity;

      if (isPlayingRef.current || Math.abs(velocityRef.current) >= 0.8) {
        startLoop();
      } else {
        velocityRef.current = 0;
        stopLoop();
      }
    },
    [startLoop, stopLoop]
  );

  // Cancel active drag cleanly if browser window loses focus
  useEffect(() => {
    const onBlur = () => {
      if (draggingRef.current) finishDrag(true);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [finishDrag]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Only primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const el = discRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width / 2;

    // Strictly capture interactions inside the circular disc only
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
    if (dist > radius) return;

    e.preventDefault();
    stopLoop();

    centerRef.current = { x: cx, y: cy };
    lastPointerAngleRef.current = pointerAngleDeg(e.clientX, e.clientY, cx, cy);
    lastPointerTsRef.current = performance.now();
    dragVelocityRef.current = 0;
    draggingRef.current = true;
    activePointerIdRef.current = e.pointerId;
    setIsDragging(true);

    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // fallback safely if pointer capture is unsupported
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || activePointerIdRef.current !== e.pointerId) return;

    const { x: cx, y: cy } = centerRef.current;
    // Ignore tiny jitter right at the exact center spindle to avoid erratic atan2 swings
    if (Math.hypot(e.clientX - cx, e.clientY - cy) < 6) return;

    const now = performance.now();
    const nextAngle = pointerAngleDeg(e.clientX, e.clientY, cx, cy);
    const delta = shortestAngleDelta(lastPointerAngleRef.current, nextAngle);

    angleRef.current = normalizeAngle(angleRef.current + delta);
    applyTransform();

    const dtSec = (now - lastPointerTsRef.current) / 1000;
    if (dtSec > 0.002) {
      const instantVelocity = clampVinylVelocity(delta / dtSec);
      // Light exponential smoothing for tactile inertia feel on release
      dragVelocityRef.current = dragVelocityRef.current * 0.45 + instantVelocity * 0.55;
    }

    lastPointerAngleRef.current = nextAngle;
    lastPointerTsRef.current = now;
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    finishDrag(false);
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    finishDrag(true);
  };

  const handleLostPointerCapture = () => {
    if (draggingRef.current) {
      finishDrag(true);
    }
  };

  return (
    <div className="flex items-center justify-center select-none">
      <div className="relative w-[188px] h-[188px] sm:w-[200px] sm:h-[200px] flex items-center justify-center">
        {/* Interactive Rotating Soft-Charcoal Vinyl Disc */}
        <div
          ref={discRef}
          data-vinyl-disc="true"
          data-playing={isPlaying ? 'true' : 'false'}
          data-dragging={isDragging ? 'true' : 'false'}
          role="img"
          aria-label={artworkAlt}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onDragStart={(e) => e.preventDefault()}
          className={`relative w-full h-full rounded-full flex items-center justify-center touch-none select-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          style={{
            background:
              'radial-gradient(circle at 50% 50%, #272c34 0%, #20252d 42%, #1b2027 78%, #252b34 97%, #2f3641 100%)',
            boxShadow:
              '0 4px 14px -4px rgba(15, 23, 42, 0.22), inset 0 0 0 1px rgba(255, 255, 255, 0.08)',
            willChange: 'transform',
          }}
        >
          {/* Fine Concentric Vinyl Grooves */}
          <div
            aria-hidden="true"
            className="absolute inset-[5%] rounded-full pointer-events-none"
            style={{
              background:
                'repeating-radial-gradient(circle at center, rgba(255, 255, 255, 0.048) 0px, rgba(255, 255, 255, 0.048) 0.75px, transparent 1.25px, transparent 4.5px)',
              maskImage: 'radial-gradient(circle, transparent 36%, black 38%, black 98%, transparent 100%)',
              WebkitMaskImage:
                'radial-gradient(circle, transparent 36%, black 38%, black 98%, transparent 100%)',
            }}
          />

          {/* Subtle Inner Groove Border */}
          <div
            aria-hidden="true"
            className="absolute inset-[27%] rounded-full border border-white/[0.06] pointer-events-none"
          />

          {/* Circular Center Artwork Label (Track artwork -> Playlist artwork fallback) */}
          <div
            className="relative w-[40%] h-[40%] rounded-full overflow-hidden flex items-center justify-center pointer-events-none"
            style={{
              background: '#2c333d',
              boxShadow: '0 0 0 2.5px #1d2229, inset 0 0 0 1px rgba(255, 255, 255, 0.1)',
            }}
          >
            {resolvedArtwork ? (
              <img
                src={resolvedArtwork}
                alt=""
                aria-hidden="true"
                draggable={false}
                onError={() => setImgFailedUrl(resolvedArtwork)}
                className="w-full h-full object-cover select-none pointer-events-none"
              />
            ) : (
              <Disc3 className="w-7 h-7 text-slate-300/70" aria-hidden="true" />
            )}
          </div>

          {/* Subtle Center Spindle */}
          <div
            aria-hidden="true"
            className="absolute w-3 h-3 rounded-full pointer-events-none"
            style={{
              background: '#1c2128',
              boxShadow: '0 0 0 1.5px rgba(255, 255, 255, 0.18)',
            }}
          />
        </div>

        {/* Very Soft Non-Rotating Satin Sheen (low gloss, subtle realism) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background:
              'conic-gradient(from 38deg at 50% 50%, transparent 0deg, rgba(255, 255, 255, 0.045) 26deg, transparent 58deg, transparent 190deg, rgba(255, 255, 255, 0.03) 216deg, transparent 248deg)',
            maskImage: 'radial-gradient(circle, transparent 36%, black 38%, black 100%)',
            WebkitMaskImage: 'radial-gradient(circle, transparent 36%, black 38%, black 100%)',
          }}
        />
      </div>
    </div>
  );
}
