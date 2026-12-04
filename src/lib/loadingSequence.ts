export type LoadingStage =
  | 'kinetic_wait'
  | 'particle_morph'
  | 'logo_hold'
  | 'revealing'
  | 'done';

export interface KineticGeometry {
  /** Exact visual center X of the vertical stem of 'L' */
  xL: number;
  /** Exact landing Y right on top of the cap of 'L' */
  yL: number;
  /** Exact native tittle center X above dotless 'ı' */
  xI: number;
  /** Exact native tittle center Y above dotless 'ı' */
  yI: number;
  /** Dot diameter matching the rendered font's native 'i' tittle */
  dotSize: number;
  /** Graceful vertical lift above the higher endpoint */
  arcHeight: number;
}

export interface KineticPose {
  dotX: number;
  dotY: number;
  dotScaleX: number;
  dotScaleY: number;
  lScaleY: number;
  iScaleY: number;
}

export interface SampledPoint {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  a: number;
  /** 0 = headline ("Loading"), 1 = caption ("Đang mở Tide...") */
  lineIndex?: number;
}

export interface MorphParticle {
  sx: number;
  sy: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  sr: number;
  sg: number;
  sb: number;
  sa: number;
  tr: number;
  tg: number;
  tb: number;
  ta: number;
  /** Delay in ms before this particle detaches as the tidal wave crosses sx */
  delayMs: number;
  /** Flight duration in ms from detachment to exact lock-in on target */
  flightMs: number;
  baseRadius: number;
  /** Gentle organic buoyancy phase */
  wavePhase: number;
}

export interface ParticleFrameState {
  x: number;
  y: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  detached: boolean;
  progress: number;
}

export const KINETIC_CYCLE_MS = 1120;
export const MORPH_SWEEP_MS = 320;
export const MORPH_FLIGHT_MIN_MS = 640;
export const MORPH_FLIGHT_MAX_MS = 820;
export const MORPH_LOCKIN_START_RATIO = 0.82;
export const LOGO_HOLD_MS = 400;
export const REVEAL_FALLBACK_MS = 440;
export const REDUCED_WAIT_MIN_MS = 220;
export const REDUCED_HOLD_MS = 360;

