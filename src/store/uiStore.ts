import { create } from 'zustand';
import { persistLanguage, readStoredLanguage, type TideLang } from '../lib/i18n';
import {
  applyBgPreferenceToDocument,
  applyFontToDocument,
  applyPaletteToDocument,
  applyThemeToDocument,
  isValidTideBgMode,
  isValidTideGradientId,
  persistBgPreference,
  persistFont,
  persistPalette,
  persistTheme,
  resolveInitialBgPreference,
  resolveInitialFont,
  resolveInitialPalette,
  resolveInitialTheme,
  type TideBgMode,
  type TideFont,
  type TideGradientId,
  type TidePalette,
  type TideTheme,
} from '../lib/theme';
import type { UndoSnapshot, WorkItemKind } from '../types/models';

export type NavSection = 'planner' | 'trash' | 'quick-notes' | 'projects' | 'relax' | 'finance';

export const SECTION_PATHS: Record<NavSection, string> = {
  planner: '/',
  'quick-notes': '/notes',
  projects: '/projects',
  finance: '/finance',
  relax: '/relax',
  trash: '/trash',
};

export function parseSectionFromLocation(pathname: string, search = ''): NavSection {
  const normalized = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  if (normalized === '/notes' || normalized === '/quick-notes') return 'quick-notes';
  if (normalized === '/projects' || normalized === '/project') return 'projects';
  if (normalized === '/finance') return 'finance';
  if (normalized === '/relax') return 'relax';
  if (normalized === '/trash') return 'trash';
  if (normalized === '/planner') return 'planner';

  if (search) {
    try {
      const params = new URLSearchParams(search);
      const q = (params.get('section') ?? params.get('tab') ?? '').toLowerCase();
      if (q === 'notes' || q === 'quick-notes') return 'quick-notes';
      if (q === 'projects' || q === 'project') return 'projects';
      if (q === 'finance') return 'finance';
      if (q === 'relax') return 'relax';
      if (q === 'trash') return 'trash';
    } catch {
      // ignore malformed query strings
    }
  }
  return 'planner';
}

function readInitialSection(): NavSection {
  if (typeof window === 'undefined') return 'planner';
  return parseSectionFromLocation(window.location.pathname, window.location.search);
}
export type ShelfTab = 'tasks' | 'reminders';
export type CalendarMode = 'timeline' | 'month';
export type ReminderBucket = 'all' | 'overdue' | 'today' | 'important' | 'upcoming' | 'completed';

export interface WorkItemModalState {
  open: boolean;
  editingId: string | null;
  editingOccurrenceDate: string | null;
  defaultKind: WorkItemKind;
  defaultGroupId: string | null;
  defaultDate: string | null;
}

export interface NoticeBanner {
  id: string;
  tone: 'info' | 'success' | 'error';
  message: string;
}

interface UiState {
  activeSection: NavSection;
  shelfTab: ShelfTab;
  selectedTaskGroupId: string | null; // null = all active tasks
  selectedReminderBucket: ReminderBucket;
  calendarMode: CalendarMode;
  showCompleted: boolean;
  viewYear: number;
  viewMonth: number; // 1..12
  mobileDrawerOpen: boolean;
  settingsOpen: boolean;
  settingsInitialTab: 'appearance' | 'backup';
  supportOpen: boolean;
  commandOpen: boolean;
  language: TideLang;
  theme: TideTheme;
  colorPalette: TidePalette;
  fontFamily: TideFont;
  bgMode: TideBgMode;
  gradientId: TideGradientId;
  reviewModalOpen: boolean;
  workItemModal: WorkItemModalState;
  activeUndo: UndoSnapshot | null;
  notice: NoticeBanner | null;

  setActiveSection: (section: NavSection, opts?: { skipHistory?: boolean }) => void;
  syncSectionFromLocation: () => void;
  setShelfTab: (tab: ShelfTab) => void;
  setSelectedTaskGroupId: (groupId: string | null) => void;
  setSelectedReminderBucket: (bucket: ReminderBucket) => void;
  setCalendarMode: (mode: CalendarMode) => void;
  toggleShowCompleted: () => void;
  setShowCompleted: (show: boolean) => void;
  setViewYearMonth: (year: number, month: number) => void;
  stepMonth: (delta: number) => void;
  jumpToday: () => void;
  setMobileDrawerOpen: (open: boolean) => void;
  openSettings: (tab?: 'appearance' | 'backup') => void;
  closeSettings: () => void;
  openSupport: () => void;
  closeSupport: () => void;
  openCommand: () => void;
  closeCommand: () => void;
  toggleCommand: () => void;
  setLanguage: (lang: TideLang) => void;
  setTheme: (theme: TideTheme, opts?: { persist?: boolean }) => void;
  toggleTheme: () => TideTheme;
  setColorPalette: (palette: TidePalette, opts?: { persist?: boolean }) => void;
  setFontFamily: (font: TideFont, opts?: { persist?: boolean }) => void;
  setBgPreference: (bgMode: TideBgMode, gradientId: string, opts?: { persist?: boolean }) => void;
  openReviewModal: () => void;
  closeReviewModal: () => void;
  openWorkItemModal: (opts: Partial<Omit<WorkItemModalState, 'open'>>) => void;
  closeWorkItemModal: () => void;
  setActiveUndo: (snapshot: UndoSnapshot | null) => void;
  showNotice: (tone: NoticeBanner['tone'], message: string) => void;
  clearNotice: () => void;
}

const now = new Date();
const initialBgPref = resolveInitialBgPreference();

