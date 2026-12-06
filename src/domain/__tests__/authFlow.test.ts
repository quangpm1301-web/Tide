import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  consumePendingReturnPath,
  extractOAuthCallbackError,
  formatOAuthCallbackError,
  mapSupabaseAuthError,
  parseOAuthCallbackError,
  readPendingReturnPath,
  sanitizeInternalReturnPath,
  savePendingReturnPath,
  validateAuthForm,
} from '../../lib/authFlow';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Tide Auth Flow — Return-To Sanitization, Validation & Error Mapping', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    (globalThis as { window?: unknown }).window = {
      sessionStorage: createMemoryStorage(),
    };
  });

  afterEach(() => {
    (globalThis as { window?: unknown }).window = originalWindow;
  });

  it('sanitizes valid internal workspace routes and blocks external/unsafe/public targets', () => {
    expect(sanitizeInternalReturnPath('/')).toBe('/');
    expect(sanitizeInternalReturnPath('/notes')).toBe('/notes');
    expect(sanitizeInternalReturnPath('/projects/')).toBe('/projects');
    expect(sanitizeInternalReturnPath('/finance?section=finance')).toBe('/finance?section=finance');
    expect(sanitizeInternalReturnPath('/relax?code=abc123&state=xyz')).toBe('/relax');
    expect(sanitizeInternalReturnPath('/?recovery=1&type=recovery')).toBe('/');
    expect(sanitizeInternalReturnPath('/trash#top')).toBe('/trash#top');

    // Public or untrusted paths fall back cleanly to '/'
    expect(sanitizeInternalReturnPath('/welcome')).toBe('/');
    expect(sanitizeInternalReturnPath('/help')).toBe('/');
    expect(sanitizeInternalReturnPath('/terms')).toBe('/');
    expect(sanitizeInternalReturnPath('/privacy')).toBe('/');
    expect(sanitizeInternalReturnPath('https://evil.example/notes')).toBe('/');
    expect(sanitizeInternalReturnPath('//evil.example/finance')).toBe('/');
    expect(sanitizeInternalReturnPath('/\\evil.example')).toBe('/');
    expect(sanitizeInternalReturnPath('javascript:alert(1)')).toBe('/');
    expect(sanitizeInternalReturnPath('')).toBe('/');
  });

  it('persists and consumes pending return-to path cleanly in sessionStorage', () => {
    expect(readPendingReturnPath()).toBeNull();
    savePendingReturnPath('/projects?code=oauth_temp');
    expect(readPendingReturnPath()).toBe('/projects');
    expect(consumePendingReturnPath()).toBe('/projects');
    expect(readPendingReturnPath()).toBeNull();
  });

  it('detects cancelled or errored Google OAuth callbacks from search or hash', () => {
    const raw = extractOAuthCallbackError('?error=access_denied&error_description=User+cancelled', '');
    expect(raw).toEqual({ code: 'access_denied', description: 'User cancelled' });
    expect(formatOAuthCallbackError(raw!, 'vi')).toContain('hủy đăng nhập');
    expect(formatOAuthCallbackError(raw!, 'en')).toContain('Google sign-in was cancelled');

    const cancelled = parseOAuthCallbackError('?error=access_denied&error_description=User+cancelled', '', 'vi');
    expect(cancelled).toContain('hủy đăng nhập');

    const hashErr = parseOAuthCallbackError('', '#error=server_error&error_description=OAuth+timeout', 'en');
    expect(hashErr).toContain('OAuth timeout');

    expect(parseOAuthCallbackError('?code=valid_pkce_code', '', 'vi')).toBeNull();
  });

  it('validates sign-in and sign-up forms thoroughly', () => {
    expect(validateAuthForm('signin', { email: '', password: 'secret' }, 'vi')).toContain('email');
    expect(validateAuthForm('signin', { email: 'not-an-email', password: 'secret' }, 'vi')).toContain('định dạng');
    expect(validateAuthForm('signin', { email: 'user@tide.app', password: '' }, 'vi')).toContain('mật khẩu');
    expect(validateAuthForm('signin', { email: 'user@tide.app', password: '123' }, 'vi')).toBeNull();

    // Signup enforces min length + confirm password match
    expect(
      validateAuthForm('signup', { email: 'user@tide.app', password: '123', confirmPassword: '123' }, 'vi')
    ).toContain('6 ký tự');
    expect(
      validateAuthForm('signup', { email: 'user@tide.app', password: 'password123', confirmPassword: '' }, 'vi')
    ).toContain('nhập lại');
    expect(
      validateAuthForm(
        'signup',
        { email: 'user@tide.app', password: 'password123', confirmPassword: 'password124' },
        'vi'
      )
    ).toContain('chưa khớp');
    expect(
      validateAuthForm(
        'signup',
        { email: 'user@tide.app', password: 'password123', confirmPassword: 'password123' },
        'vi'
      )
    ).toBeNull();

    // Forgot password & password recovery validation
    expect(validateAuthForm('forgot', { email: 'bad-email', password: '' }, 'vi')).toContain('định dạng');
    expect(validateAuthForm('forgot', { email: 'user@tide.app', password: '' }, 'vi')).toBeNull();
    expect(
      validateAuthForm('recovery', { email: '', password: '123', confirmPassword: '123' }, 'vi')
    ).toContain('6 ký tự');
    expect(
      validateAuthForm('recovery', { email: '', password: 'NewPassword1!', confirmPassword: 'OtherPassword1!' }, 'vi')
    ).toContain('chưa khớp');
    expect(
      validateAuthForm('recovery', { email: '', password: 'NewPassword1!', confirmPassword: 'NewPassword1!' }, 'vi')
    ).toBeNull();
  });

  it('maps Supabase auth & network errors into clear user-facing Vietnamese messages', () => {
    expect(mapSupabaseAuthError(new Error('Invalid login credentials'), 'signin', 'vi')).toContain('chưa đúng');
    expect(mapSupabaseAuthError(new Error('User already registered'), 'signup', 'vi')).toContain('đã có tài khoản');
    expect(mapSupabaseAuthError(new Error('Email not confirmed'), 'signin', 'vi')).toContain('Confirm email');
    expect(mapSupabaseAuthError(new Error('Failed to fetch'), 'signin', 'vi')).toContain('kết nối mạng');
  });
});
