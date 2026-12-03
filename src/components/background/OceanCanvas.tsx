import { useEffect, useRef } from 'react';

interface OceanCanvasProps {
  night: boolean;
  motionEnabled: boolean;
  dprCap?: number;
  variant?: 'background' | 'shelf';
  className?: string;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const r = Math.round(lerp(c1[0], c2[0], t));
  const g = Math.round(lerp(c1[1], c2[1], t));
  const b = Math.round(lerp(c1[2], c2[2], t));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Calm, low-detail procedural 2D Ocean Canvas designed for working views:
 * - Smooth Day <-> Night sky, sun/moon orb & water shimmer reflection
 * - 5 parallax multi-frequency gentle wave layers
 * - Respects motionEnabled, prefers-reduced-motion, dprCap <= 1.5, and document.hidden
 */
export function OceanCanvas({
  night,
  motionEnabled,
  dprCap = 1.5,
  variant = 'background',
  className = '',
}: OceanCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nightTargetRef = useRef(night ? 1 : 0);
  const nightCurrentRef = useRef(night ? 1 : 0);
  const motionRef = useRef(motionEnabled);

  useEffect(() => {
    nightTargetRef.current = night ? 1 : 0;
  }, [night]);

  useEffect(() => {
    motionRef.current = motionEnabled;
  }, [motionEnabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafId = 0;
    let time = 0;
    let lastTs = performance.now();

    // Deterministic star field
    const stars = Array.from({ length: variant === 'shelf' ? 24 : 52 }, (_, i) => ({
      x: ((i * 197.3) % 100) / 100,
      y: ((i * 73.7) % 44) / 100,
      r: 0.7 + ((i * 13) % 10) / 10,
      phase: i * 1.37,
    }));

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const draw = (nowTs: number) => {
      const dt = Math.min(0.05, (nowTs - lastTs) / 1000);
      lastTs = nowTs;

      const allowMotion = motionRef.current && !reducedMotionQuery.matches;
      if (allowMotion) {
        time += dt;
      }

      // Smoothly interpolate night factor
      const target = nightTargetRef.current;
      const diff = target - nightCurrentRef.current;
      if (Math.abs(diff) > 0.002 && allowMotion) {
        nightCurrentRef.current += diff * Math.min(1, dt * 3.5);
      } else {
        nightCurrentRef.current = target;
      }
      const n = nightCurrentRef.current;

      resize();
      const w = canvas.width;
      const h = canvas.height;
      const horizonY = variant === 'shelf' ? h * 0.56 : h * 0.52;

      // 1. Sky Gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, lerpColor([198, 226, 236], [9, 22, 39], n));
      skyGrad.addColorStop(0.6, lerpColor([228, 241, 244], [18, 41, 66], n));
      skyGrad.addColorStop(1, lerpColor([244, 242, 231], [31, 61, 88], n));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 4);

      // 2. Stars (visible as n -> 1)
      if (n > 0.12) {
        for (const s of stars) {
          const twinkle = 0.55 + 0.45 * Math.sin(time * 1.1 + s.phase);
          ctx.fillStyle = `rgba(236, 247, 255, ${(n - 0.1) * 0.72 * twinkle})`;
          ctx.beginPath();
          ctx.arc(s.x * w, s.y * h, s.r * (w / 900 + 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. Sun / Moon Orb
      const orbX = variant === 'shelf' ? w * 0.78 : w * 0.72;
      const orbY = lerp(horizonY * 0.58, horizonY * 0.42, n);
      const orbRadius = Math.min(w, h) * (variant === 'shelf' ? 0.085 : 0.055);
      const glow = ctx.createRadialGradient(orbX, orbY, orbRadius * 0.2, orbX, orbY, orbRadius * 3.2);
      glow.addColorStop(0, n > 0.5 ? 'rgba(230, 244, 255, 0.85)' : 'rgba(255, 249, 226, 0.85)');
      glow.addColorStop(0.35, n > 0.5 ? 'rgba(176, 215, 244, 0.25)' : 'rgba(255, 236, 189, 0.28)');
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = n > 0.5 ? 'rgba(239, 247, 255, 0.92)' : 'rgba(255, 250, 234, 0.92)';
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // 4. Sea Base Fill
      const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      seaGrad.addColorStop(0, lerpColor([144, 195, 209], [20, 49, 74], n));
      seaGrad.addColorStop(0.55, lerpColor([86, 152, 173], [14, 36, 56], n));
      seaGrad.addColorStop(1, lerpColor([48, 108, 130], [9, 24, 39], n));
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // 5. Shimmer Reflection Pillar on Water
      const shimmerCount = variant === 'shelf' ? 7 : 12;
      for (let i = 0; i < shimmerCount; i++) {
        const frac = (i + 0.5) / shimmerCount;
        const y = horizonY + frac * (h - horizonY) * 0.82;
        const sway = Math.sin(time * 0.8 + i * 1.4) * (4 + frac * 10);
        const halfW = (14 + frac * 38) * (w / 1000 + 0.4);
        ctx.fillStyle =
          n > 0.5
            ? `rgba(210, 235, 255, ${(1 - frac * 0.75) * 0.22})`
            : `rgba(255, 249, 224, ${(1 - frac * 0.7) * 0.28})`;
        ctx.beginPath();
        ctx.roundRect(orbX - halfW + sway, y, halfW * 2, Math.max(1.5, 2 + frac * 2.5), 4);
        ctx.fill();
      }

      // 6. Five Parallax Gentle Wave Layers
      const waveLayers: {
        yFrac: number;
        amp: number;
        freq: number;
        speed: number;
        day: [number, number, number];
        night: [number, number, number];
        alpha: number;
      }[] = [
        { yFrac: 0.08, amp: 3.5, freq: 0.004, speed: 0.25, day: [132, 186, 201], night: [22, 53, 79], alpha: 0.7 },
        { yFrac: 0.24, amp: 5.0, freq: 0.0052, speed: -0.32, day: [108, 168, 187], night: [18, 45, 69], alpha: 0.76 },
        { yFrac: 0.44, amp: 6.5, freq: 0.0044, speed: 0.38, day: [84, 147, 168], night: [15, 38, 60], alpha: 0.82 },
        { yFrac: 0.66, amp: 8.0, freq: 0.0036, speed: -0.44, day: [62, 124, 147], night: [12, 31, 50], alpha: 0.88 },
        { yFrac: 0.84, amp: 9.0, freq: 0.003, speed: 0.48, day: [45, 102, 124], night: [9, 24, 40], alpha: 0.94 },
      ];

      const seaH = h - horizonY;
      for (let li = 0; li < waveLayers.length; li++) {
        const layer = waveLayers[li]!;
        const baseY = horizonY + seaH * layer.yFrac;
        const ampScale = variant === 'shelf' ? 0.55 : 0.75;
        ctx.beginPath();
        ctx.moveTo(0, h);
        const stepX = Math.max(8, Math.floor(w / 72));
        for (let x = 0; x <= w + stepX; x += stepX) {
          const y =
            baseY +
            Math.sin(x * layer.freq + time * layer.speed + li * 1.7) * layer.amp * ampScale +
            Math.cos(x * layer.freq * 1.6 - time * layer.speed * 0.65) * layer.amp * 0.35 * ampScale;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        ctx.fillStyle = lerpColor(layer.day, layer.night, n);
        ctx.globalAlpha = layer.alpha;
        ctx.fill();

        // Subtle sunlit/moonlit crest highlight
        ctx.strokeStyle = n > 0.5 ? 'rgba(195, 228, 250, 0.14)' : 'rgba(255, 255, 255, 0.26)';
        ctx.lineWidth = Math.max(1, w / 900);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (!document.hidden && (allowMotion || Math.abs(target - nightCurrentRef.current) > 0.002)) {
        rafId = requestAnimationFrame(draw);
      }
    };

    const start = () => {
      cancelAnimationFrame(rafId);
      lastTs = performance.now();
      rafId = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (!document.hidden) start();
      else cancelAnimationFrame(rafId);
    };

    const ro = new ResizeObserver(() => start());
    ro.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    reducedMotionQuery.addEventListener('change', start);
    start();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMotionQuery.removeEventListener('change', start);
    };
  }, [dprCap, variant, night, motionEnabled]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block w-full h-full ${className}`}
    />
  );
}
