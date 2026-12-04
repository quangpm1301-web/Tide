import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ArrowUpRight,
  Check,
  Compass,
  FolderKanban,
  Gauge,
  Minus,
  Orbit as OrbitIcon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createProjectNode } from '../../domain/projects';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';
import type { Project, ProjectNode } from '../../types/models';
import {
  COSMIC_DUST,
  DEFAULT_SOLAR_CAMERA,
  ORBIT_RINGS,
  applyCameraDragDelta,
  buildProjectedRingPath,
  buildSolarPlacements,
  clampNumber,
  clampSolarCamera,
  cycleSpeedMultiplier,
  getResponsiveOuterRadius,
  isDefaultCamera,
  projectOrbitPoint3D,
  type OrbitRingId,
  type SolarCamera,
  type SolarSpeedMultiplier,
} from './solarSystemMath';

interface OrbitUniverseViewProps {
  db?: TideDatabase;
  projects: Project[];
  projectNodes: ProjectNode[];
  motionEnabled: boolean;
  onOpenProject: (projectId: string) => void;
  onSuggestTitle?: (title: string) => void;
}

export function OrbitUniverseView({
  db,
  projects,
  projectNodes,
  motionEnabled,
  onOpenProject,
  onSuggestTitle,
}: OrbitUniverseViewProps) {
  const { pick } = useI18n();
  const { showNotice } = useUiStore();
  const beamGradId = useId();

  // Interactive Mode & Playback Controls
  const [interactiveMode, setInteractiveMode] = useState(true);
  const [userPaused, setUserPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<SolarSpeedMultiplier>(1);
  const [ringFilter, setRingFilter] = useState<'all' | OrbitRingId>('all');
  const [camera, setCamera] = useState<SolarCamera>({ ...DEFAULT_SOLAR_CAMERA });
  const [dragging, setDragging] = useState(false);
  const [hoveredProjectId, setHoveredProjectId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [quickBranchTitle, setQuickBranchTitle] = useState('');
  const [tabHidden, setTabHidden] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [stageSize, setStageSize] = useState({ width: 920, height: 530 });

  // DOM refs for zero-rerender 60fps orbital updates
  const stageRef = useRef<HTMLDivElement>(null);
  const planetBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const dustRefs = useRef<Map<string, SVGCircleElement>>(new Map());
  const coronaCwRef = useRef<SVGPathElement>(null);
  const coronaCcwRef = useRef<SVGPathElement>(null);
  const beamGroupRef = useRef<SVGGElement>(null);
  const beamGlowRef = useRef<SVGLineElement>(null);
  const beamCoreRef = useRef<SVGLineElement>(null);
  const beamGradRef = useRef<SVGLinearGradientElement>(null);
  const beamStopMidRef = useRef<SVGStopElement>(null);
  const beamStopEndRef = useRef<SVGStopElement>(null);

  const simTimeRef = useRef(0);
  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startCamera: SolarCamera;
    moved: boolean;
  } | null>(null);

  // Measure live stage dimensions via ResizeObserver
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
            ? prev
            : { width: rect.width, height: rect.height }
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Sync reduced-motion media query & tab visibility
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener('change', onMq);

    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);

    return () => {
      mq.removeEventListener('change', onMq);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Close inspector on Escape
  useEffect(() => {
    if (!selectedProjectId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedProjectId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedProjectId]);

  // Clear selection if selected project was deleted
  useEffect(() => {
    if (selectedProjectId && !projects.some((p) => p.id === selectedProjectId)) {
      setSelectedProjectId(null);
    }
  }, [projects, selectedProjectId]);

  const placements = useMemo(
    () => buildSolarPlacements(projects, projectNodes, speedMultiplier),
    [projects, projectNodes, speedMultiplier]
  );

  const selectedPlacement = useMemo(
    () =>
      selectedProjectId
        ? placements.find((p) => p.project.id === selectedProjectId) ?? null
        : null,
    [placements, selectedProjectId]
  );

  const selectedBranches = useMemo(() => {
    if (!selectedProjectId) return [];
    return projectNodes
      .filter((n) => n.projectId === selectedProjectId && n.deletedAt === null)
      .sort(
        (a, b) =>
          Number(a.completed) - Number(b.completed) || b.updatedAt.localeCompare(a.updatedAt)
      );
  }, [projectNodes, selectedProjectId]);

  const inspectorOpen = interactiveMode && Boolean(selectedPlacement);
  const inspectorPresence = useAnimatedPresence(inspectorOpen, 165);
  const [displayInspector, setDisplayInspector] = useState<{
    placement: NonNullable<typeof selectedPlacement>;
    branches: ProjectNode[];
  } | null>(null);

  useEffect(() => {
    if (selectedPlacement) {
      setDisplayInspector({ placement: selectedPlacement, branches: selectedBranches });
    }
  }, [selectedPlacement, selectedBranches]);

  const highlightedProjectId = hoveredProjectId ?? (interactiveMode ? selectedProjectId : null);
  const highlightedRingId = useMemo(() => {
    if (!highlightedProjectId) return null;
    return placements.find((p) => p.project.id === highlightedProjectId)?.ringId ?? null;
  }, [highlightedProjectId, placements]);

  const motionReduced = !motionEnabled || prefersReducedMotion;
  const effectivePaused =
    motionReduced ||
    tabHidden ||
    userPaused ||
    hoveredProjectId !== null ||
    (interactiveMode && selectedProjectId !== null);

  const cameraModified = !isDefaultCamera(camera);

  // Derived center & responsive outer radius
  const centerX = stageSize.width / 2;
  const centerY = stageSize.height / 2 - (projects.length === 0 ? 44 : 0);
  const outerRadius = useMemo(
    () => getResponsiveOuterRadius(stageSize.width, stageSize.height),
    [stageSize.width, stageSize.height]
  );

  // Projected SVG paths for the 3 dashed orbit tracks & 2 accessory sun corona rings
  const projectedOrbitPaths = useMemo(
    () =>
      ORBIT_RINGS.map((ring) => ({
        id: ring.id,
        d: buildProjectedRingPath(outerRadius * ring.radiusRatio, camera, centerX, centerY, 80),
      })),
    [outerRadius, camera, centerX, centerY]
  );

  const coronaPaths = useMemo(() => {
    const innerR = Math.max(46, Math.round(outerRadius * 0.21));
    const outerR = Math.max(60, Math.round(outerRadius * 0.28));
    return {
      cw: buildProjectedRingPath(innerR, camera, centerX, centerY, 56),
      ccw: buildProjectedRingPath(outerR, camera, centerX, centerY, 64),
    };
  }, [outerRadius, camera, centerX, centerY]);

  // Keep latest values in refs for the single rAF loop
  const stateRef = useRef({
    camera,
    centerX,
    centerY,
    outerRadius,
    placements,
    highlightedProjectId,
    speedMultiplier,
  });
  stateRef.current = {
    camera,
    centerX,
    centerY,
    outerRadius,
    placements,
    highlightedProjectId,
    speedMultiplier,
  };

  // Applies current orbital positions to planet buttons, laser beam & stardust directly via DOM refs
  const applyFrame = useCallback(() => {
    const s = stateRef.current;
    const t = simTimeRef.current;
    let beamTarget: { x: number; y: number; color: string } | null = null;

    for (const item of s.placements) {
      const btn = planetBtnRefs.current.get(item.project.id);
      if (!btn) continue;

      const angle = item.initialAngleRad + t * item.angularVelocityRadPerSec;
      const proj = projectOrbitPoint3D(s.outerRadius * item.radiusRatio, angle, s.camera);
      const px = s.centerX + proj.x;
      const py = s.centerY + proj.y;
      const depthScale = clampNumber(0.86 + (proj.perspectiveScale - 0.88) * 0.85, 0.84, 1.1);

      btn.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%) scale(${depthScale.toFixed(3)})`;

      const isHi = s.highlightedProjectId === item.project.id;
      if (isHi) {
        btn.style.zIndex = '29';
        beamTarget = { x: px, y: py, color: item.project.color };
      } else if (proj.z >= 0) {
        const frontRank = Math.round((proj.z / Math.max(1, s.outerRadius)) * 5);
        btn.style.zIndex = String(22 + frontRank);
      } else {
        const backRank = Math.round(((proj.z + s.outerRadius) / Math.max(1, s.outerRadius)) * 6);
        btn.style.zIndex = String(12 + Math.max(0, backRank));
      }
    }

    // Update glowing laser beam SVG
    const beamGroup = beamGroupRef.current;
    if (beamGroup) {
      if (beamTarget) {
        beamGroup.setAttribute('data-visible', 'true');
        beamGroup.style.opacity = '1';
        const cxStr = s.centerX.toFixed(1);
        const cyStr = s.centerY.toFixed(1);
        const pxStr = beamTarget.x.toFixed(1);
        const pyStr = beamTarget.y.toFixed(1);

        beamGradRef.current?.setAttribute('x1', cxStr);
        beamGradRef.current?.setAttribute('y1', cyStr);
        beamGradRef.current?.setAttribute('x2', pxStr);
        beamGradRef.current?.setAttribute('y2', pyStr);
        beamStopMidRef.current?.setAttribute('stop-color', beamTarget.color);
        beamStopEndRef.current?.setAttribute('stop-color', beamTarget.color);

        for (const line of [beamGlowRef.current, beamCoreRef.current]) {
          line?.setAttribute('x1', cxStr);
          line?.setAttribute('y1', cyStr);
          line?.setAttribute('x2', pxStr);
          line?.setAttribute('y2', pyStr);
        }
        beamGlowRef.current?.setAttribute('stroke', beamTarget.color);
      } else {
        beamGroup.setAttribute('data-visible', 'false');
        beamGroup.style.opacity = '0';
      }
    }

    // Update orbiting cosmic stardust particles
    for (const dust of COSMIC_DUST) {
      const dot = dustRefs.current.get(dust.id);
      if (!dot) continue;
      const omega = -(Math.PI * 2) / dust.baseDurationSec;
      const angle = dust.phaseOffsetRad + t * omega;
      const proj = projectOrbitPoint3D(s.outerRadius * dust.radiusRatio, angle, s.camera);
      dot.setAttribute('cx', (s.centerX + proj.x).toFixed(1));
      dot.setAttribute('cy', (s.centerY + proj.y).toFixed(1));
    }

    // Gentle dash rotation on the 2 inner sun corona rings
    if (coronaCwRef.current) {
      coronaCwRef.current.style.strokeDashoffset = `${(-t * 14).toFixed(1)}`;
    }
    if (coronaCcwRef.current) {
      coronaCcwRef.current.style.strokeDashoffset = `${(t * 9).toFixed(1)}`;
    }
  }, []);

  // Immediately position planets whenever camera, layout, projects, or highlight changes
  useLayoutEffect(() => {
    applyFrame();
  }, [applyFrame, camera, stageSize, placements, highlightedProjectId]);

  // Single rAF loop (stops cleanly whenever paused, reduced motion, hovered, or tab hidden)
  useEffect(() => {
    if (effectivePaused) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      simTimeRef.current += dt * stateRef.current.speedMultiplier;
      applyFrame();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [effectivePaused, applyFrame]);

  // Pointer drag-to-tilt handlers (active in Interactive Mode)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveMode) return;
    if ((e.target as HTMLElement).closest('[data-solar-ui="true"], button, input, a')) return;
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startCamera: { ...camera },
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dx = e.clientX - origin.startX;
    const dy = e.clientY - origin.startY;
    if (Math.hypot(dx, dy) > 4) {
      origin.moved = true;
    }
    setCamera(applyCameraDragDelta(origin.startCamera, dx, dy));
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const wasClick = !origin.moved;
    dragOriginRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (wasClick && selectedProjectId) {
      setSelectedProjectId(null);
    }
  };

  const handleZoomStep = (delta: number) => {
    setCamera((prev) => clampSolarCamera({ ...prev, zoom: prev.zoom + delta }));
  };

  const handleResetCamera = () => {
    setCamera({ ...DEFAULT_SOLAR_CAMERA });
  };

  const handleToggleInteractiveMode = () => {
    setInteractiveMode((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedProjectId(null);
        setRingFilter('all');
        setCamera({ ...DEFAULT_SOLAR_CAMERA });
      }
      return next;
    });
  };

  const handlePlanetClick = (projectId: string) => {
    if (!interactiveMode) {
      onOpenProject(projectId);
      return;
    }
    if (selectedProjectId === projectId) {
      onOpenProject(projectId);
    } else {
      setSelectedProjectId(projectId);
      setQuickBranchTitle('');
    }
  };

  const handleToggleBranchTodo = async (node: ProjectNode) => {
    if (!db) return;
    await db.projectNodes.put({
      ...node,
      isTodo: true,
      completed: !node.completed,
      localRev: node.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleQuickAddBranch = async () => {
    if (!db || !selectedProjectId) return;
    const trimmed = quickBranchTitle.trim();
    if (!trimmed) return;
    try {
      await createProjectNode(db, selectedProjectId, null, trimmed);
      setQuickBranchTitle('');
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : pick('Không thể tạo nhánh mới.', 'Could not add branch.')
      );
    }
  };

  const stageStyle = {
    '--solar-tilt-x': `${camera.tiltX}deg`,
    '--solar-tilt-y': `${camera.tiltY}deg`,
    '--solar-zoom': String(camera.zoom),
    '--solar-play-state': effectivePaused ? 'paused' : 'running',
  } as CSSProperties;

  return (
    <div
      ref={stageRef}
      style={stageStyle}
      data-dragging={dragging ? 'true' : 'false'}
      data-interactive={interactiveMode ? 'true' : 'false'}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onDoubleClick={(e) => {
        if (!interactiveMode) return;
        if ((e.target as HTMLElement).closest('[data-solar-ui="true"], button, input, a')) return;
        handleResetCamera();
      }}
      className={`tide-solar-stage relative w-full h-[62dvh] min-h-[480px] sm:min-h-[530px] rounded-[28px] glass-panel overflow-hidden select-none ${
        interactiveMode ? 'touch-none cursor-grab active:cursor-grabbing' : ''
      }`}
      aria-label={pick('Hệ mặt trời quỹ đạo dự án 3D', '3D Solar System project orbit')}
    >
      {/* Ambient Radial Ocean-Cosmos Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, color-mix(in srgb, var(--accent-teal) 15%, transparent) 0%, color-mix(in srgb, var(--accent-cobalt) 6%, transparent) 44%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-75"
        style={{
          background:
            'radial-gradient(circle at 18% 12%, color-mix(in srgb, var(--accent-teal) 10%, transparent) 0%, transparent 36%), radial-gradient(circle at 84% 88%, color-mix(in srgb, var(--accent-cobalt) 10%, transparent) 0%, transparent 38%)',
        }}
      />

      {/* Top Overlay Toolbar: Orbit Filters (left) + Interactive Controls (right) */}
      <div
        data-solar-ui="true"
        className="absolute top-3 inset-x-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none"
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {interactiveMode && projects.length > 0 && (
            <div
              role="group"
              aria-label={pick('Lọc vòng quỹ đạo', 'Filter orbit rings')}
              className="inline-flex items-center p-0.5 rounded-full glass-popover border gap-0.5"
              style={{ borderColor: 'var(--line)' }}
            >
              {(
                [
                  { id: 'all', label: pick('Tất cả', 'All') },
                  { id: 'inner', label: pick('Trong', 'Inner') },
                  { id: 'mid', label: pick('Giữa', 'Mid') },
                  { id: 'outer', label: pick('Ngoài', 'Outer') },
                ] as const
              ).map((item) => {
                const active = ringFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRingFilter(item.id)}
                    className="px-2.5 py-1 rounded-full text-[0.75rem] font-semibold cursor-pointer transition-colors"
                    style={
                      active
                        ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                        : { color: 'var(--muted)' }
                    }
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={interactiveMode}
            onClick={handleToggleInteractiveMode}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-semibold glass-popover border cursor-pointer transition-colors"
            style={
              interactiveMode
                ? {
                    background: 'var(--active-pill-bg)',
                    color: 'var(--active-pill-ink)',
                    borderColor: 'transparent',
                  }
                : { borderColor: 'var(--line)' }
            }
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>{pick('Tương tác', 'Interactive')}</span>
          </button>

          {interactiveMode && (
            <div
              className="inline-flex items-center gap-0.5 p-0.5 rounded-full glass-popover border"
              style={{ borderColor: 'var(--line)' }}
            >
              <button
                type="button"
                onClick={() => setSpeedMultiplier((s) => cycleSpeedMultiplier(s))}
                aria-label={pick(
                  `Tốc độ quỹ đạo ${speedMultiplier}x, bấm để đổi`,
                  `Orbit speed ${speedMultiplier}x, click to cycle`
                )}
                title={pick('Đổi tốc độ quay quỹ đạo', 'Cycle orbit speed')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[0.75rem] font-semibold tabular-nums hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
              >
                <Gauge className="w-3.5 h-3.5 opacity-80" />
                <span>{speedMultiplier}×</span>
              </button>

              <button
                type="button"
                onClick={() => handleZoomStep(-0.12)}
                aria-label={pick('Thu nhỏ góc nhìn 3D', 'Zoom out 3D view')}
                className="p-1.5 rounded-full hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomStep(0.12)}
                aria-label={pick('Phóng to góc nhìn 3D', 'Zoom in 3D view')}
                className="p-1.5 rounded-full hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              {cameraModified && (
                <button
                  type="button"
                  onClick={handleResetCamera}
                  aria-label={pick('Đặt lại góc nhìn mặc định', 'Reset default 3D angle')}
                  title={pick('Đặt lại góc nhìn 3D', 'Reset 3D angle')}
                  className="p-1.5 rounded-full hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {!motionReduced && (
            <button
              type="button"
              onClick={() => setUserPaused((v) => !v)}
              aria-label={
                userPaused
                  ? pick('Tiếp tục xoay quỹ đạo', 'Resume orbit animation')
                  : pick('Tạm dừng xoay quỹ đạo', 'Pause orbit animation')
              }
              title={
                userPaused
                  ? pick('Tiếp tục xoay quỹ đạo', 'Resume orbit')
                  : pick('Tạm dừng xoay quỹ đạo', 'Pause orbit')
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[0.8125rem] font-semibold glass-popover border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              style={{ borderColor: 'var(--line)' }}
            >
              {userPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {userPaused ? pick('Tiếp tục', 'Play') : pick('Dừng', 'Pause')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Projected 3D Orbital Tracks, Corona Rings & Stardust SVG (z-10, purely visual) */}
      <svg
        aria-hidden="true"
        width={stageSize.width}
        height={stageSize.height}
        viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
        className="pointer-events-none absolute inset-0 z-10 w-full h-full"
      >
        {/* 3 Concentric 3D Dashed Orbit Rings */}
        {projectedOrbitPaths.map((ring) => {
          const isHighlighted = highlightedRingId === ring.id || ringFilter === ring.id;
          const isDimmed = ringFilter !== 'all' && ringFilter !== ring.id;
          return (
            <path
              key={ring.id}
              d={ring.d}
              fill="none"
              stroke={isHighlighted ? 'var(--accent-teal)' : 'currentColor'}
              strokeOpacity={isDimmed ? 0.08 : isHighlighted ? 0.56 : 0.19}
              strokeWidth={isHighlighted ? 1.5 : 1.15}
              strokeDasharray="5 6"
              className="transition-[stroke-opacity,stroke-width] duration-200"
            />
          );
        })}

        {/* 2 Counter-Rotating Inner Sun Corona Rings */}
        <path
          ref={coronaCwRef}
          d={coronaPaths.cw}
          fill="none"
          stroke="var(--accent-teal)"
          strokeOpacity="0.34"
          strokeWidth="1.2"
          strokeDasharray="4 6"
        />
        <path
          ref={coronaCcwRef}
          d={coronaPaths.ccw}
          fill="none"
          stroke="var(--accent-teal)"
          strokeOpacity="0.2"
          strokeWidth="1"
          strokeDasharray="3 7"
        />

        {/* Orbiting Cosmic Ocean Stardust Particles */}
        {COSMIC_DUST.map((dust) => (
          <circle
            key={dust.id}
            ref={(el) => {
              if (el) dustRefs.current.set(dust.id, el);
              else dustRefs.current.delete(dust.id);
            }}
            cx={centerX}
            cy={centerY}
            r="2"
            fill={dust.color}
            opacity="0.52"
          />
        ))}
      </svg>

      {/* Glowing Laser Beam Layer connecting Central Tide Sun to Hovered / Selected Planet (z-19) */}
      <svg
        aria-hidden="true"
        width={stageSize.width}
        height={stageSize.height}
        viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
        className="pointer-events-none absolute inset-0 z-[19] w-full h-full"
      >
        <defs>
          <linearGradient
            ref={beamGradRef}
            id={beamGradId}
            gradientUnits="userSpaceOnUse"
            x1={centerX}
            y1={centerY}
            x2={centerX}
            y2={centerY}
          >
            <stop offset="0%" stopColor="rgba(255,255,255,0)" />
            <stop offset="22%" stopColor="rgba(255,255,255,0.28)" />
            <stop ref={beamStopMidRef} offset="78%" stopColor="#14b8a6" />
            <stop ref={beamStopEndRef} offset="100%" stopColor="#14b8a6" />
          </linearGradient>
        </defs>
        <g
          ref={beamGroupRef}
          className="tide-solar-beam transition-opacity duration-200"
          data-visible="false"
          style={{ opacity: 0 }}
        >
          <line
            ref={beamGlowRef}
            x1={centerX}
            y1={centerY}
            x2={centerX}
            y2={centerY}
            stroke="#14b8a6"
            strokeOpacity="0.28"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <line
            ref={beamCoreRef}
            x1={centerX}
            y1={centerY}
            x2={centerX}
            y2={centerY}
            stroke={`url(#${beamGradId})`}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>
      </svg>

      {/* Central Tide Sun Core (z-20: back-arc planets tuck behind, front-arc planets glide in front!) */}
      <div
        className="pointer-events-none absolute z-20 flex items-center justify-center"
        style={{
          left: `${centerX}px`,
          top: `${centerY}px`,
          transform: 'translate(-50%, -50%)',
        }}
      >
        <div
          aria-hidden="true"
          className="tide-solar-sun-aura pointer-events-none absolute w-[88px] h-[88px] sm:w-[116px] sm:h-[116px] rounded-full blur-md"
          style={{
            background:
              'radial-gradient(circle, rgba(20, 184, 166, 0.36) 0%, rgba(14, 165, 233, 0.1) 60%, transparent 76%)',
          }}
        />
        <button
          type="button"
          data-solar-ui="true"
          onClick={() => {
            if (selectedProjectId) setSelectedProjectId(null);
            else if (interactiveMode && cameraModified) handleResetCamera();
          }}
          aria-label={pick(
            `Tâm quỹ đạo Tide (${projects.length} dự án)`,
            `Tide solar core (${projects.length} ${projects.length === 1 ? 'project' : 'projects'})`
          )}
          className="pointer-events-auto relative w-14 h-14 sm:w-20 sm:h-20 rounded-full border-2 border-teal-500/45 flex flex-col items-center justify-center cursor-pointer transition-transform hover:scale-105"
          style={{
            background: '#081724',
            color: '#5eead4',
            boxShadow:
              '0 0 32px rgba(20, 184, 166, 0.32), inset 0 1px 1px rgba(255,255,255,0.16)',
          }}
        >
          <OrbitIcon className="tide-solar-core-icon w-6 h-6 sm:w-7 sm:h-7 text-teal-400" />
          <span className="text-[10px] sm:text-[11px] font-bold tracking-tight text-white/90 leading-none mt-1 tabular-nums">
            {projects.length > 0 ? projects.length : 'Tide'}
          </span>
        </button>
      </div>

      {/* Orbiting Project Planet Pills (Flat 2D screen-space buttons for 100% bulletproof click/hover!) */}
      {placements.map((item) => {
        const { project, ringId, nodeCount, completionPct } = item;
        const isHighlighted = highlightedProjectId === project.id;
        const isDimmedByFilter = ringFilter !== 'all' && ringFilter !== ringId;
        const isDimmedBySelection =
          interactiveMode && selectedProjectId !== null && selectedProjectId !== project.id;
        const dimmed = isDimmedByFilter || isDimmedBySelection;

        const circumference = 2 * Math.PI * 8;
        const dashOffset = circumference - (completionPct / 100) * circumference;

        return (
          <button
            key={project.id}
            ref={(el) => {
              if (el) planetBtnRefs.current.set(project.id, el);
              else planetBtnRefs.current.delete(project.id);
            }}
            type="button"
            data-solar-ui="true"
            data-active={isHighlighted ? 'true' : 'false'}
            onMouseEnter={() => setHoveredProjectId(project.id)}
            onMouseLeave={() =>
              setHoveredProjectId((curr) => (curr === project.id ? null : curr))
            }
            onFocus={() => setHoveredProjectId(project.id)}
            onBlur={() =>
              setHoveredProjectId((curr) => (curr === project.id ? null : curr))
            }
            onClick={(e) => {
              e.stopPropagation();
              handlePlanetClick(project.id);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onOpenProject(project.id);
            }}
            aria-label={pick(
              `${project.title} (${nodeCount} nhánh, ${completionPct}% hoàn thành)`,
              `${project.title} (${nodeCount} ${nodeCount === 1 ? 'branch' : 'branches'}, ${completionPct}% complete)`
            )}
            className="tide-solar-card group"
            style={
              {
                '--planet-color': project.color,
                opacity: dimmed ? 0.28 : 1,
              } as CSSProperties
            }
          >
            <span className="tide-solar-pill">
              <span className="relative w-5 h-5 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110">
                <svg
                  viewBox="0 0 20 20"
                  className="absolute inset-0 w-full h-full -rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.16"
                    strokeWidth="1.8"
                  />
                  {completionPct > 0 && (
                    <circle
                      cx="10"
                      cy="10"
                      r="8"
                      fill="none"
                      stroke={project.color}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                    />
                  )}
                </svg>
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{
                    backgroundColor: project.color,
                    boxShadow: `0 0 10px ${project.color}88`,
                  }}
                />
              </span>

              <span className="text-[11.5px] sm:text-[13px] font-semibold tracking-tight max-w-[96px] sm:max-w-[144px] truncate">
                {project.title}
              </span>

              <span
                className="text-[10.5px] sm:text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full"
                style={{ background: 'var(--soft)', color: 'var(--muted)' }}
              >
                {nodeCount}
              </span>
            </span>
          </button>
        );
      })}

      {/* Empty State Invitation Card (floats cleanly below the live 3D Tide Sun) */}
      {projects.length === 0 && (
        <div
          data-solar-ui="true"
          className="absolute bottom-5 left-1/2 -translate-x-1/2 z-30 w-[min(460px,calc(100%-24px))] rounded-2xl p-4 sm:p-5 text-center glass-popover space-y-3 tide-pop-in"
        >
          <div>
            <FolderKanban className="w-7 h-7 mx-auto mb-1.5 opacity-65" />
            <div className="font-title font-bold text-[1rem]">
              {pick('Bắt đầu dự án sơ đồ nhánh đầu tiên', 'Start your first mind-map project')}
            </div>
            <div className="text-[0.8125rem] mt-1 leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Mỗi dự án sẽ hiển thị trên vòng quỹ đạo để theo dõi tiến độ nhanh; bấm vào dự án để vẽ các nhánh công việc chi tiết.',
                'Each project appears on the orbit rings for quick progress tracking; open any project to map out detailed branches.'
              )}
            </div>
          </div>
          {onSuggestTitle && (
            <div className="flex flex-wrap justify-center gap-1.5">
              {[
                pick('Kế hoạch ôn thi', 'Finals Study Plan'),
                pick('Website cá nhân', 'Personal Website'),
                pick('Chuyến đi cuối tuần', 'Weekend Trip'),
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onSuggestTitle(sample)}
                  className="px-3 py-1 rounded-full text-[0.75rem] font-semibold border hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
                  style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
                >
                  {pick(`Ví dụ: ${sample}`, `Try: ${sample}`)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive Mode: Live Project Spotlight Inspector Card */}
      {inspectorPresence.mounted && displayInspector && (() => {
        const activePlacement = selectedPlacement ?? displayInspector.placement;
        const activeBranches = selectedPlacement ? selectedBranches : displayInspector.branches;
        return (
        <aside
          data-solar-ui="true"
          data-closing={inspectorPresence.closing ? 'true' : undefined}
          aria-label={pick('Chi tiết nhanh dự án đang chọn', 'Selected project quick inspector')}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-3.5 z-40 w-[min(330px,calc(100%-24px))] rounded-2xl p-4 glass-popover space-y-3 tide-pop-in"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-3.5 h-3.5 rounded-full shrink-0"
                style={{
                  backgroundColor: activePlacement.project.color,
                  boxShadow: `0 0 12px ${activePlacement.project.color}80`,
                }}
              />
              <div className="min-w-0">
                <h2 className="font-title font-bold text-[15px] leading-tight truncate">
                  {activePlacement.project.title}
                </h2>
                <div className="text-[11.5px] mt-0.5 tabular-nums" style={{ color: 'var(--muted)' }}>
                  {pick(
                    `${activePlacement.doneCount}/${activePlacement.nodeCount} nhánh hoàn thành (${activePlacement.completionPct}%)`,
                    `${activePlacement.doneCount}/${activePlacement.nodeCount} ${
                      activePlacement.nodeCount === 1 ? 'branch' : 'branches'
                    } done (${activePlacement.completionPct}%)`
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedProjectId(null)}
              aria-label={pick('Đóng bảng xem nhanh dự án', 'Close quick project inspector')}
              className="p-1 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="h-1.5 rounded-full overflow-hidden bg-black/10 dark:bg-white/12">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${activePlacement.completionPct}%`,
                backgroundColor: activePlacement.project.color,
              }}
            />
          </div>

          {activeBranches.length > 0 ? (
            <ul className="space-y-1.5 max-h-[120px] overflow-y-auto tide-no-scrollbar">
              {activeBranches.slice(0, 4).map((branch) => (
                <li key={branch.id} className="flex items-center gap-2 text-[12.5px]">
                  <button
                    type="button"
                    disabled={!db}
                    onClick={() => void handleToggleBranchTodo(branch)}
                    aria-label={
                      branch.completed
                        ? pick(`Đánh dấu chưa xong: ${branch.title}`, `Mark incomplete: ${branch.title}`)
                        : pick(`Đánh dấu hoàn thành: ${branch.title}`, `Mark complete: ${branch.title}`)
                    }
                    className="w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    style={{
                      borderColor: branch.completed ? '#10b981' : activePlacement.project.color,
                      backgroundColor: branch.completed ? '#10b981' : 'transparent',
                      color: '#fff',
                    }}
                  >
                    {branch.completed && <Check className="w-2.5 h-2.5" />}
                  </button>
                  <span
                    className={`truncate ${branch.completed ? 'line-through opacity-55' : 'font-medium'}`}
                  >
                    {branch.title}
                  </span>
                </li>
              ))}
              {activeBranches.length > 4 && (
                <li className="text-[11.5px] pl-6" style={{ color: 'var(--muted)' }}>
                  {pick(
                    `+${activeBranches.length - 4} nhánh khác trong sơ đồ`,
                    `+${activeBranches.length - 4} more branches in mind-map`
                  )}
                </li>
              )}
            </ul>
          ) : (
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              {pick(
                'Chưa có nhánh nào. Thêm nhanh nhánh đầu tiên ngay bên dưới hoặc mở sơ đồ.',
                'No branches yet. Quick-add your first branch below or open the mind-map.'
              )}
            </div>
          )}

          {db && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={quickBranchTitle}
                onChange={(e) => setQuickBranchTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleQuickAddBranch();
                  }
                }}
                placeholder={pick('+ Thêm nhánh nhanh...', '+ Quick branch...')}
                className="flex-1 min-w-0 rounded-full px-3 py-1.5 text-[12.5px] border bg-white/85 dark:bg-slate-900/85"
                style={{ borderColor: 'var(--line-strong)' }}
              />
              <button
                type="button"
                onClick={() => void handleQuickAddBranch()}
                aria-label={pick('Thêm nhánh mới', 'Add branch')}
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                style={{ background: 'var(--soft)', border: '1px solid var(--line-strong)' }}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => onOpenProject(activePlacement.project.id)}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-full text-[13px] font-semibold cursor-pointer transition-transform active:scale-[0.98]"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <span>{pick('Mở sơ đồ nhánh', 'Open Mind-Map')}</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </aside>
        );
      })()}

      {/* Subtle Bottom-Left Interaction Hint */}
      {projects.length > 0 && (!selectedPlacement || !interactiveMode) && (
        <div
          className="hidden sm:block absolute bottom-3.5 left-4 z-20 text-[11.5px] pointer-events-none"
          style={{ color: 'var(--muted)' }}
        >
          {interactiveMode
            ? pick(
                'Kéo để xoay góc 3D — Bấm vào hành tinh để xem nhanh hoặc bấm đúp để mở sơ đồ',
                'Drag to tilt 3D plane — Click any planet to inspect or double-click to open mind-map'
              )
            : pick(
                'Di chuột vào hành tinh để nối tia sáng — Bấm để mở sơ đồ nhánh',
                'Hover any planet to illuminate its beam — Click to open its mind-map'
              )}
        </div>
      )}
    </div>
  );
}
