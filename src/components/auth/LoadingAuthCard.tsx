import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import {
  mapSupabaseAuthError,
  validateAuthForm,
  type TideAuthMode,
} from '../../lib/authFlow';
import { useI18n } from '../../lib/i18n';
import {
  isCloudConfigured,
  signInWithGoogleOAuth,
  signInWithTidePassword,
  signUpWithTidePassword,
} from '../../lib/supabase';

export interface LoadingAuthCardProps {
  initialError?: string | null;
  onAuthenticated: (session: Session) => void;
  onOpenWelcome?: () => void;
  returnPath?: string;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

/**
 * Calm, minimalist dark-ocean authentication card mounted directly on Tide's Loading screen.
 * Stays completely still while typing or switching Sign In <-> Sign Up as Loading animates above.
 */
export function LoadingAuthCard({
  initialError = null,
  onAuthenticated,
  onOpenWelcome,
  returnPath,
}: LoadingAuthCardProps) {
  const { lang, pick } = useI18n();
  const cloudConfigured = isCloudConfigured();

  const [mode, setMode] = useState<TideAuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState<null | 'google' | 'password'>(null);
  const [error, setError] = useState<string | null>(initialError);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const busy = submitting !== null;

  const handleSwitchMode = (nextMode: TideAuthMode) => {
    if (busy || nextMode === mode) return;
    setMode(nextMode);
    setError(null);
    setConfirmPassword('');
  };

  const handleGoogleAuth = async () => {
    if (busy) return;
    setError(null);
    setSubmitting('google');
    try {
      await signInWithGoogleOAuth(returnPath);
      // Browser navigates away on OAuth redirect; reset busy safely if redirect didn't occur
      window.setTimeout(() => setSubmitting(null), 5000);
    } catch (err) {
      setError(mapSupabaseAuthError(err, 'signin', lang));
      setSubmitting(null);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;

    const validationError = validateAuthForm(
      mode,
      { email, password, confirmPassword },
      lang
    );
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setSubmitting('password');

    try {
      const session =
        mode === 'signup'
          ? await signUpWithTidePassword(email, password)
          : await signInWithTidePassword(email, password);
      onAuthenticated(session);
    } catch (err) {
      setError(mapSupabaseAuthError(err, mode, lang));
      setSubmitting(null);
    }
  };

  return (
    <div
      data-tide-auth-card="true"
      data-auth-mode={mode}
      className="w-full max-w-[404px] rounded-[26px] border p-5 shadow-[0_24px_64px_rgba(2,10,20,0.52)]"
      style={{
        background: 'rgba(12, 29, 46, 0.78)',
        borderColor: 'rgba(186, 230, 253, 0.16)',
        backdropFilter: 'blur(18px)',
        WebkitBackdropFilter: 'blur(18px)',
        color: '#f2f8fc',
      }}
    >
      <div className="mb-3.5 text-center">
        <h1 className="font-title font-bold text-[1.1875rem] tracking-[-0.02em] text-[#f2f8fc]">
          {mode === 'signin'
            ? pick('Đăng nhập vào Tide', 'Sign in to Tide')
            : pick('Đăng ký tài khoản Tide', 'Create a Tide account')}
        </h1>
        <p className="text-[0.84rem] mt-1 text-[#b8d4e6]/85">
          {mode === 'signin'
            ? pick(
                'Chọn Google hoặc tài khoản Tide để mở không gian của bạn.',
                'Continue with Google or your Tide account to open your workspace.'
              )
            : pick(
                'Tạo tài khoản bằng email và mật khẩu để vào Tide ngay.',
                'Create your account with email and password to enter immediately.'
              )}
        </p>
      </div>

      {/* Google OAuth CTA */}
      <button
        type="button"
        onClick={() => void handleGoogleAuth()}
        disabled={busy || !cloudConfigured}
        data-auth-google-btn="true"
        className="w-full h-11 px-4 rounded-2xl border font-semibold text-[0.9375rem] flex items-center justify-center gap-2.5 cursor-pointer transition-colors hover:bg-white/[0.12] active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed"
        style={{
          background: 'rgba(255, 255, 255, 0.075)',
          borderColor: 'rgba(186, 230, 253, 0.22)',
          color: '#f2f8fc',
        }}
      >
        {submitting === 'google' ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{pick('Đang chuyển tới Google...', 'Redirecting to Google...')}</span>
          </>
        ) : (
          <>
            <GoogleMark />
            <span>{pick('Đăng nhập với Google', 'Continue with Google')}</span>
          </>
        )}
      </button>

      {/* Quiet Divider */}
      <div className="my-3.5 flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-sky-200/15" />
        <span className="text-[0.75rem] font-medium uppercase tracking-[0.08em] text-[#b8d4e6]/70">
          {pick('hoặc tài khoản Tide', 'or Tide account')}
        </span>
        <span className="h-px flex-1 bg-sky-200/15" />
      </div>

      {!cloudConfigured && (
        <div
          role="alert"
          className="mb-3.5 rounded-2xl px-3.5 py-2.5 text-[0.8125rem] border flex items-start gap-2"
          style={{
            background: 'rgba(251, 191, 36, 0.12)',
            borderColor: 'rgba(251, 191, 36, 0.34)',
            color: '#fde68a',
          }}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {pick(
              'Chưa cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY để xác thực tài khoản.',
              'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not configured.'
            )}
          </span>
        </div>
      )}

      {/* Email + Password Form (Sign In / Sign Up in same stable card) */}
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-2.5">
        <div>
          <label
            htmlFor="tide-auth-email"
            className="block text-[0.8125rem] font-semibold mb-1.5 text-[#d4e8f5]"
          >
            Email
          </label>
          <div className="relative">
            <Mail
              aria-hidden="true"
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#b8d4e6]/65 pointer-events-none"
            />
            <input
              id="tide-auth-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              disabled={busy || !cloudConfigured}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="ban@example.com"
              className="w-full h-11 pl-10 pr-3.5 rounded-xl border text-[0.9375rem] bg-[#0a1929]/80 text-[#f2f8fc] placeholder:text-[#9fc2d9]/45 disabled:opacity-60"
              style={{ borderColor: 'rgba(186, 230, 253, 0.22)' }}
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="tide-auth-password"
              className="block text-[0.8125rem] font-semibold text-[#d4e8f5]"
            >
              {pick('Mật khẩu', 'Password')}
            </label>
            {mode === 'signup' && (
              <span className="text-[0.75rem] text-[#b8d4e6]/70">
                {pick('Tối thiểu 6 ký tự', 'Min 6 characters')}
              </span>
            )}
          </div>
          <div className="relative">
            <Lock
              aria-hidden="true"
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#b8d4e6]/65 pointer-events-none"
            />
            <input
              id="tide-auth-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              disabled={busy || !cloudConfigured}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder={pick('Nhập mật khẩu...', 'Enter password...')}
              className="w-full h-11 pl-10 pr-10 rounded-xl border text-[0.9375rem] bg-[#0a1929]/80 text-[#f2f8fc] placeholder:text-[#9fc2d9]/45 disabled:opacity-60"
              style={{ borderColor: 'rgba(186, 230, 253, 0.22)' }}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              disabled={busy}
              aria-label={
                showPassword
                  ? pick('Ẩn mật khẩu', 'Hide password')
                  : pick('Hiện mật khẩu', 'Show password')
              }
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#b8d4e6]/75 hover:text-[#f2f8fc] hover:bg-white/10 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mode === 'signup' && (
          <div className="tide-expand-panel">
            <label
              htmlFor="tide-auth-confirm"
              className="block text-[0.8125rem] font-semibold mb-1.5 text-[#d4e8f5]"
            >
              {pick('Nhập lại mật khẩu', 'Confirm password')}
            </label>
            <div className="relative">
              <Lock
                aria-hidden="true"
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#b8d4e6]/65 pointer-events-none"
              />
              <input
                id="tide-auth-confirm"
                name="confirmPassword"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                required
                disabled={busy || !cloudConfigured}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={pick('Nhập lại mật khẩu...', 'Re-enter password...')}
                className="w-full h-11 pl-10 pr-10 rounded-xl border text-[0.9375rem] bg-[#0a1929]/80 text-[#f2f8fc] placeholder:text-[#9fc2d9]/45 disabled:opacity-60"
                style={{ borderColor: 'rgba(186, 230, 253, 0.22)' }}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                disabled={busy}
                aria-label={
                  showConfirm
                    ? pick('Ẩn mật khẩu xác nhận', 'Hide confirmation password')
                    : pick('Hiện mật khẩu xác nhận', 'Show confirmation password')
                }
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#b8d4e6]/75 hover:text-[#f2f8fc] hover:bg-white/10 cursor-pointer"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-auth-error="true"
            className="rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-medium border flex items-start gap-2 tide-expand-panel"
            style={{
              background: 'rgba(244, 63, 94, 0.14)',
              borderColor: 'rgba(251, 113, 133, 0.36)',
              color: '#fecdd3',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !cloudConfigured}
          data-auth-submit-btn="true"
          className="w-full h-11 px-4 rounded-2xl font-bold text-[0.9375rem] flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-95 active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed mt-1"
          style={{
            background: '#f2f8fc',
            color: '#0b1929',
          }}
        >
          {submitting === 'password' ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                {mode === 'signup'
                  ? pick('Đang tạo tài khoản...', 'Creating account...')
                  : pick('Đang đăng nhập...', 'Signing in...')}
              </span>
            </>
          ) : mode === 'signin' ? (
            pick('Đăng nhập bằng tài khoản Tide', 'Sign in with Tide account')
          ) : (
            pick('Đăng ký Tide', 'Sign up for Tide')
          )}
        </button>
      </form>

      {/* Switch Sign In <-> Sign Up */}
      <div className="mt-3.5 pt-3 border-t border-sky-200/12 text-center text-[0.84rem] text-[#b8d4e6]">
        {mode === 'signin' ? (
          <>
            <span>{pick('Chưa có tài khoản? ', "Don't have an account? ")}</span>
            <button
              type="button"
              disabled={busy}
              data-auth-switch-btn="signup"
              onClick={() => handleSwitchMode('signup')}
              className="font-bold text-[#7dd3fc] hover:text-[#bae6fd] underline underline-offset-4 cursor-pointer disabled:opacity-50"
            >
              {pick('Đăng ký Tide', 'Sign up for Tide')}
            </button>
          </>
        ) : (
          <>
            <span>{pick('Đã có tài khoản? ', 'Already have an account? ')}</span>
            <button
              type="button"
              disabled={busy}
              data-auth-switch-btn="signin"
              onClick={() => handleSwitchMode('signin')}
              className="font-bold text-[#7dd3fc] hover:text-[#bae6fd] underline underline-offset-4 cursor-pointer disabled:opacity-50"
            >
              {pick('Đăng nhập Tide', 'Sign in to Tide')}
            </button>
          </>
        )}
      </div>

      {onOpenWelcome && (
        <div className="mt-2.5 text-center">
          <a
            href="/welcome"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onOpenWelcome();
              }
            }}
            className="inline-flex items-center gap-1.5 text-[0.78rem] font-medium text-[#b8d4e6]/75 hover:text-[#f2f8fc] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{pick('Về trang giới thiệu Tide', 'Back to Tide welcome page')}</span>
          </a>
        </div>
      )}
    </div>
  );
}
