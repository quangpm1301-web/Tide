import type { TideLang } from './i18n';

export type TideAuthMode = 'signin' | 'signup' | 'forgot' | 'recovery';

const RETURN_TO_STORAGE_KEY = 'tide_auth_return_to';
const OAUTH_QUERY_KEYS = new Set([
  'code',
  'state',
  'error',
  'error_code',
  'error_description',
  'sb',
  'type',
  'recovery',
]);

const VALID_WORKSPACE_PREFIXES = new Set([
  '/',
  '/planner',
  '/notes',
  '/quick-notes',
  '/projects',
  '/project',
  '/finance',
  '/relax',
  '/trash',
  '/feedback',
]);

/**
 * Validates and sanitizes an internal Tide workspace path so post-auth redirects
 * (including Google OAuth return) can NEVER open external origins or bounce back to /welcome.
 */
export function sanitizeInternalReturnPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/';
  }

  try {
    const parsed = new URL(trimmed, 'https://tide.local');
    if (parsed.origin !== 'https://tide.local') return '/';

    const cleanPath = (parsed.pathname.replace(/\/+$/, '') || '/').toLowerCase();
    if (!VALID_WORKSPACE_PREFIXES.has(cleanPath)) {
      return '/';
    }

    // Preserve safe non-OAuth query params (e.g. ?section=finance) while stripping transient OAuth params
    const keptParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (!OAUTH_QUERY_KEYS.has(key.toLowerCase())) {
        keptParams.append(key, value);
      }
    });

    const queryStr = keptParams.toString();
    const hashStr = parsed.hash && !parsed.hash.includes('access_token') && !parsed.hash.includes('error=')
      ? parsed.hash
      : '';

    return `${cleanPath}${queryStr ? `?${queryStr}` : ''}${hashStr}`;
  } catch {
    return '/';
  }
}

export function savePendingReturnPath(rawPath: string): string {
  const safe = sanitizeInternalReturnPath(rawPath);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(RETURN_TO_STORAGE_KEY, safe);
    } catch {
      // ignore storage quota / private mode failures
    }
  }
  return safe;
}

export function readPendingReturnPath(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(RETURN_TO_STORAGE_KEY);
    return raw ? sanitizeInternalReturnPath(raw) : null;
  } catch {
    return null;
  }
}

export function consumePendingReturnPath(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(RETURN_TO_STORAGE_KEY);
    window.sessionStorage.removeItem(RETURN_TO_STORAGE_KEY);
    return raw ? sanitizeInternalReturnPath(raw) : null;
  } catch {
    return null;
  }
}

export interface OAuthCallbackError {
  code: string;
  description: string;
}

/**
 * Purely extracts raw OAuth error params from query/hash without side effects.
 */
export function extractOAuthCallbackError(
  search: string,
  hash: string
): OAuthCallbackError | null {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const code = (searchParams.get('error') ?? hashParams.get('error') ?? '').toLowerCase().trim();
  const description = (
    searchParams.get('error_description') ??
    hashParams.get('error_description') ??
    ''
  ).trim();

  if (!code && !description) return null;
  return { code, description };
}

/**
 * Formats an extracted OAuth callback error in the active UI language.
 */
export function formatOAuthCallbackError(
  err: OAuthCallbackError,
  lang: TideLang = 'vi'
): string {
  const pick = (vi: string, en: string) => (lang === 'en' ? en : vi);

  if (err.code === 'access_denied' || /cancel|denied/i.test(err.description)) {
    return pick(
      'Bạn đã hủy đăng nhập với Google. Bạn có thể thử lại hoặc dùng tài khoản Tide.',
      'Google sign-in was cancelled. You can try again or use a Tide account.'
    );
  }

  return pick(
    `Đăng nhập Google không thành công${err.description ? ` (${err.description})` : ''}. Vui lòng thử lại.`,
    `Google sign-in failed${err.description ? ` (${err.description})` : ''}. Please try again.`
  );
}

/**
 * Extracts user-friendly error messages when returning from a cancelled or failed OAuth callback.
 */
export function parseOAuthCallbackError(
  search: string,
  hash: string,
  lang: TideLang = 'vi'
): string | null {
  const extracted = extractOAuthCallbackError(search, hash);
  if (!extracted) return null;
  return formatOAuthCallbackError(extracted, lang);
}

/**
 * Removes transient OAuth query/hash tokens from the address bar cleanly without reloading.
 */
