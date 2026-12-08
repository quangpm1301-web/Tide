export type TideTheme = 'light' | 'night';

export type TidePalette = 'ocean' | 'forest' | 'sand' | 'lavender' | 'coral' | 'mono';

export type TideFont =
  | 'jakarta'
  | 'be-vietnam'
  | 'source-serif'
  | 'noto-serif'
  | 'nunito'
  | 'jetbrains-mono';

export interface TidePaletteMeta {
  id: TidePalette;
  labelVi: string;
  labelEn: string;
  tagVi: string;
  tagEn: string;
  descVi: string;
  descEn: string;
  swatch: string;
  lightThemeColor: string;
  nightThemeColor: string;
}

export interface TideFontMeta {
  id: TideFont;
  labelVi: string;
  labelEn: string;
  familyName: string;
  descVi: string;
  descEn: string;
  cssStack: string;
  /** Non-null for fonts loaded on-demand (default jakarta & be-vietnam are preloaded in index.html). */
  googleHref: string | null;
}

export const TIDE_PALETTES: readonly TidePaletteMeta[] = [
  {
    id: 'ocean',
    labelVi: 'Sương Biển',
    labelEn: 'Ocean Mist',
    tagVi: 'Mặc định',
    tagEn: 'Default',
    descVi: 'Xanh sương biển dịu mắt & điểm nhấn ngọc lam',
    descEn: 'Calm coastal mist blue with teal accents',
    swatch: '#0e7490',
    lightThemeColor: '#cedee6',
    nightThemeColor: '#0b1929',
  },
  {
    id: 'forest',
    labelVi: 'Rừng Thông',
    labelEn: 'Pine Forest',
    tagVi: 'Tĩnh lặng',
    tagEn: 'Calm',
    descVi: 'Xanh thông dịu, nền ngà lá giúp tập trung sâu',
    descEn: 'Soft pine green and sage mist for deep focus',
    swatch: '#2d6a4f',
    lightThemeColor: '#d4e4da',
    nightThemeColor: '#0b1914',
  },
  {
    id: 'sand',
    labelVi: 'Cát Ấm',
    labelEn: 'Warm Sand',
    tagVi: 'Sổ tay',
    tagEn: 'Journal',
    descVi: 'Giấy kem ấm & nâu cà phê giảm ánh sáng xanh',
    descEn: 'Warm cream paper and espresso tones for gentler eyes',
    swatch: '#9a5b32',
    lightThemeColor: '#e8decb',
    nightThemeColor: '#1a1410',
  },
  {
    id: 'lavender',
    labelVi: 'Oải Hương',
    labelEn: 'Lavender Dusk',
    tagVi: 'Sáng tạo',
    tagEn: 'Creative',
    descVi: 'Tím khói dịu và chàm nhẹ, tinh tế cho buổi tối',
    descEn: 'Muted smoky lavender and gentle twilight indigo',
    swatch: '#5b3df0',
    lightThemeColor: '#ded9ee',
    nightThemeColor: '#121024',
  },
  {
    id: 'coral',
    labelVi: 'San Hô',
    labelEn: 'Coral Dusk',
    tagVi: 'Ấm áp',
    tagEn: 'Warm',
    descVi: 'Sắc hoàng hôn san hô dịu, tràn năng lượng tích cực',
    descEn: 'Soft sunset coral and rose terracotta warmth',
    swatch: '#b84839',
    lightThemeColor: '#ebd7d1',
    nightThemeColor: '#1d1215',
  },
  {
    id: 'mono',
    labelVi: 'Đá Slate',
    labelEn: 'Minimal Slate',
    tagVi: 'Tối giản',
    tagEn: 'Minimal',
    descVi: 'Đơn sắc thanh lịch, tập trung tối đa vào nội dung',
    descEn: 'Clean slate monochrome with zero color distraction',
    swatch: '#334155',
    lightThemeColor: '#dfe5ec',
    nightThemeColor: '#0d1117',
  },
] as const;

export const TIDE_FONTS: readonly TideFontMeta[] = [
  {
    id: 'jakarta',
    labelVi: 'Hiện đại',
    labelEn: 'Modern',
    familyName: 'Plus Jakarta Sans',
    descVi: 'Mặc định Tide, gọn & sắc nét',
    descEn: 'Tide default, clean geometric sans',
    cssStack: "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif",
    googleHref: null,
  },
  {
    id: 'be-vietnam',
    labelVi: 'Thuần Việt',
    labelEn: 'Be Vietnam',
    familyName: 'Be Vietnam Pro',
    descVi: 'Thiết kế riêng cho dấu tiếng Việt',
    descEn: 'Crafted natively for Vietnamese diacritics',
    cssStack: "'Be Vietnam Pro', 'Segoe UI', system-ui, -apple-system, sans-serif",
    googleHref: null,
  },
  {
    id: 'source-serif',
    labelVi: 'Sổ tay Serif',
    labelEn: 'Editorial Serif',
    familyName: 'Source Serif 4',
    descVi: 'Chữ có chân thanh lịch, đủ dấu & ₫',
    descEn: 'Refined editorial serif with full Vietnamese',
    cssStack: "'Source Serif 4', 'Sitka Text', 'Palatino Linotype', 'Cambria', Georgia, serif",
    googleHref:
      'https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@400;600;700;800&display=swap',
  },
  {
    id: 'noto-serif',
    labelVi: 'Sách cổ điển',
    labelEn: 'Classic Book',
    familyName: 'Noto Serif',
    descVi: 'Chữ có chân chuẩn Google Noto, êm mắt',
    descEn: 'Google Noto classic serif for long reading',
    cssStack: "'Noto Serif', 'Cambria', 'Palatino Linotype', 'Times New Roman', serif",
    googleHref: 'https://fonts.googleapis.com/css2?family=Noto+Serif:wght@400;600;700;800&display=swap',
  },
  {
    id: 'nunito',
    labelVi: 'Mềm mại',
    labelEn: 'Soft Rounded',
    familyName: 'Nunito',
    descVi: 'Nét bo tròn thân thiện, nhẹ nhàng',
    descEn: 'Friendly rounded strokes, easy on the eyes',
    cssStack: "'Nunito', 'Candara', 'Corbel', 'Segoe UI', sans-serif",
    googleHref: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap',
  },
  {
    id: 'jetbrains-mono',
    labelVi: 'Kỹ thuật Mono',
    labelEn: 'Technical Mono',
    familyName: 'JetBrains Mono',
    descVi: 'Đơn cách chuẩn chỉnh, rõ ràng số liệu',
    descEn: 'Crisp monospace built for structured work & numbers',
    cssStack: "'JetBrains Mono', 'Consolas', 'Courier New', monospace",
    googleHref:
      'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700;800&display=swap',
  },
] as const;

