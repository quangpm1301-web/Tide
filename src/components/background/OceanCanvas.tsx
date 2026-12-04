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
 * Procedural 2D Lofi Ocean Canvas:
 * - Soft drifting clouds, sunlit/moonlit shimmer glints, gentle bobbing swells,
 *   and breathing shoreline surf waves (ebb & flow with translucent sea foam).
 * - `relax` adds full weather (5 rain levels, wind tilt, sea-surface splash ripples).
 * - Respects motionEnabled, prefers-reduced-motion, dprCap <= 1.5, and document.hidden.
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
      { length: variant === 'shelf' ? 24 : variant === 'relax' ? 84 : 52 },
      (_, i) => ({
        x: ((i * 61.8034 + 13.7) % 100) / 100,
        y: ((i * 38.1966 + 7.3) % 44) / 100,
        r: 0.65 + ((i * 17) % 10) / 11,
        phase: i * 1.91,
      })
    );

    const clouds = Array.from(
      { length: variant === 'shelf' ? 0 : variant === 'relax' ? 6 : 4 },
      (_, i) => ({
        x: (i * 0.27 + 0.06) % 1.25,
        y: 0.1 + (i % 3) * 0.085,
        w: 0.18 + (i % 3) * 0.075,
        speed: 0.0032 + (i % 4) * 0.0016,
      })
    );

    // Floating lofi water sparkles scattered softly across the sea
    const sparkles = Array.from(
      { length: variant === 'shelf' ? 10 : variant === 'relax' ? 26 : 18 },
      (_, i) => ({
        x: ((i * 73.17 + 11) % 94 + 3) / 100,
        yFrac: 0.12 + ((i * 29.3) % 74) / 100,
        phase: i * 1.37,
        size: 1.4 + (i % 3) * 0.7,
      })
    );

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
      const speedMul = variant === 'relax' ? 0.78 + windFrac * 1.15 : 1.0;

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
      // Subtle lofi vertical breathing of horizon so the whole seascape feels gently afloat
      const horizonBob = allowMotion && variant !== 'shelf' ? Math.sin(time * 0.42) * (h * 0.004) : 0;
      const horizonY =
        (variant === 'shelf' ? h * 0.55 : variant === 'relax' ? h * 0.47 : h * 0.48) + horizonBob;

      // 1. Sky Gradient (soothing coastal mist in Day mode — zero harsh glare)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      const daySkyTop: [number, number, number] = [
        Math.round(lerp(174, 122, stormDarken * 2)),
        Math.round(lerp(204, 150, stormDarken * 2)),
        Math.round(lerp(218, 168, stormDarken * 2)),
      ];
      skyGrad.addColorStop(0, lerpColor(daySkyTop, [9, 22, 39], n));
      skyGrad.addColorStop(0.58, lerpColor([206, 224, 232], [18, 41, 66], n));
      skyGrad.addColorStop(1, lerpColor([228, 233, 228], [30, 60, 88], n));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 8);

      // 2. Stars (twinkling softly at night)
      if (n > 0.12) {
        const starVis = (n - 0.1) * (1 - stormDarken * 1.8);
        if (starVis > 0.04) {
          for (const s of stars) {
            const twinkle = 0.55 + 0.45 * Math.sin(time * 1.15 + s.phase);
            ctx.fillStyle = `rgba(236, 247, 255, ${starVis * 0.75 * twinkle})`;
            ctx.beginPath();
            ctx.arc(s.x * w, s.y * h, s.r * (w / 900 + 0.5), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 3. Soft Drifting Lofi Clouds (Background + Relax)
      for (const c of clouds) {
        if (allowMotion) {
          c.x += c.speed * dt * (variant === 'relax' ? 0.65 + windFrac * 2.1 : 0.85);
          if (c.x > 1.25) c.x = -0.25;
        }
        const cx = c.x * w;
        const cy = c.y * h + Math.sin(time * 0.35 + c.y * 12) * 3;
        const rx = c.w * w * 0.62;
        const ry = rx * 0.22;
        const baseAlpha = variant === 'relax' ? (n > 0.5 ? 0.09 : 0.28) : n > 0.5 ? 0.055 : 0.22;
        const cloudAlpha = baseAlpha + stormDarken * 0.16;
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

      // 4. Sun / Moon Orb
      const orbX = variant === 'shelf' ? w * 0.78 : variant === 'relax' ? w * 0.68 : w * 0.73;
      const orbY = lerp(horizonY * 0.56, horizonY * 0.4, n);
      const orbRadius = Math.min(w, h) * (variant === 'shelf' ? 0.085 : variant === 'relax' ? 0.065 : 0.054);
      const orbOpacity = 1 - stormDarken * 1.3;
      const glow = ctx.createRadialGradient(orbX, orbY, orbRadius * 0.2, orbX, orbY, orbRadius * 3.5);
      glow.addColorStop(
        0,
        n > 0.5 ? `rgba(230, 244, 255, ${0.85 * orbOpacity})` : `rgba(255, 249, 224, ${0.86 * orbOpacity})`
      );
      glow.addColorStop(
        0.35,
        n > 0.5 ? `rgba(176, 215, 244, ${0.26 * orbOpacity})` : `rgba(255, 234, 184, ${0.28 * orbOpacity})`
      );
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle =
        n > 0.5 ? `rgba(239, 247, 255, ${0.92 * orbOpacity})` : `rgba(255, 250, 232, ${0.92 * orbOpacity})`;
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbRadius * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // 5. Sea Base Fill
      const seaH = h - horizonY;
      const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      seaGrad.addColorStop(
        0,
        variant === 'background'
          ? lerpColor([154, 192, 206], [24, 53, 79], n)
          : lerpColor([132, 180, 198], [20, 49, 75], n)
      );
      seaGrad.addColorStop(0.52, lerpColor([86, 144, 166], [14, 36, 57], n));
      seaGrad.addColorStop(1, lerpColor([52, 108, 130], [9, 24, 40], n));
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, horizonY, w, seaH);

      // Soft atmospheric sea-mist band across horizon in workspace background so glass cards never show a harsh cut line
      if (variant === 'background') {
        const mistTop = horizonY - h * 0.09;
        const mistBot = horizonY + h * 0.13;
        const horizonMist = ctx.createLinearGradient(0, mistTop, 0, mistBot);
        const mistRgb = n > 0.5 ? '22, 48, 74' : '206, 224, 232';
        horizonMist.addColorStop(0, `rgba(${mistRgb}, 0)`);
        horizonMist.addColorStop(0.45, `rgba(${mistRgb}, ${n > 0.5 ? 0.55 : 0.62})`);
        horizonMist.addColorStop(0.65, `rgba(${mistRgb}, ${n > 0.5 ? 0.36 : 0.4})`);
        horizonMist.addColorStop(1, `rgba(${mistRgb}, 0)`);
        ctx.fillStyle = horizonMist;
        ctx.fillRect(0, mistTop, w, mistBot - mistTop);
      }

      // 6. Sun/Moon Reflection Pillar on Gently Swaying Water
      const shimmerCount = variant === 'shelf' ? 7 : variant === 'relax' ? 18 : 14;
      for (let i = 0; i < shimmerCount; i++) {
        const frac = (i + 0.5) / shimmerCount;
        const y = horizonY + frac * seaH * 0.82;
        const sway = Math.sin(time * 0.95 * speedMul + i * 1.35) * (6 + frac * 18);
        const halfW = (14 + frac * 46) * (w / 1000 + 0.42);
        const pulse = 0.78 + 0.22 * Math.sin(time * 1.4 + i * 0.9);
        ctx.fillStyle =
          n > 0.5
            ? `rgba(210, 235, 255, ${(1 - frac * 0.72) * 0.24 * orbOpacity * pulse})`
            : `rgba(255, 249, 224, ${(1 - frac * 0.68) * 0.32 * orbOpacity * pulse})`;
        ctx.beginPath();
        ctx.roundRect(orbX - halfW + sway, y, halfW * 2, Math.max(1.8, 2.2 + frac * 2.6), 4);
        ctx.fill();
      }

      // 7. Five Lofi Parallax Rolling Swells + Breathing Shore-Wash Foam
      const waveLayers: {
        yFrac: number;
        ampFrac: number;
        freq: number;
        speed: number;
        bobSpeed: number;
        bobFrac: number;
        day: [number, number, number];
        night: [number, number, number];
        alpha: number;
        foam: boolean;
      }[] = [
        {
          yFrac: 0.08,
          ampFrac: 0.015,
          freq: 0.0038,
          speed: 0.42,
          bobSpeed: 0.55,
          bobFrac: 0.008,
          day: [130, 186, 203],
          night: [23, 55, 82],
          alpha: 0.72,
          foam: false,
        },
        {
          yFrac: 0.24,
          ampFrac: 0.021,
          freq: 0.0046,
          speed: -0.52,
          bobSpeed: 0.62,
          bobFrac: 0.012,
          day: [104, 167, 188],
          night: [19, 47, 72],
          alpha: 0.78,
          foam: false,
        },
        {
          yFrac: 0.44,
          ampFrac: 0.026,
          freq: 0.0039,
          speed: 0.64,
          bobSpeed: 0.52,
          bobFrac: 0.016,
          day: [80, 146, 169],
          night: [15, 39, 62],
          alpha: 0.84,
          foam: false,
        },
        {
          yFrac: 0.65,
          ampFrac: 0.032,
          freq: 0.0032,
          speed: -0.74,
          bobSpeed: 0.48,
          bobFrac: 0.024,
          day: [60, 125, 149],
          night: [12, 32, 52],
          alpha: 0.9,
          foam: true,
        },
        {
          yFrac: 0.83,
          ampFrac: 0.036,
          freq: 0.0026,
          speed: 0.82,
          bobSpeed: 0.42,
          bobFrac: 0.032,
          day: [46, 108, 132],
          night: [9, 25, 42],
          alpha: 0.95,
          foam: true,
        },
      ];

      const ampScale =
        variant === 'shelf' ? 0.68 : variant === 'relax' ? 1.0 + windFrac * 0.9 : 1.08;
      const stepX = Math.max(8, Math.floor(w / 76));

      for (let li = 0; li < waveLayers.length; li++) {
        const layer = waveLayers[li]!;
        // Shore-wash ebb & flow: lower waves slowly glide inward & recede like lapping surf
        const ebbFlow = Math.sin(time * layer.bobSpeed * speedMul + li * 1.45);
        const baseY = horizonY + seaH * (layer.yFrac + ebbFlow * layer.bobFrac);
        const amp = Math.max(4, seaH * layer.ampFrac * ampScale);

        const pts: { x: number; y: number }[] = [];
        for (let x = 0; x <= w + stepX; x += stepX) {
          const y =
            baseY +
            Math.sin(x * layer.freq + time * layer.speed * speedMul + li * 1.7) * amp +
            Math.cos(x * layer.freq * 1.65 - time * layer.speed * speedMul * 0.62 + li) * amp * 0.36 +
            Math.sin(x * layer.freq * 0.52 + time * 0.38 * speedMul) * amp * 0.24;
          pts.push({ x, y });
        }

        // Fill wave body
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (const p of pts) ctx.lineTo(p.x, p.y);
        ctx.lineTo(w, h);
        ctx.closePath();

        ctx.fillStyle = lerpColor(layer.day, layer.night, n);
        ctx.globalAlpha = layer.alpha;
        ctx.fill();

        // Crisp water crest highlight
        ctx.beginPath();
        for (let pi = 0; pi < pts.length; pi++) {
          const p = pts[pi]!;
          if (pi === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        const foamBoost = layer.foam ? 0.5 + 0.5 * Math.max(0, -ebbFlow) : 0;
        const crestAlpha =
          n > 0.5
            ? 0.16 + foamBoost * 0.18
            : 0.34 + foamBoost * 0.28;
        ctx.strokeStyle =
          n > 0.5
            ? `rgba(196, 232, 252, ${crestAlpha})`
            : `rgba(255, 255, 255, ${crestAlpha})`;
        ctx.lineWidth = Math.max(1.2, (layer.foam ? 2.4 : 1.3) * (w / 1000 + 0.45));
        ctx.stroke();

        // Translucent shoreline foam lace on the 2 nearest waves as they wash in
        if (layer.foam && variant !== 'shelf') {
          const ribbonDepth = Math.max(6, seaH * (0.022 + foamBoost * 0.026));
          ctx.beginPath();
          for (let pi = 0; pi < pts.length; pi++) {
            const p = pts[pi]!;
            if (pi === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          for (let pi = pts.length - 1; pi >= 0; pi--) {
            const p = pts[pi]!;
            const lace = Math.sin(p.x * 0.018 - time * 1.1 + li) * 3.5;
            ctx.lineTo(p.x, p.y + ribbonDepth + lace);
          }
          ctx.closePath();
          const foamGrad = ctx.createLinearGradient(0, baseY - amp, 0, baseY + ribbonDepth + amp);
          foamGrad.addColorStop(
            0,
            n > 0.5
              ? `rgba(186, 228, 250, ${0.14 + foamBoost * 0.12})`
              : `rgba(255, 255, 255, ${0.32 + foamBoost * 0.22})`
          );
          foamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = foamGrad;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 8. Gentle Lofi Water Sparkles drifting on swells
      for (const sp of sparkles) {
        const twinkle = Math.max(0, Math.sin(time * 1.35 * speedMul + sp.phase));
        if (twinkle < 0.2) continue;
        const sx = sp.x * w + Math.sin(time * 0.5 + sp.phase) * 8;
        const sy = horizonY + sp.yFrac * seaH + Math.cos(time * 0.8 + sp.phase) * 3;
        const alpha = (twinkle - 0.2) * (n > 0.5 ? 0.36 : 0.45) * orbOpacity;
        ctx.fillStyle = n > 0.5 ? `rgba(218, 240, 255, ${alpha})` : `rgba(255, 252, 236, ${alpha})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, sp.size * (w / 950 + 0.6), sp.size * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 9. Rain & Sea-Surface Ripples (Relax Mode)
      if (activeDrops > 0) {
        const slantX = (windFrac - 0.12) * 0.38;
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
                  y: horizonY + Math.random() * seaH,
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
