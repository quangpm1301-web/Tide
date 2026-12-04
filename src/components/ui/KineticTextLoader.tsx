import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes } from 'react';
import { useI18n } from '../../lib/i18n';

export interface KineticTextLoaderProps extends HTMLAttributes<HTMLDivElement> {
  text?: string;
  caption?: string;
}

/**
 * Vengeance UI Kinetic Text Loader adapted for Tide:
 * - Pure CSS @keyframes (zero external animation library, offline PWA safe).
 * - Dynamically measures the exact horizontal span between 'L' and 'ı' so the
 *   bouncing dot lands dead-on in Tide's Plus Jakarta Sans typography.
 * - Accessible indeterminate <progress> + role="status" and full reduced-motion safety.
 */
export function KineticTextLoader({
  className = '',
  text = 'Loading',
  caption,
  ...props
}: KineticTextLoaderProps) {
  const letters = text.split('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const firstLetterRef = useRef<HTMLSpanElement>(null);
  const iLetterRef = useRef<HTMLSpanElement>(null);
  const [geom, setGeom] = useState({ pivotX: 85, pivotY: 40, radius: 80 });

  useLayoutEffect(() => {
    const measure = () => {
      const wrap = wrapRef.current;
      const lEl = firstLetterRef.current;
      const iEl = iLetterRef.current;
      if (!wrap || !lEl || !iEl) return;

      const wrapRect = wrap.getBoundingClientRect();
      const lRect = lEl.getBoundingClientRect();
      const iRect = iEl.getBoundingClientRect();
      if (wrapRect.width === 0 || lRect.width === 0 || iRect.width === 0) return;

      // Measure inside unscaled coordinate space by normalizing against wrap scale if needed
      const scale = wrap.offsetWidth > 0 ? wrapRect.width / wrap.offsetWidth : 1;
      const xL = (lRect.left - wrapRect.left) / scale + (lRect.width / scale) * 0.22;
      const xI = (iRect.left - wrapRect.left) / scale + (iRect.width / scale) * 0.42;
      const yMid = (iRect.top - wrapRect.top) / scale + (iRect.height / scale) * 0.43;

      const nextRadius = Math.max(24, (xI - xL) / 2);
      const nextPivotX = (xL + xI) / 2;

      setGeom({
        pivotX: Number(nextPivotX.toFixed(1)),
        pivotY: Number(yMid.toFixed(1)),
        radius: Number(nextRadius.toFixed(1)),
      });
    };

    measure();
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [text]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`relative flex flex-col items-center justify-center select-none ${className}`}
      {...props}
    >
      <progress aria-label={caption ?? text} className="sr-only" />

      <div className="scale-75 sm:scale-90 lg:scale-100">
        <div
          ref={wrapRef}
          aria-hidden="true"
          className="relative inline-block"
          style={{ '--ktl-radius': `${geom.radius}px` } as CSSProperties}
        >
          {/* The arcing dot */}
          <div
            className="tide-ktl-dot absolute z-10 w-[6.5px] h-[6.5px] rounded-full"
            style={{
              left: `${geom.pivotX - 3.25}px`,
              top: `${geom.pivotY - 3.25}px`,
              backgroundColor: 'currentColor',
              boxShadow: '0 0 10px color-mix(in srgb, var(--accent-teal) 55%, transparent)',
            }}
          />

          <p className="relative m-0 whitespace-nowrap font-light text-[3.5rem] sm:text-[3.75rem] leading-[1.2] tracking-[7px] text-current">
            {letters.map((char, index) => {
              if (index === 0 && char.toUpperCase() === 'L') {
                return (
                  <span
                    key={index}
                    ref={firstLetterRef}
                    className="tide-ktl-l inline-block relative"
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
                    className="tide-ktl-i inline-block relative"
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
        </div>
      </div>

      {caption && (
        <div
          className="mt-3 text-[0.875rem] font-medium tracking-[0.02em]"
          style={{ color: 'var(--muted)' }}
        >
          {caption}
        </div>
      )}
    </div>
  );
}

/**
 * Full-viewport theme-matched opening screen displaying KineticTextLoader
 * while Tide boots or transitions from /welcome -> /.
 */
export function TideOpeningScreen({
  fadingOut = false,
  overlay = false,
}: {
  fadingOut?: boolean;
  overlay?: boolean;
}) {
  const { pick } = useI18n();
  const [isNight, setIsNight] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme') === 'night'
      : false
  );

  useEffect(() => {
    setIsNight(document.documentElement.getAttribute('data-theme') === 'night');
  }, []);

  return (
    <div
      className={`${
        overlay ? 'fixed inset-0 z-[90]' : 'min-h-dvh'
      } flex items-center justify-center transition-opacity duration-300 ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        background: isNight
          ? 'radial-gradient(circle at 50% 42%, #122a42 0%, #0b1929 72%)'
          : 'radial-gradient(circle at 50% 42%, #eef7fa 0%, #d8ebf0 72%)',
        color: isNight ? '#f2f7fa' : '#0f1d24',
      }}
    >
      <KineticTextLoader
        text="Loading"
        caption={pick('Đang mở Tide...', 'Opening Tide...')}
      />
    </div>
  );
}
