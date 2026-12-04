import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyThemeToDocument,
  persistTheme,
  readStoredTheme,
  resolveInitialTheme,
} from '../../lib/theme';
import { useUiStore } from '../../store/uiStore';

function mockWindowAndDocument(options: { stored?: string | null; prefersDark?: boolean; domAttr?: string | null }) {
  const storage = new Map<string, string>();
  if (options.stored != null) {
    storage.set('tide_theme', options.stored);
  }

  const attrs = new Map<string, string>();
  if (options.domAttr != null) {
    attrs.set('data-theme', options.domAttr);
  }

  const metas = new Map<string, { name: string; content: string }>();

  const mockDocument = {
    documentElement: {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        attrs.set(k, v);
      },
    },
    head: {
      appendChild: (el: { name: string; content: string }) => {
        metas.set(el.name, el);
        return el;
      },
    },
    createElement: () => ({ name: '', content: '' }),
    querySelector: (sel: string) => {
      if (sel.includes('color-scheme')) return metas.get('color-scheme') ?? null;
      if (sel.includes('theme-color')) return metas.get('theme-color') ?? null;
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

  return { storage, attrs, metas };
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
});
