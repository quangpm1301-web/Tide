import { useCallback } from 'react';
import { useUiStore } from '../store/uiStore';

export type TideLang = 'vi' | 'en';

export const SOCIAL_LINKS = {
  facebook: 'https://www.facebook.com/pham.quang.812951',
  instagram: 'https://www.instagram.com/_miq.quagnn/',
} as const;

export const SUPPORT_INFO = {
  holderName: 'PHAM MINH QUANG',
  accountNumber: '0961288579',
  transferNote: 'Ung ho Tide',
} as const;

export function readStoredLanguage(): TideLang {
  if (typeof window === 'undefined') return 'vi';
  try {
    // Use literal key inside function to avoid module-init TDZ when uiStore reads language during circular import
    const saved = window.localStorage.getItem('tide_lang');
    if (saved === 'en' || saved === 'vi') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'vi';
}

export function persistLanguage(lang: TideLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('tide_lang', lang);
  } catch {
    // ignore storage access issues
  }
  document.documentElement.lang = lang;
}

const DEFAULT_GROUP_MAP_EN: Record<string, string> = {
  'Cần làm': 'To Do',
  'Công việc': 'Work',
  'Học tập & cải tiến': 'Study & Growth',
  'Cần mua': 'Shopping',
  'Ý tưởng': 'Ideas',
  'Cá nhân': 'Personal',
  'Ghi chú họp': 'Meeting Notes',
  'Ghi chú nhanh': 'Quick Notes',
  'Đọc sau': 'Read Later',
  'Tiền mặt': 'Cash',
  'Ví tiền mặt': 'Cash Wallet',
  'Ngân hàng': 'Bank',
  'Ngân hàng chính': 'Main Bank',
  'Tài khoản ngân hàng': 'Bank Account',
  'Ví điện tử': 'E-Wallet',
  'Tiết kiệm': 'Savings',
  'Ăn uống': 'Food & Drinks',
  'Di chuyển': 'Transport',
  'Nhà ở & Hóa đơn': 'Housing & Bills',
  'Sinh hoạt': 'Living',
  'Học tập': 'Learning',
  'Học tập & Công việc': 'Study & Work',
  'Giải trí': 'Entertainment',
  'Sức khỏe': 'Health',
  'Mua sắm': 'Shopping',
  'Lương': 'Salary',
  'Thưởng': 'Bonus',
  'Đầu tư': 'Investments',
  'Chuyển quỹ': 'Fund Transfer',
  'Khác': 'Other',
};

export function localizeDefaultName(name: string, lang: TideLang): string {
  if (lang === 'vi') return name;
  return DEFAULT_GROUP_MAP_EN[name] ?? name;
}

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTHS_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const WEEKDAYS_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatMonthTitle(year: number, month: number, lang: TideLang): string {
  if (lang === 'en') {
    return `${MONTHS_EN[month - 1] ?? `Month ${month}`} ${year}`;
  }
  return `Tháng ${month}, ${year}`;
}

export function formatMonthSubLabel(year: number, month: number, lang: TideLang): string {
  if (lang === 'en') {
    return `${MONTHS_EN_SHORT[month - 1] ?? month} ${year}`;
  }
  return `Tháng ${month}, ${year}`;
}

export function formatMonthChip(month: number, lang: TideLang): string {
  if (lang === 'en') {
    return MONTHS_EN_SHORT[month - 1] ?? `M${month}`;
  }
  return `Th ${month}`;
}

export function formatDayHeading(ymd: string, todayYmd: string, tomorrowYmd: string, lang: TideLang): string {
  if (ymd === todayYmd) return lang === 'en' ? 'Today' : 'Hôm Nay';
  if (ymd === tomorrowYmd) return lang === 'en' ? 'Tomorrow' : 'Ngày Mai';
  const [y = 1970, m = 1, d = 1] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return (lang === 'en' ? WEEKDAYS_EN[dt.getDay()] : WEEKDAYS_VI[dt.getDay()]) ?? '';
}

export function formatYearMonthLabel(ym: string, lang: TideLang): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return formatMonthTitle(y, m, lang);
}

export function useI18n() {
  const lang = useUiStore((s) => s.language);
  const setLang = useUiStore((s) => s.setLanguage);

  const pick = useCallback(
    <T,>(vi: T, en: T): T => (lang === 'en' ? en : vi),
    [lang]
  );

  return {
    lang,
    setLang,
    isEn: lang === 'en',
    locale: lang === 'en' ? 'en-US' : 'vi-VN',
    pick,
  };
}
