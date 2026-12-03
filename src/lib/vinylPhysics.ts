/**
 * Pure math & physics helpers for Tide's interactive Spinning Vinyl visual.
 * Visual-only: never touches audio playback rate, time, or Spotify API state.
 */

/** Calm steady clockwise auto-spin velocity in degrees per second (~13.8s / rev). */
export const VINYL_AUTO_SPIN_DEG_PER_SEC = 26;

/** Maximum flick inertia speed in degrees per second to keep motion tactile and calm. */
export const VINYL_MAX_VELOCITY_DEG_PER_SEC = 720;

/** Velocity threshold below which a decelerating paused disc comes to a clean rest. */
export const VINYL_STOP_EPSILON_DEG_PER_SEC = 0.8;

/** Exponential decay rates (per second). */
const PLAYING_BLEND_RATE = 3.2;
const PAUSED_FRICTION_RATE = 4.2;

/** Normalize an angle into [0, 360) without visual discontinuity. */
export function normalizeAngle(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Shortest signed angular delta from `prevDeg` to `nextDeg` in (-180, 180].
 * Prevents any jump when dragging across the 0°/360° or -180°/+180° seam.
 */
export function shortestAngleDelta(prevDeg: number, nextDeg: number): number {
  let delta = (nextDeg - prevDeg) % 360;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

/** Compute pointer angle (degrees) relative to the disc center. */
export function pointerAngleDeg(
  clientX: number,
  clientY: number,
  centerX: number,
  centerY: number
): number {
  return (Math.atan2(clientY - centerY, clientX - centerX) * 180) / Math.PI;
}

/** Clamp flick angular velocity to keep releases smooth and predictable. */
export function clampVinylVelocity(degPerSec: number): number {
  if (!Number.isFinite(degPerSec)) return 0;
  return Math.max(
    -VINYL_MAX_VELOCITY_DEG_PER_SEC,
    Math.min(VINYL_MAX_VELOCITY_DEG_PER_SEC, degPerSec)
  );
}

export interface VinylStepInput {
  angle: number;
  velocity: number;
  dtSec: number;
  isPlaying: boolean;
  reducedMotion: boolean;
}

export interface VinylStepResult {
  angle: number;
  velocity: number;
  shouldContinue: boolean;
}

/**
 * Advances the vinyl disc by one frame when NOT being dragged.
 * - Playing & !reducedMotion: smoothly blends any flick inertia toward steady clockwise auto-spin.
 * - Paused & !reducedMotion: smoothly decelerates inertia until resting, then stops rAF (`shouldContinue: false`).
 * - reducedMotion: no auto-spin and no inertia; stays cleanly at current angle (`shouldContinue: false`).
 */
export function stepVinylPhysics(input: VinylStepInput): VinylStepResult {
  const dt = Math.max(0, Math.min(input.dtSec, 0.05));

  if (input.reducedMotion) {
    return {
      angle: normalizeAngle(input.angle),
      velocity: 0,
      shouldContinue: false,
    };
  }

  let nextVelocity = input.velocity;

  if (input.isPlaying) {
    const target = VINYL_AUTO_SPIN_DEG_PER_SEC;
    const blend = 1 - Math.exp(-PLAYING_BLEND_RATE * dt);
    nextVelocity = nextVelocity + (target - nextVelocity) * blend;
    if (Math.abs(target - nextVelocity) < 0.05) {
      nextVelocity = target;
    }
    const nextAngle = normalizeAngle(input.angle + nextVelocity * dt);
    return {
      angle: nextAngle,
      velocity: nextVelocity,
      shouldContinue: true,
    };
  }

  // Music paused: decay residual inertia smoothly to 0, then stop the rAF loop completely.
  nextVelocity = nextVelocity * Math.exp(-PAUSED_FRICTION_RATE * dt);
  if (Math.abs(nextVelocity) < VINYL_STOP_EPSILON_DEG_PER_SEC) {
    return {
      angle: normalizeAngle(input.angle),
      velocity: 0,
      shouldContinue: false,
    };
  }

  const nextAngle = normalizeAngle(input.angle + nextVelocity * dt);
  return {
    angle: nextAngle,
    velocity: nextVelocity,
    shouldContinue: true,
  };
}