export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function easeInOutSine(t: number): number {
  const x = clamp01(t);
  return -(Math.cos(Math.PI * x) - 1) / 2;
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

/**
 * Evaluates a damped tactile bounce pulse centered right after an impact moment.
 * Returns scaleY around 1.0 (compresses subtly on contact, rebounds smoothly, settles cleanly to 1.0).
 */
function impactSquash(phaseAfterImpact: number, depth: number): number {
  if (phaseAfterImpact < 0 || phaseAfterImpact > 0.28) return 1;
  const u = phaseAfterImpact / 0.28;
  // Smooth damped sine impulse: dip -> slight overshoot -> settle at 1.0
  const envelope = Math.pow(1 - u, 1.85);
  const wave = Math.sin(u * Math.PI * 2.1);
  return 1 - depth * envelope * wave;
}

/**
 * Computes exact sub-pixel dot coordinates and letter squash/stretch for cycleT in [0, 1].
 * - At cycleT = 0.0: dot rests dead-center on (xI, yI) (native 'i' tittle).
 * - At cycleT = 0.5: dot lands dead-center on (xL, yL) (top of 'L' stem), compressing 'L'.
 * - At cycleT = 1.0: dot lands dead-center back on (xI, yI) with 0.0px error, settling 'ı'.
 */
export function evaluateKineticCycle(cycleT: number, geom: KineticGeometry): KineticPose {
  const t = clamp01(cycleT);
  const { xL, yL, xI, yI, arcHeight } = geom;

  let dotX: number;
  let dotY: number;
  let dotScaleX = 1;
  let dotScaleY = 1;

  if (t <= 0.5) {
    // Arc 1: 'ı' -> 'L'
    const u = t / 0.5;
    const horiz = easeInOutSine(u);
    const lift = Math.sin(Math.PI * u);
    dotX = xI + (xL - xI) * horiz;
    dotY = yI + (yL - yI) * horiz - arcHeight * lift;

    // Subtle squash right at takeoff (u ~ 0) and landing on L (u ~ 1), gentle stretch mid-arc
    if (u < 0.09) {
      const k = 1 - u / 0.09;
      dotScaleX = 1 + 0.14 * k;
      dotScaleY = 1 - 0.14 * k;
    } else if (u > 0.91) {
      const k = (u - 0.91) / 0.09;
      dotScaleX = 1 + 0.16 * k;
      dotScaleY = 1 - 0.16 * k;
    } else {
      const stretch = Math.sin(Math.PI * u) * 0.09;
      dotScaleX = 1 - stretch * 0.5;
      dotScaleY = 1 + stretch;
    }
  } else {
    // Arc 2: 'L' -> 'ı' (returns dead-on native tittle destination)
    const u = (t - 0.5) / 0.5;
    const horiz = easeInOutSine(u);
    const lift = Math.sin(Math.PI * u);
    dotX = xL + (xI - xL) * horiz;
    dotY = yL + (yI - yL) * horiz - arcHeight * lift;

    if (u < 0.09) {
      const k = 1 - u / 0.09;
      dotScaleX = 1 + 0.16 * k;
      dotScaleY = 1 - 0.16 * k;
    } else if (u > 0.92) {
      const k = (u - 0.92) / 0.08;
      // Settles cleanly back to 1.0 right at u = 1.0 (no abrupt pop on rest)
      const contact = Math.sin(Math.PI * k);
      dotScaleX = 1 + 0.12 * contact;
      dotScaleY = 1 - 0.12 * contact;
    } else {
      const stretch = Math.sin(Math.PI * u) * 0.09;
      dotScaleX = 1 - stretch * 0.5;
      dotScaleY = 1 + stretch;
    }
  }

  // 'L' reacts right when dot arrives at t = 0.5
  const lScaleY = t >= 0.485 ? impactSquash(t - 0.485, 0.24) : 1;

  // 'ı' reacts right as dot launches (t ~ 0) and softens subtly on landing at t ~ 0.98
  const iLaunch = impactSquash(t, 0.14);
  const iLand = t >= 0.96 ? 1 - 0.08 * Math.sin(((t - 0.96) / 0.04) * Math.PI) : 1;
  const iScaleY = iLaunch * iLand;

  return {
    dotX,
    dotY,
    dotScaleX,
    dotScaleY,
    lScaleY,
    iScaleY,
  };
}

/**
 * Decoupled transition guard: determines whether the loading screen may exit `kinetic_wait`
 * into the morph/logo conclusion.
 *
 * Guarantees BOTH conditions are always respected:
 * 1. Fast load (`appReady === true` immediately): still waits until at least 1 complete
 *    kinetic arc cycle finishes (`completedCycles >= 1`) so the dot lands cleanly on 'ı'.
 * 2. Slow load (`appReady === false` for seconds): keeps cycling calmly in `kinetic_wait`
 *    and only transitions once `appReady === true` AND the active cycle lands cleanly on 'ı'.
 */
export function canAdvanceFromWait(params: {
  appReady: boolean;
  completedCycles: number;
  elapsedWaitMs: number;
  reducedMotion: boolean;
}): boolean {
  if (!params.appReady) return false;
  if (params.reducedMotion) {
    return params.elapsedWaitMs >= REDUCED_WAIT_MIN_MS;
  }
  return params.completedCycles >= 1;
}

/** Deterministic lightweight hash in [0, 1) so particle motion looks organic yet repeatable. */
function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function selectEvenly<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items.slice();
  const out: T[] = [];
  const step = items.length / count;
  for (let i = 0; i < count; i++) {
    out.push(items[Math.floor(i * step)]!);
  }
  return out;
}

/**
 * Pairs exact sampled text-stroke pixels (`sources`) with exact sampled Tide logo pixels (`targets`)
 * using spatially coherent tidal wave sorting so strokes flow organically into the real logo
 * without chaotic crossing or empty patches.
 */
