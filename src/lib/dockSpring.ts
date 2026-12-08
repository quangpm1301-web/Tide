export interface SpringChannel {
  value: number;
  target: number;
  velocity: number;
  stiffness: number;
  damping: number;
  precision: number;
}

export function createSpring(
  initial: number,
  stiffness: number,
  damping: number,
  precision = 0.05
): SpringChannel {
  return {
    value: initial,
    target: initial,
    velocity: 0,
    stiffness,
    damping,
    precision,
  };
}

export function snapSpring(s: SpringChannel, val: number): void {
  s.value = val;
  s.target = val;
  s.velocity = 0;
}

/**
 * Frame-rate-independent sub-stepped Hooke's law spring integrator.
 * Returns true while the spring is still moving, false once settled at rest.
 */
export function stepSpring(s: SpringChannel, dtSec: number): boolean {
  const dt = Math.min(Math.max(dtSec, 0.001), 0.033);
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const subDt = dt / steps;

  for (let i = 0; i < steps; i++) {
    const force = -s.stiffness * (s.value - s.target);
    const damper = -s.damping * s.velocity;
    const accel = force + damper;
    s.velocity += accel * subDt;
    s.value += s.velocity * subDt;
  }

  const atRest =
    Math.abs(s.value - s.target) <= s.precision &&
    Math.abs(s.velocity) <= s.precision * 14;

  if (atRest) {
    s.value = s.target;
    s.velocity = 0;
    return false;
  }
  return true;
}

export function isReducedMotionActive(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.getAttribute('data-motion') === 'reduced') return true;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
