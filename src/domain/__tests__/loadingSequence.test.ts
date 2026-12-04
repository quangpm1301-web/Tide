import { describe, expect, it } from 'vitest';
import {
  buildMorphParticles,
  canAdvanceFromWait,
  evaluateKineticCycle,
  evaluateParticleFrame,
  KINETIC_CYCLE_MS,
  REDUCED_WAIT_MIN_MS,
  type KineticGeometry,
  type SampledPoint,
} from '../../lib/loadingSequence';

describe('Tide Loading Sequence — Dot Physics, State Machine & Particle Morph', () => {
  const desktopGeom: KineticGeometry = {
    xL: 16.5,
    yL: 12.2,
    xI: 158.4,
    yI: 13.6,
    dotSize: 7.5,
    arcHeight: 36,
  };

  const mobileGeom: KineticGeometry = {
    xL: 11.2,
    yL: 8.5,
    xI: 109.6,
    yI: 9.4,
    dotSize: 5.5,
    arcHeight: 26,
  };

  it('lands the kinetic dot with 0.0px error on L at t=0.5 and native i tittle at t=0 and t=1 across viewports', () => {
    for (const geom of [desktopGeom, mobileGeom]) {
      const start = evaluateKineticCycle(0, geom);
      const midApex1 = evaluateKineticCycle(0.25, geom);
      const onL = evaluateKineticCycle(0.5, geom);
      const midApex2 = evaluateKineticCycle(0.75, geom);
      const end = evaluateKineticCycle(1, geom);

      expect(start.dotX).toBeCloseTo(geom.xI, 5);
      expect(start.dotY).toBeCloseTo(geom.yI, 5);

      expect(onL.dotX).toBeCloseTo(geom.xL, 5);
      expect(onL.dotY).toBeCloseTo(geom.yL, 5);

      expect(end.dotX).toBeCloseTo(geom.xI, 5);
      expect(end.dotY).toBeCloseTo(geom.yI, 5);

      // Both arcs lift clearly above the higher endpoint without dipping below
      expect(midApex1.dotY).toBeLessThan(Math.min(geom.yI, geom.yL) - geom.arcHeight * 0.85);
      expect(midApex2.dotY).toBeLessThan(Math.min(geom.yI, geom.yL) - geom.arcHeight * 0.85);

      // L compresses subtly right after landing and returns cleanly to 1.0 at end of cycle
      const afterL = evaluateKineticCycle(0.54, geom);
      expect(afterL.lScaleY).toBeLessThan(0.95);
      expect(end.lScaleY).toBeCloseTo(1, 3);
      expect(end.dotScaleX).toBeCloseTo(1, 3);
      expect(end.dotScaleY).toBeCloseTo(1, 3);
    }
  });

  it('decouples appReady from animation completion for both very fast and slow loads', () => {
    // Fast load (app ready immediately at 20ms): MUST wait until at least 1 complete kinetic cycle finishes
    expect(
      canAdvanceFromWait({
        appReady: true,
        completedCycles: 0,
        elapsedWaitMs: 20,
        reducedMotion: false,
      })
    ).toBe(false);

    // Once 1 full cycle lands cleanly on 'i', fast load advances to particle morph
    expect(
      canAdvanceFromWait({
        appReady: true,
        completedCycles: 1,
        elapsedWaitMs: KINETIC_CYCLE_MS,
        reducedMotion: false,
      })
    ).toBe(true);

    // Slow load (3 full cycles already played, but app is STILL loading): MUST keep waiting
    expect(
      canAdvanceFromWait({
        appReady: false,
        completedCycles: 3,
        elapsedWaitMs: KINETIC_CYCLE_MS * 3,
        reducedMotion: false,
      })
    ).toBe(false);

    // Slow load finishes -> immediately allowed at the end of the current cycle
    expect(
      canAdvanceFromWait({
        appReady: true,
        completedCycles: 4,
        elapsedWaitMs: KINETIC_CYCLE_MS * 4,
        reducedMotion: false,
      })
    ).toBe(true);

    // Reduced motion: respects minimum readable beat AND appReady
    expect(
      canAdvanceFromWait({
        appReady: true,
        completedCycles: 0,
        elapsedWaitMs: 80,
        reducedMotion: true,
      })
    ).toBe(false);
    expect(
      canAdvanceFromWait({
        appReady: false,
        completedCycles: 0,
        elapsedWaitMs: REDUCED_WAIT_MIN_MS + 100,
        reducedMotion: true,
      })
    ).toBe(false);
    expect(
      canAdvanceFromWait({
        appReady: true,
        completedCycles: 0,
        elapsedWaitMs: REDUCED_WAIT_MIN_MS,
        reducedMotion: true,
      })
    ).toBe(true);
  });

  it('pairs glyph strokes to Tide logo pixels coherently and settles every particle dead-on its target', () => {
    const sources: SampledPoint[] = Array.from({ length: 60 }, (_, i) => ({
      x: 100 + i * 3,
      y: i < 40 ? 200 : 250,
      r: 242,
      g: 248,
      b: 252,
      a: 1,
      lineIndex: i < 40 ? 0 : 1,
    }));

    const targets: SampledPoint[] = Array.from({ length: 45 }, (_, i) => ({
      x: 140 + i * 2.5,
      y: 220 + (i % 5) * 4,
      r: 242,
      g: 248,
      b: 252,
      a: i < 15 ? 0.88 : 1,
    }));

    const { particles, totalDurationMs } = buildMorphParticles(sources, targets, {
      maxParticles: 120,
      baseRadius: 1.5,
    });

    expect(particles.length).toBe(60);
    expect(totalDurationMs).toBeGreaterThan(700);

    // Spatially coherent: left-most source particle maps to left-most target region
    const first = particles[0]!;
    const last = particles[particles.length - 1]!;
    expect(first.sx).toBeLessThan(last.sx);
    expect(first.tx).toBeLessThan(last.tx);

    // Before detachment, particle stays parked on its exact stroke pixel
    const before = evaluateParticleFrame(last, 0);
    if (last.delayMs > 0) {
      expect(before.detached).toBe(false);
      expect(before.x).toBe(last.sx);
      expect(before.y).toBe(last.sy);
    }

    // After full duration, EVERY particle settles strictly on its exact target coordinate and color
    for (const p of particles) {
      const done = evaluateParticleFrame(p, totalDurationMs);
      expect(done.detached).toBe(true);
      expect(done.progress).toBe(1);
      expect(done.x).toBeCloseTo(p.tx, 5);
      expect(done.y).toBeCloseTo(p.ty, 5);
      expect(done.r).toBe(p.tr);
      expect(done.g).toBe(p.tg);
      expect(done.b).toBe(p.tb);
      expect(done.alpha).toBeCloseTo(p.ta, 4);
    }
  });

  it('runs a complete cycle + morph for instant loads (16ms) and waits seamlessly across multiple cycles for slow loads (3600ms)', () => {
    const simulateWaitUntilMorph = (readyAtMs: number, reducedMotion = false) => {
      let elapsed = 0;
      let cycleElapsed = 0;
      let completedCycles = 0;
      const dt = 16;

      while (elapsed < 12_000) {
        elapsed += dt;
        const appReady = elapsed >= readyAtMs;

        if (reducedMotion) {
          if (
            canAdvanceFromWait({
              appReady,
              completedCycles: 1,
              elapsedWaitMs: elapsed,
              reducedMotion: true,
            })
          ) {
            return { morphStartMs: elapsed, completedCycles };
          }
          continue;
        }

        cycleElapsed += dt;
        if (cycleElapsed >= KINETIC_CYCLE_MS) {
          completedCycles += 1;
          if (
            canAdvanceFromWait({
              appReady,
              completedCycles,
              elapsedWaitMs: elapsed,
              reducedMotion: false,
            })
          ) {
            return { morphStartMs: elapsed, completedCycles };
          }
          cycleElapsed %= KINETIC_CYCLE_MS;
        }
      }
      throw new Error('Timed out waiting for morph');
    };

    // Very fast load (16ms): still runs 1 full kinetic cycle so dot lands cleanly before morph
    const fast = simulateWaitUntilMorph(16);
    expect(fast.completedCycles).toBe(1);
    expect(fast.morphStartMs).toBeGreaterThanOrEqual(KINETIC_CYCLE_MS);

    // Slow load (3600ms): stays calmly in kinetic_wait through 3+ cycles, finishes 4th cycle cleanly after ready
    const slow = simulateWaitUntilMorph(3600);
    expect(slow.completedCycles).toBe(4);
    expect(slow.morphStartMs).toBeGreaterThanOrEqual(3600);
    expect(slow.morphStartMs).toBeLessThan(3600 + KINETIC_CYCLE_MS + 32);

    // Reduced motion fast & slow loads
    const fastReduced = simulateWaitUntilMorph(16, true);
    expect(fastReduced.morphStartMs).toBeGreaterThanOrEqual(REDUCED_WAIT_MIN_MS);
    const slowReduced = simulateWaitUntilMorph(2000, true);
    expect(slowReduced.morphStartMs).toBeGreaterThanOrEqual(2000);
  });
});
