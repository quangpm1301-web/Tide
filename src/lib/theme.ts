export type TideTheme = 'light' | 'night';

export type TidePalette = 'ocean' | 'forest' | 'sand' | 'lavender' | 'coral' | 'mono';

export type TideBgMode = 'ocean' | 'gradient' | 'image';

export type TideGradientId = 'coastal-mist' | 'coral-dusk' | 'lagoon-breeze' | 'nordic-sand';

export interface TideBgPreference {
  bgMode: TideBgMode;
  gradientId: TideGradientId;
}

export interface TideGradientPreset {
  id: TideGradientId;
  label: string;
  labelEn: string;
  day: string;
  night: string;
  lightThemeColor: string;
  nightThemeColor: string;
}

export interface TideLoadingAppearance {
  backdrop: string;
  welcomeFallback: string;
  bootColor: string;
  primaryInk: string;
  captionInk: string;
  labelInk: string;
  mutedInk: string;
  placeholderInk: string;
  accentInk: string;
  accentHoverInk: string;
  dotGlow: string;
  dotGlowCompact: string;
  badgeDot: string;
  badgeRing: string;
  btnBg: string;
  btnBorder: string;
  btnShadow: string;
  cardBg: string;
  cardBorder: string;
  cardShadow: string;
  errorCardBg: string;
  inputBg: string;
  inputBorder: string;
  divider: string;
  googleBg: string;
  googleBorder: string;
  submitBg: string;
  submitInk: string;
}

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
const BG_MODE_STORAGE_KEY = 'tide_bg_mode';
const GRADIENT_ID_STORAGE_KEY = 'tide_gradient_id';

export const TIDE_GRADIENT_PRESETS: readonly TideGradientPreset[] = [
  {
    id: 'coastal-mist',
    label: 'Sương biển sớm',
    labelEn: 'Coastal Mist',
    day: 'linear-gradient(155deg, #c7dce5 0%, #aecbd7 48%, #88b3c3 100%)',
    night: 'linear-gradient(155deg, #0b1929 0%, #132c45 52%, #1a3f5c 100%)',
    lightThemeColor: '#aecbd7',
    nightThemeColor: '#0b1929',
  },
  {
    id: 'coral-dusk',
    label: 'Hoàng hôn san hô',
    labelEn: 'Coral Dusk',
    day: 'linear-gradient(155deg, #e9d4c7 0%, #d8c0ba 48%, #98b9c7 100%)',
    night: 'linear-gradient(155deg, #1b182e 0%, #2b2742 52%, #17344a 100%)',
    lightThemeColor: '#d8c0ba',
    nightThemeColor: '#1b182e',
  },
  {
    id: 'lagoon-breeze',
    label: 'Vịnh ngọc lam',
    labelEn: 'Lagoon Breeze',
    day: 'linear-gradient(155deg, #c4e0db 0%, #a2cfcb 50%, #75aeb8 100%)',
    night: 'linear-gradient(155deg, #092026 0%, #10343d 52%, #124852 100%)',
    lightThemeColor: '#a2cfcb',
    nightThemeColor: '#092026',
  },
  {
    id: 'nordic-sand',
    label: 'Cát ấm Bắc Âu',
    labelEn: 'Nordic Sand',
    day: 'linear-gradient(155deg, #e5dfd5 0%, #d6cfc3 50%, #bcc9cc 100%)',
    night: 'linear-gradient(155deg, #171c22 0%, #232b34 52%, #1b2f3d 100%)',
    lightThemeColor: '#d6cfc3',
    nightThemeColor: '#171c22',
  },
] as const;

