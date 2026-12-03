import { useMemo, useState } from 'react';
import { FolderKanban, Plus, Trash2 } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createProject } from '../../domain/projects';
import { softDeleteProjectWithUndo } from '../../domain/trash';
import { useUiStore } from '../../store/uiStore';
import type { Project, ProjectNode } from '../../types/models';
import { MindMapCanvas } from './MindMapCanvas';

interface ProjectsPageProps {
  db: TideDatabase;
  projects: Project[];
  projectNodes: ProjectNode[];
}

export function ProjectsPage({ db, projects, projectNodes }: ProjectsPageProps) {
  const { setActiveUndo, showNotice } = useUiStore();
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [newProjectTitle, setNewProjectTitle] = useState('');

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
      showNotice('error', err instanceof Error ? err.message : 'Không thể tạo dự án.');
    }
  };

  const handleDeleteProject = async (proj: Project) => {
    try {
      const undo = await softDeleteProjectWithUndo(db, proj.id);
      setActiveUndo(undo);
      if (openProjectId === proj.id) setOpenProjectId(null);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể xóa dự án.');
    }
  };

  if (openProject) {
    return (
      <MindMapCanvas
        db={db}
        project={openProject}
        nodes={projectNodes}
        onBack={() => setOpenProjectId(null)}
      />
    );
  }

  return (
    <div className="pb-24">
      <h1 className="font-title font-extrabold text-[32px] md:text-[36px] tracking-[-0.045em] mb-2">
        Project
      </h1>
      <p className="text-[13.5px] mb-6" style={{ color: 'var(--muted)' }}>
        Tổ chức ý tưởng theo sơ đồ nhánh. Chọn một dự án để mở bảng vẽ.
      </p>

      {activeProjects.length === 0 ? (
        <div className="rounded-3xl p-10 text-center glass-panel max-w-xl mx-auto">
          <FolderKanban className="w-9 h-9 mx-auto mb-2 opacity-40" />
          <div className="font-semibold text-[16px]">Chưa có dự án nào</div>
          <div className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>
            Nhập tên dự án ở thanh bên dưới để bắt đầu gieo nhánh ý tưởng đầu tiên.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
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
                    {pNodes.length} nhánh {doneCount > 0 ? `· ${doneCount} hoàn thành` : ''}
                  </div>
                </button>

                <div className="flex items-center justify-between pt-3 border-t" style={{ borderColor: 'var(--line)' }}>
                  <button
                    type="button"
                    onClick={() => setOpenProjectId(proj.id)}
                    className="text-[12.5px] font-semibold hover:underline cursor-pointer"
                  >
                    Mở Mind-Map →
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProject(proj)}
                    aria-label={`Xóa dự án ${proj.title}`}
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

      {/* Floating Bottom Quick-Capture Pill */}
      <div className="fixed bottom-5 left-1/2 md:left-[calc(50%+118px)] -translate-x-1/2 z-30 w-[min(480px,calc(100vw-28px))]">
        <div className="flex items-center gap-2 p-2 pl-4 rounded-full glass-panel-strong shadow-lg tide-focus-shell">
          <input
            type="text"
            value={newProjectTitle}
            onChange={(e) => setNewProjectTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleCreateProject();
              }
            }}
            placeholder="Một project đang nghĩ tới..."
            className="flex-1 bg-transparent text-[13.5px] outline-none tide-bare-input"
          />
          <button
            type="button"
            onClick={() => void handleCreateProject()}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-[12.5px] font-semibold cursor-pointer shrink-0"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            Tạo
          </button>
        </div>
      </div>
    </div>
  );
}
