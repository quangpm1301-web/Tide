import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Moon,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { createUuid, type TideDatabase } from '../../db/dexie';
import { todayLocalDate } from '../../domain/recurrence';
import { deleteTaskGroupWithUndo } from '../../domain/trash';
import { maybeEnqueueDeleteTaskGroup, maybeEnqueueTaskGroup } from '../../lib/plannerOutboxHook';
import { handleMenuKeyDown, handleTabListKeyDown } from '../../lib/a11y';
import { localizeDefaultName, useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import { useUiStore, type ReminderBucket } from '../../store/uiStore';
import {
  STAGE_SWATCHES,
  type AccountPreferences,
  type DeviceSettings,
  type TaskGroup,
  type WorkItem,
} from '../../types/models';
import { OceanCanvas } from '../../components/background/OceanCanvas';

interface OceanShelfProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
}

export function OceanShelf({
  db,
  preferences,
  deviceSettings,
  taskGroups,
  workItems,
}: OceanShelfProps) {
  const {
    shelfTab,
    setShelfTab,
    selectedTaskGroupId,
    setSelectedTaskGroupId,
    selectedReminderBucket,
    setSelectedReminderBucket,
    openWorkItemModal,
    setActiveUndo,
    showNotice,
  } = useUiStore();
  const { lang, pick } = useI18n();

  const [addingGroup, setAddingGroup] = useState(false);
  const addingGroupPresence = useAnimatedPresence(addingGroup, 160);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [menuGroupId, setMenuGroupId] = useState<string | null>(null);
  const [displayMenuGroupId, setDisplayMenuGroupId] = useState<string | null>(null);
  const menuGroupPresence = useAnimatedPresence(Boolean(menuGroupId), 155);
  const [colorPickerGroupId, setColorPickerGroupId] = useState<string | null>(null);
  const [displayColorGroupId, setDisplayColorGroupId] = useState<string | null>(null);
  const colorPickerPresence = useAnimatedPresence(Boolean(colorPickerGroupId), 160);
  const [groupGlide, setGroupGlide] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 0,
    visible: false,
  });
  const shelfRef = useRef<HTMLElement>(null);
  const lastMenuTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (menuGroupId) setDisplayMenuGroupId(menuGroupId);
  }, [menuGroupId]);

  useEffect(() => {
    if (colorPickerGroupId) setDisplayColorGroupId(colorPickerGroupId);
  }, [colorPickerGroupId]);

  // Close group action menu / color picker on Escape or outside click (and restore focus on Escape)
  useEffect(() => {
    if (!menuGroupId && !colorPickerGroupId) return;
    const onDown = (e: MouseEvent) => {
      if (shelfRef.current && !shelfRef.current.contains(e.target as Node)) {
        setMenuGroupId(null);
        setColorPickerGroupId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuGroupId(null);
        setColorPickerGroupId(null);
        lastMenuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuGroupId, colorPickerGroupId]);

  const today = todayLocalDate();
  const activeGroups = [...taskGroups]
    .filter((g) => g.deletedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const activeItems = workItems.filter((w) => w.deletedAt === null);
  const activeTasks = activeItems.filter((w) => w.kind === 'task');
  const activeReminders = activeItems.filter((w) => w.kind === 'reminder');

  // Reminder bucket counts
  const overdueCount = activeReminders.filter(
    (r) => !r.completed && r.dueDate !== null && r.dueDate < today
  ).length;
  const todayCount = activeReminders.filter(
    (r) => !r.completed && r.dueDate === today
  ).length;
  const importantCount = activeReminders.filter((r) => !r.completed && r.isImportant).length;
  const upcomingCount = activeReminders.filter(
    (r) => !r.completed && r.dueDate !== null && r.dueDate > today
  ).length;
  const completedRemindersCount = activeReminders.filter((r) => r.completed).length;

  const toggleNight = async () => {
    const nextNight = !preferences.oceanNight;
    useUiStore.getState().setTheme(nextNight ? 'night' : 'light');
    const meta = await db.accountMeta.get('account');
    if (!meta) return;
    await db.accountMeta.put({
      ...meta,
      preferences: { ...meta.preferences, oceanNight: nextNight },
      localRev: meta.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCreateGroup = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const maxOrder = activeGroups.reduce((m, g) => Math.max(m, g.sortOrder), 0);
    const now = new Date().toISOString();
    const created: TaskGroup = {
      id: createUuid(),
      name: trimmed,
      color: STAGE_SWATCHES[(activeGroups.length + 2) % STAGE_SWATCHES.length] ?? '#2563eb',
      sortOrder: maxOrder + 1,
      isDefault: false,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    };
    await db.taskGroups.put(created);
    await maybeEnqueueTaskGroup(db, created, true);
    setNewGroupName('');
    setAddingGroup(false);
  };

  const handleRenameGroup = async (group: TaskGroup) => {
    const trimmed = editingGroupName.trim();
    if (!trimmed) {
      setEditingGroupId(null);
      return;
    }
    const updated: TaskGroup = {
      ...group,
      name: trimmed,
      localRev: group.localRev + 1,
      updatedAt: new Date().toISOString(),
    };
    await db.taskGroups.put(updated);
    await maybeEnqueueTaskGroup(db, updated, false);
    setEditingGroupId(null);
  };

  const handleChangeColor = async (group: TaskGroup, color: string) => {
    const updated: TaskGroup = {
      ...group,
      color,
      localRev: group.localRev + 1,
      updatedAt: new Date().toISOString(),
    };
    await db.taskGroups.put(updated);
    await maybeEnqueueTaskGroup(db, updated, false);
    setColorPickerGroupId(null);
  };

  const handleReorderGroup = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= activeGroups.length) return;
    const gA = activeGroups[index]!;
    const gB = activeGroups[targetIdx]!;
    const now = new Date().toISOString();
    const nextA: TaskGroup = { ...gA, sortOrder: gB.sortOrder, localRev: gA.localRev + 1, updatedAt: now };
    const nextB: TaskGroup = { ...gB, sortOrder: gA.sortOrder, localRev: gB.localRev + 1, updatedAt: now };
    await db.transaction('rw', db.taskGroups, async () => {
      await db.taskGroups.put(nextA);
      await db.taskGroups.put(nextB);
    });
    await maybeEnqueueTaskGroup(db, nextA, false);
    await maybeEnqueueTaskGroup(db, nextB, false);
    setMenuGroupId(null);
  };

  const handleDeleteGroup = async (group: TaskGroup) => {
    setMenuGroupId(null);
    try {
      const undo = await deleteTaskGroupWithUndo(db, group.id);
      await maybeEnqueueDeleteTaskGroup(db, group.id, group.serverVersion, group.localRev + 1);
      if (selectedTaskGroupId === group.id) {
        setSelectedTaskGroupId(null);
      }
      setActiveUndo(undo);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : pick('Không thể xóa nhóm.', 'Could not delete group.'));
    }
  };

  const reminderBuckets: { id: ReminderBucket; label: string; color: string; count: number }[] = [
    { id: 'overdue', label: pick('Quá hạn', 'Overdue'), color: '#e05a47', count: overdueCount },
    { id: 'today', label: pick('Hôm nay', 'Today'), color: '#3b6b88', count: todayCount },
    { id: 'important', label: pick('Quan trọng', 'Important'), color: '#eab308', count: importantCount },
    { id: 'upcoming', label: pick('Sắp tới', 'Upcoming'), color: '#1d8a99', count: upcomingCount },
    { id: 'completed', label: pick('Đã hoàn thành', 'Completed'), color: '#10b981', count: completedRemindersCount },
  ];

  // Unscheduled backlog tasks for quick visibility
  const unscheduledTasks = activeTasks.filter(
    (t) =>
      !t.dueDate &&
      !t.completed &&
      (selectedTaskGroupId === null || t.groupId === selectedTaskGroupId)
  );

  const selectedGroup = selectedTaskGroupId
    ? activeGroups.find((g) => g.id === selectedTaskGroupId) ?? null
    : null;

  return (
    <section
      ref={shelfRef}
      aria-label={pick('Danh mục công việc và lời nhắc', 'Tasks and reminders sidebar')}
      className="relative overflow-hidden rounded-[24px] border shadow-sm xl:sticky xl:top-5"
      style={{
        borderColor: 'var(--line)',
        boxShadow: 'var(--shadow-soft)',
      }}
    >
      {/* Embedded Ocean Canvas backdrop with calibrated readability scrim */}
      <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
        <OceanCanvas
          night={preferences.oceanNight}
          motionEnabled={deviceSettings.motionEnabled}
          dprCap={deviceSettings.canvasDprCap}
          variant="shelf"
        />
        <div
          className="absolute inset-0"
          style={{
            background: preferences.oceanNight
              ? 'linear-gradient(180deg, rgb(11 26 42 / 0.92) 0%, rgb(11 26 42 / 0.86) 66%, rgb(10 24 38 / 0.56) 100%)'
              : 'linear-gradient(180deg, rgb(241 248 251 / 0.84) 0%, rgb(236 245 249 / 0.72) 60%, rgb(224 238 245 / 0.24) 100%)',
          }}
        />
      </div>

      <div className="relative z-10 p-4 sm:p-5">
        {/* Top Segmented Pill: Công việc | Lời nhắc */}
        <div
          role="tablist"
          aria-label={pick('Phân mục Kế hoạch', 'Planner category')}
          onKeyDown={(e) => handleTabListKeyDown(e, ['tasks', 'reminders'] as const, shelfTab, setShelfTab)}
          className="grid grid-cols-2 p-1 rounded-full border mb-5"
          style={{
            background: preferences.oceanNight ? 'rgb(10 23 36 / 0.78)' : 'rgb(232 242 247 / 0.72)',
            borderColor: 'var(--line)',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={shelfTab === 'tasks'}
            tabIndex={shelfTab === 'tasks' ? 0 : -1}
            onClick={() => setShelfTab('tasks')}
            className="py-2.5 px-3 rounded-full text-[1rem] font-semibold transition-colors cursor-pointer"
            style={
              shelfTab === 'tasks'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {pick('Công việc', 'Tasks')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={shelfTab === 'reminders'}
            tabIndex={shelfTab === 'reminders' ? 0 : -1}
            onClick={() => setShelfTab('reminders')}
            className="py-2.5 px-3 rounded-full text-[1rem] font-semibold transition-colors cursor-pointer"
            style={
              shelfTab === 'reminders'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            {pick('Lời nhắc', 'Reminders')}
          </button>
        </div>

        {/* Shelf Body */}
        {shelfTab === 'tasks' ? (
          <div key="shelf-tasks" className="space-y-1.5 min-h-[220px] tide-view-enter">
            <div className="flex items-center justify-between px-1 mb-2.5">
              <button
                type="button"
                onClick={() => setSelectedTaskGroupId(null)}
                className={`text-[0.875rem] font-semibold px-3 py-1.5 rounded-full cursor-pointer transition-colors ${
                  selectedTaskGroupId === null
                    ? 'bg-black/10 dark:bg-white/15'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                {pick('Tất cả', 'All')} ({activeTasks.filter((t) => !t.completed).length})
              </button>

              <button
                type="button"
                onClick={() => setAddingGroup((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[0.875rem] font-semibold px-3 py-1.5 rounded-full hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {pick('Thêm nhóm', 'Add Group')}
              </button>
            </div>

            {addingGroupPresence.mounted && (
              <div
                data-closing={addingGroupPresence.closing ? 'true' : undefined}
                className="flex items-center gap-2 px-1 pb-2.5 tide-expand-panel"
              >
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleCreateGroup();
                    } else if (e.key === 'Escape') {
                      setAddingGroup(false);
                      setNewGroupName('');
                    }
                  }}
                  placeholder={pick('Tên nhóm mới...', 'New group name...')}
                  autoFocus
                  className="flex-1 min-w-0 rounded-xl px-3.5 py-2 text-[1rem] border bg-white/90 dark:bg-slate-900/85"
                  style={{ borderColor: 'var(--line-strong)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleCreateGroup()}
                  className="px-3.5 py-2 rounded-xl text-[0.9375rem] font-semibold cursor-pointer shrink-0"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  {pick('Lưu', 'Save')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingGroup(false);
                    setNewGroupName('');
                  }}
                  aria-label={pick('Hủy tạo nhóm', 'Cancel creating group')}
                  className="p-2 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <ul
              onMouseLeave={() => setGroupGlide((g) => ({ ...g, visible: false }))}
              className="relative space-y-1"
            >
              <li
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 rounded-2xl tide-glide-bg bg-white/65 dark:bg-slate-900/55"
                style={{
                  transform: `translateY(${groupGlide.top}px)`,
                  height: `${groupGlide.height}px`,
                  opacity: groupGlide.visible ? 1 : 0,
                }}
              />
              {activeGroups.map((group, idx) => {
                const count = activeTasks.filter(
                  (t) => t.groupId === group.id && !t.completed
                ).length;
                const selected = selectedTaskGroupId === group.id;
                const isEditing = editingGroupId === group.id;
                const menuOpen = menuGroupId === group.id;
                const menuVisible = menuGroupPresence.mounted && displayMenuGroupId === group.id;
                const menuClosing = menuGroupPresence.closing || menuGroupId !== group.id;
                const colorPickerVisible = colorPickerPresence.mounted && displayColorGroupId === group.id;
                const colorPickerClosing = colorPickerPresence.closing || colorPickerGroupId !== group.id;

                return (
                  <li
                    key={group.id}
                    onMouseEnter={(e) => {
                      if (!selected) {
                        setGroupGlide({
                          top: e.currentTarget.offsetTop,
                          height: e.currentTarget.offsetHeight,
                          visible: true,
                        });
                      } else {
                        setGroupGlide((g) => ({ ...g, visible: false }));
                      }
                    }}
                    className={`relative ${menuVisible || colorPickerVisible ? 'z-30' : 'z-10'}`}
                  >
                    <div
                      className={`group flex items-center gap-2.5 px-3 py-2 rounded-2xl transition-colors ${
                        selected ? 'bg-white/88 dark:bg-slate-900/82 shadow-xs' : ''
                      }`}
                    >
                      {/* Color Halo Dot */}
                      <span
                        className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${group.color}28` }}
                        aria-hidden="true"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: group.color }}
                        />
                      </span>

                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-1.5 min-w-0">
                          <input
                            type="text"
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void handleRenameGroup(group);
                              } else if (e.key === 'Escape') {
                                setEditingGroupId(null);
                              }
                            }}
                            autoFocus
                            className="flex-1 min-w-0 rounded-lg px-2.5 py-1 text-[1rem] border bg-white/95 dark:bg-slate-900/95"
                            style={{ borderColor: 'var(--line-strong)' }}
                          />
                          <button
                            type="button"
                            onClick={() => void handleRenameGroup(group)}
                            aria-label={pick('Lưu tên nhóm', 'Save group name')}
                            className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTaskGroupId(selected ? null : group.id)
                          }
                          className="flex-1 flex items-center justify-between gap-2 text-left text-[1.0625rem] font-semibold cursor-pointer min-w-0 py-0.5"
                        >
                          <span className="truncate">{localizeDefaultName(group.name, lang)}</span>
                          <span
                            className="tabular-nums text-[0.875rem] font-semibold shrink-0 px-2 py-0.5 rounded-full"
                            style={{ color: 'var(--muted)', background: 'var(--soft)' }}
                          >
                            {count}
                          </span>
                        </button>
                      )}

                      {/* Low-prominence Per-Group Menu Trigger (keyboard & touch accessible) */}
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={(e) => {
                            lastMenuTriggerRef.current = e.currentTarget;
                            setColorPickerGroupId(null);
                            setMenuGroupId(menuOpen ? null : group.id);
                          }}
                          aria-label={pick(`Tùy chọn nhóm ${group.name}`, `Options for ${localizeDefaultName(group.name, lang)}`)}
                          aria-expanded={menuOpen}
                          aria-haspopup="menu"
                          className={`p-1.5 rounded-xl transition-opacity cursor-pointer shrink-0 hover:bg-black/10 dark:hover:bg-white/12 ${
                            menuOpen
                              ? 'opacity-100 bg-black/8 dark:bg-white/12'
                              : 'opacity-45 group-hover:opacity-90 focus-visible:opacity-100'
                          }`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Per-Group Action Menu */}
                    {menuVisible && (
                      <div
                        role="menu"
                        aria-label={pick(`Hành động cho nhóm ${group.name}`, `Actions for ${localizeDefaultName(group.name, lang)}`)}
                        onKeyDown={handleMenuKeyDown}
                        data-closing={menuClosing ? 'true' : undefined}
                        className="absolute right-2 top-11 w-52 p-1.5 rounded-2xl glass-popover z-50 space-y-0.5 tide-pop-in"
                        style={{ borderColor: 'var(--line-strong)' }}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          autoFocus
                          onClick={() => {
                            setMenuGroupId(null);
                            setColorPickerGroupId(group.id);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.9375rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer text-left"
                        >
                          <Palette className="w-4 h-4 opacity-75" />
                          {pick('Đổi màu nhóm', 'Change color')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuGroupId(null);
                            setEditingGroupId(group.id);
                            setEditingGroupName(group.name);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.9375rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer text-left"
                        >
                          <Pencil className="w-4 h-4 opacity-75" />
                          {pick('Đổi tên', 'Rename')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={idx === 0}
                          onClick={() => void handleReorderGroup(idx, -1)}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.9375rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer text-left"
                        >
                          <ArrowUp className="w-4 h-4 opacity-75" />
                          {pick('Di chuyển lên', 'Move up')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={idx === activeGroups.length - 1}
                          onClick={() => void handleReorderGroup(idx, 1)}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.9375rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer text-left"
                        >
                          <ArrowDown className="w-4 h-4 opacity-75" />
                          {pick('Di chuyển xuống', 'Move down')}
                        </button>
                        {!group.isDefault && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void handleDeleteGroup(group)}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[0.9375rem] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer text-left"
                          >
                            <Trash2 className="w-4 h-4" />
                            {pick('Xóa nhóm', 'Delete group')}
                          </button>
                        )}
                      </div>
                    )}

                    {/* 14-Swatch + Custom Stage Color Picker */}
                    {colorPickerVisible && (
                      <div
                        data-closing={colorPickerClosing ? 'true' : undefined}
                        className="mt-1.5 ml-3 p-3 rounded-2xl glass-panel-strong flex flex-wrap items-center gap-2 tide-expand-panel"
                      >
                        {STAGE_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => void handleChangeColor(group, hex)}
                            aria-label={pick(`Chọn màu ${hex}`, `Select color ${hex}`)}
                            className="w-6 h-6 rounded-full cursor-pointer transition-transform hover:scale-110"
                            style={{
                              backgroundColor: hex,
                              outline: group.color === hex ? '2px solid var(--ink)' : 'none',
                              outlineOffset: '2px',
                            }}
                          />
                        ))}
                        <label className="ml-1 inline-flex items-center gap-1.5 text-[0.8125rem] font-medium cursor-pointer">
                          <span>{pick('Tùy chọn', 'Custom')}</span>
                          <input
                            type="color"
                            value={group.color}
                            onChange={(e) => void handleChangeColor(group, e.target.value)}
                            className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                          />
                        </label>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Unscheduled backlog preview */}
            {unscheduledTasks.length > 0 && (
              <div
                className="mt-4 pt-3 border-t"
                style={{ borderColor: 'var(--line)' }}
              >
                <div
                  className="text-[0.8125rem] font-semibold px-2 mb-2"
                  style={{ color: 'var(--muted)' }}
                >
                  {pick('Chưa xếp ngày', 'Unscheduled')} ({unscheduledTasks.length})
                </div>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {unscheduledTasks.slice(0, 6).map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => openWorkItemModal({ editingId: task.id })}
                      className="text-[0.875rem] font-medium px-3 py-1.5 rounded-full bg-white/85 dark:bg-slate-900/80 border hover:scale-[1.01] transition-transform cursor-pointer truncate max-w-full"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      {task.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div key="shelf-reminders" className="space-y-1.5 min-h-[220px] tide-view-enter">
            <div className="flex items-center justify-between px-1 mb-2.5">
              <button
                type="button"
                onClick={() => setSelectedReminderBucket('all')}
                className={`text-[0.875rem] font-semibold px-3 py-1.5 rounded-full cursor-pointer ${
                  selectedReminderBucket === 'all'
                    ? 'bg-black/10 dark:bg-white/15'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                {pick('Tất cả', 'All')} ({activeReminders.length})
              </button>
            </div>

            <ul className="space-y-1">
              {reminderBuckets.map((b) => {
                const active = selectedReminderBucket === b.id;
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedReminderBucket(active ? 'all' : b.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-[1.0625rem] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-white/85 dark:bg-slate-900/80 shadow-xs'
                          : 'hover:bg-white/55 dark:hover:bg-slate-900/45'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${b.color}28` }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: b.color }}
                        />
                      </span>
                      <span className="truncate flex-1 text-left">{b.label}</span>
                      <span
                        className="tabular-nums text-[0.875rem] font-semibold shrink-0 px-2 py-0.5 rounded-full"
                        style={{ color: 'var(--muted)', background: 'var(--soft)' }}
                      >
                        {b.count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Bottom Shelf Controls: Ocean Day/Night + Scoped Action (no duplicate page CTA) */}
        <div className="mt-5 pt-3 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--line)' }}>
          <button
            type="button"
            onClick={() => void toggleNight()}
            aria-pressed={preferences.oceanNight}
            aria-label={
              preferences.oceanNight
                ? pick('Chuyển cảnh biển sang ban ngày', 'Switch to Ocean Day')
                : pick('Chuyển cảnh biển sang ban đêm', 'Switch to Ocean Night')
            }
            title={
              preferences.oceanNight
                ? pick('Đang ở Biển đêm — bấm chuyển Biển ngày', 'Ocean Night — click for Ocean Day')
                : pick('Đang ở Biển ngày — bấm chuyển Biển đêm', 'Ocean Day — click for Ocean Night')
            }
            className="w-10 h-10 rounded-full flex items-center justify-center shadow-sm border cursor-pointer transition-transform hover:scale-105 shrink-0"
            style={{
              background: preferences.oceanNight ? '#102436' : 'rgb(242 248 251 / 0.82)',
              color: preferences.oceanNight ? '#fde047' : '#0c1d28',
              borderColor: 'var(--line-strong)',
            }}
          >
            {preferences.oceanNight ? (
              <Sun className="w-[18px] h-[18px]" />
            ) : (
              <Moon className="w-[18px] h-[18px]" />
            )}
          </button>

          {shelfTab === 'tasks' ? (
            <button
              type="button"
              onClick={() =>
                openWorkItemModal({
                  defaultKind: 'task',
                  defaultGroupId: selectedTaskGroupId,
                  defaultDate: null,
                })
              }
              title={
                selectedGroup
                  ? pick(
                      `Thêm việc mới trực tiếp vào nhóm "${selectedGroup.name}"`,
                      `Add a new task directly to "${localizeDefaultName(selectedGroup.name, lang)}"`
                    )
                  : pick(
                      'Thêm việc mới chưa đặt hạn ngày',
                      'Add a task without setting a due date yet'
                    )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.875rem] font-semibold border cursor-pointer transition-colors hover:bg-black/6 dark:hover:bg-white/10 min-w-0"
              style={{ background: 'var(--soft)', borderColor: 'var(--line-strong)' }}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {selectedGroup
                  ? pick(
                      `Thêm vào ${localizeDefaultName(selectedGroup.name, lang)}`,
                      `Add to ${localizeDefaultName(selectedGroup.name, lang)}`
                    )
                  : pick('Thêm chưa xếp ngày', 'Add unscheduled')}
              </span>
            </button>
          ) : (
            <span className="text-[0.8125rem] font-medium" style={{ color: 'var(--muted)' }}>
              {preferences.oceanNight ? pick('Chế độ Biển đêm', 'Ocean Night') : pick('Chế độ Biển ngày', 'Ocean Day')}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
