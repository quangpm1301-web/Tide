import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Moon,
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

  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [colorPickerGroupId, setColorPickerGroupId] = useState<string | null>(null);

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
    const meta = await db.accountMeta.get('account');
    if (!meta) return;
    await db.accountMeta.put({
      ...meta,
      preferences: { ...meta.preferences, oceanNight: !meta.preferences.oceanNight },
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
  };

  const handleDeleteGroup = async (group: TaskGroup) => {
    try {
      const undo = await deleteTaskGroupWithUndo(db, group.id);
      await maybeEnqueueDeleteTaskGroup(db, group.id, group.serverVersion, group.localRev + 1);
      if (selectedTaskGroupId === group.id) {
        setSelectedTaskGroupId(null);
      }
      setActiveUndo(undo);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể xóa nhóm.');
    }
  };

  const reminderBuckets: { id: ReminderBucket; label: string; color: string; count: number }[] = [
    { id: 'overdue', label: 'Quá hạn', color: '#e05a47', count: overdueCount },
    { id: 'today', label: 'Hôm nay', color: '#3b6b88', count: todayCount },
    { id: 'important', label: 'Quan trọng', color: '#eab308', count: importantCount },
    { id: 'upcoming', label: 'Sắp tới', color: '#1d8a99', count: upcomingCount },
    { id: 'completed', label: 'Đã hoàn thành', color: '#10b981', count: completedRemindersCount },
  ];

  // Unscheduled backlog tasks for quick visibility
  const unscheduledTasks = activeTasks.filter(
    (t) =>
      !t.dueDate &&
      !t.completed &&
      (selectedTaskGroupId === null || t.groupId === selectedTaskGroupId)
  );

  return (
    <section
      aria-label="Kệ công việc và lời nhắc"
      className="relative overflow-hidden rounded-[22px] border shadow-sm mb-7"
      style={{
        borderColor: 'var(--line)',
        boxShadow: 'var(--shadow-soft)',
      }}
    >
      {/* Crisp embedded Ocean Canvas backdrop inside the shelf card */}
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
              ? 'linear-gradient(180deg, rgb(12 28 44 / 0.86) 0%, rgb(12 28 44 / 0.62) 55%, rgb(10 24 38 / 0.25) 100%)'
              : 'linear-gradient(180deg, rgb(255 255 255 / 0.9) 0%, rgb(255 255 255 / 0.68) 54%, rgb(255 255 255 / 0.14) 100%)',
          }}
        />
      </div>

      <div className="relative z-10 p-4 md:p-5">
        {/* Top Segmented Pill: Kho công việc | Reminder */}
        <div
          role="tablist"
          aria-label="Chế độ kệ"
          className="grid grid-cols-2 p-1 rounded-full border mb-5"
          style={{
            background: preferences.oceanNight ? 'rgb(10 23 36 / 0.72)' : 'rgb(255 255 255 / 0.82)',
            borderColor: 'var(--line)',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={shelfTab === 'tasks'}
            onClick={() => setShelfTab('tasks')}
            className="py-2 rounded-full text-[13px] font-semibold transition-all cursor-pointer"
            style={
              shelfTab === 'tasks'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            Kho công việc
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={shelfTab === 'reminders'}
            onClick={() => setShelfTab('reminders')}
            className="py-2 rounded-full text-[13px] font-semibold transition-all cursor-pointer"
            style={
              shelfTab === 'reminders'
                ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                : { color: 'var(--muted)' }
            }
          >
            Reminder
          </button>
        </div>

        {/* Shelf Body */}
        {shelfTab === 'tasks' ? (
          <div className="space-y-1.5 min-h-[168px]">
            <div className="flex items-center justify-between px-1 mb-2">
              <button
                type="button"
                onClick={() => setSelectedTaskGroupId(null)}
                className={`text-[12px] font-semibold px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                  selectedTaskGroupId === null
                    ? 'bg-black/10 dark:bg-white/15'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                Tất cả ({activeTasks.filter((t) => !t.completed).length})
              </button>

              <button
                type="button"
                onClick={() => setAddingGroup((v) => !v)}
                className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1 rounded-full hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Thêm nhóm
              </button>
            </div>

            {addingGroup && (
              <div className="flex items-center gap-2 px-1 pb-2">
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
                  placeholder="Tên nhóm mới..."
                  autoFocus
                  className="flex-1 rounded-xl px-3 py-1.5 text-[13px] border bg-white/85 dark:bg-slate-900/80"
                  style={{ borderColor: 'var(--line-strong)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleCreateGroup()}
                  className="px-3 py-1.5 rounded-xl text-[12px] font-semibold cursor-pointer"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  Lưu
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingGroup(false);
                    setNewGroupName('');
                  }}
                  aria-label="Hủy tạo nhóm"
                  className="p-1.5 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <ul className="space-y-1">
              {activeGroups.map((group, idx) => {
                const count = activeTasks.filter(
                  (t) => t.groupId === group.id && !t.completed
                ).length;
                const selected = selectedTaskGroupId === group.id;
                const isEditing = editingGroupId === group.id;

                return (
                  <li key={group.id} className="relative">
                    <div
                      className={`group flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl transition-colors ${
                        selected
                          ? 'bg-white/75 dark:bg-slate-900/70 shadow-xs'
                          : 'hover:bg-white/45 dark:hover:bg-slate-900/40'
                      }`}
                    >
                      {/* Color Halo Dot -> Stage Color Picker */}
                      <button
                        type="button"
                        onClick={() =>
                          setColorPickerGroupId((id) => (id === group.id ? null : group.id))
                        }
                        aria-label={`Đổi màu nhóm ${group.name}`}
                        className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                        style={{ backgroundColor: `${group.color}28` }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: group.color }}
                        />
                      </button>

                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-1.5">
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
                            className="flex-1 rounded-lg px-2 py-0.5 text-[13px] border bg-white/90 dark:bg-slate-900/90"
                            style={{ borderColor: 'var(--line-strong)' }}
                          />
                          <button
                            type="button"
                            onClick={() => void handleRenameGroup(group)}
                            aria-label="Lưu tên nhóm"
                            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTaskGroupId(selected ? null : group.id)
                          }
                          className="flex-1 flex items-center gap-2 text-left text-[13.5px] font-medium cursor-pointer min-w-0"
                        >
                          <span className="truncate">{group.name}</span>
                          {group.isDefault && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full opacity-55 border border-current/20">
                              Mặc định
                            </span>
                          )}
                          <span className="tabular-nums text-[12px] opacity-60">· {count}</span>
                        </button>
                      )}

                      {/* Accessible keyboard/button actions (no drag-only or hover-only gate!) */}
                      {!isEditing && (
                        <div className="flex items-center gap-0.5 opacity-80 focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => void handleReorderGroup(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Di chuyển nhóm ${group.name} lên`}
                            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReorderGroup(idx, 1)}
                            disabled={idx === activeGroups.length - 1}
                            aria-label={`Di chuyển nhóm ${group.name} xuống`}
                            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroupId(group.id);
                              setEditingGroupName(group.name);
                            }}
                            aria-label={`Đổi tên nhóm ${group.name}`}
                            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {!group.isDefault && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteGroup(group)}
                              aria-label={`Xóa nhóm ${group.name}`}
                              className="p-1 rounded-lg hover:bg-red-500/15 text-red-600 dark:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 14-Swatch + Custom Stage Color Picker */}
                    {colorPickerGroupId === group.id && (
                      <div className="mt-1.5 ml-7 p-2.5 rounded-2xl glass-panel-strong inline-flex flex-wrap items-center gap-1.5 max-w-[260px]">
                        {STAGE_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => void handleChangeColor(group, hex)}
                            aria-label={`Chọn màu ${hex}`}
                            className="w-5 h-5 rounded-full cursor-pointer transition-transform hover:scale-110"
                            style={{
                              backgroundColor: hex,
                              outline: group.color === hex ? '2px solid var(--ink)' : 'none',
                              outlineOffset: '2px',
                            }}
                          />
                        ))}
                        <label className="ml-1 inline-flex items-center gap-1 text-[11px] cursor-pointer">
                          <span>Tùy chọn</span>
                          <input
                            type="color"
                            value={group.color}
                            onChange={(e) => void handleChangeColor(group, e.target.value)}
                            className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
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
                className="mt-3 pt-2.5 border-t"
                style={{ borderColor: 'var(--line)' }}
              >
                <div className="text-[11px] font-semibold uppercase tracking-[0.09em] opacity-65 px-2 mb-1.5">
                  Chưa xếp ngày ({unscheduledTasks.length})
                </div>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {unscheduledTasks.slice(0, 8).map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => openWorkItemModal({ editingId: task.id })}
                      className="text-[12px] px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/75 border hover:scale-[1.01] transition-transform cursor-pointer truncate max-w-[220px]"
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
          <div className="space-y-1.5 min-h-[168px]">
            <div className="flex items-center justify-between px-1 mb-2">
              <button
                type="button"
                onClick={() => setSelectedReminderBucket('all')}
                className={`text-[12px] font-semibold px-2.5 py-1 rounded-full cursor-pointer ${
                  selectedReminderBucket === 'all'
                    ? 'bg-black/10 dark:bg-white/15'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                Tất cả lời nhắc ({activeReminders.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  openWorkItemModal({ defaultKind: 'reminder', defaultDate: today })
                }
                className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1 rounded-full hover:bg-black/8 dark:hover:bg-white/12 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Lời nhắc mới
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
                      className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-white/75 dark:bg-slate-900/75 shadow-xs'
                          : 'hover:bg-white/45 dark:hover:bg-slate-900/40'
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
                      <span className="font-semibold">{b.label}</span>
                      <span className="tabular-nums text-[12.5px] opacity-65">· {b.count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Bottom-left Floating Ocean Day/Night Toggle */}
        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => void toggleNight()}
            aria-pressed={preferences.oceanNight}
            aria-label={
              preferences.oceanNight
                ? 'Chuyển cảnh biển sang ban ngày'
                : 'Chuyển cảnh biển sang ban đêm'
            }
            className="w-9 h-9 rounded-full flex items-center justify-center shadow-sm border cursor-pointer transition-transform hover:scale-105"
            style={{
              background: preferences.oceanNight ? '#102436' : 'rgb(255 255 255 / 0.92)',
              color: preferences.oceanNight ? '#fde047' : '#0f1d24',
              borderColor: 'var(--line)',
            }}
          >
            {preferences.oceanNight ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              openWorkItemModal({
                defaultKind: shelfTab === 'reminders' ? 'reminder' : 'task',
                defaultGroupId: selectedTaskGroupId,
                defaultDate: shelfTab === 'reminders' ? today : null,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[12.5px] font-semibold shadow-sm cursor-pointer transition-transform hover:scale-[1.02]"
            style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            {shelfTab === 'reminders' ? 'Thêm lời nhắc' : 'Thêm công việc'}
          </button>
        </div>
      </div>
    </section>
  );
}