const LOADING_APPEARANCES: Record<TidePalette, Record<TideTheme, TideLoadingAppearance>> = {
  ocean: {
    light: {
      backdrop: 'radial-gradient(circle at 50% 34%, #e2eef3 0%, #c9dde7 52%, #b0cbd8 100%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #dce9ef 0%, #bfd4df 76%)',
      bootColor: '#cedee6',
      primaryInk: '#0c1d28',
      captionInk: '#2f4d60',
      labelInk: '#173244',
      mutedInk: '#3d5c6f',
      placeholderInk: 'rgba(47, 77, 96, 0.62)',
      accentInk: '#0b6b7c',
      accentHoverInk: '#084e5c',
      dotGlow: 'rgba(14, 116, 144, 0.24)',
      dotGlowCompact: 'rgba(14, 116, 144, 0.16)',
      badgeDot: '#0e7490',
      badgeRing: '#eef5f9',
      btnBg: 'rgba(244, 249, 252, 0.72)',
      btnBorder: 'rgba(255, 255, 255, 0.85)',
      btnShadow:
        'inset 0 1px 0.5px rgba(255, 255, 255, 0.92), 0 0 0 1px rgba(14, 38, 54, 0.12), 0 8px 22px rgba(12, 38, 56, 0.10)',
      cardBg: 'linear-gradient(155deg, rgba(247, 251, 253, 0.78) 0%, rgba(235, 244, 249, 0.66) 100%)',
      cardBorder: 'rgba(255, 255, 255, 0.84)',
      cardShadow:
        'inset 0 1.5px 1px rgba(255, 255, 255, 0.92), inset 0 -1px 1.5px rgba(14, 116, 144, 0.12), 0 0 0 1px rgba(14, 38, 54, 0.12), 0 24px 58px rgba(12, 38, 56, 0.14)',
      errorCardBg: 'rgba(244, 249, 252, 0.82)',
      inputBg: 'rgba(226, 238, 245, 0.58)',
      inputBorder: 'rgba(14, 38, 54, 0.20)',
      divider: 'rgba(14, 38, 54, 0.14)',
      googleBg: 'rgba(255, 255, 255, 0.62)',
      googleBorder: 'rgba(14, 38, 54, 0.18)',
      submitBg: '#0f1d24',
      submitInk: '#ffffff',
    },
    night: {
      backdrop: 'radial-gradient(circle at 50% 42%, #132d47 0%, #0b1929 74%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #132d47 0%, #0b1929 74%)',
      bootColor: '#0b1929',
      primaryInk: '#f2f8fc',
      captionInk: '#b8d4e6',
      labelInk: '#d4e8f5',
      mutedInk: 'rgba(184, 212, 230, 0.72)',
      placeholderInk: 'rgba(186, 224, 245, 0.54)',
      accentInk: '#7dd3fc',
      accentHoverInk: '#bae6fd',
      dotGlow: 'rgba(125, 211, 252, 0.34)',
      dotGlowCompact: 'rgba(125, 211, 252, 0.22)',
      badgeDot: '#38bdf8',
      badgeRing: '#0c1d2e',
      btnBg: 'rgba(12, 29, 46, 0.62)',
      btnBorder: 'rgba(186, 230, 253, 0.20)',
      btnShadow: '0 8px 24px rgba(2, 10, 20, 0.35)',
      cardBg: 'rgba(12, 29, 46, 0.80)',
      cardBorder: 'rgba(186, 230, 253, 0.16)',
      cardShadow: 'inset 0 1px 0.5px rgba(224, 242, 254, 0.16), 0 24px 64px rgba(2, 10, 20, 0.52)',
      errorCardBg: 'rgba(12, 29, 46, 0.82)',
      inputBg: 'rgba(10, 25, 41, 0.80)',
      inputBorder: 'rgba(186, 230, 253, 0.22)',
      divider: 'rgba(186, 230, 253, 0.16)',
      googleBg: 'rgba(255, 255, 255, 0.075)',
      googleBorder: 'rgba(186, 230, 253, 0.22)',
      submitBg: '#f2f8fc',
      submitInk: '#0b1929',
    },
  },
  forest: {
    light: {
      backdrop: 'radial-gradient(circle at 50% 34%, #e8f1eb 0%, #d4e4da 52%, #bbd5c6 100%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #e1ede5 0%, #c2dacb 76%)',
      bootColor: '#d4e4da',
      primaryInk: '#10241b',
      captionInk: '#29493b',
      labelInk: '#193629',
      mutedInk: '#3b5e4e',
      placeholderInk: 'rgba(41, 73, 59, 0.62)',
      accentInk: '#2d6a4f',
      accentHoverInk: '#1f513b',
      dotGlow: 'rgba(45, 106, 79, 0.24)',
      dotGlowCompact: 'rgba(45, 106, 79, 0.16)',
      badgeDot: '#2d6a4f',
      badgeRing: '#eef5f0',
      btnBg: 'rgba(244, 250, 246, 0.74)',
      btnBorder: 'rgba(255, 255, 255, 0.85)',
      btnShadow:
        'inset 0 1px 0.5px rgba(255, 255, 255, 0.92), 0 0 0 1px rgba(18, 52, 36, 0.12), 0 8px 22px rgba(16, 46, 32, 0.10)',
      cardBg: 'linear-gradient(155deg, rgba(248, 252, 249, 0.80) 0%, rgba(235, 245, 239, 0.68) 100%)',
      cardBorder: 'rgba(255, 255, 255, 0.84)',
      cardShadow:
        'inset 0 1.5px 1px rgba(255, 255, 255, 0.92), inset 0 -1px 1.5px rgba(45, 106, 79, 0.12), 0 0 0 1px rgba(18, 52, 36, 0.12), 0 24px 58px rgba(16, 46, 32, 0.14)',
      errorCardBg: 'rgba(244, 250, 246, 0.84)',
      inputBg: 'rgba(228, 240, 233, 0.58)',
      inputBorder: 'rgba(18, 52, 36, 0.20)',
      divider: 'rgba(18, 52, 36, 0.14)',
      googleBg: 'rgba(255, 255, 255, 0.64)',
      googleBorder: 'rgba(18, 52, 36, 0.18)',
      submitBg: '#153226',
      submitInk: '#ffffff',
    },
    night: {
      backdrop: 'radial-gradient(circle at 50% 42%, #163629 0%, #0b1914 74%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #163629 0%, #0b1914 74%)',
      bootColor: '#0b1914',
      primaryInk: '#eef8f3',
      captionInk: '#c2dfd0',
      labelInk: '#d8eee2',
      mutedInk: 'rgba(194, 223, 208, 0.74)',
      placeholderInk: 'rgba(194, 223, 208, 0.56)',
      accentInk: '#6ee7b7',
      accentHoverInk: '#a7f3d0',
      dotGlow: 'rgba(82, 183, 136, 0.34)',
      dotGlowCompact: 'rgba(82, 183, 136, 0.22)',
      badgeDot: '#52b788',
      badgeRing: '#0d2018',
      btnBg: 'rgba(13, 31, 24, 0.64)',
      btnBorder: 'rgba(196, 236, 217, 0.20)',
      btnShadow: '0 8px 24px rgba(2, 14, 9, 0.38)',
      cardBg: 'rgba(14, 33, 26, 0.82)',
      cardBorder: 'rgba(196, 236, 217, 0.16)',
      cardShadow: 'inset 0 1px 0.5px rgba(209, 250, 229, 0.16), 0 24px 64px rgba(2, 14, 9, 0.54)',
      errorCardBg: 'rgba(14, 33, 26, 0.84)',
      inputBg: 'rgba(11, 27, 21, 0.82)',
      inputBorder: 'rgba(196, 236, 217, 0.22)',
      divider: 'rgba(196, 236, 217, 0.16)',
      googleBg: 'rgba(255, 255, 255, 0.075)',
      googleBorder: 'rgba(196, 236, 217, 0.22)',
      submitBg: '#eef8f3',
      submitInk: '#0d2018',
    },
  },
  sand: {
    light: {
      backdrop: 'radial-gradient(circle at 50% 34%, #f5efe5 0%, #e8decb 52%, #d8c8b0 100%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #f1e9dc 0%, #dfd1bc 76%)',
      bootColor: '#e8decb',
      primaryInk: '#261b12',
      captionInk: '#554030',
      labelInk: '#38281c',
      mutedInk: '#6b5442',
      placeholderInk: 'rgba(85, 64, 48, 0.62)',
      accentInk: '#9a5b32',
      accentHoverInk: '#7c4623',
      dotGlow: 'rgba(154, 91, 50, 0.24)',
      dotGlowCompact: 'rgba(154, 91, 50, 0.16)',
      badgeDot: '#9a5b32',
      badgeRing: '#f7f1e8',
      btnBg: 'rgba(252, 248, 242, 0.76)',
      btnBorder: 'rgba(255, 253, 249, 0.88)',
      btnShadow:
        'inset 0 1px 0.5px rgba(255, 253, 249, 0.94), 0 0 0 1px rgba(66, 44, 24, 0.12), 0 8px 22px rgba(52, 34, 18, 0.10)',
      cardBg: 'linear-gradient(155deg, rgba(253, 250, 245, 0.82) 0%, rgba(246, 239, 229, 0.70) 100%)',
      cardBorder: 'rgba(255, 253, 249, 0.86)',
      cardShadow:
        'inset 0 1.5px 1px rgba(255, 253, 249, 0.94), inset 0 -1px 1.5px rgba(154, 91, 50, 0.12), 0 0 0 1px rgba(66, 44, 24, 0.12), 0 24px 58px rgba(52, 34, 18, 0.14)',
      errorCardBg: 'rgba(252, 248, 242, 0.86)',
      inputBg: 'rgba(242, 234, 221, 0.62)',
      inputBorder: 'rgba(66, 44, 24, 0.20)',
      divider: 'rgba(66, 44, 24, 0.14)',
      googleBg: 'rgba(255, 253, 249, 0.66)',
      googleBorder: 'rgba(66, 44, 24, 0.18)',
      submitBg: '#2e1f14',
      submitInk: '#fffaf2',
    },
    night: {
      backdrop: 'radial-gradient(circle at 50% 42%, #2f241c 0%, #1a1410 74%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #2f241c 0%, #1a1410 74%)',
      bootColor: '#1a1410',
      primaryInk: '#faf3e8',
      captionInk: '#dfd0be',
      labelInk: '#ede1d2',
      mutedInk: 'rgba(223, 208, 190, 0.74)',
      placeholderInk: 'rgba(223, 208, 190, 0.56)',
      accentInk: '#f0b878',
      accentHoverInk: '#f7cfa0',
      dotGlow: 'rgba(224, 159, 90, 0.34)',
      dotGlowCompact: 'rgba(224, 159, 90, 0.22)',
      badgeDot: '#e09f5a',
      badgeRing: '#1c140e',
      btnBg: 'rgba(31, 24, 18, 0.66)',
      btnBorder: 'rgba(244, 224, 198, 0.20)',
      btnShadow: '0 8px 24px rgba(10, 6, 2, 0.42)',
      cardBg: 'rgba(33, 25, 19, 0.84)',
      cardBorder: 'rgba(244, 224, 198, 0.16)',
      cardShadow: 'inset 0 1px 0.5px rgba(254, 243, 224, 0.16), 0 24px 64px rgba(10, 6, 2, 0.56)',
      errorCardBg: 'rgba(33, 25, 19, 0.86)',
      inputBg: 'rgba(25, 19, 14, 0.84)',
      inputBorder: 'rgba(244, 224, 198, 0.22)',
      divider: 'rgba(244, 224, 198, 0.16)',
      googleBg: 'rgba(255, 250, 242, 0.075)',
      googleBorder: 'rgba(244, 224, 198, 0.22)',
      submitBg: '#faf3e8',
      submitInk: '#1c140e',
    },
  },
  lavender: {
    light: {
      backdrop: 'radial-gradient(circle at 50% 34%, #efecf8 0%, #ded9ee 52%, #c7bfe2 100%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #e8e4f5 0%, #cfc9e7 76%)',
      bootColor: '#ded9ee',
      primaryInk: '#1a1530',
      captionInk: '#3e3563',
      labelInk: '#282147',
      mutedInk: '#52487a',
      placeholderInk: 'rgba(62, 53, 99, 0.62)',
      accentInk: '#5b3df0',
      accentHoverInk: '#472bd4',
      dotGlow: 'rgba(91, 61, 240, 0.24)',
      dotGlowCompact: 'rgba(91, 61, 240, 0.16)',
      badgeDot: '#5b3df0',
      badgeRing: '#f2f0fa',
      btnBg: 'rgba(248, 246, 254, 0.75)',
      btnBorder: 'rgba(255, 255, 255, 0.86)',
      btnShadow:
        'inset 0 1px 0.5px rgba(255, 255, 255, 0.92), 0 0 0 1px rgba(46, 34, 96, 0.12), 0 8px 22px rgba(34, 24, 76, 0.10)',
      cardBg: 'linear-gradient(155deg, rgba(250, 248, 254, 0.80) 0%, rgba(240, 237, 251, 0.68) 100%)',
      cardBorder: 'rgba(255, 255, 255, 0.85)',
      cardShadow:
        'inset 0 1.5px 1px rgba(255, 255, 255, 0.92), inset 0 -1px 1.5px rgba(91, 61, 240, 0.12), 0 0 0 1px rgba(46, 34, 96, 0.12), 0 24px 58px rgba(34, 24, 76, 0.14)',
      errorCardBg: 'rgba(248, 246, 254, 0.84)',
      inputBg: 'rgba(235, 231, 248, 0.60)',
      inputBorder: 'rgba(46, 34, 96, 0.20)',
      divider: 'rgba(46, 34, 96, 0.14)',
      googleBg: 'rgba(255, 255, 255, 0.64)',
      googleBorder: 'rgba(46, 34, 96, 0.18)',
      submitBg: '#231b42',
      submitInk: '#ffffff',
    },
    night: {
      backdrop: 'radial-gradient(circle at 50% 42%, #241f46 0%, #121024 74%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #241f46 0%, #121024 74%)',
      bootColor: '#121024',
      primaryInk: '#f4f2ff',
      captionInk: '#d2cbe9',
      labelInk: '#e3def5',
      mutedInk: 'rgba(210, 203, 233, 0.74)',
      placeholderInk: 'rgba(210, 203, 233, 0.56)',
      accentInk: '#c4b5fd',
      accentHoverInk: '#ddd6fe',
      dotGlow: 'rgba(167, 139, 250, 0.34)',
      dotGlowCompact: 'rgba(167, 139, 250, 0.22)',
      badgeDot: '#a78bfa',
      badgeRing: '#15122b',
      btnBg: 'rgba(23, 19, 44, 0.66)',
      btnBorder: 'rgba(218, 210, 255, 0.20)',
      btnShadow: '0 8px 24px rgba(6, 4, 16, 0.40)',
      cardBg: 'rgba(24, 20, 46, 0.82)',
      cardBorder: 'rgba(218, 210, 255, 0.16)',
      cardShadow: 'inset 0 1px 0.5px rgba(232, 226, 255, 0.16), 0 24px 64px rgba(6, 4, 16, 0.54)',
      errorCardBg: 'rgba(24, 20, 46, 0.84)',
      inputBg: 'rgba(18, 15, 36, 0.84)',
      inputBorder: 'rgba(218, 210, 255, 0.22)',
      divider: 'rgba(218, 210, 255, 0.16)',
      googleBg: 'rgba(248, 246, 255, 0.075)',
      googleBorder: 'rgba(218, 210, 255, 0.22)',
      submitBg: '#f4f2ff',
      submitInk: '#15122b',
    },
  },
  coral: {
    light: {
      backdrop: 'radial-gradient(circle at 50% 34%, #f7ede8 0%, #ebd7d1 52%, #dec1b9 100%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #f3e4de 0%, #e4cbc3 76%)',
      bootColor: '#ebd7d1',
      primaryInk: '#2b1615',
      captionInk: '#5c3734',
      labelInk: '#402321',
      mutedInk: '#734b47',
      placeholderInk: 'rgba(92, 55, 52, 0.62)',
      accentInk: '#b84839',
      accentHoverInk: '#943528',
      dotGlow: 'rgba(184, 72, 57, 0.24)',
      dotGlowCompact: 'rgba(184, 72, 57, 0.16)',
      badgeDot: '#b84839',
      badgeRing: '#faf0ed',
      btnBg: 'rgba(253, 247, 245, 0.76)',
      btnBorder: 'rgba(255, 253, 252, 0.88)',
      btnShadow:
        'inset 0 1px 0.5px rgba(255, 253, 252, 0.94), 0 0 0 1px rgba(84, 34, 30, 0.12), 0 8px 22px rgba(68, 26, 22, 0.10)',
      cardBg: 'linear-gradient(155deg, rgba(254, 249, 248, 0.82) 0%, rgba(249, 237, 234, 0.70) 100%)',
      cardBorder: 'rgba(255, 253, 252, 0.86)',
      cardShadow:
        'inset 0 1.5px 1px rgba(255, 253, 252, 0.94), inset 0 -1px 1.5px rgba(184, 72, 57, 0.12), 0 0 0 1px rgba(84, 34, 30, 0.12), 0 24px 58px rgba(68, 26, 22, 0.14)',
      errorCardBg: 'rgba(253, 247, 245, 0.86)',
      inputBg: 'rgba(245, 231, 226, 0.62)',
      inputBorder: 'rgba(84, 34, 30, 0.20)',
      divider: 'rgba(84, 34, 30, 0.14)',
      googleBg: 'rgba(255, 253, 252, 0.66)',
      googleBorder: 'rgba(84, 34, 30, 0.18)',
      submitBg: '#361a18',
      submitInk: '#fff7f5',
    },
    night: {
      backdrop: 'radial-gradient(circle at 50% 42%, #352027 0%, #1d1215 74%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #352027 0%, #1d1215 74%)',
      bootColor: '#1d1215',
      primaryInk: '#fdf2f0',
      captionInk: '#e6cbc7',
      labelInk: '#f2dedb',
      mutedInk: 'rgba(230, 203, 199, 0.74)',
      placeholderInk: 'rgba(230, 203, 199, 0.56)',
      accentInk: '#fda4af',
      accentHoverInk: '#fecdd3',
      dotGlow: 'rgba(251, 113, 133, 0.34)',
      dotGlowCompact: 'rgba(251, 113, 133, 0.22)',
      badgeDot: '#fb7185',
      badgeRing: '#211316',
      btnBg: 'rgba(35, 21, 25, 0.66)',
      btnBorder: 'rgba(252, 214, 208, 0.20)',
      btnShadow: '0 8px 24px rgba(14, 4, 8, 0.42)',
      cardBg: 'rgba(37, 22, 26, 0.84)',
      cardBorder: 'rgba(252, 214, 208, 0.16)',
      cardShadow: 'inset 0 1px 0.5px rgba(254, 226, 226, 0.16), 0 24px 64px rgba(14, 4, 8, 0.56)',
      errorCardBg: 'rgba(37, 22, 26, 0.86)',
      inputBg: 'rgba(28, 16, 20, 0.84)',
      inputBorder: 'rgba(252, 214, 208, 0.22)',
      divider: 'rgba(252, 214, 208, 0.16)',
      googleBg: 'rgba(255, 245, 245, 0.075)',
      googleBorder: 'rgba(252, 214, 208, 0.22)',
      submitBg: '#fdf2f0',
      submitInk: '#211316',
    },
  },
  mono: {
    light: {
      backdrop: 'radial-gradient(circle at 50% 34%, #f0f3f7 0%, #dfe5ec 52%, #cbd3de 100%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #e9edf3 0%, #d2dae4 76%)',
      bootColor: '#dfe5ec',
      primaryInk: '#0f172a',
      captionInk: '#334155',
      labelInk: '#1e293b',
      mutedInk: '#475569',
      placeholderInk: 'rgba(51, 65, 85, 0.60)',
      accentInk: '#334155',
      accentHoverInk: '#0f172a',
      dotGlow: 'rgba(51, 65, 85, 0.22)',
      dotGlowCompact: 'rgba(51, 65, 85, 0.14)',
      badgeDot: '#334155',
      badgeRing: '#f1f5f9',
      btnBg: 'rgba(250, 252, 254, 0.78)',
      btnBorder: 'rgba(255, 255, 255, 0.90)',
      btnShadow:
        'inset 0 1px 0.5px rgba(255, 255, 255, 0.94), 0 0 0 1px rgba(15, 23, 42, 0.12), 0 8px 22px rgba(15, 23, 42, 0.10)',
      cardBg: 'linear-gradient(155deg, rgba(252, 253, 254, 0.84) 0%, rgba(241, 245, 249, 0.72) 100%)',
      cardBorder: 'rgba(255, 255, 255, 0.88)',
      cardShadow:
        'inset 0 1.5px 1px rgba(255, 255, 255, 0.94), inset 0 -1px 1.5px rgba(51, 65, 85, 0.11), 0 0 0 1px rgba(15, 23, 42, 0.12), 0 24px 58px rgba(15, 23, 42, 0.14)',
      errorCardBg: 'rgba(250, 252, 254, 0.86)',
      inputBg: 'rgba(235, 240, 246, 0.62)',
      inputBorder: 'rgba(15, 23, 42, 0.20)',
      divider: 'rgba(15, 23, 42, 0.14)',
      googleBg: 'rgba(255, 255, 255, 0.68)',
      googleBorder: 'rgba(15, 23, 42, 0.18)',
      submitBg: '#0f172a',
      submitInk: '#ffffff',
    },
    night: {
      backdrop: 'radial-gradient(circle at 50% 42%, #1b222c 0%, #0d1117 74%)',
      welcomeFallback: 'radial-gradient(circle at 50% 42%, #1b222c 0%, #0d1117 74%)',
      bootColor: '#0d1117',
      primaryInk: '#f0f6fc',
      captionInk: '#c2ccd6',
      labelInk: '#d8e1ea',
      mutedInk: 'rgba(194, 204, 214, 0.74)',
      placeholderInk: 'rgba(194, 204, 214, 0.56)',
      accentInk: '#cbd5e1',
      accentHoverInk: '#f1f5f9',
      dotGlow: 'rgba(203, 213, 225, 0.30)',
      dotGlowCompact: 'rgba(203, 213, 225, 0.18)',
      badgeDot: '#94a3b8',
      badgeRing: '#0d1117',
      btnBg: 'rgba(21, 26, 33, 0.68)',
      btnBorder: 'rgba(240, 246, 252, 0.20)',
      btnShadow: '0 8px 24px rgba(0, 0, 0, 0.42)',
      cardBg: 'rgba(22, 27, 34, 0.84)',
      cardBorder: 'rgba(240, 246, 252, 0.16)',
      cardShadow: 'inset 0 1px 0.5px rgba(240, 246, 252, 0.16), 0 24px 64px rgba(0, 0, 0, 0.56)',
      errorCardBg: 'rgba(22, 27, 34, 0.86)',
      inputBg: 'rgba(16, 20, 26, 0.84)',
      inputBorder: 'rgba(240, 246, 252, 0.22)',
      divider: 'rgba(240, 246, 252, 0.16)',
      googleBg: 'rgba(240, 246, 252, 0.075)',
      googleBorder: 'rgba(240, 246, 252, 0.22)',
      submitBg: '#f0f6fc',
      submitInk: '#0d1117',
    },
  },
};

