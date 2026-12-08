import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckSquare,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import {
  createNoteGroup,
  createQuickNote,
  deleteNoteGroupWithUndo,
  softDeleteQuickNotesWithUndo,
} from '../../domain/notes';
import { handleMenuKeyDown } from '../../lib/a11y';
import { localizeDefaultName, useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore } from '../../store/uiStore';
import type { NoteGroup, QuickNote } from '../../types/models';
import { FloatingMenuPortal } from '../../components/ui/FloatingMenuPortal';

interface QuickNotesPageProps {
  db: TideDatabase;
  noteGroups: NoteGroup[];
  quickNotes: QuickNote[];
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function QuickNotesPage({ db, noteGroups, quickNotes }: QuickNotesPageProps) {
  const { setActiveUndo, showNotice } = useUiStore();
  const { lang, pick } = useI18n();

  const [query, setQuery] = useState('');
  const [bulkMode, setBulkMode] = useState(false);
  const bulkBarPresence = useAnimatedPresence(bulkMode, 165);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [addingColumn, setAddingColumn] = useState(false);
  const addingColPresence = useAnimatedPresence(addingColumn, 160);
  const [newColName, setNewColName] = useState('');
  const [renamingColId, setRenamingColId] = useState<string | null>(null);
  const [renamingColName, setRenamingColName] = useState('');

  const [composerColId, setComposerColId] = useState<string | null>(null);
  const [composerText, setComposerText] = useState('');
  const [composerLinkUrl, setComposerLinkUrl] = useState('');

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [colMenuId, setColMenuId] = useState<string | null>(null);
  const [displayColMenuId, setDisplayColMenuId] = useState<string | null>(null);
  const [colMenuAnchorEl, setColMenuAnchorEl] = useState<HTMLButtonElement | null>(null);
  const colMenuPresence = useAnimatedPresence(Boolean(colMenuId), 155);

  useEffect(() => {
    if (colMenuId) setDisplayColMenuId(colMenuId);
  }, [colMenuId]);

  const activeColumns = useMemo(
    () => [...noteGroups].filter((g) => g.deletedAt === null).sort((a, b) => a.sortOrder - b.sortOrder),
    [noteGroups]
  );

  const activeNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return quickNotes
      .filter((n) => n.deletedAt === null)
      .filter((n) => !q || n.content.toLowerCase().includes(q) || n.links.some((l) => l.url.toLowerCase().includes(q)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [quickNotes, query]);

  // Prune selection so bulk actions only apply to currently visible filtered notes
  useEffect(() => {
    if (selectedIds.size === 0) return;
    const visibleIds = new Set(activeNotes.map((n) => n.id));
    let changed = false;
    const pruned = new Set<string>();
    for (const id of selectedIds) {
      if (visibleIds.has(id)) pruned.add(id);
      else changed = true;
    }
    if (changed) setSelectedIds(pruned);
  }, [activeNotes, selectedIds]);

  const notesByCol = useMemo(() => {
    const map = new Map<string, QuickNote[]>();
    for (const n of activeNotes) {
      const list = map.get(n.groupId) ?? [];
      list.push(n);
      map.set(n.groupId, list);
    }
    return map;
  }, [activeNotes]);

  const handleAddColumn = async () => {
    const trimmed = newColName.trim();
    if (!trimmed) return;
    try {
      await createNoteGroup(db, trimmed);
      setNewColName('');
      setAddingColumn(false);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể tạo cột.', 'Could not create column.'));
    }
  };

  const handleRenameCol = async (col: NoteGroup) => {
    const trimmed = renamingColName.trim();
    if (!trimmed) {
      setRenamingColId(null);
      return;
    }
    await db.noteGroups.put({
      ...col,
      name: trimmed,
      localRev: col.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
    setRenamingColId(null);
  };

  const handleReorderCol = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= activeColumns.length) return;
    const reordered = [...activeColumns];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved!);
    const now = new Date().toISOString();
    await db.transaction('rw', db.noteGroups, async () => {
      for (let i = 0; i < reordered.length; i++) {
        const col = reordered[i]!;
        if (col.sortOrder !== i) {
          await db.noteGroups.put({ ...col, sortOrder: i, localRev: col.localRev + 1, updatedAt: now });
        }
      }
    });
  };

  const handleDeleteCol = async (col: NoteGroup) => {
    try {
      const undo = await deleteNoteGroupWithUndo(db, col.id);
      setActiveUndo(undo);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa cột.', 'Could not delete column.'));
    }
  };

  const handleCreateNote = async (colId: string) => {
    const trimmed = composerText.trim();
    if (!trimmed) return;
    const links: { label: string; url: string }[] = [];
    const linkTrim = composerLinkUrl.trim();
    if (linkTrim) {
      if (!isSafeHttpUrl(linkTrim)) {
        showNotice('error', pick('Liên kết phải bắt đầu bằng http:// hoặc https://', 'Link must start with http:// or https://'));
        return;
      }
      links.push({ label: new URL(linkTrim).hostname.replace(/^www\./, ''), url: linkTrim });
    }
    try {
      await createQuickNote(db, trimmed, colId, links);
      setComposerText('');
      setComposerLinkUrl('');
      setComposerColId(null);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể lưu ghi chú.', 'Could not save note.'));
    }
  };

  const handleSaveEditNote = async (note: QuickNote) => {
    const trimmed = editingNoteText.trim();
    if (!trimmed) {
      setEditingNoteId(null);
      return;
    }
    await db.quickNotes.put({
      ...note,
      content: trimmed,
      localRev: note.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
    setEditingNoteId(null);
  };

  const handleMoveNote = async (note: QuickNote, targetGroupId: string) => {
    if (note.groupId === targetGroupId) return;
    await db.quickNotes.put({
      ...note,
      groupId: targetGroupId,
      localRev: note.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDeleteNotes = async (ids: string[]) => {
    try {
      const undo = await softDeleteQuickNotesWithUndo(db, ids);
      setActiveUndo(undo);
      setSelectedIds(new Set());
      if (bulkMode && ids.length === selectedIds.size) setBulkMode(false);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa ghi chú.', 'Could not delete notes.'));
    }
  };

  const handleBulkMove = async (targetGroupId: string) => {
    const now = new Date().toISOString();
    await db.transaction('rw', db.quickNotes, async () => {
      for (const id of selectedIds) {
        const n = await db.quickNotes.get(id);
        if (n && n.deletedAt === null) {
          await db.quickNotes.put({ ...n, groupId: targetGroupId, localRev: n.localRev + 1, updatedAt: now });
        }
      }
    });
    showNotice(
      'success',
      pick(`Đã chuyển ${selectedIds.size} ghi chú.`, `Moved ${selectedIds.size} note(s).`)
    );
    setSelectedIds(new Set());
    setBulkMode(false);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalSavedNotes = useMemo(
    () => quickNotes.filter((n) => n.deletedAt === null).length,
    [quickNotes]
  );

  const displayMenuColIdx = displayColMenuId
    ? activeColumns.findIndex((c) => c.id === displayColMenuId)
    : -1;
  const displayMenuCol = displayMenuColIdx >= 0 ? activeColumns[displayMenuColIdx]! : null;

  return (
    <div className="pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="tide-page-title">{pick('Ghi chú', 'Notes')}</h1>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none opacity-65"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={pick('Tìm ghi chú...', 'Search notes...')}
              className="pl-10 pr-3.5 py-2.5 rounded-full text-[1rem] border glass-panel w-52 sm:w-60"
              style={{ borderColor: 'var(--line-strong)' }}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setBulkMode((v) => !v);
              setSelectedIds(new Set());
            }}
            aria-pressed={bulkMode}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold border cursor-pointer"
            style={
              bulkMode
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                : { background: 'var(--soft)', borderColor: 'var(--line-strong)' }
            }
          >
            <CheckSquare className="w-4 h-4" />
            {pick('Chọn nhiều', 'Select')}
          </button>

          <button
            type="button"
            onClick={() => setAddingColumn((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold border cursor-pointer"
            style={{ background: 'var(--soft)', borderColor: 'var(--line-strong)' }}
          >
            <Plus className="w-4 h-4" />
            {pick('Thêm cột', 'Add Column')}
          </button>

          <button
            type="button"
            onClick={() => {
              const firstCol = activeColumns[0];
              if (firstCol) {
                setComposerColId(firstCol.id);
                setComposerText('');
                setComposerLinkUrl('');
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-[1rem] font-semibold shadow-sm cursor-pointer"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <Plus className="w-4 h-4" />
            {pick('Thêm ghi chú', 'Add Note')}
          </button>
        </div>
      </div>

      {addingColPresence.mounted && (
        <div
          data-closing={addingColPresence.closing ? 'true' : undefined}
          className="mb-4 p-3 rounded-2xl glass-panel-strong flex flex-wrap items-center gap-2 max-w-md tide-expand-panel"
        >
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleAddColumn();
              } else if (e.key === 'Escape') {
                setAddingColumn(false);
                setNewColName('');
              }
            }}
            placeholder={pick('Tên cột ghi chú mới...', 'New column name...')}
            autoFocus
            className="flex-1 rounded-xl px-3 py-1.5 text-[13px] border bg-white/85 dark:bg-slate-900/80"
            style={{ borderColor: 'var(--line-strong)' }}
          />
          <button
            type="button"
            onClick={() => void handleAddColumn()}
            className="px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            {pick('Tạo cột', 'Create')}
          </button>
          <button
            type="button"
            onClick={() => {
              setAddingColumn(false);
              setNewColName('');
            }}
            aria-label={pick('Hủy tạo cột', 'Cancel creating column')}
            className="p-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* First-Time Empty State Guidance Banner */}
      {totalSavedNotes === 0 && !query.trim() && (
        <div className="mb-5 rounded-[22px] p-4 sm:p-5 glass-panel-strong flex flex-col sm:flex-row sm:items-center justify-between gap-4 tide-fade-soft">
          <div className="space-y-1">
            <div className="font-title font-bold text-[1.0625rem]">
              {pick('Bắt đầu lưu ý tưởng theo từng cột chủ đề', 'Start organizing notes by topic columns')}
            </div>
            <p className="text-[0.875rem] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {pick(
                'Bấm "+ Ghi chú" trong bất kỳ cột nào để lưu ý tưởng và đính kèm liên kết. Ô "Ghi nhanh" ở góc trái thanh bên luôn sẵn sàng — nhấn Enter sẽ tự lưu vào cột Ý tưởng.',
                'Click "+ Note" in any column to capture thoughts and links. The sidebar "Quick capture" box is always available — press Enter to save straight to Ideas.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const firstCol = activeColumns[0];
              if (firstCol) {
                setComposerColId(firstCol.id);
                setComposerText('');
                setComposerLinkUrl('');
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-[0.9375rem] font-semibold cursor-pointer shrink-0"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <Plus className="w-4 h-4" />
            {pick('Viết ghi chú đầu tiên', 'Write first note')}
          </button>
        </div>
      )}

      {/* Horizontal Kanban Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4 items-start">
        {activeColumns.map((col) => {
          const colNotes = notesByCol.get(col.id) ?? [];
          const isComposing = composerColId === col.id;
          const isRenaming = renamingColId === col.id;

          return (
            <section
              key={col.id}
              aria-label={pick(`Cột ghi chú ${col.name}`, `Note column ${localizeDefaultName(col.name, lang)}`)}
              className="rounded-[22px] p-3.5 glass-panel flex flex-col gap-3"
            >
              {/* Column Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--line)' }}>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: col.color }}
                  />
                  {isRenaming ? (
                    <div className="flex items-center gap-1 flex-1">
                      <input
                        type="text"
                        value={renamingColName}
                        onChange={(e) => setRenamingColName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void handleRenameCol(col);
                          } else if (e.key === 'Escape') {
                            setRenamingColId(null);
                          }
                        }}
                        autoFocus
                        className="w-full rounded-lg px-2 py-0.5 text-[13px] border bg-white/85 dark:bg-slate-900/80"
                        style={{ borderColor: 'var(--line-strong)' }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleRenameCol(col)}
                        aria-label={pick('Lưu tên cột', 'Save column name')}
                        className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingColId(null)}
                        aria-label={pick('Hủy đổi tên cột', 'Cancel renaming column')}
                        className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="font-title font-bold text-[1.0625rem] truncate">{localizeDefaultName(col.name, lang)}</h2>
                      <span className="text-[0.875rem] tabular-nums font-medium" style={{ color: 'var(--muted)' }}>
                        {colNotes.length}
                      </span>
                    </div>
                  )}
                </div>

                {!isRenaming && (
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        setColMenuAnchorEl(e.currentTarget);
                        setColMenuId((curr) => (curr === col.id ? null : col.id));
                      }}
                      aria-label={pick(`Quản lý cột ${col.name}`, `Manage column ${localizeDefaultName(col.name, lang)}`)}
                      title={pick(`Quản lý cột ${col.name}`, `Manage column ${localizeDefaultName(col.name, lang)}`)}
                      aria-expanded={colMenuId === col.id}
                      aria-haspopup="menu"
                      className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Inline Composer */}
              {isComposing ? (
                <div
                  className="p-3 rounded-2xl border space-y-2 bg-white/85 dark:bg-slate-900/80 tide-focus-shell tide-expand-panel"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <textarea
                    rows={3}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void handleCreateNote(col.id);
                      } else if (e.key === 'Escape') {
                        setComposerColId(null);
                      }
                    }}
                    placeholder={pick('Viết ghi chú... (Enter để lưu)', 'Write a note... (Press Enter to save)')}
                    autoFocus
                    className="w-full text-[1rem] bg-transparent outline-none resize-none tide-bare-input leading-relaxed"
                  />
                  <div className="flex items-center gap-2 pt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
                    <Link2 className="w-4 h-4 opacity-60 shrink-0" />
                    <input
                      type="url"
                      value={composerLinkUrl}
                      onChange={(e) => setComposerLinkUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void handleCreateNote(col.id);
                        } else if (e.key === 'Escape') {
                          setComposerColId(null);
                        }
                      }}
                      placeholder={pick('Đính kèm link (tùy chọn, https://...)', 'Attach link (optional, https://...)')}
                      className="flex-1 text-[0.875rem] bg-transparent outline-none tide-bare-input"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setComposerColId(null)}
                      className="px-3.5 py-1.5 rounded-full text-[0.875rem] font-medium hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {pick('Hủy', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCreateNote(col.id)}
                      className="px-4 py-1.5 rounded-full text-[0.9375rem] font-semibold cursor-pointer"
                      style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                    >
                      {pick('Lưu', 'Save')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setComposerColId(col.id);
                    setComposerText('');
                    setComposerLinkUrl('');
                  }}
                  className="w-full py-2.5 rounded-xl border border-dashed text-[0.9375rem] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
                  style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
                >
                  <Plus className="w-4 h-4" />
                  {pick('Ghi chú', 'Note')}
                </button>
              )}

              {/* Note Cards */}
              <div className="space-y-2.5">
                {colNotes.length === 0 && !isComposing && (
                  <p className="text-[0.8125rem] text-center py-4 px-2" style={{ color: 'var(--muted)' }}>
                    {query.trim()
                      ? pick('Không có kết quả trong cột này', 'No matches in this column')
                      : pick('Chưa có ghi chú nào trong cột này', 'No notes in this column yet')}
                  </p>
                )}
                {colNotes.map((note) => {
                  const isEditing = editingNoteId === note.id;
                  const isSelected = selectedIds.has(note.id);
                  return (
                    <article
                      key={note.id}
                      className="p-3 rounded-2xl border bg-white/80 dark:bg-slate-900/70 space-y-2 transition-all"
                      style={{
                        borderColor: isSelected ? 'var(--ink)' : 'var(--line)',
                      }}
                    >
                      <div className="flex items-start gap-2">
                        {bulkMode && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(note.id)}
                            aria-label={pick('Chọn ghi chú', 'Select note')}
                            className="mt-1 w-4 h-4 accent-sky-600 cursor-pointer"
                          />
                        )}

                        {isEditing ? (
                          <div className="flex-1 space-y-2 tide-fade-soft">
                            <textarea
                              rows={3}
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  void handleSaveEditNote(note);
                                } else if (e.key === 'Escape') {
                                  setEditingNoteId(null);
                                }
                              }}
                              autoFocus
                              className="w-full rounded-xl p-2 text-[13.5px] border bg-white dark:bg-slate-950"
                              style={{ borderColor: 'var(--line-strong)' }}
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="px-2.5 py-1 rounded-full text-[12px] hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
                              >
                                {pick('Hủy', 'Cancel')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEditNote(note)}
                                className="px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer"
                                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                              >
                                {pick('Lưu', 'Save')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="flex-1 text-[1rem] leading-relaxed whitespace-pre-wrap break-words">
                            {note.content}
                          </p>
                        )}
                      </div>

                      {note.links.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {note.links.map((lk, i) =>
                            isSafeHttpUrl(lk.url) ? (
                              <a
                                key={i}
                                href={lk.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-full border hover:underline"
                                style={{ borderColor: 'var(--line-strong)', color: 'var(--accent-cobalt)' }}
                              >
                                <ExternalLink className="w-3 h-3" />
                                {lk.label}
                              </a>
                            ) : (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-full border opacity-65"
                                style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                              >
                                {lk.label}
                              </span>
                            )
                          )}
                        </div>
                      )}

                      {note.originalGroupName && col.isDefault && (
                        <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                          {pick('Chuyển từ:', 'Moved from:')} {localizeDefaultName(note.originalGroupName, lang)}
                        </div>
                      )}

                      {!isEditing && !bulkMode && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                          <select
                            aria-label={pick('Chuyển ghi chú sang cột khác', 'Move note to another column')}
                            title={pick('Chuyển ghi chú sang cột khác', 'Move note to another column')}
                            value={note.groupId}
                            onChange={(e) => void handleMoveNote(note, e.target.value)}
                            className="text-[0.8125rem] font-medium rounded-xl px-2.5 py-1.5 bg-white/90 dark:bg-slate-900/90 border cursor-pointer max-w-[144px]"
                            style={{ borderColor: 'var(--line-strong)', color: 'var(--ink)' }}
                          >
                            {activeColumns.map((target) => (
                              <option key={target.id} value={target.id}>
                                {localizeDefaultName(target.name, lang)}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(note.id);
                                setEditingNoteText(note.content);
                              }}
                              aria-label={pick('Sửa ghi chú', 'Edit note')}
                              title={pick('Sửa ghi chú', 'Edit note')}
                              className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteNotes([note.id])}
                              aria-label={pick('Chuyển ghi chú vào Thùng rác', 'Move note to Trash')}
                              title={pick('Xóa ghi chú', 'Delete note')}
                              className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-red-500/15 text-red-600 dark:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Portal Column Action Menu (always above lower Kanban columns & closes cleanly on outside click) */}
      {displayMenuCol && (
        <FloatingMenuPortal
          anchorEl={colMenuAnchorEl}
          mounted={colMenuPresence.mounted}
          closing={colMenuPresence.closing || !colMenuId}
          onClose={() => setColMenuId(null)}
          align="right"
          offsetY={6}
          role="menu"
          ariaLabel={pick(
            `Tùy chọn cột ${displayMenuCol.name}`,
            `Options for ${localizeDefaultName(displayMenuCol.name, lang)}`
          )}
          onKeyDown={handleMenuKeyDown}
          className="w-48 p-1.5 rounded-2xl space-y-0.5"
        >
          <button
            type="button"
            role="menuitem"
            autoFocus
            onClick={() => {
              setColMenuId(null);
              setRenamingColId(displayMenuCol.id);
              setRenamingColName(displayMenuCol.name);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.875rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer text-left"
          >
            <Pencil className="w-4 h-4 opacity-75" />
            {pick('Đổi tên cột', 'Rename column')}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={displayMenuColIdx <= 0}
            onClick={() => {
              setColMenuId(null);
              void handleReorderCol(displayMenuColIdx, -1);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.875rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer text-left"
          >
            <ArrowLeft className="w-4 h-4 opacity-75" />
            {pick('Chuyển sang trái', 'Move left')}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={displayMenuColIdx >= activeColumns.length - 1}
            onClick={() => {
              setColMenuId(null);
              void handleReorderCol(displayMenuColIdx, 1);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.875rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer text-left"
          >
            <ArrowRight className="w-4 h-4 opacity-75" />
            {pick('Chuyển sang phải', 'Move right')}
          </button>
          {!displayMenuCol.isDefault && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setColMenuId(null);
                void handleDeleteCol(displayMenuCol);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.875rem] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer text-left"
            >
              <Trash2 className="w-4 h-4" />
              {pick('Xóa cột', 'Delete column')}
            </button>
          )}
        </FloatingMenuPortal>
      )}

      {/* Centered Sticky Bulk Selection Pill */}
      {bulkBarPresence.mounted && (
        <div className="sticky bottom-5 md:bottom-[92px] z-30 mt-6 flex justify-center pointer-events-none">
          <div
            data-closing={bulkBarPresence.closing ? 'true' : undefined}
            className="pointer-events-auto flex flex-wrap items-center gap-2.5 px-4 py-2.5 rounded-2xl sm:rounded-full glass-popover shadow-lg tide-toast-enter"
          >
            <span className="text-[0.9375rem] font-semibold tabular-nums">
              {pick(`Đã chọn ${selectedIds.size}`, `${selectedIds.size} selected`)}
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(activeNotes.map((n) => n.id)))}
              className="text-[0.875rem] font-semibold hover:underline cursor-pointer"
            >
              {pick('Tất cả', 'All')}
            </button>
            {selectedIds.size > 0 && (
              <>
                <select
                  aria-label={pick('Chuyển các ghi chú đã chọn sang cột', 'Move selected notes to column')}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) void handleBulkMove(e.target.value);
                  }}
                  className="text-[0.875rem] rounded-full px-3 py-1.5 border bg-white/85 dark:bg-slate-900/85 cursor-pointer"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <option value="" disabled>
                    {pick('Chuyển cột...', 'Move to column...')}
                  </option>
                  {activeColumns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {localizeDefaultName(c.name, lang)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleDeleteNotes([...selectedIds])}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-[0.875rem] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {pick('Xóa', 'Delete')}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setBulkMode(false);
                setSelectedIds(new Set());
              }}
              aria-label={pick('Thoát chọn nhiều', 'Exit selection mode')}
              className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