export function buildMorphParticles(
  sources: SampledPoint[],
  targets: SampledPoint[],
  options?: {
    maxParticles?: number;
    baseRadius?: number;
  }
): { particles: MorphParticle[]; totalDurationMs: number; minSourceX: number; maxSourceX: number } {
  if (sources.length === 0 || targets.length === 0) {
    return { particles: [], totalDurationMs: 0, minSourceX: 0, maxSourceX: 0 };
  }

  const maxParticles = options?.maxParticles ?? 1150;
  const baseRadius = options?.baseRadius ?? 1.45;

  // Sort both clouds by a subtle diagonal tide wave key so left letters flow naturally into
  // the Tide 2x2 mark and right letters + caption flow smoothly into the "Tide" wordmark.
  const sortByTideOrder = (pts: SampledPoint[]) =>
    pts
      .slice()
      .sort((a, b) => a.x + a.y * 0.24 - (b.x + b.y * 0.24));

  const sortedSources = sortByTideOrder(sources);
  const sortedTargets = sortByTideOrder(targets);

  const count = Math.min(maxParticles, Math.max(sortedSources.length, sortedTargets.length));
  const pickedSources =
    sortedSources.length >= count
      ? selectEvenly(sortedSources, count)
      : Array.from({ length: count }, (_, i) => sortedSources[Math.floor((i / count) * sortedSources.length)]!);
  const pickedTargets =
    sortedTargets.length >= count
      ? selectEvenly(sortedTargets, count)
      : Array.from({ length: count }, (_, i) => sortedTargets[Math.floor((i / count) * sortedTargets.length)]!);

  let minSourceX = Infinity;
  let maxSourceX = -Infinity;
  for (const s of pickedSources) {
    if (s.x < minSourceX) minSourceX = s.x;
    if (s.x > maxSourceX) maxSourceX = s.x;
  }
  const spanX = Math.max(1, maxSourceX - minSourceX);

  const particles: MorphParticle[] = [];
  let maxEndMs = 0;

  for (let i = 0; i < count; i++) {
    const s = pickedSources[i]!;
    const t = pickedTargets[i]!;
    const h1 = hash01(i + 1);
    const h2 = hash01(i * 1.73 + 19);
    const h3 = hash01(i * 2.41 + 53);

    // Normalized horizontal position drives the left-to-right tidal detachment sweep
    const xNorm = (s.x - minSourceX) / spanX;
    const delayMs = xNorm * MORPH_SWEEP_MS + (h1 - 0.5) * 26;
    const clampedDelay = Math.max(0, delayMs);
    const flightMs = MORPH_FLIGHT_MIN_MS + h2 * (MORPH_FLIGHT_MAX_MS - MORPH_FLIGHT_MIN_MS);

    // Organized tidal current arc: mid-point lifts gently with a smooth spatial wave
    // rather than exploding randomly across the viewport
    const midX = (s.x + t.x) * 0.5;
    const midY = (s.y + t.y) * 0.5;
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const dist = Math.hypot(dx, dy);

    const waveLift = Math.sin(xNorm * Math.PI * 1.6 + 0.35) * (20 + Math.min(28, dist * 0.18));
    const spreadX = (h1 - 0.5) * 22 + Math.cos(xNorm * Math.PI) * 10;
    const spreadY = -Math.abs(waveLift) * 0.65 + (h3 - 0.5) * 18;

    const endMs = clampedDelay + flightMs;
    if (endMs > maxEndMs) maxEndMs = endMs;

    particles.push({
      sx: s.x,
      sy: s.y,
      cx: midX + spreadX,
      cy: midY + spreadY,
      tx: t.x,
      ty: t.y,
      sr: s.r,
      sg: s.g,
      sb: s.b,
      sa: s.a,
      tr: t.r,
      tg: t.g,
      tb: t.b,
      ta: t.a,
      delayMs: clampedDelay,
      flightMs,
      baseRadius: baseRadius * (0.86 + h2 * 0.32),
      wavePhase: h3 * Math.PI * 2,
    });
  }

  return {
    particles,
    totalDurationMs: Math.ceil(maxEndMs + 120),
    minSourceX,
    maxSourceX,
  };
}

/**
 * Evaluates a single particle's position, radius, color, and alpha at `elapsedMs`
 * since the start of `particle_morph`.
 */
export function evaluateParticleFrame(p: MorphParticle, elapsedMs: number): ParticleFrameState {
  if (elapsedMs < p.delayMs) {
    return {
      x: p.sx,
      y: p.sy,
      radius: p.baseRadius,
      r: p.sr,
      g: p.sg,
      b: p.sb,
      alpha: 0,
      detached: false,
      progress: 0,
    };
  }

  const rawT = clamp01((elapsedMs - p.delayMs) / p.flightMs);
  const u = easeInOutCubic(rawT);
  const inv = 1 - u;

  // Quadratic Bezier path + whisper-soft harmonic swell that vanishes cleanly at u=0 and u=1
  const swell = Math.sin(Math.PI * rawT);
  const driftY = Math.sin(rawT * Math.PI * 2 + p.wavePhase) * 2.6 * swell;

  const x = inv * inv * p.sx + 2 * inv * u * p.cx + u * u * p.tx;
  const y = inv * inv * p.sy + 2 * inv * u * p.cy + u * u * p.ty + driftY;

  // Gentle ocean-foam luminous tint mid-flight that resolves strictly to target Tide logo color at u=1
  const tintBoost = swell * 0.28;
  const baseR = p.sr + (p.tr - p.sr) * u;
  const baseG = p.sg + (p.tg - p.sg) * u;
  const baseB = p.sb + (p.tb - p.sb) * u;

  const r = Math.round(baseR + (145 - baseR) * tintBoost);
  const g = Math.round(baseG + (222 - baseG) * tintBoost);
  const b = Math.round(baseB + (250 - baseB) * tintBoost);

  const alpha = p.sa + (p.ta - p.sa) * u;
  // Slightly softer/larger right as it drifts in the tide, crisp and tight as it locks into logo
  const radius = p.baseRadius * (1 + swell * 0.24 - easeOutCubic(rawT) * 0.08);

  return {
    x,
    y,
    radius,
    r,
    g,
    b,
    alpha,
    detached: true,
    progress: rawT,
  };
}
