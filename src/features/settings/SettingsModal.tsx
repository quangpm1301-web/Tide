import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Camera, Check, Download, FileSpreadsheet, HardDrive, ImagePlus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import {
  analyzeBackupImport,
  applyBackupImport,
  buildSafeCsv,
  exportBackupJson,
  type BackupImportPreview,
} from '../../domain/backup';
import {
  exportGuestLocalBackupJson,
  importGuestPlannerToAccount,
  inspectGuestPlannerData,
  type GuestPlannerSummary,
} from '../../lib/guestImport';
import { removeLocalAvatar, removeLocalWallpaper, saveLocalAvatar, saveLocalWallpaper } from '../../lib/wallpaperStore';
import { handleTabListKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';
import { preloadAllTideFonts, TIDE_FONTS, TIDE_PALETTES } from '../../lib/theme';
import { useUiStore } from '../../store/uiStore';
import type {
  AccountPreferences,
  DeviceSettings,
  FinanceFund,
  FinanceTransaction,
  NoteGroup,
  Project,
  ProjectNode,
  QuickNote,
  TaskGroup,
  WorkItem,
} from '../../types/models';
import { GRADIENT_PRESETS } from '../../components/background/BackgroundLayer';
import { LanguageToggle } from '../../components/ui/LanguageToggle';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { UserAvatar, useLocalAvatar } from '../../components/ui/UserAvatar';

interface SettingsModalProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
  userId?: string | null;
  userEmail: string | null;
  userAvatarUrl: string | null;
  onGuestDataImported?: () => Promise<void> | void;
  taskGroups: TaskGroup[];
  workItems: WorkItem[];
  noteGroups: NoteGroup[];
  quickNotes: QuickNote[];
  projects: Project[];
  projectNodes: ProjectNode[];
  financeFunds: FinanceFund[];
  financeTransactions: FinanceTransaction[];
}

function downloadTextFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsModal({
  db,
  preferences,
  deviceSettings,
  userId = null,
  userEmail,
  userAvatarUrl,
  onGuestDataImported,
  taskGroups,
  workItems,
  noteGroups,
  quickNotes,
  projects,
  projectNodes,
  financeFunds,
  financeTransactions,
}: SettingsModalProps) {
  const { settingsOpen, settingsInitialTab, closeSettings, showNotice } = useUiStore();
  const { pick } = useI18n();
  const { localAvatarUrl, isGif: avatarIsGif } = useLocalAvatar(db);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'appearance' | 'backup'>(settingsInitialTab);
  const [importPreview, setImportPreview] = useState<BackupImportPreview | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [legacyLocalSummary, setLegacyLocalSummary] = useState<GuestPlannerSummary | null>(null);
  const [legacyBusy, setLegacyBusy] = useState(false);

  useEffect(() => {
    if (!settingsOpen || !userId) return;
    let active = true;
    void inspectGuestPlannerData().then((summary) => {
      if (active) setLegacyLocalSummary(summary.hasData ? summary : null);
    });
    return () => {
      active = false;
    };
  }, [settingsOpen, userId]);

  const handleImportLegacyGuest = async () => {
    if (!userId || legacyBusy) return;
    setLegacyBusy(true);
    try {
      const res = await importGuestPlannerToAccount(db, userId);
      const total =
        res.importedItems + res.importedNotes + res.importedProjects + res.importedFinanceTx;
      showNotice(
        'success',
        total > 0 || res.importedGroups > 0
          ? pick(
              `Đã nhập ${total} mục và ${res.importedGroups} nhóm từ dữ liệu cục bộ cũ vào tài khoản.`,
              `Imported ${total} item(s) and ${res.importedGroups} group(s) from legacy browser data.`
            )
          : pick(
              'Toàn bộ dữ liệu cục bộ cũ đã có sẵn trong tài khoản của bạn.',
              'All legacy local browser records are already imported into your account.'
            )
      );
      await onGuestDataImported?.();
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error
          ? err.message
          : pick('Không thể nhập dữ liệu cục bộ cũ.', 'Failed to import legacy local data.')
      );
    } finally {
      setLegacyBusy(false);
    }
  };

  const handleExportLegacyGuest = async () => {
    if (legacyBusy) return;
    setLegacyBusy(true);
    try {
      const json = await exportGuestLocalBackupJson();
      downloadTextFile(
        json,
        `tide-legacy-local-backup-${new Date().toISOString().slice(0, 10)}.json`,
        'application/json;charset=utf-8'
      );
      showNotice(
        'success',
        pick('Đã xuất bản sao lưu dữ liệu cục bộ cũ (.json).', 'Exported legacy local backup (.json).')
      );
    } catch {
      showNotice('error', pick('Không thể xuất dữ liệu cục bộ cũ.', 'Could not export legacy local data.'));
    } finally {
      setLegacyBusy(false);
    }
  };

  // CSV export filter state
  const [csvIncludeTasks, setCsvIncludeTasks] = useState(true);
  const [csvIncludeReminders, setCsvIncludeReminders] = useState(true);
  const [csvIncludeNotes, setCsvIncludeNotes] = useState(true);
  const [csvIncludeProjects, setCsvIncludeProjects] = useState(true);
  const [csvIncludeFinance, setCsvIncludeFinance] = useState(true);
  const [csvScope, setCsvScope] = useState<'all' | 'month'>('all');
  const [csvYear, setCsvYear] = useState(new Date().getFullYear());
  const [csvMonth, setCsvMonth] = useState(new Date().getMonth() + 1);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const wallpaperInputRef = useRef<HTMLInputElement>(null);
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);
  const [wallpaperPreviewUrl, setWallpaperPreviewUrl] = useState<string | null>(null);

  const wallpaperRecord = useLiveQuery(
    async () => {
      if (!deviceSettings.localWallpaperKey) return null;
      return (await db.localWallpapers.get(deviceSettings.localWallpaperKey)) ?? null;
    },
    [db, deviceSettings.localWallpaperKey]
  );

  useEffect(() => {
    if (!wallpaperRecord?.blob) {
      setWallpaperPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(wallpaperRecord.blob);
    setWallpaperPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [wallpaperRecord]);

  useEffect(() => {
    if (settingsOpen) {
      setActiveTab(settingsInitialTab);
      setImportPreview(null);
      setImportError(null);
      setWallpaperError(null);
      setAvatarError(null);
      preloadAllTideFonts();
    }
  }, [settingsOpen, settingsInitialTab]);

  const handleUploadWallpaper = async (file: File | undefined) => {
    if (!file) return;
    setWallpaperError(null);
    try {
      await saveLocalWallpaper(db, file);
      await updatePreferences({ bgMode: 'image' });
      showNotice('success', pick('Đã cập nhật ảnh nền riêng cho thiết bị này.', 'Custom wallpaper saved for this device.'));
    } catch (err) {
      setWallpaperError(err instanceof Error ? err.message : pick('Không thể tải ảnh nền.', 'Could not upload wallpaper.'));
    } finally {
      if (wallpaperInputRef.current) wallpaperInputRef.current.value = '';
    }
  };

  const handleRemoveWallpaper = async () => {
    await removeLocalWallpaper(db);
    if (preferences.bgMode === 'image') {
      await updatePreferences({ bgMode: 'ocean' });
    }
    showNotice('info', pick('Đã xóa ảnh nền riêng và quay về Biển động.', 'Custom wallpaper removed; switched back to Living Ocean.'));
  };

  const updatePreferences = async (patch: Partial<AccountPreferences>) => {
    if (typeof patch.oceanNight === 'boolean') {
      useUiStore.getState().setTheme(patch.oceanNight ? 'night' : 'light');
    }
    if (patch.colorPalette) {
      useUiStore.getState().setColorPalette(patch.colorPalette);
    }
    if (patch.fontFamily) {
      useUiStore.getState().setFontFamily(patch.fontFamily);
    }
    if (patch.bgMode || patch.gradientId) {
      useUiStore
        .getState()
        .setBgPreference(
          patch.bgMode ?? preferences.bgMode,
          patch.gradientId ?? preferences.gradientId
        );
    }
    const meta = await db.accountMeta.get('account');
    if (!meta) return;
    await db.accountMeta.put({
      ...meta,
      preferences: { ...meta.preferences, ...patch },
      localRev: meta.localRev + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const updateDeviceSettings = async (patch: Partial<DeviceSettings>) => {
    await db.deviceSettings.put({
      ...deviceSettings,
      ...patch,
    });
  };

  const handleExportJson = async () => {
    const json = await exportBackupJson(db);
    downloadTextFile(
      json,
      `tide-backup-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json;charset=utf-8'
    );
    showNotice('success', pick('Đã xuất bản sao lưu JSON (v1).', 'Exported JSON backup (v1).'));
  };

  const handleSelectBackupFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    setImportPreview(null);
    try {
      const text = await file.text();
      const preview = await analyzeBackupImport(db, text, { cloudSyncEnabled: Boolean(userId) });
      setImportPreview(preview);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : pick('Không thể đọc file sao lưu.', 'Could not read backup file.'));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApplyImport = async (mode: 'merge' | 'replace') => {
    if (!importPreview || busy) return;
    setBusy(true);
    try {
      const res = await applyBackupImport(db, importPreview.parsed, mode, 'fork_copy');
      if (mode === 'replace') {
        const importedPrefs = importPreview.parsed.data.accountPreferences;
        const ui = useUiStore.getState();
        ui.setTheme(importedPrefs.oceanNight ? 'night' : 'light');
        if (importedPrefs.colorPalette) ui.setColorPalette(importedPrefs.colorPalette);
        if (importedPrefs.fontFamily) ui.setFontFamily(importedPrefs.fontFamily);
      }
      if (mode === 'replace' && res.preReplaceBackupJson) {
        downloadTextFile(
          res.preReplaceBackupJson,
          `tide-pre-replace-safety-${new Date().toISOString().slice(0, 10)}.json`,
          'application/json;charset=utf-8'
        );
      }
      setImportPreview(null);
      showNotice(
        'success',
        mode === 'replace'
          ? pick(
              `Đã thay thế workspace (${res.importedCount} bản ghi) và tự tải bản dự phòng an toàn.`,
              `Workspace replaced (${res.importedCount} records) and safety backup downloaded.`
            )
          : pick(
              `Đã gộp ${res.importedCount} bản ghi (bỏ qua ${res.skippedIdenticalCount} bản trùng khớp, tách ${res.forkedConflictCount} bản khác nội dung).`,
              `Merged ${res.importedCount} records (skipped ${res.skippedIdenticalCount} identical, forked ${res.forkedConflictCount} conflicts).`
            )
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : pick('Lỗi khi nhập sao lưu.', 'Error importing backup.'));
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const groupNameMap = new Map(taskGroups.map((g) => [g.id, g.name]));
    const noteGroupMap = new Map(noteGroups.map((g) => [g.id, g.name]));
    const projectMap = new Map(projects.map((p) => [p.id, p.title]));
    const fundMap = new Map(financeFunds.map((f) => [f.id, f.name]));
    const safeYear = Number.isFinite(csvYear)
      ? Math.max(1970, Math.min(9999, Math.trunc(csvYear)))
      : new Date().getFullYear();
    const monthPrefix = `${String(safeYear).padStart(4, '0')}-${String(csvMonth).padStart(2, '0')}`;

    const rows: string[][] = [];

    for (const w of workItems) {
      if (w.deletedAt !== null) continue;
      if (w.kind === 'task' && !csvIncludeTasks) continue;
      if (w.kind === 'reminder' && !csvIncludeReminders) continue;
      if (csvScope === 'month' && (!w.dueDate || !w.dueDate.startsWith(monthPrefix))) continue;
      rows.push([
        w.kind === 'task' ? pick('Công việc', 'Task') : pick('Lời nhắc', 'Reminder'),
        w.title,
        w.groupId ? (groupNameMap.get(w.groupId) ?? '') : '',
        w.dueDate ?? '',
        w.dueTime ?? '',
        '',
        w.completed
          ? pick('Đã xong', 'Completed')
          : w.isImportant
            ? pick('Quan trọng', 'Important')
            : pick('Chưa xong', 'Pending'),
        w.notes,
      ]);
    }

    if (csvIncludeNotes) {
      for (const n of quickNotes) {
        if (n.deletedAt !== null) continue;
        if (csvScope === 'month' && !n.updatedAt.startsWith(monthPrefix)) continue;
        rows.push([
          pick('Ghi chú', 'Note'),
          n.content.split('\n')[0] ?? '',
          noteGroupMap.get(n.groupId) ?? '',
          n.updatedAt.slice(0, 10),
          '',
          '',
          pick('Đang dùng', 'Active'),
          n.content,
        ]);
      }
    }

    if (csvIncludeProjects) {
      for (const pn of projectNodes) {
        if (pn.deletedAt !== null) continue;
        if (csvScope === 'month' && !pn.updatedAt.startsWith(monthPrefix)) continue;
        rows.push([
          pick('Nhánh dự án', 'Project Branch'),
          pn.title,
          projectMap.get(pn.projectId) ?? '',
          pn.updatedAt.slice(0, 10),
          '',
          '',
          pn.isTodo
            ? pn.completed
              ? pick('Todo đã xong', 'Todo done')
              : pick('Todo chưa xong', 'Todo open')
            : pick('Nhánh ý tưởng', 'Idea branch'),
          pn.richNote,
        ]);
      }
    }

    if (csvIncludeFinance) {
      for (const tx of financeTransactions) {
        if (tx.deletedAt !== null) continue;
        if (csvScope === 'month' && !tx.txDate.startsWith(monthPrefix)) continue;
        const fundLabel = tx.counterpartyFundId
          ? `${fundMap.get(tx.fundId) ?? ''} -> ${fundMap.get(tx.counterpartyFundId) ?? ''}`
          : (fundMap.get(tx.fundId) ?? '');
        const kindLabel =
          tx.kind === 'income'
            ? pick('Thu', 'Income')
            : tx.kind === 'expense'
              ? pick('Chi', 'Expense')
              : tx.kind === 'transfer'
                ? pick('Chuyển quỹ', 'Transfer')
                : pick('Hoàn tiền', 'Refund');
        rows.push([
          pick(`Tài chính (${kindLabel})`, `Finance (${kindLabel})`),
          tx.title,
          `${tx.category} | ${fundLabel}`,
          tx.txDate,
          '',
          tx.amountVnd,
          kindLabel,
          tx.notes,
        ]);
      }
    }

    const csv = buildSafeCsv(
      [
        pick('Loại', 'Type'),
        pick('Tiêu đề', 'Title'),
        pick('Nhóm / Quỹ', 'Group / Fund'),
        pick('Ngày', 'Date'),
        pick('Giờ', 'Time'),
        pick('Số tiền (VND)', 'Amount (VND)'),
        pick('Trạng thái', 'Status'),
        pick('Nội dung / Ghi chú', 'Content / Notes'),
      ],
      rows
    );
    const suffix = csvScope === 'month' ? monthPrefix : 'all';
    downloadTextFile(csv, `tide-export-${suffix}.csv`, 'text/csv;charset=utf-8');
    showNotice('success', pick(`Đã xuất ${rows.length} dòng ra file CSV.`, `Exported ${rows.length} rows to CSV.`));
  };

  return (
    <ModalDialog open={settingsOpen} onClose={closeSettings} titleId="settings-modal-title" wide>
      <div className="flex items-center justify-between mb-4">
        <h2 id="settings-modal-title" className="font-title font-bold text-[1.375rem] tracking-[-0.02em]">
          {pick('Cài đặt & Sao lưu', 'Settings & Backup')}
        </h2>
        <button
          type="button"
          onClick={closeSettings}
          aria-label={pick('Đóng cài đặt', 'Close settings')}
          className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Modal Tabs */}
      <div
        role="tablist"
        aria-label={pick('Mục cài đặt Tide', 'Tide settings sections')}
        onKeyDown={(e) =>
          handleTabListKeyDown(e, ['appearance', 'backup'] as const, activeTab, setActiveTab)
        }
        className="grid grid-cols-2 p-1 rounded-full border mb-5"
        style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'appearance'}
          tabIndex={activeTab === 'appearance' ? 0 : -1}
          onClick={() => setActiveTab('appearance')}
          className="py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
          style={
            activeTab === 'appearance'
              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
              : { color: 'var(--muted)' }
          }
        >
          {pick('Nền biển & Giao diện', 'Ocean & Appearance')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'backup'}
          tabIndex={activeTab === 'backup' ? 0 : -1}
          onClick={() => setActiveTab('backup')}
          className="py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
          style={
            activeTab === 'backup'
              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
              : { color: 'var(--muted)' }
          }
        >
          {pick('Sao lưu JSON & CSV', 'JSON & CSV Backup')}
        </button>
      </div>

      {activeTab === 'appearance' ? (
        <div key="settings-appearance" className="space-y-5 tide-view-enter">
          {/* Profile Picture (Google Avatar or Local Image / Animated GIF) */}
          <div
            className="p-4 rounded-2xl border flex items-center justify-between gap-4 flex-wrap"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <UserAvatar
                db={db}
                googleAvatarUrl={userAvatarUrl}
                userEmail={userEmail}
                sizeClass="w-14 h-14"
                textClass="text-[1.25rem]"
              />
              <div className="min-w-0">
                <div className="text-[0.9375rem] font-semibold flex items-center gap-2">
                  <span>{pick('Ảnh đại diện', 'Profile Picture')}</span>
                  {avatarIsGif && (
                    <span className="px-2 py-0.5 rounded-full text-[0.7rem] font-bold bg-sky-500/15 text-sky-600 dark:text-sky-300">
                      GIF
                    </span>
                  )}
                </div>
                <div className="text-[0.8125rem] mt-0.5" style={{ color: 'var(--muted)' }}>
                  {localAvatarUrl
                    ? pick('Đang dùng ảnh tải từ thiết bị này.', 'Using custom avatar from this device.')
                    : userAvatarUrl
                    ? pick('Đang dùng ảnh tài khoản Google của bạn.', 'Using your Google account photo.')
                    : pick('Hỗ trợ ảnh tĩnh (PNG, JPG, WebP) và ảnh động GIF.', 'Supports PNG, JPG, WebP, and animated GIF.')}
                </div>
                {avatarError && (
                  <div role="alert" className="text-[0.75rem] font-medium text-red-600 dark:text-red-400 mt-1">
                    {avatarError}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*,.gif,.jpg,.jpeg,.png,.webp,.avif"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setAvatarError(null);
                  void saveLocalAvatar(db, f)
                    .then(() => {
                      showNotice(
                        'success',
                        f.type === 'image/gif'
                          ? pick('Đã cập nhật ảnh đại diện GIF động.', 'Updated animated GIF avatar.')
                          : pick('Đã cập nhật ảnh đại diện.', 'Updated profile picture.')
                      );
                    })
                    .catch((err) => {
                      setAvatarError(
                        err instanceof Error
                          ? err.message
                          : pick('Không thể tải ảnh đại diện.', 'Could not upload avatar.')
                      );
                    })
                    .finally(() => {
                      if (avatarInputRef.current) avatarInputRef.current.value = '';
                    });
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[0.8125rem] font-semibold cursor-pointer transition-transform active:scale-95"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <Camera className="w-3.5 h-3.5" />
                {pick('Chọn ảnh / GIF', 'Upload / GIF')}
              </button>
              {localAvatarUrl && (
                <button
                  type="button"
                  onClick={() =>
                    void removeLocalAvatar(db).then(() =>
                      showNotice(
                        'info',
                        userAvatarUrl
                          ? pick('Đã dùng lại ảnh Google.', 'Reverted to Google avatar.')
                          : pick('Đã xóa ảnh đại diện riêng.', 'Removed custom avatar.')
                      )
                    )
                  }
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full text-[0.8125rem] font-medium border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {pick('Đặt lại', 'Reset')}
                </button>
              )}
            </div>
          </div>

          {/* Language Switcher (VIE | ENG) */}
          <div
            className="p-4 rounded-2xl border flex items-center justify-between gap-4 flex-wrap"
            style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
          >
            <div>
              <div className="text-[0.9375rem] font-semibold">
                {pick('Ngôn ngữ hiển thị', 'Display Language')}
              </div>
              <div className="text-[0.8125rem] mt-0.5" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Chuyển nhanh giữa Tiếng Việt và English bất cứ lúc nào.',
                  'Switch instantly between Vietnamese and English anytime.'
                )}
              </div>
            </div>
            <LanguageToggle size="md" />
          </div>

          {/* UI Color Palette Picker (6 curated Day & Night palettes) */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-65 mb-2">
              {pick('Bảng màu giao diện (Sáng & Tối)', 'Interface Color Palette (Day & Night)')}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TIDE_PALETTES.map((pal) => {
                const active = (preferences.colorPalette ?? 'ocean') === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void updatePreferences({ colorPalette: pal.id })}
                    className="px-3 py-2.5 rounded-2xl border text-left cursor-pointer flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: active ? 'var(--active-pill-bg)' : 'var(--soft)',
                      color: active ? 'var(--active-pill-ink)' : 'var(--ink)',
                      borderColor: active ? 'transparent' : 'var(--line-strong)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-4 h-4 rounded-full shrink-0 border border-white/50 shadow-sm"
                        style={{ backgroundColor: pal.swatch, forcedColorAdjust: 'none' }}
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-[13px] leading-tight truncate">
                          {pick(pal.labelVi, pal.labelEn)}
                        </span>
                        <span className="block text-[11px] opacity-75 leading-tight mt-0.5 truncate">
                          {pick(pal.tagVi, pal.tagEn)}
                        </span>
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unified Single-Font Typography Picker (6 Vietnamese-verified Google Fonts) */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-65 mb-2">
              {pick('Phông chữ toàn trang (100% đồng nhất)', 'Site-Wide Typography (Single Unified Font)')}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TIDE_FONTS.map((font) => {
                const active = (preferences.fontFamily ?? 'jakarta') === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void updatePreferences({ fontFamily: font.id })}
                    className="px-3 py-2.5 rounded-2xl border text-left cursor-pointer space-y-0.5"
                    style={{
                      backgroundColor: active ? 'var(--active-pill-bg)' : 'var(--soft)',
                      color: active ? 'var(--active-pill-ink)' : 'var(--ink)',
                      borderColor: active ? 'transparent' : 'var(--line-strong)',
                      fontFamily: font.cssStack,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold text-[13.5px] leading-tight truncate">
                        Aa {pick(font.labelVi, font.labelEn)}
                      </span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    </div>
                    <div className="text-[11px] opacity-75 truncate">{font.familyName}</div>
                    <div className="text-[11px] opacity-80 truncate">
                      {pick('Kế hoạch · 16.030.000 ₫', 'Planner · 16.030.000 ₫')}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Account-scoped background mode */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-65 mb-2">
              {pick('Không gian nền (Theo tài khoản)', 'Background Atmosphere (Account)')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => void updatePreferences({ bgMode: 'ocean' })}
                className="px-3.5 py-2.5 rounded-2xl border text-left cursor-pointer"
                style={
                  preferences.bgMode === 'ocean'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)' }
                }
              >
                <div className="font-semibold text-[13px]">{pick('Biển động 2D', 'Living Ocean 2D')}</div>
                <div className="text-[11px] opacity-75">{pick('Sóng nhẹ nhiều tầng', 'Layered calm waves')}</div>
              </button>
              <button
                type="button"
                onClick={() => void updatePreferences({ bgMode: 'gradient' })}
                className="px-3.5 py-2.5 rounded-2xl border text-left cursor-pointer"
                style={
                  preferences.bgMode === 'gradient'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)' }
                }
              >
                <div className="font-semibold text-[13px]">{pick('Gradient ven biển', 'Coastal Gradient')}</div>
                <div className="text-[11px] opacity-75">{pick('Màu tĩnh êm mắt', 'Still soothing tones')}</div>
              </button>
              <button
                type="button"
                onClick={() => void updatePreferences({ bgMode: 'image' })}
                className="px-3.5 py-2.5 rounded-2xl border text-left cursor-pointer"
                style={
                  preferences.bgMode === 'image'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)' }
                }
              >
                <div className="font-semibold text-[13px]">{pick('Ảnh nền riêng', 'Custom Wallpaper')}</div>
                <div className="text-[11px] opacity-75">{pick('Lưu riêng trên máy này', 'Saved on this device')}</div>
              </button>
            </div>

            {preferences.bgMode === 'image' && (
              <div
                className="mt-3 p-3.5 rounded-2xl border space-y-3 tide-expand-panel"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                {wallpaperPreviewUrl ? (
                  <div className="relative h-28 rounded-xl overflow-hidden border" style={{ borderColor: 'var(--line-strong)' }}>
                    <img
                      src={wallpaperPreviewUrl}
                      alt={pick('Xem trước ảnh nền', 'Wallpaper preview')}
                      className="w-full h-full object-cover"
                    />
                    <div
                      className="absolute inset-0 flex items-end p-2.5"
                      style={{
                        background:
                          'linear-gradient(180deg, transparent 35%, rgba(8, 21, 32, 0.65) 100%)',
                      }}
                    >
                      <span className="text-[11.5px] font-medium text-white truncate">
                        {wallpaperRecord?.fileName}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-[12.5px]" style={{ color: 'var(--muted)' }}>
                    {pick(
                      'Chưa có ảnh nền nào trên thiết bị này. Tải ảnh PNG, JPG hoặc WebP (tối đa 8 MB).',
                      'No custom wallpaper on this device yet. Upload PNG, JPG, or WebP (max 8 MB).'
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => wallpaperInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {wallpaperPreviewUrl
                      ? pick('Đổi ảnh nền', 'Change wallpaper')
                      : pick('Tải ảnh nền', 'Upload wallpaper')}
                  </button>
                  {wallpaperPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveWallpaper()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12.5px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {pick('Xóa ảnh nền', 'Remove wallpaper')}
                    </button>
                  )}
                  <input
                    ref={wallpaperInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/avif"
                    onChange={(e) => void handleUploadWallpaper(e.target.files?.[0])}
                    className="hidden"
                  />
                </div>

                {wallpaperError && (
                  <div role="alert" className="text-[12px] font-medium text-red-600 dark:text-red-400">
                    {wallpaperError}
                  </div>
                )}

                <p className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                  {pick(
                    'Ảnh chỉ lưu trên thiết bị này (không đồng bộ và không kèm trong file sao lưu JSON). Lớp phủ tương phản tự động giúp chữ luôn dễ đọc.',
                    'Saved locally on this device only (not synced and not included in JSON backups). An automatic contrast scrim keeps text legible.'
                  )}
                </p>
              </div>
            )}

            {preferences.bgMode === 'gradient' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 tide-expand-panel">
                {GRADIENT_PRESETS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void updatePreferences({ gradientId: g.id })}
                    className="rounded-xl p-2 border text-left cursor-pointer"
                    style={{
                      borderColor:
                        preferences.gradientId === g.id ? 'var(--ink)' : 'var(--line)',
                    }}
                  >
                    <div
                      className="h-9 rounded-lg mb-1.5"
                      style={{ background: preferences.oceanNight ? g.night : g.day }}
                    />
                    <div className="text-[11.5px] font-medium truncate">{pick(g.label, g.labelEn)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Global Glass Material Selector (Classic Frosted vs Liquid Glass WebGL) */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-65 mb-2">
              {pick('Chất liệu kính toàn trang', 'Global Glass Material')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={(preferences.glassStyle ?? 'frosted') === 'frosted'}
                onClick={() => void updatePreferences({ glassStyle: 'frosted' })}
                className="px-3.5 py-2.5 rounded-2xl border text-left cursor-pointer transition-colors"
                style={
                  (preferences.glassStyle ?? 'frosted') === 'frosted'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)', background: 'var(--soft)' }
                }
              >
                <div className="font-semibold text-[13px]">{pick('Kính mờ chuẩn', 'Classic Frosted')}</div>
                <div className="text-[11px] opacity-75">
                  {pick('Nhẹ, ổn định, tối ưu pin mặc định', 'Light, calm default frosted glass')}
                </div>
              </button>
              <button
                type="button"
                aria-pressed={preferences.glassStyle === 'liquid'}
                onClick={() => void updatePreferences({ glassStyle: 'liquid' })}
                className="px-3.5 py-2.5 rounded-2xl border text-left cursor-pointer transition-colors"
                style={
                  preferences.glassStyle === 'liquid'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)', background: 'var(--soft)' }
                }
              >
                <div className="font-semibold text-[13px] flex items-center gap-1.5">
                  <span>Liquid Glass</span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-600 dark:text-sky-300">
                    WebGL
                  </span>
                </div>
                <div className="text-[11px] opacity-75">
                  {pick('Khúc xạ ánh sáng & tán sắc toàn web (ybouane/liquidglass)', 'Optical refraction & dispersion site-wide (ybouane/liquidglass)')}
                </div>
              </button>
            </div>
          </div>

          {/* Live Glass Sliders */}
          <div className="space-y-3.5 p-4 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            {preferences.glassStyle === 'liquid' && (
              <div className="tide-expand-panel">
                <div className="flex justify-between text-[13px] font-medium mb-1">
                  <label htmlFor="liquid-refraction">
                    {pick('Độ khúc xạ Liquid Glass', 'Liquid Glass Refraction')}
                  </label>
                  <span className="tabular-nums font-semibold">
                    {preferences.liquidRefraction ?? 68}%
                  </span>
                </div>
                <input
                  id="liquid-refraction"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={preferences.liquidRefraction ?? 68}
                  onChange={(e) => void updatePreferences({ liquidRefraction: Number(e.target.value) })}
                  className="w-full accent-sky-600 cursor-pointer"
                />
              </div>
            )}

            <div>
              <div className="flex justify-between text-[13px] font-medium mb-1">
                <label htmlFor="glass-opacity">{pick('Độ đục lớp kính', 'Glass Opacity')}</label>
                <span className="tabular-nums font-semibold">{preferences.glassOpacity}%</span>
              </div>
              <input
                id="glass-opacity"
                type="range"
                min={25}
                max={90}
                step={1}
                value={preferences.glassOpacity}
                onChange={(e) => void updatePreferences({ glassOpacity: Number(e.target.value) })}
                className="w-full accent-sky-600 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[13px] font-medium mb-1">
                <label htmlFor="glass-blur">{pick('Độ mờ nền', 'Backdrop Blur')}</label>
                <span className="tabular-nums font-semibold">{preferences.glassBlur}px</span>
              </div>
              <input
                id="glass-blur"
                type="range"
                min={0}
                max={24}
                step={1}
                value={preferences.glassBlur}
                onChange={(e) => void updatePreferences({ glassBlur: Number(e.target.value) })}
                className="w-full accent-sky-600 cursor-pointer"
              />
            </div>

            <label className="flex items-center justify-between pt-1 cursor-pointer">
              <div>
                <div className="text-[13px] font-medium">{pick('Chế độ ban đêm (Biển đêm)', 'Night Mode (Ocean Night)')}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                  {pick('Chuyển toàn bộ workspace sang bảng màu đêm dịu mắt', 'Switch the entire workspace to calm ocean night tones')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={preferences.oceanNight}
                onChange={(e) => void updatePreferences({ oceanNight: e.target.checked })}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
          </div>

          {/* Device-scoped settings (v4.1 split!) */}
          <div className="p-4 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-65 mb-2.5">
              {pick('Thiết lập riêng thiết bị này (Không đồng bộ)', 'This Device Only (Not Synced)')}
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-[13px] font-medium">{pick('Bật chuyển động nền biển', 'Enable Ocean Motion')}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                  {pick('Tắt độc lập trên thiết bị cấu hình thấp hoặc khi muốn đứng yên hoàn toàn', 'Disable on low-power devices or when you prefer still water')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={deviceSettings.motionEnabled}
                onChange={(e) => void updateDeviceSettings({ motionEnabled: e.target.checked })}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
          </div>
        </div>
      ) : (
        <div key="settings-backup" className="space-y-4 tide-view-enter">
          {/* Legacy Local Browser Data Import (always accessible if tide_db_guest has data) */}
          {userId && legacyLocalSummary?.hasData && (
            <div
              className="p-4 rounded-2xl border space-y-2.5"
              style={{ borderColor: 'var(--line-strong)', background: 'var(--soft)' }}
            >
              <div className="flex items-start gap-2.5">
                <HardDrive className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-[14px]">
                    {pick('Dữ liệu cục bộ cũ trên trình duyệt này', 'Legacy Local Data in This Browser')}
                  </div>
                  <p className="text-[12.5px] mt-0.5 leading-relaxed" style={{ color: 'var(--muted)' }}>
                    {pick(
                      `Đang lưu ${legacyLocalSummary.workItemCount} việc/nhắc, ${legacyLocalSummary.noteCount} ghi chú, ${legacyLocalSummary.projectCount} dự án và ${legacyLocalSummary.financeTxCount} giao dịch từ chế độ chưa đăng nhập. Bạn có thể nhập vào tài khoản bất kỳ lúc nào (an toàn, không tạo trùng).`,
                      `Found ${legacyLocalSummary.workItemCount} tasks/reminders, ${legacyLocalSummary.noteCount} notes, ${legacyLocalSummary.projectCount} projects, and ${legacyLocalSummary.financeTxCount} finance records saved before sign-in. You can import them safely anytime without duplicates.`
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={legacyBusy}
                  onClick={() => void handleImportLegacyGuest()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                >
                  <Upload className="w-4 h-4" />
                  {legacyBusy
                    ? pick('Đang nhập...', 'Importing...')
                    : pick('Nhập vào tài khoản', 'Import into account')}
                </button>
                <button
                  type="button"
                  disabled={legacyBusy}
                  onClick={() => void handleExportLegacyGuest()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50"
                  style={{ borderColor: 'var(--line-strong)' }}
                >
                  <Download className="w-4 h-4" />
                  {pick('Tải sao lưu cục bộ (.json)', 'Download local backup (.json)')}
                </button>
              </div>
            </div>
          )}

          {/* Clear JSON vs CSV Difference Guide */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[0.8125rem]">
            <div className="p-3.5 rounded-2xl border space-y-1" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
              <div className="font-bold">{pick('File JSON (.json) — Để khôi phục', 'JSON (.json) — For full restore')}</div>
              <p style={{ color: 'var(--muted)' }}>
                {pick(
                  'Giữ nguyên toàn bộ dữ liệu và cấu trúc để khôi phục hoặc chuyển sang máy khác.',
                  'Preserves all records and structure for restoring or moving to another device.'
                )}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl border space-y-1" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
              <div className="font-bold">{pick('File CSV (.csv) — Để xem bảng tính', 'CSV (.csv) — For spreadsheets')}</div>
              <p style={{ color: 'var(--muted)' }}>
                {pick(
                  'Mở bằng Excel / Google Sheets để lọc, thống kê hoặc in ấn (không dùng để nhập lại vào Tide).',
                  'Open in Excel or Google Sheets for filtering and reporting (not used for importing back).'
                )}
              </p>
            </div>
          </div>

          {/* JSON Backup Section */}
          <div className="p-4 rounded-2xl border space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div>
              <div className="font-semibold text-[14px]">{pick('Sao lưu & Khôi phục JSON', 'JSON Backup & Restore')}</div>
              <p className="text-[12.5px] mt-0.5 leading-relaxed" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Lưu toàn bộ công việc, ghi chú, dự án, tài chính và thiết lập giao diện (tối đa 10 MB). Khi chọn file nhập, Tide sẽ hiện bản xem trước để bạn chọn Gộp (giữ dữ liệu hiện có) hoặc Thay thế (ghi đè toàn bộ và tự tải sẵn một bản dự phòng).',
                  'Export all tasks, notes, projects, finance records, and preferences (max 10 MB). Choosing a file shows a preview where you decide between Merge (keep existing data) or Replace (overwrite all with an automatic safety backup).'
                )}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportJson()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer"
                style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
              >
                <Download className="w-4 h-4" />
                {pick('Tải bản sao (.json)', 'Download Backup (.json)')}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <Upload className="w-4 h-4" />
                {pick('Chọn file nhập (.json)', 'Choose Backup (.json)')}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleSelectBackupFile(e.target.files?.[0])}
                className="hidden"
              />
            </div>

            {importError && (
              <div
                role="alert"
                className="rounded-xl px-3 py-2 text-[12.5px] font-medium tide-expand-panel"
                style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
              >
                {importError}
              </div>
            )}

            {importPreview && (
              <div className="p-3.5 rounded-2xl border space-y-3 bg-white/75 dark:bg-slate-900/75 tide-expand-panel" style={{ borderColor: 'var(--line-strong)' }}>
                <div className="font-semibold text-[13.5px]">{pick('Xem trước dữ liệu sắp nhập', 'Backup Import Preview')}</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px] tabular-nums">
                  <div>{pick('Nhóm:', 'Groups:')} <strong>{importPreview.counts.taskGroups}</strong></div>
                  <div>{pick('Việc/Nhắc:', 'Items:')} <strong>{importPreview.counts.workItems}</strong></div>
                  <div>{pick('Ghi chú:', 'Notes:')} <strong>{importPreview.counts.quickNotes}</strong></div>
                  <div>{pick('Giao dịch:', 'Transactions:')} <strong>{importPreview.counts.financeTransactions}</strong></div>
                </div>
                <div className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
                  {pick('Trùng ID giống nội dung:', 'Identical IDs:')} <strong>{importPreview.identicalIdCount}</strong>,{' '}
                  {pick('trùng ID khác nội dung:', 'conflicting IDs:')} <strong>{importPreview.conflictingIdCount}</strong>
                </div>

                <ul className="space-y-1 text-[12px]">
                  {importPreview.warnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-1.5 text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApplyImport('merge')}
                    className="px-4 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer"
                    style={{ background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }}
                  >
                    {pick('Gộp an toàn (giữ dữ liệu hiện có)', 'Safe Merge (keep existing data)')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApplyImport('replace')}
                    className="px-4 py-1.5 rounded-full text-[12.5px] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                  >
                    {pick('Thay thế toàn bộ (tự tải bản dự phòng trước)', 'Replace All (auto-downloads safety backup)')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Safe CSV Exporter */}
          <div className="p-4 rounded-2xl border space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div>
              <div className="font-semibold text-[14px]">{pick('Xuất bảng tính CSV', 'Export CSV Spreadsheet')}</div>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                {pick(
                  'Xuất dữ liệu ra file CSV mở trực tiếp bằng Excel hoặc Google Sheets.',
                  'Export your data to a CSV file ready for Excel or Google Sheets.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap gap-3.5 text-[13px]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeTasks}
                  onChange={(e) => setCsvIncludeTasks(e.target.checked)}
                />
                <span>{pick('Công việc', 'Tasks')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeReminders}
                  onChange={(e) => setCsvIncludeReminders(e.target.checked)}
                />
                <span>{pick('Lời nhắc', 'Reminders')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeNotes}
                  onChange={(e) => setCsvIncludeNotes(e.target.checked)}
                />
                <span>{pick('Ghi chú', 'Notes')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeProjects}
                  onChange={(e) => setCsvIncludeProjects(e.target.checked)}
                />
                <span>{pick('Dự án', 'Projects')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeFinance}
                  onChange={(e) => setCsvIncludeFinance(e.target.checked)}
                />
                <span>{pick('Tài chính (VND)', 'Finance (VND)')}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <button
                type="button"
                onClick={() => setCsvScope('all')}
                className="px-3 py-1 rounded-full border cursor-pointer"
                style={
                  csvScope === 'all'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)' }
                }
              >
                {pick('Tất cả thời gian', 'All time')}
              </button>
              <button
                type="button"
                onClick={() => setCsvScope('month')}
                className="px-3 py-1 rounded-full border cursor-pointer"
                style={
                  csvScope === 'month'
                    ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)', borderColor: 'transparent' }
                    : { borderColor: 'var(--line-strong)' }
                }
              >
                {pick('Theo tháng', 'By month')}
              </button>

              {csvScope === 'month' && (
                <div className="flex items-center gap-1.5 ml-1 tide-expand-panel">
                  <select
                    aria-label={pick('Chọn tháng xuất CSV', 'Choose month for CSV export')}
                    value={csvMonth}
                    onChange={(e) => setCsvMonth(Number(e.target.value))}
                    className="rounded-lg px-2 py-1 border bg-white/80 dark:bg-slate-900/80 tabular-nums"
                    style={{ borderColor: 'var(--line-strong)' }}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        {pick(`Tháng ${m}`, `Month ${m}`)}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={pick('Chọn năm xuất CSV', 'Choose year for CSV export')}
                    type="number"
                    min={1970}
                    max={9999}
                    value={csvYear}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) setCsvYear(val);
                    }}
                    onBlur={() =>
                      setCsvYear((y) =>
                        Number.isFinite(y) ? Math.max(1970, Math.min(9999, Math.trunc(y))) : new Date().getFullYear()
                      )
                    }
                    className="w-20 rounded-lg px-2 py-1 border bg-white/80 dark:bg-slate-900/80 tabular-nums"
                    style={{ borderColor: 'var(--line-strong)' }}
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              style={{ borderColor: 'var(--line-strong)' }}
            >
              <FileSpreadsheet className="w-4 h-4" />
              {pick('Xuất file CSV', 'Export CSV')}
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
