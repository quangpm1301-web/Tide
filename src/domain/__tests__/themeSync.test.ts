import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyFontToDocument,
  applyPaletteToDocument,
  applyThemeToDocument,
  ensureFontStylesheet,
  persistBgPreference,
  persistFont,
  persistPalette,
  persistTheme,
  readStoredBgPreference,
  readStoredFont,
  readStoredPalette,
  readStoredTheme,
  resolveInitialBgPreference,
  resolveInitialFont,
  resolveInitialPalette,
  resolveInitialTheme,
  resolveLoadingAppearance,
  TIDE_FONTS,
  TIDE_GRADIENT_PRESETS,
  TIDE_PALETTES,
} from '../../lib/theme';
import { useUiStore } from '../../store/uiStore';

function mockWindowAndDocument(options: {
  stored?: string | null;
  storedPalette?: string | null;
  storedFont?: string | null;
  prefersDark?: boolean;
  domAttr?: string | null;
  domPalette?: string | null;
  domFont?: string | null;
}) {
  const storage = new Map<string, string>();
  if (options.stored != null) {
    storage.set('tide_theme', options.stored);
  }
  if (options.storedPalette != null) {
    storage.set('tide_palette', options.storedPalette);
  }
  if (options.storedFont != null) {
    storage.set('tide_font', options.storedFont);
  }

  const attrs = new Map<string, string>();
  if (options.domAttr != null) {
    attrs.set('data-theme', options.domAttr);
  }
  if (options.domPalette != null) {
    attrs.set('data-palette', options.domPalette);
  }
  if (options.domFont != null) {
    attrs.set('data-font', options.domFont);
  }

  const metas = new Map<string, { name: string; content: string }>();
  const fontLinks = new Map<string, { rel: string; href: string; fontId: string }>();

  const mockDocument = {
    documentElement: {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        attrs.set(k, v);
      },
    },
    head: {
      appendChild: (el: Record<string, string>) => {
        if (el.name) {
          metas.set(el.name, el as { name: string; content: string });
        } else if (el.fontId) {
          fontLinks.set(el.fontId, el as { rel: string; href: string; fontId: string });
        }
        return el;
      },
    },
    createElement: (tag: string) => {
      if (tag === 'link') {
        const el: Record<string, unknown> = {
          rel: '',
          href: '',
          fontId: '',
          setAttribute: (k: string, v: string) => {
            if (k === 'data-tide-font-link') el.fontId = v;
          },
        };
        return el;
      }
      return { name: '', content: '' };
    },
    querySelector: (sel: string) => {
      if (sel.includes('color-scheme')) return metas.get('color-scheme') ?? null;
      if (sel.includes('theme-color')) return metas.get('theme-color') ?? null;
      const fontMatch = sel.match(/data-tide-font-link="([^"]+)"/);
      if (fontMatch) return fontLinks.get(fontMatch[1]!) ?? null;
      return null;
    },
  };

  const mockWindow = {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    },
    matchMedia: (query: string) => ({
      matches: query.includes('dark') ? Boolean(options.prefersDark) : false,
    }),
  };

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', mockDocument);

  return { storage, attrs, metas, fontLinks };
}

