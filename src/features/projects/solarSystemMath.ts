import type { Project, ProjectNode } from '../../types/models';

export type OrbitRingId = 'inner' | 'mid' | 'outer';
export type SolarSpeedMultiplier = 0.5 | 1 | 2;

export interface OrbitRingMeta {
  id: OrbitRingId;
  radiusRatio: number;
  baseDurationSec: number;
  phaseOffsetFrac: number;
}

export const ORBIT_RINGS: readonly OrbitRingMeta[] = [
  { id: 'inner', radiusRatio: 0.45, baseDurationSec: 26, phaseOffsetFrac: 0.12 },
  { id: 'mid', radiusRatio: 0.725, baseDurationSec: 40, phaseOffsetFrac: 0.42 },
  { id: 'outer', radiusRatio: 1.0, baseDurationSec: 58, phaseOffsetFrac: 0.74 },
] as const;

export const DEFAULT_SOLAR_CAMERA = {
  tiltX: 65,
  tiltY: -10,
  zoom: 1,
} as const;

export const SOLAR_CAMERA_LIMITS = {
  minTiltX: 25,
  maxTiltX: 76,
  minTiltY: -28,
  maxTiltY: 28,
  minZoom: 0.78,
  maxZoom: 1.32,
} as const;

export const SOLAR_PERSPECTIVE_PX = 1200;

export interface SolarCamera {
  tiltX: number;
  tiltY: number;
  zoom: number;
}

export interface ProjectedPoint3D {
  x: number;
  y: number;
  z: number;
  perspectiveScale: number;
}

export interface CosmicDustSpec {
  id: string;
  radiusRatio: number;
  color: string;
  phaseOffsetRad: number;
  baseDurationSec: number;
}

export const COSMIC_DUST: readonly CosmicDustSpec[] = [
  { id: 'dust-1', radiusRatio: 0.39, color: '#14b8a6', phaseOffsetRad: 0.35, baseDurationSec: 28 },
  { id: 'dust-2', radiusRatio: 0.54, color: '#38bdf8', phaseOffsetRad: 2.6, baseDurationSec: 34 },
  { id: 'dust-3', radiusRatio: 0.67, color: '#818cf8', phaseOffsetRad: 1.35, baseDurationSec: 42 },
  { id: 'dust-4', radiusRatio: 0.82, color: '#f59e0b', phaseOffsetRad: 4.2, baseDurationSec: 48 },
  { id: 'dust-5', radiusRatio: 0.91, color: '#2dd4bf', phaseOffsetRad: 0.9, baseDurationSec: 54 },
  { id: 'dust-6', radiusRatio: 1.04, color: '#60a5fa', phaseOffsetRad: 3.5, baseDurationSec: 60 },
  { id: 'dust-7', radiusRatio: 1.1, color: '#ec4899', phaseOffsetRad: 5.2, baseDurationSec: 66 },
] as const;

