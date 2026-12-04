import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOLAR_CAMERA,
  SOLAR_CAMERA_LIMITS,
  applyCameraDragDelta,
  buildProjectedRingPath,
  buildSolarPlacements,
  clampSolarCamera,
  cycleSpeedMultiplier,
  getResponsiveOuterRadius,
  isDefaultCamera,
  projectOrbitPoint3D,
} from '../../features/projects/solarSystemMath';
import type { Project, ProjectNode } from '../../types/models';

function makeProject(id: string, title: string): Project {
  const now = '2026-12-04T00:00:00.000Z';
  return {
    id,
    title,
    color: '#1d8a99',
    orbitAngle: 0,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
  };
}

function makeNode(id: string, projectId: string, completed = false, deleted = false): ProjectNode {
  const now = '2026-12-04T00:00:00.000Z';
  return {
    id,
    projectId,
    parentId: null,
    title: `Node ${id}`,
    richNote: '',
    x: 200,
    y: 0,
    isTodo: true,
    completed,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: deleted ? now : null,
    deleteBatchId: null,
    updatedAt: now,
  };
}

describe('Solar System 3D Orbit Math & Interactive Camera', () => {
  it('distributes projects evenly across inner, mid, and outer rings with distinct phases', () => {
    const projects = Array.from({ length: 7 }, (_, i) => makeProject(`p-${i}`, `Project ${i}`));
    const placements = buildSolarPlacements(projects, [], 1);

    expect(placements).toHaveLength(7);
    const byRing = {
      inner: placements.filter((p) => p.ringId === 'inner'),
      mid: placements.filter((p) => p.ringId === 'mid'),
      outer: placements.filter((p) => p.ringId === 'outer'),
    };
    expect(byRing.inner).toHaveLength(3);
    expect(byRing.mid).toHaveLength(2);
    expect(byRing.outer).toHaveLength(2);

    for (const ringList of Object.values(byRing)) {
      const angles = new Set(ringList.map((p) => Number(p.initialAngleRad.toFixed(4))));
      expect(angles.size).toBe(ringList.length);
      for (const p of ringList) {
        expect(p.durationSec).toBeGreaterThan(0);
        expect(p.angularVelocityRadPerSec).toBeLessThan(0);
      }
    }
  });

  it('scales orbital durations inversely with speedMultiplier and computes active node completion accurately', () => {
    const p1 = makeProject('p-1', 'Tide Web');
    const nodes = [
      makeNode('n-1', 'p-1', true, false),
      makeNode('n-2', 'p-1', false, false),
      makeNode('n-3', 'p-1', true, true),
    ];

    const normal = buildSolarPlacements([p1], nodes, 1);
    const fast = buildSolarPlacements([p1], nodes, 2);
    const slow = buildSolarPlacements([p1], nodes, 0.5);

    expect(normal[0]?.nodeCount).toBe(2);
    expect(normal[0]?.doneCount).toBe(1);
    expect(normal[0]?.completionPct).toBe(50);

    expect(fast[0]!.durationSec).toBeCloseTo(normal[0]!.durationSec / 2, 2);
    expect(slow[0]!.durationSec).toBeCloseTo(normal[0]!.durationSec * 2, 2);
  });

  it('clamps interactive camera tilt and zoom within safe 3D bounds', () => {
    const clamped = clampSolarCamera({ tiltX: 120, tiltY: -99, zoom: 3 });
    expect(clamped.tiltX).toBe(SOLAR_CAMERA_LIMITS.maxTiltX);
    expect(clamped.tiltY).toBe(SOLAR_CAMERA_LIMITS.minTiltY);
    expect(clamped.zoom).toBe(SOLAR_CAMERA_LIMITS.maxZoom);

    const dragged = applyCameraDragDelta({ ...DEFAULT_SOLAR_CAMERA }, 40, -30);
    expect(dragged.tiltY).toBeGreaterThan(DEFAULT_SOLAR_CAMERA.tiltY);
    expect(dragged.tiltX).toBeGreaterThan(DEFAULT_SOLAR_CAMERA.tiltX);
    expect(isDefaultCamera(dragged)).toBe(false);
    expect(isDefaultCamera({ ...DEFAULT_SOLAR_CAMERA })).toBe(true);
  });

  it('projects front-arc points closer (+z, larger scale) than back-arc points (-z, smaller scale)', () => {
    const front = projectOrbitPoint3D(200, Math.PI / 2, { ...DEFAULT_SOLAR_CAMERA });
    const back = projectOrbitPoint3D(200, -Math.PI / 2, { ...DEFAULT_SOLAR_CAMERA });

    expect(front.z).toBeGreaterThan(0);
    expect(back.z).toBeLessThan(0);
    expect(front.perspectiveScale).toBeGreaterThan(back.perspectiveScale);
    expect(front.y).toBeGreaterThan(0);
    expect(back.y).toBeLessThan(0);

    const path = buildProjectedRingPath(200, { ...DEFAULT_SOLAR_CAMERA }, 400, 260, 32);
    expect(path.startsWith('M ')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);

    expect(getResponsiveOuterRadius(348, 520)).toBeGreaterThanOrEqual(118);
    expect(getResponsiveOuterRadius(348, 520)).toBeLessThanOrEqual(140);
    expect(getResponsiveOuterRadius(940, 530)).toBe(320);
  });

  it('cycles speed multipliers 0.5 -> 1 -> 2 -> 0.5', () => {
    expect(cycleSpeedMultiplier(0.5)).toBe(1);
    expect(cycleSpeedMultiplier(1)).toBe(2);
    expect(cycleSpeedMultiplier(2)).toBe(0.5);
  });
});