const VALID_PALETTES = new Set<string>(TIDE_PALETTES.map((p) => p.id));
const VALID_FONTS = new Set<string>(TIDE_FONTS.map((f) => f.id));
const VALID_BG_MODES = new Set<string>(['ocean', 'gradient', 'image']);
const VALID_GRADIENTS = new Set<string>(TIDE_GRADIENT_PRESETS.map((g) => g.id));

export function isValidTideBgMode(value: unknown): value is TideBgMode {
  return typeof value === 'string' && VALID_BG_MODES.has(value);
}

export function isValidTideGradientId(value: unknown): value is TideGradientId {
  return typeof value === 'string' && VALID_GRADIENTS.has(value);
}

export function getGradientPreset(gradientId: string): TideGradientPreset {
  return TIDE_GRADIENT_PRESETS.find((g) => g.id === gradientId) ?? TIDE_GRADIENT_PRESETS[0]!;
}

/**
 * Resolves the exact loading/auth backdrop, ink, glow, and glass tokens matching
 * the user's active Tide theme, color palette, and background mode (Ocean / Gradient).
 */
export function resolveLoadingAppearance(
  theme: TideTheme,
  palette: TidePalette,
  bgPref?: Partial<TideBgPreference>
): TideLoadingAppearance {
  const safePalette: TidePalette = isValidTidePalette(palette) ? palette : 'ocean';
  const base = LOADING_APPEARANCES[safePalette][theme];
  if (bgPref?.bgMode === 'gradient') {
    const preset = getGradientPreset(bgPref.gradientId ?? 'coastal-mist');
    return {
      ...base,
      backdrop: theme === 'night' ? preset.night : preset.day,
      bootColor: theme === 'night' ? preset.nightThemeColor : preset.lightThemeColor,
    };
  }
  return base;
}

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

