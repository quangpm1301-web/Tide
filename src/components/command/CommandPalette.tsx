import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Bell,
  CalendarDays,
  FolderKanban,
  Globe,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  Wallet,
  Waves,
  X,
} from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import { formatVnd } from '../../domain/finance';
import { todayLocalDate } from '../../domain/recurrence';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';
import { useUiStore } from '../../store/uiStore';
import type {
  AccountPreferences,
  FinanceTransaction,
  Project,
  QuickNote,
  WorkItem,
} from '../../types/models';
import { FeedbackIcon } from '../ui/FeedbackIcon';
import { ModalDialog } from '../ui/ModalDialog';

type ScopeFilter = 'all' | 'planner' | 'notes' | 'projects' | 'finance' | 'actions';

interface CommandPaletteProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  workItems: WorkItem[];
  quickNotes: QuickNote[];
  projects: Project[];
  financeTransactions: FinanceTransaction[];
}

interface PaletteRow {
  id: string;
  scope: Exclude<ScopeFilter, 'all'>;
  title: string;
  subtitle: string;
  icon: typeof Search | typeof FeedbackIcon;
  shortcut?: string;
  run: () => void;
}

export function CommandPalette({
  db,
  preferences,
  workItems,
  quickNotes,
  projects,
  financeTransactions,
}: CommandPaletteProps) {
  const {
    commandOpen,
    closeCommand,
    setActiveSection,
    openWorkItemModal,
    openSettings,
  } = useUiStore();
  const { lang, setLang, pick } = useI18n();

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [glide, setGlide] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 0,
    visible: false,
  });

  useEffect(() => {
    if (commandOpen) {
      setQuery('');
      setScope('all');
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [commandOpen]);

  const toggleOceanTheme = async () => {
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

  const rows = useMemo<PaletteRow[]>(() => {
    const q = query.trim().toLowerCase();
    const today = todayLocalDate();
    const list: PaletteRow[] = [];

    const matches = (...fields: (string | null | undefined)[]) =>
      !q || fields.some((f) => (f ?? '').toLowerCase().includes(q));

    // Quick Actions
    if (scope === 'all' || scope === 'actions') {
      const actions: PaletteRow[] = [
        {
          id: 'act-new-task',
          scope: 'actions',
          title: pick('Tạo công việc mới', 'Create new task'),
          subtitle: pick('Thêm vào Kế hoạch hôm nay', 'Add to Planner today'),
          icon: Plus,
          shortcut: 'T',
          run: () => {
            closeCommand();
            setActiveSection('planner');
            openWorkItemModal({ defaultKind: 'task', defaultDate: today });
          },
        },
        {
          id: 'act-new-reminder',
          scope: 'actions',
          title: pick('Tạo lời nhắc mới', 'Create new reminder'),
          subtitle: pick('Đặt lịch nhắc hẹn hoặc lặp lại', 'Schedule a reminder or recurrence'),
          icon: Bell,
          shortcut: 'R',
          run: () => {
            closeCommand();
            setActiveSection('planner');
            openWorkItemModal({ defaultKind: 'reminder', defaultDate: today });
          },
        },
        {
          id: 'act-toggle-theme',
          scope: 'actions',
          title: preferences.oceanNight
            ? pick('Chuyển sang Biển ngày', 'Switch to Ocean Day')
            : pick('Chuyển sang Biển đêm', 'Switch to Ocean Night'),
          subtitle: pick('Đổi bảng màu sáng / tối tức thì', 'Toggle light / dark ocean theme'),
          icon: preferences.oceanNight ? Sun : Moon,
          run: () => {
            closeCommand();
            void toggleOceanTheme();
          },
        },
        {
          id: 'act-toggle-lang',
          scope: 'actions',
          title: lang === 'vi' ? 'Chuyển sang tiếng Anh (ENG)' : 'Switch to Vietnamese (VIE)',
          subtitle: pick('Đổi ngôn ngữ toàn giao diện Tide', 'Change display language across Tide'),
          icon: Globe,
          run: () => {
            closeCommand();
            setLang(lang === 'vi' ? 'en' : 'vi');
          },
        },
        {
          id: 'act-relax',
          scope: 'actions',
          title: pick('Mở không gian Thư giãn', 'Enter Relax Sanctuary'),
          subtitle: pick('Biển động toàn màn hình kèm mưa và gió', 'Full-screen ocean waves with rain & wind'),
          icon: Waves,
          run: () => {
            closeCommand();
            setActiveSection('relax');
          },
        },
        {
          id: 'act-nav-notes',
          scope: 'actions',
          title: pick('Đi tới Ghi chú', 'Go to Notes'),
          subtitle: pick('Mở bảng ghi chú nhiều cột', 'Open multi-column notes board'),
          icon: NotebookPen,
          run: () => {
            closeCommand();
            setActiveSection('quick-notes');
          },
        },
        {
          id: 'act-nav-projects',
          scope: 'actions',
          title: pick('Đi tới Dự án', 'Go to Projects'),
          subtitle: pick('Vũ trụ Quỹ đạo và sơ đồ nhánh', 'Orbit Universe & Mind-Map canvas'),
          icon: FolderKanban,
          run: () => {
            closeCommand();
            setActiveSection('projects');
          },
        },
        {
          id: 'act-nav-finance',
          scope: 'actions',
          title: pick('Đi tới Tài chính', 'Go to Finance'),
          subtitle: pick('Tổng quan quỹ, biểu đồ tròn & biểu đồ cột', 'Funds, Pie Chart & Bar Chart overview'),
          icon: Wallet,
          run: () => {
            closeCommand();
            setActiveSection('finance');
          },
        },
        {
          id: 'act-settings',
          scope: 'actions',
          title: pick('Mở Cài đặt & Sao lưu', 'Open Settings & Backup'),
          subtitle: pick('Ảnh đại diện, nền biển, ngôn ngữ và JSON/CSV', 'Avatar, ocean theme, language & backup'),
          icon: Settings,
          run: () => {
            closeCommand();
            openSettings('appearance');
          },
        },
        {
          id: 'act-nav-feedback',
          scope: 'actions',
          title: pick('Mở Góp ý công khai', 'Open Public Feedback'),
          subtitle: pick('Gửi góp ý ẩn danh và xem các ý kiến cộng đồng', 'Post anonymous feedback and read public notes'),
          icon: FeedbackIcon,
          run: () => {
            closeCommand();
            setActiveSection('feedback');
          },
        },
        {
          id: 'act-trash',
          scope: 'actions',
          title: pick('Mở Thùng rác', 'Open Trash'),
          subtitle: pick('Khôi phục các mục đã xóa gần đây', 'Restore recently deleted items'),
          icon: Trash2,
          run: () => {
            closeCommand();
            setActiveSection('trash');
          },
        },
      ];
      for (const a of actions) {
        if (matches(a.title, a.subtitle)) list.push(a);
      }
    }

    // Planner items (Tasks & Reminders)
    if (scope === 'all' || scope === 'planner') {
      const items = workItems
        .filter((w) => w.deletedAt === null && matches(w.title, w.notes, w.dueDate))
        .slice(0, q ? 8 : 4);
      for (const w of items) {
        list.push({
          id: `wi-${w.id}`,
          scope: 'planner',
          title: w.title,
          subtitle: `${w.kind === 'reminder' ? pick('Lời nhắc', 'Reminder') : pick('Công việc', 'Task')}${
            w.dueDate ? ` (${w.dueDate})` : ''
          }`,
          icon: CalendarDays,
          run: () => {
            closeCommand();
            setActiveSection('planner');
            openWorkItemModal({ editingId: w.id });
          },
        });
      }
    }

    // Quick Notes
    if (scope === 'all' || scope === 'notes') {
      const notes = quickNotes
        .filter((n) => n.deletedAt === null && matches(n.content))
        .slice(0, q ? 6 : 3);
      for (const n of notes) {
        const firstLine = n.content.split('\n')[0]?.slice(0, 72) || pick('(Ghi chú trống)', '(Empty note)');
        list.push({
          id: `qn-${n.id}`,
          scope: 'notes',
          title: firstLine,
          subtitle: pick('Ghi chú', 'Notes'),
          icon: NotebookPen,
          run: () => {
            closeCommand();
            setActiveSection('quick-notes');
          },
        });
      }
    }

    // Projects
    if (scope === 'all' || scope === 'projects') {
      const projs = projects
        .filter((p) => p.deletedAt === null && matches(p.title))
        .slice(0, q ? 6 : 3);
      for (const p of projs) {
        list.push({
          id: `pr-${p.id}`,
          scope: 'projects',
          title: p.title,
          subtitle: pick('Dự án sơ đồ nhánh', 'Mind-Map Project'),
          icon: FolderKanban,
          run: () => {
            closeCommand();
            setActiveSection('projects');
          },
        });
      }
    }

    // Finance Transactions
    if (scope === 'all' || scope === 'finance') {
      const txs = financeTransactions
        .filter((t) => t.deletedAt === null && matches(t.title, t.category, t.notes, t.txDate))
        .slice(0, q ? 6 : 3);
      for (const t of txs) {
        list.push({
          id: `tx-${t.id}`,
          scope: 'finance',
          title: t.title,
          subtitle: `${formatVnd(t.amountVnd)} (${t.txDate})`,
          icon: Wallet,
          run: () => {
            closeCommand();
            setActiveSection('finance');
          },
        });
      }
    }

    return list;
  }, [
    db,
    query,
    scope,
    workItems,
    quickNotes,
    projects,
    financeTransactions,
    preferences.oceanNight,
    lang,
    pick,
    closeCommand,
    setActiveSection,
    openWorkItemModal,
    openSettings,
    setLang,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, scope]);

  // Sync gliding highlight position with activeIdx
  useEffect(() => {
    if (!commandOpen || rows.length === 0) {
      setGlide((g) => (g.visible ? { ...g, visible: false } : g));
      return;
    }
    const container = listRef.current;
    const item = container?.querySelector<HTMLElement>(`[data-cmd-idx="${activeIdx}"]`);
    if (!container || !item) return;
    setGlide({
      top: item.offsetTop,
      height: item.offsetHeight,
      visible: true,
    });
    item.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, rows.length, commandOpen, scope]);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (rows.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % rows.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + rows.length) % rows.length);
    } else if (e.key === 'Enter' && document.activeElement === inputRef.current) {
      e.preventDefault();
      rows[activeIdx]?.run();
    }
  };

  const scopeTabs: { id: ScopeFilter; label: string }[] = [
    { id: 'all', label: pick('Tất cả', 'All') },
    { id: 'actions', label: pick('Lệnh nhanh', 'Actions') },
    { id: 'planner', label: pick('Kế hoạch', 'Planner') },
    { id: 'notes', label: pick('Ghi chú', 'Notes') },
    { id: 'projects', label: pick('Dự án', 'Projects') },
    { id: 'finance', label: pick('Tài chính', 'Finance') },
  ];

  return (
    <ModalDialog open={commandOpen} onClose={closeCommand} titleId="command-palette-title" wide>
      <div onKeyDown={handleKeyDown} className="space-y-3.5">
        <h2 id="command-palette-title" className="sr-only">
          {pick('Tìm nhanh và bảng lệnh Tide', 'Tide Quick Search and Command Palette')}
        </h2>

        {/* Search Bar */}
        <div
          className="flex items-center gap-3 px-4 py-3 rounded-2xl border tide-focus-shell"
          style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
        >
          <Search className="w-5 h-5 opacity-65 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick(
              'Tìm công việc, ghi chú, dự án, giao dịch hoặc gõ lệnh...',
              'Search tasks, notes, projects, transactions, or type a command...'
            )}
            className="flex-1 bg-transparent text-[1rem] font-medium outline-none tide-bare-input"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={pick('Xóa từ khóa', 'Clear search')}
              className="p-1 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd
            className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg text-[0.75rem] font-bold border"
            style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
          >
            ESC
          </kbd>
        </div>

        {/* Scope Filter Pills */}
        <div
          role="tablist"
          aria-label={pick('Lọc phạm vi tìm kiếm', 'Filter search scope')}
          onKeyDown={(e) =>
            handleTabListKeyDown(
              e,
              ['all', 'actions', 'planner', 'notes', 'projects', 'finance'] as const,
              scope,
              setScope
            )
          }
          className="flex flex-wrap items-center gap-1.5"
        >
          {scopeTabs.map((t) => {
            const active = scope === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setScope(t.id)}
                className="px-3 py-1 rounded-full text-[0.8125rem] font-semibold cursor-pointer transition-colors"
                style={
                  active
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
                    : { background: 'var(--soft)', color: 'var(--muted)' }
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Results List with Gliding Highlight */}
        <div
          key={scope}
          ref={listRef}
          role="listbox"
          aria-label={pick('Kết quả tìm nhanh', 'Quick search results')}
          className="relative max-h-[340px] overflow-y-auto pr-1 space-y-1 tide-fade-soft"
        >
          {glide.visible && rows.length > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 rounded-2xl tide-glide-bg"
              style={{
                transform: `translateY(${glide.top}px)`,
                height: `${glide.height}px`,
                background: 'var(--soft)',
                border: '1px solid var(--line)',
              }}
            />
          )}

          {rows.length === 0 ? (
            <div className="py-10 text-center text-[0.9375rem]" style={{ color: 'var(--muted)' }}>
              {pick('Không tìm thấy mục nào phù hợp.', 'No matching items found.')}
            </div>
          ) : (
            rows.map((row, idx) => {
              const Icon = row.icon;
              const isSelected = idx === activeIdx;
              return (
                <button
                  key={row.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-cmd-idx={idx}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={row.run}
                  className="relative z-10 w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        background: isSelected ? 'var(--active-pill-bg)' : 'var(--soft)',
                        color: isSelected ? 'var(--active-pill-ink)' : 'var(--ink)',
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[0.9375rem] font-semibold truncate">{row.title}</div>
                      <div className="text-[0.8125rem] truncate" style={{ color: 'var(--muted)' }}>
                        {row.subtitle}
                      </div>
                    </div>
                  </div>
                  {row.shortcut && (
                    <kbd
                      className="hidden sm:inline-flex px-2 py-0.5 rounded-md text-[0.75rem] font-bold border shrink-0"
                      style={{ borderColor: 'var(--line-strong)', color: 'var(--muted)' }}
                    >
                      {row.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Quiet Keyboard Hint Footer */}
        <div
          className="pt-2.5 border-t flex items-center justify-between text-[0.75rem] flex-wrap gap-2"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <span>{pick('Dùng ↑ ↓ để chọn, Enter để mở nhanh', 'Use ↑ ↓ to navigate, Enter to run')}</span>
          <span>Ctrl / ⌘ + K</span>
        </div>
      </div>
    </ModalDialog>
  );
}
