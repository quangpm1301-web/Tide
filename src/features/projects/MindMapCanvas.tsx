import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { createProjectNode, reparentProjectNode } from '../../domain/projects';
import { softDeleteProjectNodeSubtreeWithUndo } from '../../domain/trash';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';
import type { Project, ProjectNode } from '../../types/models';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { FloatingMenuPortal } from '../../components/ui/FloatingMenuPortal';

type NodeSize = 'sm' | 'md' | 'lg';
type TextDensity = 'default' | 'more' | 'max';

interface MindMapCanvasProps {
  db: TideDatabase;
  project: Project;
  nodes: ProjectNode[];
  onBack: () => void;
}

export function MindMapCanvas({ db, project, nodes, onBack }: MindMapCanvasProps) {
  const { setActiveUndo, showNotice } = useUiStore();
  const { pick } = useI18n();
  const optionsBtnRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const activeNodes = useMemo(
    () => nodes.filter((n) => n.projectId === project.id && n.deletedAt === null),
    [nodes, project.id]
  );

  // Pan & Zoom state
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [dragNodePos, setDragNodePos] = useState<{ id: string; x: number; y: number } | null>(null);
  const draggingPanRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const draggingNodeRef = useRef<{
    node: ProjectNode;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);

  // Display options popover
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsPresence = useAnimatedPresence(optionsOpen, 155);
  const [nodeSize, setNodeSize] = useState<NodeSize>('md');
  const [density, setDensity] = useState<TextDensity>('default');
  const [showPreview, setShowPreview] = useState(true);

  // Selected / Adding / Expanded state
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [addingUnderParentId, setAddingUnderParentId] = useState<string | 'root' | null>(null);
  const [displayAddingParentId, setDisplayAddingParentId] = useState<string | 'root' | null>(null);
  const quickAddPresence = useAnimatedPresence(addingUnderParentId !== null, 160);
  const [newNodeTitle, setNewNodeTitle] = useState('');

  useEffect(() => {
    if (addingUnderParentId !== null) setDisplayAddingParentId(addingUnderParentId);
  }, [addingUnderParentId]);
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(null);
  const [expandedTitle, setExpandedTitle] = useState('');
  const [expandedRichNote, setExpandedRichNote] = useState('');

  const nodeById = useMemo(() => new Map(activeNodes.map((n) => [n.id, n])), [activeNodes]);
  const expandedNode = expandedNodeId ? nodeById.get(expandedNodeId) ?? null : null;

  // Clear orphaned UI focus states whenever a branch is deleted (e.g. subtree delete or external change)
  useEffect(() => {
    if (selectedNodeId && !nodeById.has(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    if (expandedNodeId && !nodeById.has(expandedNodeId)) {
      setExpandedNodeId(null);
    }
    if (addingUnderParentId && addingUnderParentId !== 'root' && !nodeById.has(addingUnderParentId)) {
      setAddingUnderParentId(null);
    }
  }, [nodeById, selectedNodeId, expandedNodeId, addingUnderParentId]);

  const sizeWidth = nodeSize === 'sm' ? 185 : nodeSize === 'lg' ? 260 : 220;
  const previewClamp = density === 'max' ? 'line-clamp-5' : density === 'more' ? 'line-clamp-3' : 'line-clamp-2';

  const handleAddNode = async (parentKey: string | 'root') => {
    const trimmed = newNodeTitle.trim();
    if (!trimmed) return;
    try {
      const created = await createProjectNode(
        db,
        project.id,
        parentKey === 'root' ? null : parentKey,
        trimmed
      );
      setNewNodeTitle('');
      setAddingUnderParentId(null);
      setSelectedNodeId(created.id);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể tạo nhánh.', 'Could not create branch.'));
    }
  };

  const handleDeleteNode = async (node: ProjectNode) => {
    try {
      const undo = await softDeleteProjectNodeSubtreeWithUndo(db, node.id);
      setActiveUndo(undo);
      if (selectedNodeId === node.id) setSelectedNodeId(null);
      if (expandedNodeId === node.id) setExpandedNodeId(null);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa nhánh.', 'Could not delete branch.'));
    }
  };

  const handleToggleTodo = async (node: ProjectNode) => {
    const now = new Date().toISOString();
    await db.projectNodes.put({
      ...node,
      isTodo: true,
      completed: !node.completed,
      localRev: node.localRev + 1,
      updatedAt: now,
    });
  };

  const handleReparent = async (nodeId: string, newParentVal: string) => {
    try {
      await reparentProjectNode(db, nodeId, newParentVal === '__root__' ? null : newParentVal);
      showNotice('success', pick('Đã chuyển nhánh cha.', 'Parent branch updated.'));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể đổi nhánh cha.', 'Could not change parent branch.'));
    }
  };

  const openExpanded = (node: ProjectNode) => {
    setExpandedNodeId(node.id);
    setExpandedTitle(node.title);
    setExpandedRichNote(node.richNote);
  };

  const saveExpanded = async () => {
    if (!expandedNode) return;
    const trimmed = expandedTitle.trim();
    if (!trimmed) {
      showNotice('error', pick('Tiêu đề nhánh không được để trống.', 'Branch title cannot be empty.'));
      return;
    }
    await db.projectNodes.put({
      ...expandedNode,
      title: trimmed,
      richNote: expandedRichNote,
      localRev: expandedNode.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
    setExpandedNodeId(null);
  };

  const fitToView = () => {
    setPan({ x: 0, y: 0 });
    setZoom(1);
  };

  // Compute SVG Bézier curves connecting root (0,0) -> top branches -> child branches
  const edges = useMemo(() => {
    const getPos = (n: ProjectNode) =>
      dragNodePos && dragNodePos.id === n.id ? dragNodePos : { x: n.x, y: n.y };
    return activeNodes.map((n) => {
      const parent = n.parentId ? nodeById.get(n.parentId) : null;
      const pPos = parent ? getPos(parent) : { x: 0, y: 0 };
      const cPos = getPos(n);
      const sx = pPos.x;
      const sy = pPos.y;
      const tx = cPos.x;
      const ty = cPos.y;
      const dx = (tx - sx) * 0.45;
      const d = `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;
      return { id: n.id, d };
    });
  }, [activeNodes, nodeById, dragNodePos]);

  const onCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-mindmap-interactive="true"]')) return;
    setSelectedNodeId(null);
    draggingPanRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingNodeRef.current) {
      const drag = draggingNodeRef.current;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 2) return;
      const nextX = Math.round(drag.origX + dx / zoom);
      const nextY = Math.round(drag.origY + dy / zoom);
      drag.x = nextX;
      drag.y = nextY;
      drag.moved = true;
      setDragNodePos({ id: drag.node.id, x: nextX, y: nextY });
      return;
    }
    if (draggingPanRef.current) {
      const { startX, startY, origX, origY } = draggingPanRef.current;
      setPan({ x: origX + (e.clientX - startX), y: origY + (e.clientY - startY) });
    }
  };

  const finishDrag = (commit: boolean) => {
    draggingPanRef.current = null;
    const drag = draggingNodeRef.current;
    draggingNodeRef.current = null;
    setDragNodePos(null);
    if (commit && drag && drag.moved) {
      const { node, x, y } = drag;
      void db.projectNodes.get(node.id).then((fresh) => {
        if (fresh && fresh.deletedAt === null) {
          return db.projectNodes.put({
            ...fresh,
            x,
            y,
            localRev: fresh.localRev + 1,
            updatedAt: new Date().toISOString(),
          });
        }
      });
    }
  };

  const onCanvasPointerUp = () => finishDrag(true);
  const onCanvasPointerCancel = () => finishDrag(false);

  return (
    <div className="space-y-3">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[13px] font-semibold glass-panel cursor-pointer hover:scale-[1.02] transition-transform"
          >
            <ArrowLeft className="w-4 h-4" />
            {pick('Danh sách dự án', 'All Projects')}
          </button>
          <h1 className="font-title font-bold text-[22px] sm:text-[24px] tracking-[-0.015em] leading-tight truncate max-w-[260px] sm:max-w-[420px]">
            {project.title}
          </h1>
          <span
            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium tabular-nums border"
            style={{ background: 'var(--soft)', borderColor: 'var(--line)', color: 'var(--muted)' }}
          >
            {pick(`${activeNodes.length} nhánh`, `${activeNodes.length} branches`)}
          </span>
        </div>

        <div className="relative">
          <button
            ref={optionsBtnRef}
            type="button"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[12.5px] font-semibold glass-panel cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {pick('Tùy chọn hiển thị ý tưởng', 'Idea Display Options')}
          </button>

          <FloatingMenuPortal
            anchorEl={optionsBtnRef.current}
            mounted={optionsPresence.mounted}
            closing={optionsPresence.closing}
            onClose={() => setOptionsOpen(false)}
            align="right"
            offsetY={8}
            role="dialog"
            ariaLabel={pick('Tùy chọn hiển thị ý tưởng', 'Idea Display Options')}
            className="w-64 max-w-[calc(100vw-24px)] p-3.5 rounded-2xl space-y-3"
          >
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.09em] mb-1.5" style={{ color: 'var(--muted)' }}>
                {pick('Kích thước ý tưởng', 'Card Size')}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { id: 'sm', label: pick('Nhỏ', 'Small') },
                  { id: 'md', label: pick('Vừa', 'Medium') },
                  { id: 'lg', label: pick('To', 'Large') },
                ] as const).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setNodeSize(s.id)}
                    className="py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer border"
                    style={
                      nodeSize === s.id
                        ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                        : { borderColor: 'var(--line-strong)' }
                    }
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.09em] mb-1.5" style={{ color: 'var(--muted)' }}>
                {pick('Mật độ chữ', 'Text Density')}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { id: 'default', label: pick('Mặc định', 'Default') },
                  { id: 'more', label: pick('Nhiều hơn', 'More') },
                  { id: 'max', label: pick('Tối đa', 'Max') },
                ] as const).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDensity(d.id)}
                    className="py-1 rounded-lg text-[11.5px] font-semibold cursor-pointer border"
                    style={
                      density === d.id
                        ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                        : { borderColor: 'var(--line-strong)' }
                    }
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between text-[12.5px] cursor-pointer pt-1">
              <span>{pick('Xem trước ghi chú card', 'Show card note preview')}</span>
              <input
                type="checkbox"
                checked={showPreview}
                onChange={(e) => setShowPreview(e.target.checked)}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
          </FloatingMenuPortal>
        </div>
      </div>

      {/* Interactive Dot-Grid Mind-Map Canvas */}
      <div
        ref={canvasRef}
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp}
        onPointerCancel={onCanvasPointerCancel}
        className="relative w-full h-[64dvh] min-h-[460px] rounded-[26px] glass-panel overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing"
      >
        {/* Inset subtle dot grid so dots never clip jaggedly along the outer border */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 rounded-[18px]"
          style={{
            backgroundImage:
              'radial-gradient(circle, color-mix(in srgb, var(--ink) 16%, transparent) 1.1px, transparent 1.1px)',
            backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
            backgroundPosition: `${pan.x + 12}px ${pan.y + 12}px`,
          }}
        />
        {/* Origin-centered Transformed World */}
        <div
          className="absolute left-1/2 top-1/2"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
        >
          {/* SVG Cubic Bézier Edges */}
          <svg
            width="4000"
            height="4000"
            viewBox="-2000 -2000 4000 4000"
            className="absolute -left-[2000px] -top-[2000px] pointer-events-none"
            aria-hidden="true"
          >
            {edges.map((e) => (
              <path
                key={e.id}
                d={e.d}
                fill="none"
                stroke={project.color}
                strokeOpacity={0.55}
                strokeWidth={2.2}
                strokeLinecap="round"
              />
            ))}
          </svg>

          {/* Root Pill Node at (0, 0) */}
          <div
            data-mindmap-interactive="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-2 px-5 py-3 rounded-full shadow-md"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <span className="font-title font-bold text-[15px] whitespace-nowrap">{project.title}</span>
            <button
              type="button"
              onClick={() => {
                setAddingUnderParentId('root');
                setNewNodeTitle('');
              }}
              aria-label={pick('Thêm nhánh gốc mới', 'Add new root branch')}
              className="w-6 h-6 rounded-full flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
              style={{ background: 'color-mix(in srgb, currentColor 14%, transparent)' }}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Child Branch Nodes */}
          {activeNodes.map((node) => {
            const isSelected = selectedNodeId === node.id;
            const posX = dragNodePos && dragNodePos.id === node.id ? dragNodePos.x : node.x;
            const posY = dragNodePos && dragNodePos.id === node.id ? dragNodePos.y : node.y;
            return (
              <div
                key={node.id}
                data-mindmap-interactive="true"
                onClick={() => setSelectedNodeId(node.id)}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button, select, input')) return;
                  draggingNodeRef.current = {
                    node,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.x,
                    origY: node.y,
                    x: node.x,
                    y: node.y,
                    moved: false,
                  };
                  try {
                    canvasRef.current?.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore if pointer cannot be captured
                  }
                }}
                style={{
                  left: posX,
                  top: posY,
                  width: sizeWidth,
                  borderColor: isSelected ? project.color : 'var(--line-strong)',
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-2xl p-3 glass-panel-strong border-2 cursor-move transition-shadow"
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleToggleTodo(node);
                    }}
                    aria-label={
                      node.completed
                        ? pick('Đánh dấu nhánh chưa xong', 'Mark branch incomplete')
                        : pick('Đánh dấu nhánh hoàn thành', 'Mark branch complete')
                    }
                    className="mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer"
                    style={{
                      borderColor: node.completed ? '#10b981' : project.color,
                      backgroundColor: node.completed ? '#10b981' : 'transparent',
                      color: '#fff',
                    }}
                  >
                    {node.completed && <Check className="w-2.5 h-2.5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-[13.5px] font-semibold leading-snug break-words ${
                        node.completed ? 'line-through opacity-60' : ''
                      }`}
                    >
                      {node.title}
                    </div>
                    {showPreview && node.richNote && (
                      <p
                        className={`text-[11.5px] mt-1 leading-relaxed ${previewClamp}`}
                        style={{ color: 'var(--muted)' }}
                      >
                        {node.richNote}
                      </p>
                    )}
                  </div>
                </div>

                {/* Accessible Node Action Bar (always reachable via keyboard/click when selected) */}
                <div className="flex items-center justify-between gap-1 mt-2.5 pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAddingUnderParentId(node.id);
                        setNewNodeTitle('');
                      }}
                      title={pick('Thêm nhánh con', 'Add child branch')}
                      aria-label={pick(`Thêm nhánh con cho ${node.title}`, `Add child branch under ${node.title}`)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openExpanded(node);
                      }}
                      title={pick('Mở rộng viết đầy đủ', 'Expand full note editor')}
                      aria-label={pick(`Mở rộng ghi chú ${node.title}`, `Expand note for ${node.title}`)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      {pick('Mở rộng', 'Expand')}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteNode(node);
                    }}
                    title={pick('Xóa nhánh (và nhánh con)', 'Delete branch (and children)')}
                    aria-label={pick(`Xóa nhánh ${node.title}`, `Delete branch ${node.title}`)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isSelected && (
                  <div className="mt-2 pt-2 border-t tide-expand-panel" style={{ borderColor: 'var(--line)' }}>
                    <label className="block text-[10.5px] font-semibold mb-1" style={{ color: 'var(--muted)' }}>
                      {pick('Đổi nhánh cha:', 'Change parent:')}
                    </label>
                    <select
                      aria-label={pick(`Đổi nhánh cha cho ${node.title}`, `Change parent for ${node.title}`)}
                      value={node.parentId ?? '__root__'}
                      onChange={(e) => void handleReparent(node.id, e.target.value)}
                      className="w-full text-[11.5px] rounded-lg px-2 py-1 border bg-white/85 dark:bg-slate-900/85"
                      style={{ borderColor: 'var(--line-strong)' }}
                    >
                      <option value="__root__">{pick(`Gốc (${project.title})`, `Root (${project.title})`)}</option>
                      {activeNodes
                        .filter((other) => other.id !== node.id)
                        .map((other) => (
                          <option key={other.id} value={other.id}>
                            {other.title}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating Quick Add Node Bar when spawning a branch */}
        {quickAddPresence.mounted && displayAddingParentId !== null && (
          <div
            data-mindmap-interactive="true"
            data-closing={quickAddPresence.closing ? 'true' : undefined}
            className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 p-2 pl-3 rounded-full glass-panel-strong shadow-lg w-[min(420px,calc(100%-24px))] tide-focus-shell tide-pop-in"
          >
            <input
              type="text"
              value={newNodeTitle}
              onChange={(e) => setNewNodeTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleAddNode(displayAddingParentId);
                } else if (e.key === 'Escape') {
                  setAddingUnderParentId(null);
                }
              }}
              placeholder={
                displayAddingParentId === 'root'
                  ? pick('Tên nhánh mới từ gốc...', 'New root branch title...')
                  : pick(
                      `Nhánh con của "${nodeById.get(displayAddingParentId)?.title ?? ''}"...`,
                      `Child branch of "${nodeById.get(displayAddingParentId)?.title ?? ''}"...`
                    )
              }
              autoFocus
              className="flex-1 bg-transparent px-2 text-[13.5px] outline-none tide-bare-input"
            />
            <button
              type="button"
              onClick={() => void handleAddNode(displayAddingParentId)}
              className="px-4 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer"
              style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
            >
              {pick('Thêm', 'Add')}
            </button>
            <button
              type="button"
              onClick={() => setAddingUnderParentId(null)}
              aria-label={pick('Hủy thêm nhánh', 'Cancel adding branch')}
              className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Bottom-Right Zoom & Fit Bar */}
        <div
          data-mindmap-interactive="true"
          className="absolute bottom-4 right-4 z-20 inline-flex items-center gap-1 p-1 rounded-full glass-panel-strong shadow-sm"
        >
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            aria-label={pick('Thu nhỏ', 'Zoom out')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="text-[12px] font-semibold tabular-nums px-1.5">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
            aria-label={pick('Phóng to', 'Zoom in')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToView}
            aria-label={pick('Căn giữa vừa khung nhìn', 'Fit canvas to view')}
            title={pick('Căn giữa vừa khung nhìn', 'Fit canvas to view')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Focused Full-Height Node Editor Modal ("Mở rộng") */}
      <ModalDialog
        open={expandedNode !== null}
        onClose={() => setExpandedNodeId(null)}
        titleId="node-expanded-title"
        wide
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExpandedNodeId(null)}
              className="px-4 py-2 rounded-full text-[13px] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              {pick('Hủy', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={() => void saveExpanded()}
              className="px-5 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
              style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
            >
              {pick('Lưu ý tưởng', 'Save Idea')}
            </button>
          </div>
        }
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="node-expanded-title" className="font-title font-bold text-[19px]">
            {pick('Chi tiết ý tưởng', 'Idea Details')}
          </h2>
          <button
            type="button"
            onClick={() => setExpandedNodeId(null)}
            aria-label={pick('Đóng chi tiết ý tưởng', 'Close idea details')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <input
            type="text"
            value={expandedTitle}
            onChange={(e) => setExpandedTitle(e.target.value)}
            placeholder={pick('Tiêu đề nhánh...', 'Branch title...')}
            className="w-full rounded-xl px-3.5 py-2.5 text-[15px] font-semibold border bg-white/85 dark:bg-slate-900/80"
            style={{ borderColor: 'var(--line-strong)' }}
          />
          <textarea
            rows={10}
            value={expandedRichNote}
            onChange={(e) => setExpandedRichNote(e.target.value)}
            placeholder={pick('Viết đầy đủ ý tưởng ở đây...', 'Write out the full idea here...')}
            className="w-full rounded-xl px-3.5 py-3 text-[14px] leading-relaxed border bg-white/85 dark:bg-slate-900/80 resize-y"
            style={{ borderColor: 'var(--line-strong)' }}
          />
        </div>
      </ModalDialog>
    </div>
  );
}
