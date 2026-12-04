import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { GripHorizontal, Move, RotateCcw } from 'lucide-react';
import { handleMenuKeyDown } from '../../lib/a11y';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import type { RelaxPanelId, RelaxPanelPreset } from '../../lib/relaxPanelLayout';

interface PresetOption {
  id: RelaxPanelPreset;
  vi: string;
  en: string;
}

const SPOTIFY_PRESETS: PresetOption[] = [
  { id: 'default', vi: 'Mặc định (Trên phải)', en: 'Default (Top right)' },
  { id: 'top-left', vi: 'Góc trên trái', en: 'Top left' },
  { id: 'center', vi: 'Giữa màn hình', en: 'Center' },
  { id: 'bottom-left', vi: 'Góc dưới trái', en: 'Bottom left' },
  { id: 'bottom-right', vi: 'Góc dưới phải', en: 'Bottom right' },
];

const DOCK_PRESETS: PresetOption[] = [
  { id: 'default', vi: 'Mặc định (Dưới giữa)', en: 'Default (Bottom center)' },
  { id: 'top-center', vi: 'Trên giữa', en: 'Top center' },
  { id: 'bottom-left', vi: 'Góc dưới trái', en: 'Bottom left' },
  { id: 'bottom-right', vi: 'Góc dưới phải', en: 'Bottom right' },
  { id: 'top-left', vi: 'Góc trên trái', en: 'Top left' },
];

interface RelaxPanelHandleProps {
  panelId: RelaxPanelId;
  panelLabel: string;
  isDragging: boolean;
  compact?: boolean;
  openMenuUpward?: boolean;
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  onSelectPreset: (preset: RelaxPanelPreset) => void;
  onResetAll: () => void;
}

export function RelaxPanelHandle({
  panelId,
  panelLabel,
  isDragging,
  compact = false,
  openMenuUpward = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onKeyDown,
  onSelectPreset,
  onResetAll,
}: RelaxPanelHandleProps) {
  const { pick } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuPresence = useAnimatedPresence(menuOpen, 160);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const presets = panelId === 'spotify' ? SPOTIFY_PRESETS : DOCK_PRESETS;

  useEffect(() => {
    if (!menuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onDocKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onDocKey);
    };
  }, [menuOpen]);

  return (
    <div
      className={`flex items-center justify-between gap-1.5 border-b select-none ${
        compact ? 'px-2.5 py-1' : 'px-3 py-1'
      }`}
      style={{
        borderColor: 'var(--line)',
        background: isDragging ? 'rgba(20, 184, 166, 0.12)' : 'transparent',
      }}
    >
      {/* Dedicated Drag Grip — dragging ONLY initiates here */}
      <div
        role="button"
        tabIndex={0}
        data-relax-drag-handle={panelId}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
        aria-label={pick(
          `Tay nắm kéo ${panelLabel}. Kéo bằng chuột hoặc chạm, hoặc dùng phím mũi tên để di chuyển, nhấn 0 để đặt lại.`,
          `Drag handle for ${panelLabel}. Drag with mouse or touch, or use arrow keys to move, press 0 to reset.`
        )}
        title={pick(
          'Kéo để di chuyển bảng (phím mũi tên để tinh chỉnh)',
          'Drag to move panel (use arrow keys to nudge)'
        )}
        className={`flex-1 min-w-[64px] h-7 rounded-full flex items-center justify-center gap-1.5 touch-none select-none transition-colors ${
          isDragging
            ? 'cursor-grabbing bg-black/[0.08] dark:bg-white/[0.14]'
            : 'cursor-grab hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
        }`}
      >
        <span
          aria-hidden="true"
          className="w-8 h-1 rounded-full bg-current opacity-35"
        />
        <GripHorizontal className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
      </div>

      {/* Keyboard & Quick Preset Position Menu */}
      <div
        ref={menuWrapRef}
        className="relative shrink-0"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          ref={triggerRef}
          type="button"
          data-relax-position-menu={panelId}
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={pick(`Chọn vị trí cho ${panelLabel}`, `Choose position for ${panelLabel}`)}
          title={pick('Vị trí đặt sẵn & Đặt lại vị trí', 'Preset positions & Reset layout')}
          className="inline-flex items-center gap-1 h-7 px-2 rounded-full text-[0.75rem] font-semibold hover:bg-black/[0.07] dark:hover:bg-white/[0.12] cursor-pointer"
          style={{ color: 'var(--muted)' }}
        >
          <Move className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{pick('Vị trí', 'Move')}</span>
        </button>

        {menuPresence.mounted && (
          <div
            role="menu"
            aria-label={pick(`Vị trí đặt sẵn cho ${panelLabel}`, `Preset positions for ${panelLabel}`)}
            onKeyDown={handleMenuKeyDown}
            data-closing={menuPresence.closing ? 'true' : undefined}
            className={`absolute right-0 w-52 max-h-[min(320px,calc(100dvh-96px))] overflow-y-auto p-1.5 rounded-2xl glass-popover z-50 space-y-0.5 tide-pop-in ${
              openMenuUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
            }`}
          >
            {presets.map((preset, idx) => (
              <button
                key={preset.id}
                type="button"
                role="menuitem"
                autoFocus={idx === 0}
                onClick={() => {
                  setMenuOpen(false);
                  onSelectPreset(preset.id);
                }}
                className="w-full text-left px-3 py-2 rounded-xl text-[0.8125rem] font-medium hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer"
              >
                {pick(preset.vi, preset.en)}
              </button>
            ))}

            <div className="my-1 border-t" style={{ borderColor: 'var(--line)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onResetAll();
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[0.8125rem] font-semibold hover:bg-black/6 dark:hover:bg-white/10 cursor-pointer text-left"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>{pick('Đặt lại vị trí', 'Reset positions')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