export function stripOAuthParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let changed = false;

  for (const key of Array.from(url.searchParams.keys())) {
    if (OAUTH_QUERY_KEYS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
      changed = true;
    }
  }

  if (url.hash && /(?:access_token|refresh_token|error=|error_description=)/i.test(url.hash)) {
    url.hash = '';
    changed = true;
  }

  if (changed) {
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', next || '/');
  }
}

export interface AuthFormValues {
  email: string;
  password: string;
  confirmPassword?: string;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateAuthForm(
  mode: TideAuthMode,
  values: AuthFormValues,
  lang: TideLang = 'vi'
): string | null {
  const pick = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const email = values.email.trim();
  const password = values.password;

  if (mode !== 'recovery') {
    if (!email) {
      return pick('Vui lòng nhập địa chỉ email.', 'Please enter your email address.');
    }
    if (!SIMPLE_EMAIL_RE.test(email)) {
      return pick('Địa chỉ email chưa đúng định dạng.', 'Please enter a valid email address.');
    }
  }

  if (mode === 'forgot') {
    return null;
  }

  if (!password) {
    return pick('Vui lòng nhập mật khẩu.', 'Please enter your password.');
  }

  if (mode === 'signup' || mode === 'recovery') {
    if (password.length < 6) {
      return pick(
        'Mật khẩu cần tối thiểu 6 ký tự.',
        'Password must be at least 6 characters.'
      );
    }
    const confirm = values.confirmPassword ?? '';
    if (!confirm) {
      return pick('Vui lòng nhập lại mật khẩu để xác nhận.', 'Please confirm your password.');
    }
    if (password !== confirm) {
      return pick(
        'Mật khẩu nhập lại chưa khớp. Vui lòng kiểm tra lại.',
        'Confirmation password does not match.'
      );
    }
  }

  return null;
}

/**
 * Translates raw Supabase Auth / network errors into clear, actionable messages in Vietnamese or English.
 */
export function mapSupabaseAuthError(err: unknown, mode: TideAuthMode, lang: TideLang = 'vi'): string {
  const pick = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return pick(
      'Không thể kết nối máy chủ xác thực. Kiểm tra kết nối mạng rồi thử lại.',
      'Could not reach authentication server. Check your internet connection and try again.'
    );
  }

  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return pick(
      'Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.',
      'Incorrect email or password. Please try again.'
    );
  }

  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return pick(
      'Email này đã có tài khoản Tide. Hãy chuyển sang Đăng nhập.',
      'An account with this email already exists. Switch to Sign In.'
    );
  }

  if (lower.includes('email not confirmed') || lower.includes('confirm email')) {
    return pick(
      'Tài khoản đang bị yêu cầu xác minh email trên Supabase. Hãy tắt tùy chọn Confirm email trong Supabase Auth để vào Tide ngay.',
      'Supabase still requires email confirmation. Disable "Confirm email" in Supabase Auth settings to enter immediately.'
    );
  }

  if (lower.includes('signups not allowed') || lower.includes('signup is disabled')) {
    return pick(
      'Đăng ký bằng email/mật khẩu hiện đang tắt trong cấu hình Supabase Auth.',
      'Email/password signups are currently disabled in Supabase Auth settings.'
    );
  }

  if (lower.includes('password') && (lower.includes('least') || lower.includes('weak') || lower.includes('short'))) {
    return pick(
      'Mật khẩu quá ngắn hoặc chưa đủ mạnh (tối thiểu 6 ký tự).',
      'Password is too short or weak (minimum 6 characters).'
    );
  }

  if (lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('429')) {
    return pick(
      'Bạn thao tác hơi nhanh. Vui lòng đợi vài giây rồi thử lại.',
      'Too many attempts. Please wait a moment and try again.'
    );
  }

  if (raw.trim()) {
    return raw;
  }

  if (mode === 'forgot') {
    return pick(
      'Không thể gửi email đặt lại mật khẩu lúc này. Vui lòng thử lại.',
      'Could not send password reset email right now. Please try again.'
    );
  }
  if (mode === 'recovery') {
    return pick(
      'Không thể cập nhật mật khẩu mới lúc này. Liên kết có thể đã hết hạn.',
      'Could not update password right now. Your reset link may have expired.'
    );
  }

  return mode === 'signup'
    ? pick('Không thể đăng ký tài khoản lúc này. Vui lòng thử lại.', 'Could not create account right now. Please try again.')
    : pick('Không thể đăng nhập lúc này. Vui lòng thử lại.', 'Could not sign in right now. Please try again.');
}