const THEME_STORAGE_KEY = 'tide_theme';
const PALETTE_STORAGE_KEY = 'tide_palette';
const FONT_STORAGE_KEY = 'tide_font';

const VALID_PALETTES = new Set<string>(TIDE_PALETTES.map((p) => p.id));
const VALID_FONTS = new Set<string>(TIDE_FONTS.map((f) => f.id));

export function isValidTidePalette(value: unknown): value is TidePalette {
  return typeof value === 'string' && VALID_PALETTES.has(value);
}

export function isValidTideFont(value: unknown): value is TideFont {
  return typeof value === 'string' && VALID_FONTS.has(value);
}

export function getPaletteMeta(palette: TidePalette): TidePaletteMeta {
  return TIDE_PALETTES.find((p) => p.id === palette) ?? TIDE_PALETTES[0]!;
}

export function getFontMeta(font: TideFont): TideFontMeta {
  return TIDE_FONTS.find((f) => f.id === font) ?? TIDE_FONTS[0]!;
}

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

export function readStoredPalette(): TidePalette | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isValidTidePalette(raw)) return raw;
  } catch {
    // ignore storage access issues
  }
  return null;
}

export function readStoredFont(): TideFont | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FONT_STORAGE_KEY);
    if (isValidTideFont(raw)) return raw;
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

export function resolveInitialPalette(): TidePalette {
  const stored = readStoredPalette();
  if (stored) return stored;
  if (typeof document !== 'undefined') {
    const domAttr = document.documentElement.getAttribute('data-palette');
    if (isValidTidePalette(domAttr)) return domAttr;
  }
  return 'ocean';
}

export function resolveInitialFont(): TideFont {
  const stored = readStoredFont();
  if (stored) return stored;
  if (typeof document !== 'undefined') {
    const domAttr = document.documentElement.getAttribute('data-font');
    if (isValidTideFont(domAttr)) return domAttr;
  }
  return 'jakarta';
}

function updateThemeColorMeta(theme: TideTheme, palette: TidePalette): void {
  if (typeof document === 'undefined') return;
  const meta = getPaletteMeta(palette);
  const bg = theme === 'night' ? meta.nightThemeColor : meta.lightThemeColor;
  if (document.documentElement.style) {
    document.documentElement.style.backgroundColor = bg;
  }
  let themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  if (!themeColorMeta) {
    themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
    document.head.appendChild(themeColorMeta);
  }
  themeColorMeta.content = bg;
}

/**
 * Dynamically injects a Google Fonts stylesheet once for non-default font styles.
 * Keeps initial first-paint fast (0 extra bytes for default users).
 */
export function ensureFontStylesheet(font: TideFont): void {
  if (typeof document === 'undefined') return;
  const meta = getFontMeta(font);
  if (!meta.googleHref) return;
  const selector = `link[data-tide-font-link="${font}"]`;
  if (document.querySelector(selector)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = meta.googleHref;
  link.setAttribute('data-tide-font-link', font);
  document.head.appendChild(link);
}

/**
 * Preloads all optional Google Font stylesheets (called when opening Settings / font picker)
 * so every preview chip renders in its genuine typeface immediately.
 */
export function preloadAllTideFonts(): void {
  for (const font of TIDE_FONTS) {
    if (font.googleHref) {
      ensureFontStylesheet(font.id);
    }
  }
}

/**
 * Applies theme immediately to <html>, <meta name="color-scheme">, and <meta name="theme-color">
 * so Welcome, Loading/Auth, and Workspace always render with the exact same palette without FOUC.
 */
export function applyThemeToDocument(theme: TideTheme, palette?: TidePalette): void {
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

  const domPalette = root.getAttribute('data-palette');
  const activePalette = palette ?? (isValidTidePalette(domPalette) ? domPalette : 'ocean');
  updateThemeColorMeta(theme, activePalette);
}

export function applyPaletteToDocument(palette: TidePalette, theme?: TideTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-palette', palette);

  const domTheme = root.getAttribute('data-theme');
  const activeTheme: TideTheme = theme ?? (domTheme === 'night' ? 'night' : 'light');
  updateThemeColorMeta(activeTheme, palette);
}

export function applyFontToDocument(font: TideFont): void {
  if (typeof document === 'undefined') return;
  ensureFontStylesheet(font);
  document.documentElement.setAttribute('data-font', font);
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

export function persistPalette(palette: TidePalette): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      // ignore storage quota / private mode failures
    }
  }
  applyPaletteToDocument(palette);
}

export function persistFont(font: TideFont): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FONT_STORAGE_KEY, font);
    } catch {
      // ignore storage quota / private mode failures
    }
  }
  applyFontToDocument(font);
}