export function readStoredBgPreference(): TideBgPreference | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawMode = window.localStorage.getItem(BG_MODE_STORAGE_KEY);
    const rawGrad = window.localStorage.getItem(GRADIENT_ID_STORAGE_KEY);
    if (!isValidTideBgMode(rawMode) && !isValidTideGradientId(rawGrad)) return null;
    return {
      bgMode: isValidTideBgMode(rawMode) ? rawMode : 'ocean',
      gradientId: isValidTideGradientId(rawGrad) ? rawGrad : 'coastal-mist',
    };
  } catch {
    // ignore storage access issues
  }
  return null;
}

export function resolveInitialBgPreference(): TideBgPreference {
  const stored = readStoredBgPreference();
  if (stored) return stored;
  return { bgMode: 'ocean', gradientId: 'coastal-mist' };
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

function updateThemeColorMeta(
  theme: TideTheme,
  palette: TidePalette,
  bgPref?: TideBgPreference | null
): void {
  if (typeof document === 'undefined') return;
  const effectiveBgPref = bgPref === undefined ? readStoredBgPreference() : bgPref;
  const bg =
    effectiveBgPref?.bgMode === 'gradient'
      ? resolveLoadingAppearance(theme, palette, effectiveBgPref).bootColor
      : theme === 'night'
        ? getPaletteMeta(palette).nightThemeColor
        : getPaletteMeta(palette).lightThemeColor;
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

export function applyBgPreferenceToDocument(bgMode: TideBgMode, gradientId: TideGradientId): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const domTheme = root.getAttribute('data-theme');
  const activeTheme: TideTheme = domTheme === 'night' ? 'night' : 'light';
  const domPalette = root.getAttribute('data-palette');
  const activePalette: TidePalette = isValidTidePalette(domPalette) ? domPalette : 'ocean';
  updateThemeColorMeta(activeTheme, activePalette, { bgMode, gradientId });
}

export function persistBgPreference(bgMode: TideBgMode, gradientId: string): void {
  const safeMode: TideBgMode = isValidTideBgMode(bgMode) ? bgMode : 'ocean';
  const safeGrad: TideGradientId = isValidTideGradientId(gradientId) ? gradientId : 'coastal-mist';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BG_MODE_STORAGE_KEY, safeMode);
      window.localStorage.setItem(GRADIENT_ID_STORAGE_KEY, safeGrad);
    } catch {
      // ignore storage quota / private mode failures
    }
  }
  applyBgPreferenceToDocument(safeMode, safeGrad);
}