export const useUiStore = create<UiState>((set) => ({
  activeSection: readInitialSection(),
  shelfTab: 'tasks',
  selectedTaskGroupId: null,
  selectedReminderBucket: 'all',
  calendarMode: 'timeline',
  showCompleted: true,
  viewYear: now.getFullYear(),
  viewMonth: now.getMonth() + 1,
  mobileDrawerOpen: false,
  settingsOpen: false,
  settingsInitialTab: 'appearance',
  supportOpen: false,
  commandOpen: false,
  language: readStoredLanguage(),
  theme: resolveInitialTheme(),
  colorPalette: resolveInitialPalette(),
  fontFamily: resolveInitialFont(),
  bgMode: initialBgPref.bgMode,
  gradientId: initialBgPref.gradientId,
  reviewModalOpen: false,
  workItemModal: {
    open: false,
    editingId: null,
    editingOccurrenceDate: null,
    defaultKind: 'task',
    defaultGroupId: null,
    defaultDate: null,
  },
  activeUndo: null,
  notice: null,

  setActiveSection: (activeSection, opts) => {
    if (!opts?.skipHistory && typeof window !== 'undefined') {
      const currentPath = (window.location.pathname.replace(/\/+$/, '') || '/').toLowerCase();
      const targetPath = SECTION_PATHS[activeSection];
      if (currentPath !== '/welcome' && currentPath !== targetPath) {
        window.history.pushState({ section: activeSection }, '', targetPath);
      }
    }
    set({ activeSection, mobileDrawerOpen: false });
  },
  syncSectionFromLocation: () => {
    if (typeof window === 'undefined') return;
    const next = parseSectionFromLocation(window.location.pathname, window.location.search);
    set({ activeSection: next, mobileDrawerOpen: false });
  },
  setShelfTab: (shelfTab) => set({ shelfTab }),
  setSelectedTaskGroupId: (selectedTaskGroupId) => set({ selectedTaskGroupId }),
  setSelectedReminderBucket: (selectedReminderBucket) => set({ selectedReminderBucket }),
  setCalendarMode: (calendarMode) => set({ calendarMode }),
  toggleShowCompleted: () => set((s) => ({ showCompleted: !s.showCompleted })),
  setShowCompleted: (showCompleted) => set({ showCompleted }),
  setViewYearMonth: (viewYear, viewMonth) => set({ viewYear, viewMonth }),
  stepMonth: (delta) =>
    set((s) => {
      const total = s.viewYear * 12 + (s.viewMonth - 1) + delta;
      return {
        viewYear: Math.floor(total / 12),
        viewMonth: ((total % 12) + 12) % 12 + 1,
      };
    }),
  jumpToday: () => {
    const d = new Date();
    set({ viewYear: d.getFullYear(), viewMonth: d.getMonth() + 1 });
  },
  setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),
  openSettings: (tab = 'appearance') =>
    set({ settingsOpen: true, settingsInitialTab: tab, mobileDrawerOpen: false }),
  closeSettings: () => set({ settingsOpen: false }),
  openSupport: () => set({ supportOpen: true, mobileDrawerOpen: false }),
  closeSupport: () => set({ supportOpen: false }),
  openCommand: () => set({ commandOpen: true, mobileDrawerOpen: false }),
  closeCommand: () => set({ commandOpen: false }),
  toggleCommand: () => set((s) => ({ commandOpen: !s.commandOpen, mobileDrawerOpen: false })),
  setLanguage: (language) => {
    persistLanguage(language);
    set({ language });
  },
  setTheme: (theme, opts) => {
    if (opts?.persist === false) {
      applyThemeToDocument(theme);
    } else {
      persistTheme(theme);
    }
    set({ theme });
  },
  toggleTheme: () => {
    let next: TideTheme = 'light';
    set((s) => {
      next = s.theme === 'night' ? 'light' : 'night';
      persistTheme(next);
      return { theme: next };
    });
    return next;
  },
  setColorPalette: (colorPalette, opts) => {
    if (opts?.persist === false) {
      applyPaletteToDocument(colorPalette);
    } else {
      persistPalette(colorPalette);
    }
    set({ colorPalette });
  },
  setFontFamily: (fontFamily, opts) => {
    if (opts?.persist === false) {
      applyFontToDocument(fontFamily);
    } else {
      persistFont(fontFamily);
    }
    set({ fontFamily });
  },
  setBgPreference: (bgMode, gradientId, opts) => {
    const safeMode: TideBgMode = isValidTideBgMode(bgMode) ? bgMode : 'ocean';
    const safeGrad: TideGradientId = isValidTideGradientId(gradientId)
      ? gradientId
      : 'coastal-mist';
    if (opts?.persist === false) {
      applyBgPreferenceToDocument(safeMode, safeGrad);
    } else {
      persistBgPreference(safeMode, safeGrad);
    }
    set({ bgMode: safeMode, gradientId: safeGrad });
  },
  openReviewModal: () => set({ reviewModalOpen: true }),
  closeReviewModal: () => set({ reviewModalOpen: false }),
  openWorkItemModal: (opts) =>
    set({
      workItemModal: {
        open: true,
        editingId: opts.editingId ?? null,
        editingOccurrenceDate: opts.editingOccurrenceDate ?? null,
        defaultKind: opts.defaultKind ?? 'task',
        defaultGroupId: opts.defaultGroupId ?? null,
        defaultDate: opts.defaultDate ?? null,
      },
    }),
  closeWorkItemModal: () =>
    set((s) => ({
      workItemModal: {
        ...s.workItemModal,
        open: false,
        editingId: null,
        editingOccurrenceDate: null,
      },
    })),
  setActiveUndo: (activeUndo) => set({ activeUndo }),
  showNotice: (tone, message) =>
    set({ notice: { id: `${Date.now()}`, tone, message } }),
  clearNotice: () => set({ notice: null }),
}));
