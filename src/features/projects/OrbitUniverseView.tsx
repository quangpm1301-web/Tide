import { useEffect, useMemo, useState } from 'react';
import { FolderKanban, Sparkles } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import type { Project, ProjectNode } from '../../types/models';

interface OrbitUniverseViewProps {
  projects: Project[];
  projectNodes: ProjectNode[];
  motionEnabled: boolean;
  onOpenProject: (projectId: string) => void;
}

export function OrbitUniverseView({
  projects,
  projectNodes,
  motionEnabled,
  onOpenProject,
}: OrbitUniverseViewProps) {
  const { pick } = useI18n();
  const [driftDeg, setDriftDeg] = useState(0);
  const [paused, setPaused] = useState(false);

  // Gentle orbital drift (respects motionEnabled, prefers-reduced-motion, and pauses on hover/focus)
  useEffect(() => {
    if (!motionEnabled || paused || projects.length === 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setDriftDeg((d) => (d + dt * 3.2) % 360);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [motionEnabled, paused, projects.length]);

  const planetStats = useMemo(() => {
    return projects.map((proj, index) => {
      const pNodes = projectNodes.filter((n) => n.projectId === proj.id && n.deletedAt === null);
      const doneCount = pNodes.filter((n) => n.completed).length;
      const ringIndex = index % 3; // 0 = inner, 1 = mid, 2 = outer
      const radiusPct = ringIndex === 0 ? 23 : ringIndex === 1 ? 34 : 43;
      const baseAngle =
        projects.length <= 6
          ? (index * (360 / Math.max(1, projects.length)) - 35) % 360
          : (proj.orbitAngle + index * 47) % 360;
      const speedMul = ringIndex === 0 ? 1.15 : ringIndex === 1 ? 0.82 : 0.58;
      return {
        proj,
        nodeCount: pNodes.length,
        doneCount,
        ringIndex,
        radiusPct,
        baseAngle,
        speedMul,
      };
    });
  }, [projects, projectNodes]);

  if (projects.length === 0) {
    return (
      <div className="rounded-3xl p-10 text-center glass-panel max-w-xl mx-auto">
        <FolderKanban className="w-9 h-9 mx-auto mb-2 opacity-40" />
        <div className="font-semibold text-[16px]">
          {pick('Vũ trụ dự án đang chờ ý tưởng đầu tiên', 'Your project orbit awaits its first idea')}
        </div>
        <div className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>
          {pick(
            'Nhập tên dự án ở thanh bên dưới để thả hành tinh ý tưởng đầu tiên vào quỹ đạo.',
            'Enter a project name below to launch your first planet into orbit.'
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative w-full h-[60dvh] min-h-[460px] rounded-[28px] glass-panel overflow-hidden select-none"
      aria-label={pick('Vũ trụ quỹ đạo dự án', 'Project orbit universe')}
    >
      {/* Subtle radial atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--accent-teal) 14%, transparent) 0%, transparent 66%)',
        }}
      />

      {/* Concentric Orbital Rings */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        {[23, 34, 43].map((r) => (
          <circle
            key={r}
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.14"
            strokeWidth="0.28"
            strokeDasharray="1.2 1.4"
          />
        ))}
      </svg>

      {/* Center Core Sun */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[88px] h-[88px] rounded-full flex flex-col items-center justify-center shadow-lg pointer-events-none"
        style={{
          background: 'var(--active-pill-bg)',
          color: 'var(--active-pill-ink)',
          boxShadow: '0 0 42px color-mix(in srgb, var(--accent-teal) 32%, transparent)',
        }}
      >
        <Sparkles className="w-4 h-4 mb-0.5 opacity-80" />
        <span className="font-title font-extrabold text-[14px] leading-none">Tide</span>
        <span className="text-[10.5px] opacity-75 tabular-nums mt-0.5">
          {pick(`${projects.length} dự án`, `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`)}
        </span>
      </div>

      {/* Orbiting Project Planets */}
      {planetStats.map(({ proj, nodeCount, doneCount, radiusPct, baseAngle, speedMul }) => {
        const angleRad = ((baseAngle + driftDeg * speedMul) * Math.PI) / 180;
        // Slight horizontal aspect compensation so planets sit balanced on widescreen
        const xPct = 50 + Math.cos(angleRad) * radiusPct * 0.92;
        const yPct = 50 + Math.sin(angleRad) * radiusPct * 0.92;
        const pct = nodeCount > 0 ? Math.round((doneCount / nodeCount) * 100) : 0;
        const circumference = 2 * Math.PI * 19;
        const dashOffset = circumference - (pct / 100) * circumference;

        return (
          <button
            key={proj.id}
            type="button"
            onClick={() => onOpenProject(proj.id)}
            style={{
              left: `${xPct.toFixed(2)}%`,
              top: `${yPct.toFixed(2)}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 group flex flex-col items-center gap-1.5 cursor-pointer focus:z-20 hover:z-20 transition-transform hover:scale-105"
            aria-label={pick(
              `Mở dự án ${proj.title} (${nodeCount} nhánh)`,
              `Open project ${proj.title} (${nodeCount} branches)`
            )}
          >
            {/* Glowing Planet Orb + Completion Arc */}
            <span className="relative w-11 h-11 flex items-center justify-center">
              <svg
                viewBox="0 0 44 44"
                className="absolute inset-0 w-full h-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="22"
                  cy="22"
                  r="19"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.16"
                  strokeWidth="2.5"
                />
                {pct > 0 && (
                  <circle
                    cx="22"
                    cy="22"
                    r="19"
                    fill="none"
                    stroke={proj.color}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                )}
              </svg>
              <span
                className="w-7 h-7 rounded-full shadow-md transition-transform group-hover:scale-110"
                style={{
                  backgroundColor: proj.color,
                  boxShadow: `0 0 18px ${proj.color}70`,
                }}
              />
            </span>

            {/* Crisp Glass Planet Label */}
            <span className="px-2.5 py-1 rounded-full glass-panel-strong text-[12px] font-semibold max-w-[148px] truncate shadow-sm">
              {proj.title}
              <span className="ml-1.5 text-[11px] font-medium opacity-70 tabular-nums">
                {nodeCount}
              </span>
            </span>
          </button>
        );
      })}

      {/* Subtle status hint bottom-left */}
      <div
        className="absolute bottom-3.5 left-4 text-[11.5px] pointer-events-none"
        style={{ color: 'var(--muted)' }}
      >
        {pick(
          'Bấm vào hành tinh bất kỳ để mở sơ đồ nhánh — Di chuột vào quỹ đạo để tạm dừng xoay',
          'Click any planet to open its mind-map — Hover orbit to pause rotation'
        )}
      </div>
    </div>
  );
}
