import { useEffect, useRef } from 'react';
import type { RainMode } from '../../types/models';

interface OceanCanvasProps {
  night: boolean;
  motionEnabled: boolean;
  dprCap?: number;
  variant?: 'background' | 'shelf' | 'relax';
  rainMode?: RainMode;
  wind?: number; // 0..100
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

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

/**
 * Procedural 2D Ocean Canvas:
 * - `background` / `shelf`: calm low-detail working views
 * - `relax`: full-bleed Ocean Sanctuary with drifting mist clouds, wind-reactive waves,
 *   5 Rain Modes (off, drizzle, moderate, heavy, random), and sea-surface splash ripples
 * - Respects motionEnabled, prefers-reduced-motion, dprCap <= 1.5, and document.hidden
 */
export function OceanCanvas({
  night,
  motionEnabled,
  dprCap = 1.5,
  variant = 'background',
  rainMode = 'off',
  wind = 25,
  className = '',
}: OceanCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nightTargetRef = useRef(night ? 1 : 0);
  const nightCurrentRef = useRef(night ? 1 : 0);
  const motionRef = useRef(motionEnabled);
  const rainModeRef = useRef<RainMode>(rainMode);
  const windRef = useRef(wind);

  useEffect(() => {
    nightTargetRef.current = night ? 1 : 0;
  }, [night]);

  useEffect(() => {
    motionRef.current = motionEnabled;
  }, [motionEnabled]);

  useEffect(() => {
    rainModeRef.current = rainMode;
  }, [rainMode]);

  useEffect(() => {
    windRef.current = wind;
  }, [wind]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafId = 0;
    let time = 0;
    let lastTs = performance.now();

    const stars = Array.from(
      { length: variant === 'shelf' ? 24 : variant === 'relax' ? 76 : 48 },
      (_, i) => ({
        x: ((i * 61.8034 + 13.7) % 100) / 100,
        y: ((i * 38.1966 + 7.3) % 44) / 100,
        r: 0.65 + ((i * 17) % 10) / 11,
        phase: i * 1.91,
      })
    );

    const clouds = Array.from({ length: variant === 'relax' ? 5 : 0 }, (_, i) => ({
      x: (i * 0.24 + 0.08) % 1.2,
      y: 0.12 + (i % 3) * 0.09,
      w: 0.18 + (i % 3) * 0.07,
      speed: 0.004 + (i % 4) * 0.002,
    }));

    // Deterministic pool of 300 raindrops (we draw active slice based on rainMode)
    const drops: RainDrop[] = Array.from({ length: variant === 'relax' ? 300 : 0 }, (_, i) => ({
      x: ((i * 97.13) % 100) / 100,
      y: ((i * 53.71) % 100) / 100,
      len: 10 + (i % 14),
      speed: 0.65 + ((i * 19) % 45) / 100,
      alpha: 0.16 + ((i * 7) % 35) / 100,
    }));

    const ripples: Ripple[] = [];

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

    const getActiveDropCount = (mode: RainMode, t: number): number => {
      if (variant !== 'relax') return 0;
      switch (mode) {
        case 'off':
          return 0;
        case 'drizzle':
          return 65;
        case 'moderate':
          return 155;
        case 'heavy':
          return 290;
        case 'random': {
          const wave = 0.5 + 0.5 * Math.sin(t * 0.34);
          return Math.round(40 + wave * 220);
        }
      }
    };

    const draw = (nowTs: number) => {
      const dt = Math.min(0.05, (nowTs - lastTs) / 1000);
      lastTs = nowTs;

      const allowMotion = motionRef.current && !reducedMotionQuery.matches;
      const windFrac = Math.max(0, Math.min(1, windRef.current / 100));
      const speedMul = variant === 'relax' ? 0.75 + windFrac * 1.15 : 1;

      if (allowMotion) {
        time += dt;
      }

      const target = nightTargetRef.current;
      const diff = target - nightCurrentRef.current;
      if (Math.abs(diff) > 0.002 && allowMotion) {
        nightCurrentRef.current += diff * Math.min(1, dt * 3.5);
      } else {
        nightCurrentRef.current = target;
      }
      const n = nightCurrentRef.current;
      const activeDrops = getActiveDropCount(rainModeRef.current, time);
      const stormDarken = Math.min(0.28, (activeDrops / 300) * 0.28);

      resize();
      const w = canvas.width;
      const h = canvas.height;
      const horizonY = variant === 'shelf' ? h * 0.56 : variant === 'relax' ? h * 0.48 : h * 0.52;

      // 1. Sky Gradient (subtle atmospheric darkening during heavy rain)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      const daySkyTop: [number, number, number] = [
        Math.round(lerp(198, 134, stormDarken * 2)),
        Math.round(lerp(226, 162, stormDarken * 2)),
        Math.round(lerp(236, 178, stormDarken * 2)),
      ];
      skyGrad.addColorStop(0, lerpColor(daySkyTop, [9, 22, 39], n));
      skyGrad.addColorStop(0.6, lerpColor([228, 241, 244], [18, 41, 66], n));
      skyGrad.addColorStop(1, lerpColor([244, 242, 231], [31, 61, 88], n));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 4);

      // 2. Stars (visible as n -> 1, dimmed under heavy rain)
      if (n > 0.12) {
        const starVis = (n - 0.1) * (1 - stormDarken * 1.8);
        if (starVis > 0.04) {
          for (const s of stars) {
            const twinkle = 0.55 + 0.45 * Math.sin(time * 1.1 + s.phase);
            ctx.fillStyle = `rgba(236, 247, 255, ${starVis * 0.72 * twinkle})`;
            ctx.beginPath();
            ctx.arc(s.x * w, s.y * h, s.r * (w / 900 + 0.5), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 3. Soft Drifting Mist Clouds (Relax mode — painterly radial gradients)
      if (variant === 'relax') {
        for (const c of clouds) {
          if (allowMotion) {
            c.x += c.speed * dt * (0.6 + windFrac * 2.2);
            if (c.x > 1.25) c.x = -0.25;
          }
          const cx = c.x * w;
          const cy = c.y * h;
          const rx = c.w * w * 0.65;
          const ry = rx * 0.24;
          const cloudAlpha = n > 0.5 ? 0.08 + stormDarken * 0.14 : 0.28 + stormDarken * 0.22;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1, ry / Math.max(1, rx));
          const mist = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
          mist.addColorStop(
            0,
            n > 0.5 ? `rgba(148, 188, 218, ${cloudAlpha})` : `rgba(255, 255, 255, ${cloudAlpha})`
          );
          mist.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = mist;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 4. Sun / Moon Orb
      const orbX = variant === 'shelf' ? w * 0.78 : variant === 'relax' ? w * 0.68 : w * 0.72;
      const orbY = lerp(horizonY * 0.58, horizonY * 0.42, n);
      const orbRadius = Math.min(w, h) * (variant === 'shelf' ? 0.085 : variant === 'relax' ? 0.065 : 0.055);
      const orbOpacity = 1 - stormDarken * 1.3;
      const glow = ctx.createRadialGradient(orbX, orbY, orbRadius * 0.2, orbX, orbY, orbRadius * 3.4);
      glow.addColorStop(0, n > 0.5 ? `rgba(230, 244, 255, ${0.85 * orbOpacity})` : `rgba(255, 249, 226, ${0.85 * orbOpacity})`);
      glow.addColorStop(0.35, n > 0.5 ? `rgba(176, 215, 244, ${0.25 * orbOpacity})` : `rgba(255, 236, 189, ${0.28 * orbOpacity})`);
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 3.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = n > 0.5 ? `rgba(239, 247, 255, ${0.92 * orbOpacity})` : `rgba(255, 250, 234, ${0.92 * orbOpacity})`;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // 5. Sea Base Fill
      const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      seaGrad.addColorStop(0, lerpColor([144, 195, 209], [20, 49, 74], n));
      seaGrad.addColorStop(0.55, lerpColor([86, 152, 173], [14, 36, 56], n));
      seaGrad.addColorStop(1, lerpColor([48, 108, 130], [9, 24, 39], n));
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // 6. Shimmer Reflection Pillar on Water
      const shimmerCount = variant === 'shelf' ? 7 : variant === 'relax' ? 16 : 12;
      for (let i = 0; i < shimmerCount; i++) {
        const frac = (i + 0.5) / shimmerCount;
        const y = horizonY + frac * (h - horizonY) * 0.84;
        const sway = Math.sin(time * 0.85 * speedMul + i * 1.4) * (4 + frac * 12);
        const halfW = (14 + frac * 42) * (w / 1000 + 0.4);
        ctx.fillStyle =
          n > 0.5
            ? `rgba(210, 235, 255, ${(1 - frac * 0.75) * 0.24 * orbOpacity})`
            : `rgba(255, 249, 224, ${(1 - frac * 0.7) * 0.3 * orbOpacity})`;
        ctx.beginPath();
        ctx.roundRect(orbX - halfW + sway, y, halfW * 2, Math.max(1.5, 2 + frac * 2.5), 4);
        ctx.fill();
      }

      // 7. Five Parallax Gentle Wave Layers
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
        const ampScale =
          variant === 'shelf' ? 0.55 : variant === 'relax' ? 0.85 + windFrac * 0.95 : 0.75;
        ctx.beginPath();
        ctx.moveTo(0, h);
        const stepX = Math.max(8, Math.floor(w / 72));
        for (let x = 0; x <= w + stepX; x += stepX) {
          const y =
            baseY +
            Math.sin(x * layer.freq + time * layer.speed * speedMul + li * 1.7) * layer.amp * ampScale +
            Math.cos(x * layer.freq * 1.6 - time * layer.speed * speedMul * 0.65) * layer.amp * 0.35 * ampScale;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        ctx.fillStyle = lerpColor(layer.day, layer.night, n);
        ctx.globalAlpha = layer.alpha;
        ctx.fill();

        ctx.strokeStyle = n > 0.5 ? 'rgba(195, 228, 250, 0.16)' : 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = Math.max(1, w / 900);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 8. Rain & Sea-Surface Ripples (Relax Mode)
      if (activeDrops > 0) {
        const slantX = (windFrac - 0.12) * 0.38; // wind tilts raindrops cleanly
        ctx.strokeStyle = n > 0.5 ? 'rgba(210, 236, 255, 0.55)' : 'rgba(255, 255, 255, 0.62)';
        ctx.lineWidth = Math.max(1, w / 1100);
        ctx.beginPath();

        for (let i = 0; i < activeDrops; i++) {
          const d = drops[i]!;
          if (allowMotion) {
            d.y += d.speed * dt * (1.1 + windFrac * 0.45);
            d.x += slantX * d.speed * dt;
            if (d.y > 1) {
              if (ripples.length < 28 && Math.random() < 0.22) {
                ripples.push({
                  x: d.x * w,
                  y: horizonY + Math.random() * (h - horizonY),
                  r: 2,
                  maxR: 12 + Math.random() * 14,
                  alpha: 0.42,
                });
              }
              d.y = -0.04;
              d.x = Math.random();
            }
            if (d.x > 1.05) d.x = -0.05;
            if (d.x < -0.05) d.x = 1.05;
          }
          const px = d.x * w;
          const py = d.y * h;
          const dropLen = d.len * (w / 1000 + 0.6);
          ctx.moveTo(px, py);
          ctx.lineTo(px + slantX * dropLen * 2.2, py + dropLen);
        }
        ctx.stroke();

        // Surface splash ripples on the sea
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i]!;
          if (allowMotion) {
            rp.r += dt * 26;
            rp.alpha -= dt * 0.65;
          }
          if (rp.alpha <= 0 || rp.r >= rp.maxR) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.strokeStyle =
            n > 0.5
              ? `rgba(210, 236, 255, ${rp.alpha})`
              : `rgba(255, 255, 255, ${rp.alpha * 1.1})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.28, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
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
  }, [dprCap, variant, night, motionEnabled, rainMode, wind]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block w-full h-full ${className}`}
    />
  );
}