export interface OrbitPlanetPlacement {
  project: Project;
  ringId: OrbitRingId;
  radiusRatio: number;
  baseDurationSec: number;
  durationSec: number;
  delaySec: number;
  initialAngleRad: number;
  angularVelocityRadPerSec: number;
  nodeCount: number;
  doneCount: number;
  completionPct: number;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampSolarCamera(camera: SolarCamera): SolarCamera {
  return {
    tiltX: Number(clampNumber(camera.tiltX, SOLAR_CAMERA_LIMITS.minTiltX, SOLAR_CAMERA_LIMITS.maxTiltX).toFixed(2)),
    tiltY: Number(clampNumber(camera.tiltY, SOLAR_CAMERA_LIMITS.minTiltY, SOLAR_CAMERA_LIMITS.maxTiltY).toFixed(2)),
    zoom: Number(clampNumber(camera.zoom, SOLAR_CAMERA_LIMITS.minZoom, SOLAR_CAMERA_LIMITS.maxZoom).toFixed(2)),
  };
}

export function applyCameraDragDelta(
  origin: SolarCamera,
  deltaX: number,
  deltaY: number
): SolarCamera {
  return clampSolarCamera({
    tiltX: origin.tiltX - deltaY * 0.24,
    tiltY: origin.tiltY + deltaX * 0.22,
    zoom: origin.zoom,
  });
}

export function isDefaultCamera(camera: SolarCamera): boolean {
  return (
    Math.abs(camera.tiltX - DEFAULT_SOLAR_CAMERA.tiltX) < 0.5 &&
    Math.abs(camera.tiltY - DEFAULT_SOLAR_CAMERA.tiltY) < 0.5 &&
    Math.abs(camera.zoom - DEFAULT_SOLAR_CAMERA.zoom) < 0.02
  );
}

export function cycleSpeedMultiplier(current: SolarSpeedMultiplier): SolarSpeedMultiplier {
  if (current === 0.5) return 1;
  if (current === 1) return 2;
  return 0.5;
}

/**
 * Computes responsive outer orbit radius (in px) from the live stage container
 * dimensions so planets never clip off-screen on 390px mobile or desktop.
 */
export function getResponsiveOuterRadius(stageWidth: number, stageHeight: number): number {
  const widthBound = stageWidth * 0.37;
  const heightBound = stageHeight * 0.62;
  return Math.round(clampNumber(Math.min(widthBound, heightBound), 118, 320));
}

/**
 * Projects a 2D point on the tilted orbital plane (radius, angleRad) through
 * exact CSS-equivalent 3D camera rotations (`rotateX(tiltX) rotateY(tiltY) scale(zoom)`)
 * and perspective foreshortening (`P = 1200px`).
 */
export function projectOrbitPoint3D(
  radiusPx: number,
  angleRad: number,
  camera: SolarCamera,
  perspectivePx = SOLAR_PERSPECTIVE_PX
): ProjectedPoint3D {
  const x0 = Math.cos(angleRad) * radiusPx * camera.zoom;
  const y0 = Math.sin(angleRad) * radiusPx * camera.zoom;

  const rx = (camera.tiltX * Math.PI) / 180;
  const ry = (camera.tiltY * Math.PI) / 180;

  // rotateY(tiltY)
  const x1 = x0 * Math.cos(ry);
  const y1 = y0;
  const z1 = -x0 * Math.sin(ry);

  // rotateX(tiltX)
  const x2 = x1;
  const y2 = y1 * Math.cos(rx) - z1 * Math.sin(rx);
  const z2 = y1 * Math.sin(rx) + z1 * Math.cos(rx);

  const perspectiveScale = perspectivePx / Math.max(240, perspectivePx - z2);
  return {
    x: x2 * perspectiveScale,
    y: y2 * perspectiveScale,
    z: z2,
    perspectiveScale,
  };
}

/**
 * Builds a closed SVG path string for an orbital ring projected through the exact
 * same 3D camera as the planets so planets ride pixel-perfectly on their tracks.
 */
export function buildProjectedRingPath(
  radiusPx: number,
  camera: SolarCamera,
  centerX: number,
  centerY: number,
  segments = 72
): string {
  const parts: string[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const p = projectOrbitPoint3D(radiusPx, theta, camera);
    const px = (centerX + p.x).toFixed(1);
    const py = (centerY + p.y).toFixed(1);
    parts.push(`${i === 0 ? 'M' : 'L'} ${px} ${py}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Distributes active projects across the 3 concentric 3D rings with balanced
 * angular phases and computes per-planet completion statistics.
 */
export function buildSolarPlacements(
  projects: Project[],
  projectNodes: ProjectNode[],
  speedMultiplier: SolarSpeedMultiplier
): OrbitPlanetPlacement[] {
  const safeSpeed = speedMultiplier > 0 ? speedMultiplier : 1;

  const countsByProject = new Map<string, { total: number; done: number }>();
  for (const node of projectNodes) {
    if (node.deletedAt !== null) continue;
    const curr = countsByProject.get(node.projectId) ?? { total: 0, done: 0 };
    curr.total += 1;
    if (node.completed) curr.done += 1;
    countsByProject.set(node.projectId, curr);
  }

  const buckets: Record<OrbitRingId, Project[]> = {
    inner: [],
    mid: [],
    outer: [],
  };

  projects.forEach((project, idx) => {
    const ring = ORBIT_RINGS[idx % ORBIT_RINGS.length]!;
    buckets[ring.id].push(project);
  });

  const placements: OrbitPlanetPlacement[] = [];
  for (const ring of ORBIT_RINGS) {
    const ringProjects = buckets[ring.id];
    const durationSec = Number((ring.baseDurationSec / safeSpeed).toFixed(3));
    // Counter-clockwise orbital direction matching VengeanceUI (angle decreases smoothly)
    const angularVelocityRadPerSec = -(Math.PI * 2) / ring.baseDurationSec;

    ringProjects.forEach((project, slotIdx) => {
      const slotFrac = (ring.phaseOffsetFrac + slotIdx / ringProjects.length) % 1;
      const delaySec = Number((-durationSec * slotFrac).toFixed(3));
      const initialAngleRad = slotFrac * Math.PI * 2;
      const stats = countsByProject.get(project.id) ?? { total: 0, done: 0 };
      const completionPct =
        stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;

      placements.push({
        project,
        ringId: ring.id,
        radiusRatio: ring.radiusRatio,
        baseDurationSec: ring.baseDurationSec,
        durationSec,
        delaySec,
        initialAngleRad,
        angularVelocityRadPerSec,
        nodeCount: stats.total,
        doneCount: stats.done,
        completionPct,
      });
    });
  }

  return placements;
}
