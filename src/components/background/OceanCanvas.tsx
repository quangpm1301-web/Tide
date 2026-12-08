import { useEffect, useRef } from 'react';
import type { TidePalette } from '../../lib/theme';
import { useUiStore } from '../../store/uiStore';
import type { RainMode } from '../../types/models';

type Rgb = [number, number, number];

interface OceanPaletteScene {
  skyTopDay: Rgb;
  skyTopStorm: Rgb;
  skyTopNight: Rgb;
  skyMidDay: Rgb;
  skyMidNight: Rgb;
  skyLowDay: Rgb;
  skyLowNight: Rgb;
  seaTopBgDay: Rgb;
  seaTopDay: Rgb;
  seaTopBgNight: Rgb;
  seaTopNight: Rgb;
  seaMidDay: Rgb;
  seaMidNight: Rgb;
  seaBotDay: Rgb;
  seaBotNight: Rgb;
  mistDay: Rgb;
  mistNight: Rgb;
  wavesDay: [Rgb, Rgb, Rgb, Rgb, Rgb];
  wavesNight: [Rgb, Rgb, Rgb, Rgb, Rgb];
}

const OCEAN_PALETTE_SCENES: Record<TidePalette, OceanPaletteScene> = {
  ocean: {
    skyTopDay: [174, 204, 218],
    skyTopStorm: [122, 150, 168],
    skyTopNight: [9, 22, 39],
    skyMidDay: [206, 224, 232],
    skyMidNight: [18, 41, 66],
    skyLowDay: [228, 233, 228],
    skyLowNight: [30, 60, 88],
    seaTopBgDay: [154, 192, 206],
    seaTopDay: [132, 180, 198],
    seaTopBgNight: [24, 53, 79],
    seaTopNight: [20, 49, 75],
    seaMidDay: [86, 144, 166],
    seaMidNight: [14, 36, 57],
    seaBotDay: [52, 108, 130],
    seaBotNight: [9, 24, 40],
    mistDay: [206, 224, 232],
    mistNight: [22, 48, 74],
    wavesDay: [
      [130, 186, 203],
      [104, 167, 188],
      [80, 146, 169],
      [60, 125, 149],
      [46, 108, 132],
    ],
    wavesNight: [
      [23, 55, 82],
      [19, 47, 72],
      [15, 39, 62],
      [12, 32, 52],
      [9, 25, 42],
    ],
  },
  forest: {
    skyTopDay: [182, 209, 194],
    skyTopStorm: [128, 154, 140],
    skyTopNight: [10, 25, 19],
    skyMidDay: [212, 228, 218],
    skyMidNight: [18, 43, 33],
    skyLowDay: [232, 238, 231],
    skyLowNight: [28, 60, 47],
    seaTopBgDay: [158, 196, 178],
    seaTopDay: [136, 182, 162],
    seaTopBgNight: [23, 55, 42],
    seaTopNight: [19, 48, 36],
    seaMidDay: [92, 144, 122],
    seaMidNight: [14, 39, 29],
    seaBotDay: [56, 108, 88],
    seaBotNight: [9, 26, 19],
    mistDay: [212, 228, 218],
    mistNight: [20, 48, 36],
    wavesDay: [
      [134, 184, 162],
      [108, 164, 141],
      [84, 142, 119],
      [63, 120, 99],
      [48, 102, 83],
    ],
    wavesNight: [
      [23, 58, 44],
      [19, 49, 37],
      [15, 41, 31],
      [12, 33, 25],
      [9, 26, 19],
    ],
  },
  sand: {
    skyTopDay: [224, 212, 194],
    skyTopStorm: [166, 152, 134],
    skyTopNight: [26, 20, 16],
    skyMidDay: [238, 229, 215],
    skyMidNight: [42, 33, 26],
    skyLowDay: [244, 238, 226],
    skyLowNight: [62, 48, 37],
    seaTopBgDay: [208, 190, 166],
    seaTopDay: [192, 172, 148],
    seaTopBgNight: [56, 44, 34],
    seaTopNight: [49, 38, 29],
    seaMidDay: [158, 136, 112],
    seaMidNight: [38, 29, 22],
    seaBotDay: [118, 96, 75],
    seaBotNight: [25, 19, 14],
    mistDay: [238, 229, 215],
    mistNight: [48, 37, 29],
    wavesDay: [
      [194, 174, 149],
      [172, 150, 126],
      [148, 126, 103],
      [126, 104, 82],
      [106, 86, 66],
    ],
    wavesNight: [
      [62, 48, 37],
      [52, 40, 31],
      [43, 33, 25],
      [35, 26, 20],
      [27, 20, 15],
    ],
  },
  lavender: {
    skyTopDay: [198, 192, 224],
    skyTopStorm: [142, 136, 172],
    skyTopNight: [18, 16, 36],
    skyMidDay: [222, 218, 238],
    skyMidNight: [31, 27, 60],
    skyLowDay: [236, 233, 245],
    skyLowNight: [46, 40, 84],
    seaTopBgDay: [178, 170, 212],
    seaTopDay: [160, 152, 198],
    seaTopBgNight: [42, 36, 78],
    seaTopNight: [36, 31, 68],
    seaMidDay: [122, 114, 166],
    seaMidNight: [28, 24, 54],
    seaBotDay: [88, 80, 132],
    seaBotNight: [19, 16, 38],
    mistDay: [222, 218, 238],
    mistNight: [36, 31, 68],
    wavesDay: [
      [162, 154, 202],
      [140, 131, 184],
      [118, 109, 164],
      [98, 89, 144],
      [80, 72, 124],
    ],
    wavesNight: [
      [48, 41, 88],
      [40, 34, 75],
      [33, 28, 63],
      [27, 22, 52],
      [21, 17, 42],
    ],
  },
  coral: {
    skyTopDay: [228, 204, 196],
    skyTopStorm: [168, 142, 136],
    skyTopNight: [29, 18, 22],
    skyMidDay: [241, 224, 218],
    skyMidNight: [48, 30, 36],
    skyLowDay: [246, 236, 231],
    skyLowNight: [68, 42, 50],
    seaTopBgDay: [212, 178, 172],
    seaTopDay: [196, 160, 154],
    seaTopBgNight: [62, 38, 45],
    seaTopNight: [54, 32, 39],
    seaMidDay: [164, 122, 118],
    seaMidNight: [42, 25, 31],
    seaBotDay: [126, 86, 84],
    seaBotNight: [29, 17, 21],
    mistDay: [241, 224, 218],
    mistNight: [52, 32, 39],
    wavesDay: [
      [198, 162, 156],
      [178, 138, 132],
      [156, 116, 112],
      [134, 96, 92],
      [114, 78, 76],
    ],
    wavesNight: [
      [68, 41, 49],
      [58, 35, 42],
      [48, 29, 35],
      [39, 23, 28],
      [31, 18, 22],
    ],
  },
  mono: {
    skyTopDay: [204, 212, 222],
    skyTopStorm: [148, 156, 168],
    skyTopNight: [13, 17, 23],
    skyMidDay: [225, 231, 238],
    skyMidNight: [23, 28, 36],
    skyLowDay: [238, 241, 245],
    skyLowNight: [36, 43, 54],
    seaTopBgDay: [184, 194, 206],
    seaTopDay: [166, 178, 192],
    seaTopBgNight: [33, 40, 50],
    seaTopNight: [28, 34, 43],
    seaMidDay: [126, 138, 154],
    seaMidNight: [21, 26, 33],
    seaBotDay: [88, 100, 116],
    seaBotNight: [14, 18, 23],
    mistDay: [225, 231, 238],
    mistNight: [28, 34, 43],
    wavesDay: [
      [168, 179, 193],
      [144, 156, 172],
      [120, 133, 150],
      [98, 111, 128],
      [78, 91, 108],
    ],
    wavesNight: [
      [42, 49, 60],
      [35, 41, 51],
      [28, 34, 43],
      [23, 28, 36],
      [17, 21, 28],
    ],
  },
};

