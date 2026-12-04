export type TideTheme = 'light' | 'night';

const THEME_STORAGE_KEY = 'tide_theme';
const LIGHT_THEME_COLOR = '#cedee6';
const NIGHT_THEME_COLOR = '#0b1929';

/**
 * Reads an explicitly saved device theme choice from localStorage.
 * Returns null if the user has never explicitly chosen a theme on this device.
 */
export function readStoredTheme(): TideTheme | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'night' || raw === 'light') return raw;
  } catch {
    // ignore storage access issues
  }
  return null;
}

/**
 * Resolves the active theme on startup:
 * 1. Explicit device choice (`localStorage.tide_theme`) always wins.
 * 2. Falls back to OS color scheme (`prefers-color-scheme: dark`) ONLY when device has no stored choice.
 */
export function resolveInitialTheme(): TideTheme {
  const stored = readStoredTheme();
  if (stored) return stored;
  if (typeof window !== 'undefined') {
    const domAttr = document.documentElement.getAttribute('data-theme');
    if (domAttr === 'night' || domAttr === 'light') return domAttr;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'night';
    }
  }
  return 'light';
}

/**
 * Applies theme immediately to <html>, <meta name="color-scheme">, and <meta name="theme-color">
 * so Welcome, Loading/Auth, and Workspace always render with the exact same palette without FOUC.
 */
export function applyThemeToDocument(theme: TideTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);

  let colorSchemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!colorSchemeMeta) {
    colorSchemeMeta = document.createElement('meta');
    colorSchemeMeta.name = 'color-scheme';
    document.head.appendChild(colorSchemeMeta);
  }
  colorSchemeMeta.content = theme === 'night' ? 'dark' : 'light';

  let themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  if (!themeColorMeta) {
    themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
    document.head.appendChild(themeColorMeta);
  }
  themeColorMeta.content = theme === 'night' ? NIGHT_THEME_COLOR : LIGHT_THEME_COLOR;
}

/**
 * Persists an explicit user theme selection on this device and updates DOM synchronously.
 */
export function persistTheme(theme: TideTheme): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage quota / private mode failures
    }
  }
  applyThemeToDocument(theme);
}
