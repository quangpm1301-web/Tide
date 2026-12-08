import { useMemo, useRef, useState } from 'react';
import { FolderKanban, LayoutGrid, Orbit, Plus, Trash2 } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createProject } from '../../domain/projects';
import { softDeleteProjectWithUndo } from '../../domain/trash';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import type { Project, ProjectNode } from '../../types/models';
import { MindMapCanvas } from './MindMapCanvas';
import { OrbitUniverseView } from './OrbitUniverseView';

interface ProjectsPageProps {
  db: TideDatabase;
  projects: Project[];
  projectNodes: ProjectNode[];
  motionEnabled: boolean;
}

export function ProjectsPage({
  db,
  projects,
  projectNodes,
  motionEnabled,
}: ProjectsPageProps) {
  const { setActiveUndo, showNotice } = useUiStore();
  const { pick } = useI18n();
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'orbit' | 'grid'>('orbit');
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const createInputRef = useRef<HTMLInputElement>(null);

  const exampleProjects = [
    pick('Kế hoạch ôn thi', 'Finals Study Plan'),
    pick('Website cá nhân', 'Personal Website'),
    pick('Chuyến đi cuối tuần', 'Weekend Trip'),
  ];

  const handleUseExample = (title: string) => {
    setNewProjectTitle(title);
    createInputRef.current?.focus();
  };

  const activeProjects = useMemo(
    () =>
      projects
        .filter((p) => p.deletedAt === null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [projects]
  );

  const openProject = openProjectId
    ? activeProjects.find((p) => p.id === openProjectId) ?? null
    : null;

  const handleCreateProject = async () => {
    const trimmed = newProjectTitle.trim();
    if (!trimmed) return;
    try {
      const created = await createProject(db, trimmed);
      setNewProjectTitle('');
      setOpenProjectId(created.id);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể tạo dự án.', 'Could not create project.'));
    }
  };

  const handleDeleteProject = async (proj: Project) => {
    try {
      const undo = await softDeleteProjectWithUndo(db, proj.id);
      setActiveUndo(undo);
      if (openProjectId === proj.id) setOpenProjectId(null);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa dự án.', 'Could not delete project.'));
    }
  };

  if (openProject) {
    return (
      <div key={`mindmap-${openProject.id}`} className="tide-view-enter">
        <MindMapCanvas
          db={db}
          project={openProject}
          nodes={projectNodes}
          onBack={() => setOpenProjectId(null)}
        />
      </div>
    );
  }

  return (
    <div key="projects-hub" className="pb-6 tide-view-enter">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <div>
          <h1 className="tide-page-title">{pick('Dự án', 'Projects')}</h1>
          <p className="text-[0.9375rem] mt-1.5" style={{ color: 'var(--muted)' }}>
            {viewMode === 'orbit'
              ? pick(
                  'Quỹ đạo: xem tổng quan tất cả dự án và tiến độ xoay quanh tâm. Bấm vào một dự án để mở sơ đồ nhánh.',
                  'Orbit: see all projects and progress at a glance around the center. Select any project to open its mind-map.'
                )
              : pick(
                  'Danh sách: duyệt nhanh các dự án theo từng thẻ gọn và mở thẳng bảng vẽ sơ đồ nhánh.',
                  'List: browse projects as clean cards and jump directly into each branch mind-map.'
                )}
          </p>
        </div>

        {/* View Toggle: Vũ trụ Quỹ đạo | Danh sách */}
        <div
          role="tablist"
          aria-label={pick('Chế độ xem dự án', 'Project view mode')}
          onKeyDown={(e) => handleTabListKeyDown(e, ['orbit', 'grid'] as const, viewMode, setViewMode)}
          className="inline-flex p-1 rounded-full border gap-1"
          style={{ background: 'var(--soft)', borderColor: 'var(--line)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'orbit'}
            tabIndex={viewMode === 'orbit' ? 0 : -1}
            onClick={() => setViewMode('orbit')}
            title={pick('Xem tổng quan các dự án dạng quỹ đạo trực quan', 'Visual orbit overview of all projects')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
            style={
              viewMode === 'orbit'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            <Orbit className="w-4 h-4" />
            <span>{pick('Quỹ đạo', 'Orbit')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grid'}
            tabIndex={viewMode === 'grid' ? 0 : -1}
            onClick={() => setViewMode('grid')}
            title={pick('Xem dự án dạng lưới thẻ để duyệt nhanh', 'Card list view for quick browsing')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
            style={
              viewMode === 'grid'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            <LayoutGrid className="w-4 h-4" />
            <span>{pick('Danh sách', 'List')}</span>
          </button>
        </div>
      </div>

      {viewMode === 'orbit' ? (
        <div key="proj-orbit" className="tide-view-enter">
          <OrbitUniverseView
            db={db}
            projects={activeProjects}
            projectNodes={projectNodes}
            motionEnabled={motionEnabled}
            onOpenProject={(id) => setOpenProjectId(id)}
            onSuggestTitle={handleUseExample}
          />
        </div>
      ) : activeProjects.length === 0 ? (
        <div key="proj-empty" className="rounded-3xl p-8 sm:p-10 text-center glass-panel max-w-xl mx-auto space-y-4 tide-view-enter">
          <FolderKanban className="w-9 h-9 mx-auto opacity-50" />
          <div className="space-y-1">
            <div className="font-semibold text-[1.0625rem]">{pick('Chưa có dự án nào', 'No projects yet')}</div>
            <div className="text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
              {pick(
                'Mỗi dự án là một bảng vẽ sơ đồ nhánh cho kế hoạch dài ngày. Nhập tên bên dưới hoặc chọn nhanh một gợi ý:',
                'Each project is a branch mind-map for bigger plans. Type a name below or try an example:'
              )}
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {exampleProjects.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => handleUseExample(ex)}
                className="px-3.5 py-1.5 rounded-full text-[0.875rem] font-medium border hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
              >
                {pick(`Ví dụ: ${ex}`, `Example: ${ex}`)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div key="proj-grid" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 tide-view-enter">
          {activeProjects.map((proj) => {
            const pNodes = projectNodes.filter(
              (n) => n.projectId === proj.id && n.deletedAt === null
            );
            const doneCount = pNodes.filter((n) => n.completed).length;

            return (
              <div
                key={proj.id}
                className="rounded-[22px] p-5 glass-panel flex flex-col justify-between gap-4 hover:shadow-md transition-all"
              >
                <button
                  type="button"
                  onClick={() => setOpenProjectId(proj.id)}
                  className="text-left space-y-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-4 h-4 rounded-full shrink-0"
                      style={{ backgroundColor: proj.color }}
                    />
                    <h2 className="font-title font-bold text-[17px] truncate">{proj.title}</h2>
                  </div>
                  <div className="text-[12.5px] font-medium tabular-nums" style={{ color: 'var(--muted)' }}>
                    {pick(`${pNodes.length} nhánh`, `${pNodes.length} branches`)}
                    {doneCount > 0 ? pick(`, ${doneCount} hoàn thành`, `, ${doneCount} done`) : ''}
                  </div>
                </button>

                <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor: 'var(--line)' }}>
                  <button
                    type="button"
                    onClick={() => setOpenProjectId(proj.id)}
                    className="text-[12.5px] font-semibold hover:underline cursor-pointer"
                  >
                    {pick('Mở sơ đồ nhánh →', 'Open Mind-Map →')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProject(proj)}
                    aria-label={pick(`Xóa dự án ${proj.title}`, `Delete project ${proj.title}`)}
                    className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered Sticky Bottom Quick-Capture Pill (always dead-center inside main regardless of sidebar state!) */}
      <div className="sticky bottom-5 md:bottom-[92px] z-30 mt-6 flex justify-center pointer-events-none">
        <div className="pointer-events-auto w-[min(520px,100%)] flex items-center gap-2 p-2 pl-4 rounded-full glass-panel-strong shadow-lg tide-focus-shell">
          <input
            ref={createInputRef}
            type="text"
            value={newProjectTitle}
            onChange={(e) => setNewProjectTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleCreateProject();
              }
            }}
            placeholder={pick('Một dự án đang nghĩ tới...', 'A project on your mind...')}
            className="flex-1 bg-transparent text-[1rem] outline-none tide-bare-input"
          />
          <button
            type="button"
            onClick={() => void handleCreateProject()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold cursor-pointer shrink-0"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <Plus className="w-4 h-4" />
            {pick('Tạo', 'Create')}
          </button>
        </div>
      </div>
    </div>
  );
}