interface OceanCanvasProps {
  night: boolean;
  motionEnabled: boolean;
  palette?: TidePalette;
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
  palette: paletteProp,
  dprCap = 1.5,
  variant = 'background',
  rainMode = 'off',
  wind = 25,
  className = '',
}: OceanCanvasProps) {
  const storePalette = useUiStore((s) => s.colorPalette);
  const activePalette: TidePalette = paletteProp ?? storePalette;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nightTargetRef = useRef(night ? 1 : 0);
  const nightCurrentRef = useRef(night ? 1 : 0);
  const paletteRef = useRef<TidePalette>(activePalette);
  const motionRef = useRef(motionEnabled);
  const rainModeRef = useRef<RainMode>(rainMode);
  const windRef = useRef(wind);
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    paletteRef.current = activePalette;
    wakeRef.current?.();
  }, [activePalette]);

  useEffect(() => {
    nightTargetRef.current = night ? 1 : 0;
    wakeRef.current?.();
  }, [night]);

  useEffect(() => {
    motionRef.current = motionEnabled;
    wakeRef.current?.();
  }, [motionEnabled]);

  useEffect(() => {
    rainModeRef.current = rainMode;
    wakeRef.current?.();
  }, [rainMode]);

  useEffect(() => {
    windRef.current = wind;
    wakeRef.current?.();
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
    let lastPaintTs = 0;
    let needsPaint = true;
    let frameSeq = 0;
    const effectiveDprCap = variant === 'background' ? Math.min(dprCap, 1.0) : dprCap;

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
      const dpr = Math.min(window.devicePixelRatio || 1, effectiveDprCap);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        needsPaint = true;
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
      const allowMotion = motionRef.current && !reducedMotionQuery.matches;
      const target = nightTargetRef.current;
      const diff = target - nightCurrentRef.current;
      const transitioning = Math.abs(diff) > 0.002;

      // Frame-rate pacing: keeps calm lofi waves silky on 120–240Hz monitors without hammering GPU/backdrop-filter
      const minIntervalMs = transitioning
        ? 16
        : variant === 'relax' && rainModeRef.current !== 'off'
          ? 21
          : 34;

      if (!needsPaint && nowTs - lastPaintTs < minIntervalMs) {
        if (!document.hidden && (allowMotion || transitioning)) {
          rafId = requestAnimationFrame(draw);
        }
        return;
      }

      const dt = Math.min(0.08, (nowTs - lastTs) / 1000);
      lastTs = nowTs;
      lastPaintTs = nowTs;
      needsPaint = false;

      const windFrac = Math.max(0, Math.min(1, windRef.current / 100));
      const speedMul = variant === 'relax' ? 0.78 + windFrac * 1.15 : 1.0;

      if (allowMotion) {
        time += dt;
      }

      if (transitioning && allowMotion) {
        nightCurrentRef.current += diff * Math.min(1, dt * 3.5);
      } else {
        nightCurrentRef.current = target;
      }
      const n = nightCurrentRef.current;
      const activeDrops = getActiveDropCount(rainModeRef.current, time);
      const stormDarken = Math.min(0.28, (activeDrops / 300) * 0.28);

      let w = canvas.width;
      let h = canvas.height;
      if (w <= 1 || h <= 1) {
        resize();
        w = canvas.width;
        h = canvas.height;
      }
      // Subtle lofi vertical breathing of horizon so the whole seascape feels gently afloat
      const horizonBob = allowMotion && variant !== 'shelf' ? Math.sin(time * 0.42) * (h * 0.004) : 0;
      const horizonY =
        (variant === 'shelf' ? h * 0.55 : variant === 'relax' ? h * 0.47 : h * 0.48) + horizonBob;

      // 1. Sky Gradient (palette-adaptive coastal mist in Day mode — zero harsh glare)
      const scene = OCEAN_PALETTE_SCENES[paletteRef.current] ?? OCEAN_PALETTE_SCENES.ocean;
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      const daySkyTop: [number, number, number] = [
        Math.round(lerp(scene.skyTopDay[0], scene.skyTopStorm[0], stormDarken * 2)),
        Math.round(lerp(scene.skyTopDay[1], scene.skyTopStorm[1], stormDarken * 2)),
        Math.round(lerp(scene.skyTopDay[2], scene.skyTopStorm[2], stormDarken * 2)),
      ];
      skyGrad.addColorStop(0, lerpColor(daySkyTop, scene.skyTopNight, n));
      skyGrad.addColorStop(0.58, lerpColor(scene.skyMidDay, scene.skyMidNight, n));
      skyGrad.addColorStop(1, lerpColor(scene.skyLowDay, scene.skyLowNight, n));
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
          ? lerpColor(scene.seaTopBgDay, scene.seaTopBgNight, n)
          : lerpColor(scene.seaTopDay, scene.seaTopNight, n)
      );
      seaGrad.addColorStop(0.52, lerpColor(scene.seaMidDay, scene.seaMidNight, n));
      seaGrad.addColorStop(1, lerpColor(scene.seaBotDay, scene.seaBotNight, n));
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, horizonY, w, seaH);

      // Soft atmospheric sea-mist band across horizon in workspace background so glass cards never show a harsh cut line
      if (variant === 'background') {
        const mistTop = horizonY - h * 0.09;
        const mistBot = horizonY + h * 0.13;
        const horizonMist = ctx.createLinearGradient(0, mistTop, 0, mistBot);
        const mRgb = n > 0.5 ? scene.mistNight : scene.mistDay;
        const mistRgb = `${mRgb[0]}, ${mRgb[1]}, ${mRgb[2]}`;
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
          day: scene.wavesDay[0],
          night: scene.wavesNight[0],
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
          day: scene.wavesDay[1],
          night: scene.wavesNight[1],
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
          day: scene.wavesDay[2],
          night: scene.wavesNight[2],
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
          day: scene.wavesDay[3],
          night: scene.wavesNight[3],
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
          day: scene.wavesDay[4],
          night: scene.wavesNight[4],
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

      (canvas as HTMLCanvasElement & { __tideFrame?: number }).__tideFrame = ++frameSeq;

      if (!document.hidden && (allowMotion || Math.abs(target - nightCurrentRef.current) > 0.002)) {
        rafId = requestAnimationFrame(draw);
      }
    };

    const wake = () => {
      needsPaint = true;
      if (document.hidden) return;
      cancelAnimationFrame(rafId);
      lastTs = performance.now();
      rafId = requestAnimationFrame(draw);
    };

    const start = () => {
      cancelAnimationFrame(rafId);
      resize();
      needsPaint = true;
      lastTs = performance.now();
      // Paint synchronously right after resize() so the 2D canvas is NEVER left blank/transparent-black
      // (prevents WebGL LiquidGlassOverlay from sampling an empty black canvas on resize/tab switch!)
      draw(lastTs);
    };

    wakeRef.current = wake;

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
      wakeRef.current = null;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMotionQuery.removeEventListener('change', start);
    };
  }, [dprCap, variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block w-full h-full ${className}`}
    />
  );
}