describe('Unified Theme Sync (Welcome -> Loading -> Workspace)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null when no explicit theme has been stored on device', () => {
    mockWindowAndDocument({ stored: null, prefersDark: true });
    expect(readStoredTheme()).toBeNull();
  });

  it('falls back to OS color scheme only when device has no stored choice', () => {
    mockWindowAndDocument({ stored: null, prefersDark: true });
    expect(resolveInitialTheme()).toBe('night');

    mockWindowAndDocument({ stored: null, prefersDark: false });
    expect(resolveInitialTheme()).toBe('light');
  });

  it('always honors explicit device light choice even when OS prefers dark', () => {
    mockWindowAndDocument({ stored: 'light', prefersDark: true, domAttr: 'night' });
    expect(readStoredTheme()).toBe('light');
    expect(resolveInitialTheme()).toBe('light');
  });

  it('always honors explicit device night choice even when OS prefers light', () => {
    mockWindowAndDocument({ stored: 'night', prefersDark: false, domAttr: 'light' });
    expect(readStoredTheme()).toBe('night');
    expect(resolveInitialTheme()).toBe('night');
  });

  it('persistTheme writes tide_theme and updates html data-theme + meta tags synchronously', () => {
    const { storage, attrs, metas } = mockWindowAndDocument({ stored: null, prefersDark: false });
    persistTheme('night');
    expect(storage.get('tide_theme')).toBe('night');
    expect(attrs.get('data-theme')).toBe('night');
    expect(metas.get('color-scheme')?.content).toBe('dark');
    expect(metas.get('theme-color')?.content).toBe('#0b1929');

    persistTheme('light');
    expect(storage.get('tide_theme')).toBe('light');
    expect(attrs.get('data-theme')).toBe('light');
    expect(metas.get('color-scheme')?.content).toBe('light');
    expect(metas.get('theme-color')?.content).toBe('#cedee6');
  });

  it('applyThemeToDocument updates DOM without creating a stored override', () => {
    const { storage, attrs } = mockWindowAndDocument({ stored: null, prefersDark: false });
    applyThemeToDocument('night');
    expect(attrs.get('data-theme')).toBe('night');
    expect(storage.has('tide_theme')).toBe(false);
  });

  it('useUiStore.setTheme and toggleTheme keep store, DOM, and localStorage synchronized', () => {
    const { storage, attrs } = mockWindowAndDocument({ stored: 'light', prefersDark: false });
    useUiStore.getState().setTheme('light', { persist: true });
    expect(useUiStore.getState().theme).toBe('light');
    expect(storage.get('tide_theme')).toBe('light');

    useUiStore.getState().toggleTheme();
    expect(useUiStore.getState().theme).toBe('night');
    expect(storage.get('tide_theme')).toBe('night');
    expect(attrs.get('data-theme')).toBe('night');

    useUiStore.getState().toggleTheme();
    expect(useUiStore.getState().theme).toBe('light');
    expect(storage.get('tide_theme')).toBe('light');
    expect(attrs.get('data-theme')).toBe('light');
  });

  it('defaults to ocean palette and jakarta font when nothing is stored or invalid', () => {
    mockWindowAndDocument({ storedPalette: 'invalid-color', storedFont: 'comic-sans' });
    expect(readStoredPalette()).toBeNull();
    expect(readStoredFont()).toBeNull();
    expect(resolveInitialPalette()).toBe('ocean');
    expect(resolveInitialFont()).toBe('jakarta');
  });

  it('persists all 6 color palettes and updates data-palette + theme-color meta synchronously', () => {
    const { storage, attrs, metas } = mockWindowAndDocument({ stored: 'light' });
    persistTheme('light');
    for (const pal of TIDE_PALETTES) {
      persistPalette(pal.id);
      expect(storage.get('tide_palette')).toBe(pal.id);
      expect(attrs.get('data-palette')).toBe(pal.id);
      expect(metas.get('theme-color')?.content).toBe(pal.lightThemeColor);
    }

    persistTheme('night');
    applyPaletteToDocument('forest', 'night');
    expect(metas.get('theme-color')?.content).toBe('#0b1914');
  });

  it('persists all 6 unified Vietnamese fonts and injects Google Fonts stylesheet on demand once', () => {
    const { storage, attrs, fontLinks } = mockWindowAndDocument({});
    expect(TIDE_FONTS).toHaveLength(6);

    persistFont('jakarta');
    expect(attrs.get('data-font')).toBe('jakarta');
    expect(fontLinks.size).toBe(0);

    persistFont('source-serif');
    expect(storage.get('tide_font')).toBe('source-serif');
    expect(attrs.get('data-font')).toBe('source-serif');
    expect(fontLinks.has('source-serif')).toBe(true);

    // Calling again should be idempotent (no duplicate <link>)
    ensureFontStylesheet('source-serif');
    applyFontToDocument('jetbrains-mono');
    expect(fontLinks.has('jetbrains-mono')).toBe(true);
    expect(fontLinks.size).toBe(2);
  });

  it('useUiStore.setColorPalette and setFontFamily synchronize store, DOM, and localStorage', () => {
    const { storage, attrs } = mockWindowAndDocument({});
    useUiStore.getState().setColorPalette('sand');
    expect(useUiStore.getState().colorPalette).toBe('sand');
    expect(storage.get('tide_palette')).toBe('sand');
    expect(attrs.get('data-palette')).toBe('sand');

    useUiStore.getState().setFontFamily('nunito');
    expect(useUiStore.getState().fontFamily).toBe('nunito');
    expect(storage.get('tide_font')).toBe('nunito');
    expect(attrs.get('data-font')).toBe('nunito');

    // Reset back to defaults for clean test isolation
    useUiStore.getState().setColorPalette('ocean', { persist: false });
    useUiStore.getState().setFontFamily('jakarta', { persist: false });
  });

  it('resolves distinct, palette-matched loading tones for all 6 palettes in Light and Night modes', () => {
    const lightBackdrops = new Set<string>();
    const nightBackdrops = new Set<string>();

    for (const pal of TIDE_PALETTES) {
      const light = resolveLoadingAppearance('light', pal.id);
      const night = resolveLoadingAppearance('night', pal.id);
      expect(light.bootColor).toBe(pal.lightThemeColor);
      expect(night.bootColor).toBe(pal.nightThemeColor);
      expect(light.backdrop).toContain(pal.lightThemeColor === '#cedee6' ? '#c9dde7' : pal.lightThemeColor);
      expect(night.backdrop).toContain(pal.nightThemeColor);
      expect(light.primaryInk).not.toBe(night.primaryInk);
      lightBackdrops.add(light.backdrop);
      nightBackdrops.add(night.backdrop);
    }

    expect(lightBackdrops.size).toBe(6);
    expect(nightBackdrops.size).toBe(6);
  });

  it('matches exact workspace gradient backdrops and boot theme-color when bgMode is gradient', () => {
    const { storage, metas } = mockWindowAndDocument({ stored: 'light', storedPalette: 'forest' });
    persistTheme('light');
    persistPalette('forest');

    for (const preset of TIDE_GRADIENT_PRESETS) {
      persistBgPreference('gradient', preset.id);
      expect(storage.get('tide_bg_mode')).toBe('gradient');
      expect(storage.get('tide_gradient_id')).toBe(preset.id);
      expect(metas.get('theme-color')?.content).toBe(preset.lightThemeColor);

      const lightApp = resolveLoadingAppearance('light', 'forest', {
        bgMode: 'gradient',
        gradientId: preset.id,
      });
      const nightApp = resolveLoadingAppearance('night', 'forest', {
        bgMode: 'gradient',
        gradientId: preset.id,
      });
      expect(lightApp.backdrop).toBe(preset.day);
      expect(nightApp.backdrop).toBe(preset.night);
      expect(lightApp.bootColor).toBe(preset.lightThemeColor);
      expect(nightApp.bootColor).toBe(preset.nightThemeColor);
      // Ink & glass tokens still stay true to active forest palette
      expect(lightApp.primaryInk).toBe('#10241b');
      expect(nightApp.primaryInk).toBe('#eef8f3');
    }

    expect(readStoredBgPreference()).toEqual({ bgMode: 'gradient', gradientId: 'nordic-sand' });

    // Switching back to living ocean restores the active palette boot color
    useUiStore.getState().setBgPreference('ocean', 'coastal-mist');
    expect(storage.get('tide_bg_mode')).toBe('ocean');
    expect(metas.get('theme-color')?.content).toBe('#d4e4da');

    // Clean up default state
    useUiStore.getState().setColorPalette('ocean', { persist: false });
    useUiStore.getState().setBgPreference('ocean', 'coastal-mist', { persist: false });
  });

  it('defaults bgPreference to ocean/coastal-mist when storage is empty or corrupted', () => {
    mockWindowAndDocument({});
    expect(readStoredBgPreference()).toBeNull();
    expect(resolveInitialBgPreference()).toEqual({ bgMode: 'ocean', gradientId: 'coastal-mist' });
  });
});
