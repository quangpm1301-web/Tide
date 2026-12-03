import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Download, FileSpreadsheet, ImagePlus, Trash2, Upload, X } from 'lucide-react';
import type { TideDatabase } from '../../db/dexie';
import {
  analyzeBackupImport,
  applyBackupImport,
  buildSafeCsv,
  exportBackupJson,
  type BackupImportPreview,
} from '../../domain/backup';
import { removeLocalWallpaper, saveLocalWallpaper } from '../../lib/wallpaperStore';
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
import { ModalDialog } from '../../components/ui/ModalDialog';

interface SettingsModalProps {
  db: TideDatabase;
  preferences: AccountPreferences;
  deviceSettings: DeviceSettings;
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
  URL.revokeObjectURL(url);
}

export function SettingsModal({
  db,
  preferences,
  deviceSettings,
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
  const [activeTab, setActiveTab] = useState<'appearance' | 'backup'>(settingsInitialTab);
  const [importPreview, setImportPreview] = useState<BackupImportPreview | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    }
  }, [settingsOpen, settingsInitialTab]);

  const handleUploadWallpaper = async (file: File | undefined) => {
    if (!file) return;
    setWallpaperError(null);
    try {
      await saveLocalWallpaper(db, file);
      await updatePreferences({ bgMode: 'image' });
      showNotice('success', 'Đã cập nhật ảnh nền riêng cho thiết bị này.');
    } catch (err) {
      setWallpaperError(err instanceof Error ? err.message : 'Không thể tải ảnh nền.');
    } finally {
      if (wallpaperInputRef.current) wallpaperInputRef.current.value = '';
    }
  };

  const handleRemoveWallpaper = async () => {
    await removeLocalWallpaper(db);
    if (preferences.bgMode === 'image') {
      await updatePreferences({ bgMode: 'ocean' });
    }
    showNotice('info', 'Đã xóa ảnh nền riêng và quay về Biển động.');
  };

  const updatePreferences = async (patch: Partial<AccountPreferences>) => {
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
    showNotice('success', 'Đã xuất bản sao lưu JSON (v1).');
  };

  const handleSelectBackupFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    setImportPreview(null);
    try {
      const text = await file.text();
      const preview = await analyzeBackupImport(db, text, { cloudSyncEnabled: false });
      setImportPreview(preview);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Không thể đọc file sao lưu.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApplyImport = async (mode: 'merge' | 'replace') => {
    if (!importPreview || busy) return;
    setBusy(true);
    try {
      const res = await applyBackupImport(db, importPreview.parsed, mode, 'fork_copy');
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
          ? `Đã thay thế workspace (${res.importedCount} bản ghi) và tự tải bản dự phòng an toàn.`
          : `Đã gộp ${res.importedCount} bản ghi (bỏ qua ${res.skippedIdenticalCount} bản trùng khớp, tách ${res.forkedConflictCount} bản khác nội dung).`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Lỗi khi nhập sao lưu.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const groupNameMap = new Map(taskGroups.map((g) => [g.id, g.name]));
    const noteGroupMap = new Map(noteGroups.map((g) => [g.id, g.name]));
    const projectMap = new Map(projects.map((p) => [p.id, p.title]));
    const fundMap = new Map(financeFunds.map((f) => [f.id, f.name]));
    const monthPrefix = `${String(csvYear).padStart(4, '0')}-${String(csvMonth).padStart(2, '0')}`;

    const rows: string[][] = [];

    for (const w of workItems) {
      if (w.deletedAt !== null) continue;
      if (w.kind === 'task' && !csvIncludeTasks) continue;
      if (w.kind === 'reminder' && !csvIncludeReminders) continue;
      if (csvScope === 'month' && (!w.dueDate || !w.dueDate.startsWith(monthPrefix))) continue;
      rows.push([
        w.kind === 'task' ? 'Công việc' : 'Lời nhắc',
        w.title,
        w.groupId ? (groupNameMap.get(w.groupId) ?? '') : '',
        w.dueDate ?? '',
        w.dueTime ?? '',
        '',
        w.completed ? 'Đã xong' : w.isImportant ? 'Quan trọng' : 'Chưa xong',
        w.notes,
      ]);
    }

    if (csvIncludeNotes) {
      for (const n of quickNotes) {
        if (n.deletedAt !== null) continue;
        if (csvScope === 'month' && !n.updatedAt.startsWith(monthPrefix)) continue;
        rows.push([
          'Quick Note',
          n.content.split('\n')[0] ?? '',
          noteGroupMap.get(n.groupId) ?? '',
          n.updatedAt.slice(0, 10),
          '',
          '',
          'Đang dùng',
          n.content,
        ]);
      }
    }

    if (csvIncludeProjects) {
      for (const pn of projectNodes) {
        if (pn.deletedAt !== null) continue;
        if (csvScope === 'month' && !pn.updatedAt.startsWith(monthPrefix)) continue;
        rows.push([
          'Project Node',
          pn.title,
          projectMap.get(pn.projectId) ?? '',
          pn.updatedAt.slice(0, 10),
          '',
          '',
          pn.isTodo ? (pn.completed ? 'Todo đã xong' : 'Todo chưa xong') : 'Nhánh ý tưởng',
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
        rows.push([
          `Finance (${tx.kind})`,
          tx.title,
          `${tx.category} | ${fundLabel}`,
          tx.txDate,
          '',
          tx.amountVnd,
          tx.kind,
          tx.notes,
        ]);
      }
    }

    const csv = buildSafeCsv(
      ['Loại', 'Tiêu đề', 'Nhóm / Quỹ', 'Ngày', 'Giờ', 'Số tiền (VND)', 'Trạng thái', 'Nội dung / Ghi chú'],
      rows
    );
    const suffix = csvScope === 'month' ? monthPrefix : 'all';
    downloadTextFile(csv, `tide-export-${suffix}.csv`, 'text/csv;charset=utf-8');
    showNotice('success', `Đã xuất ${rows.length} dòng ra file CSV.`);
  };

  return (
    <ModalDialog open={settingsOpen} onClose={closeSettings} titleId="settings-modal-title" wide>
      <div className="flex items-center justify-between mb-4">
        <h1 id="settings-modal-title" className="font-title font-bold text-[1.375rem] tracking-[-0.02em]">
          Cài đặt & Sao lưu
        </h1>
        <button
          type="button"
          onClick={closeSettings}
          aria-label="Đóng cài đặt"
          className="p-2 rounded-full hover:bg-black/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Modal Tabs */}
      <div
        className="grid grid-cols-2 p-1 rounded-full border mb-5"
        style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('appearance')}
          className="py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
          style={
            activeTab === 'appearance'
              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
              : { color: 'var(--muted)' }
          }
        >
          Nền biển & Giao diện
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('backup')}
          className="py-2 rounded-full text-[0.9375rem] font-semibold cursor-pointer transition-colors"
          style={
            activeTab === 'backup'
              ? { background: 'var(--active-pill-bg)', color: 'var(--active-pill-ink)' }
              : { color: 'var(--muted)' }
          }
        >
          Sao lưu JSON & CSV
        </button>
      </div>

      {activeTab === 'appearance' ? (
        <div key="settings-appearance" className="space-y-5 tide-view-enter">
          {/* Account-scoped background mode */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] opacity-65 mb-2">
              Không gian nền (Theo tài khoản)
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
                <div className="font-semibold text-[13px]">Biển động 2D</div>
                <div className="text-[11px] opacity-75">Sóng nhẹ nhiều tầng</div>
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
                <div className="font-semibold text-[13px]">Gradient ven biển</div>
                <div className="text-[11px] opacity-75">Màu tĩnh êm mắt</div>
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
                <div className="font-semibold text-[13px]">Ảnh nền riêng</div>
                <div className="text-[11px] opacity-75">Lưu riêng trên máy này</div>
              </button>
            </div>

            {preferences.bgMode === 'image' && (
              <div
                className="mt-3 p-3.5 rounded-2xl border space-y-3"
                style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}
              >
                {wallpaperPreviewUrl ? (
                  <div className="relative h-28 rounded-xl overflow-hidden border" style={{ borderColor: 'var(--line-strong)' }}>
                    <img
                      src={wallpaperPreviewUrl}
                      alt="Xem trước ảnh nền"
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
                    Chưa có ảnh nền nào trên thiết bị này. Tải ảnh PNG, JPG hoặc WebP (tối đa 8 MB).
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
                    {wallpaperPreviewUrl ? 'Đổi ảnh nền' : 'Tải ảnh nền'}
                  </button>
                  {wallpaperPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveWallpaper()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12.5px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/12 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa ảnh nền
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
                  Ảnh chỉ lưu trên thiết bị này (không đồng bộ và không kèm trong file sao lưu JSON). Lớp phủ tương phản tự động giúp chữ luôn dễ đọc.
                </p>
              </div>
            )}

            {preferences.bgMode === 'gradient' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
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
                    <div className="text-[11.5px] font-medium truncate">{g.label}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live Glass Sliders */}
          <div className="space-y-3.5 p-4 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div>
              <div className="flex justify-between text-[13px] font-medium mb-1">
                <label htmlFor="glass-opacity">Độ đục lớp kính</label>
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
                <label htmlFor="glass-blur">Độ mờ nền</label>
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
                <div className="text-[13px] font-medium">Chế độ ban đêm (Biển đêm)</div>
                <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                  Chuyển toàn bộ workspace sang bảng màu đêm dịu mắt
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
              Thiết lập riêng thiết bị này (Không đồng bộ)
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-[13px] font-medium">Bật chuyển động nền biển</div>
                <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                  Tắt độc lập trên thiết bị cấu hình thấp hoặc khi muốn đứng yên hoàn toàn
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
        <div key="settings-backup" className="space-y-5 tide-view-enter">
          {/* JSON Backup Section */}
          <div className="p-4 rounded-2xl border space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div>
              <div className="font-semibold text-[14px]">Sao lưu & Khôi phục JSON</div>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                Lưu toàn bộ công việc, ghi chú, dự án, tài chính và thiết lập giao diện (tối đa 10 MB).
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
                Tải bản sao (.json)
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold border cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <Upload className="w-4 h-4" />
                Chọn file nhập (.json)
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
                className="rounded-xl px-3 py-2 text-[12.5px] font-medium"
                style={{ background: 'var(--accent-coral-soft)', color: 'var(--accent-coral)' }}
              >
                {importError}
              </div>
            )}

            {importPreview && (
              <div className="p-3.5 rounded-2xl border space-y-3 bg-white/75 dark:bg-slate-900/75" style={{ borderColor: 'var(--line-strong)' }}>
                <div className="font-semibold text-[13.5px]">Xem trước dữ liệu sắp nhập</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px] tabular-nums">
                  <div>Nhóm: <strong>{importPreview.counts.taskGroups}</strong></div>
                  <div>Việc/Nhắc: <strong>{importPreview.counts.workItems}</strong></div>
                  <div>Ghi chú: <strong>{importPreview.counts.quickNotes}</strong></div>
                  <div>Giao dịch: <strong>{importPreview.counts.financeTransactions}</strong></div>
                </div>
                <div className="text-[12px] tabular-nums" style={{ color: 'var(--muted)' }}>
                  Trùng ID giống nội dung: <strong>{importPreview.identicalIdCount}</strong> · Trùng ID
                  khác nội dung: <strong>{importPreview.conflictingIdCount}</strong>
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
                    Gộp an toàn (giữ dữ liệu hiện có)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApplyImport('replace')}
                    className="px-4 py-1.5 rounded-full text-[12.5px] font-semibold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                  >
                    Thay thế toàn bộ (tự tải bản dự phòng trước)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Safe CSV Exporter */}
          <div className="p-4 rounded-2xl border space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--soft)' }}>
            <div>
              <div className="font-semibold text-[14px]">Xuất bảng tính CSV</div>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                Xuất dữ liệu ra file CSV mở trực tiếp bằng Excel hoặc Google Sheets.
              </p>
            </div>

            <div className="flex flex-wrap gap-3.5 text-[13px]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeTasks}
                  onChange={(e) => setCsvIncludeTasks(e.target.checked)}
                />
                <span>Công việc</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeReminders}
                  onChange={(e) => setCsvIncludeReminders(e.target.checked)}
                />
                <span>Lời nhắc</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeNotes}
                  onChange={(e) => setCsvIncludeNotes(e.target.checked)}
                />
                <span>Quick Note</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeProjects}
                  onChange={(e) => setCsvIncludeProjects(e.target.checked)}
                />
                <span>Project</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={csvIncludeFinance}
                  onChange={(e) => setCsvIncludeFinance(e.target.checked)}
                />
                <span>Finance (VND)</span>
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
                Tất cả thời gian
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
                Theo tháng
              </button>

              {csvScope === 'month' && (
                <div className="flex items-center gap-1.5 ml-1">
                  <select
                    aria-label="Chọn tháng xuất CSV"
                    value={csvMonth}
                    onChange={(e) => setCsvMonth(Number(e.target.value))}
                    className="rounded-lg px-2 py-1 border bg-white/80 dark:bg-slate-900/80 tabular-nums"
                    style={{ borderColor: 'var(--line-strong)' }}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Chọn năm xuất CSV"
                    type="number"
                    value={csvYear}
                    onChange={(e) => setCsvYear(Number(e.target.value))}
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
              Xuất file CSV
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
