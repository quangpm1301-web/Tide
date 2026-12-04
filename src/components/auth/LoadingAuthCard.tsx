import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import {
  mapSupabaseAuthError,
  validateAuthForm,
  type TideAuthMode,
} from '../../lib/authFlow';
import { useI18n } from '../../lib/i18n';
import { useAnimatedPresence } from '../../lib/useAnimatedPresence';
import {
  isCloudConfigured,
  requestTidePasswordReset,
  signInWithGoogleOAuth,
  signInWithTidePassword,
  signUpWithTidePassword,
  updateTideAccountPassword,
} from '../../lib/supabase';
import { useUiStore } from '../../store/uiStore';

export interface LoadingAuthCardProps {
  initialError?: string | null;
  initialMode?: TideAuthMode;
  onAuthenticated: (session: Session) => void;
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
 * Calm, theme-adaptive Liquid Glass authentication card mounted directly on Tide's Loading screen.
 * Matches both Biển Sáng (soft coastal mist glass) and Biển Đêm (deep navy ocean glass),
 * staying steady while typing or switching Sign In <-> Sign Up <-> Password Recovery.
 */
export function LoadingAuthCard({
  initialError = null,
  initialMode = 'signin',
  onAuthenticated,
  returnPath,
}: LoadingAuthCardProps) {
  const { lang, pick } = useI18n();
  const theme = useUiStore((s) => s.theme);
  const isNight = theme === 'night';
  const cloudConfigured = isCloudConfigured();

  const [mode, setMode] = useState<TideAuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState<null | 'google' | 'password'>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [displayError, setDisplayError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [displayNotice, setDisplayNotice] = useState<string | null>(null);

  const errorPresence = useAnimatedPresence(Boolean(error), 160);
  const noticePresence = useAnimatedPresence(Boolean(notice), 160);

  useEffect(() => {
    if (error) setDisplayError(error);
  }, [error]);

  useEffect(() => {
    if (notice) setDisplayNotice(notice);
  }, [notice]);

  useEffect(() => {
    if (initialMode === 'recovery') {
      setMode('recovery');
      setError(null);
      setNotice(null);
    }
  }, [initialMode]);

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
    setNotice(null);
    setConfirmPassword('');
    if (nextMode === 'forgot') {
      setPassword('');
    }
  };

  const handleGoogleAuth = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    setSubmitting('google');
    try {
      await signInWithGoogleOAuth(returnPath);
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
    setNotice(null);
    setSubmitting('password');

    try {
      if (mode === 'forgot') {
        await requestTidePasswordReset(email);
        setNotice(
          pick(
            `Đã gửi liên kết đặt lại mật khẩu tới ${email.trim().toLowerCase()}. Hãy kiểm tra hộp thư (kể cả mục Spam).`,
            `Password reset link sent to ${email.trim().toLowerCase()}. Please check your inbox (including Spam).`
          )
        );
        setSubmitting(null);
        return;
      }

      if (mode === 'recovery') {
        const session = await updateTideAccountPassword(password);
        onAuthenticated(session);
        return;
      }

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

  const showGoogleSection = mode === 'signin' || mode === 'signup';
  const showConfirmField = mode === 'signup' || mode === 'recovery';

  const heading =
    mode === 'signin'
      ? pick('Đăng nhập vào Tide', 'Sign in to Tide')
      : mode === 'signup'
        ? pick('Đăng ký tài khoản Tide', 'Create a Tide account')
        : mode === 'forgot'
          ? pick('Đặt lại mật khẩu', 'Reset your password')
          : pick('Đặt mật khẩu mới', 'Set a new password');

  const subtitle =
    mode === 'signin'
      ? pick('Dùng Google hoặc email để mở Tide.', 'Use Google or email to open Tide.')
      : mode === 'signup'
        ? pick(
            'Tạo tài khoản bằng email để mở Tide ngay.',
            'Create an account with email to open Tide.'
          )
        : mode === 'forgot'
          ? pick(
              'Nhập email tài khoản Tide để nhận liên kết đặt lại mật khẩu.',
              'Enter your Tide account email to receive a password reset link.'
            )
          : pick(
              'Nhập mật khẩu mới cho tài khoản Tide của bạn.',
              'Choose a new password for your Tide account.'
            );

  const primarySubmitLabel =
    mode === 'signin'
      ? pick('Đăng nhập', 'Sign in')
      : mode === 'signup'
        ? pick('Đăng ký Tide', 'Sign up for Tide')
        : mode === 'forgot'
          ? pick('Gửi liên kết đặt lại', 'Send reset link')
          : pick('Lưu mật khẩu & mở Tide', 'Save password & open Tide');

  const submittingLabel =
    mode === 'signup'
      ? pick('Đang tạo tài khoản...', 'Creating account...')
      : mode === 'forgot'
        ? pick('Đang gửi liên kết...', 'Sending link...')
        : mode === 'recovery'
          ? pick('Đang cập nhật mật khẩu...', 'Updating password...')
          : pick('Đang đăng nhập...', 'Signing in...');

  // Adaptive Biển Sáng (calm Liquid Glass) vs Biển Đêm (deep navy ocean glass) palette
  const inkPrimary = isNight ? '#f2f8fc' : '#0c1d28';
  const inkSecondary = isNight ? 'rgba(184, 212, 230, 0.88)' : '#2f4d60';
  const inkLabel = isNight ? '#d4e8f5' : '#173244';
  const inkMuted = isNight ? 'rgba(184, 212, 230, 0.72)' : '#3d5c6f';
  const dividerLine = isNight ? 'rgba(186, 230, 253, 0.16)' : 'rgba(14, 38, 54, 0.14)';
  const inputBg = isNight ? 'rgba(10, 25, 41, 0.8)' : 'rgba(226, 238, 245, 0.58)';
  const inputBorder = isNight ? 'rgba(186, 230, 253, 0.22)' : 'rgba(14, 38, 54, 0.2)';
  const googleBg = isNight ? 'rgba(255, 255, 255, 0.075)' : 'rgba(255, 255, 255, 0.62)';
  const googleBorder = isNight ? 'rgba(186, 230, 253, 0.22)' : 'rgba(14, 38, 54, 0.18)';

  return (
    <div
      data-tide-auth-card="true"
      data-auth-theme={theme}
      data-auth-mode={mode}
      className="w-full max-w-[404px] rounded-[26px] border p-5 sm:p-6 transition-[background,border-color,box-shadow,color] duration-200"
      style={
        isNight
          ? {
              background: 'rgba(12, 29, 46, 0.8)',
              borderColor: 'rgba(186, 230, 253, 0.16)',
              boxShadow: 'inset 0 1px 0.5px rgba(224, 242, 254, 0.16), 0 24px 64px rgba(2, 10, 20, 0.52)',
              backdropFilter: 'blur(18px)',
              WebkitBackdropFilter: 'blur(18px)',
              color: inkPrimary,
            }
          : {
              background:
                'linear-gradient(155deg, rgba(247, 251, 253, 0.78) 0%, rgba(235, 244, 249, 0.66) 100%)',
              borderColor: 'rgba(255, 255, 255, 0.84)',
              boxShadow:
                'inset 0 1.5px 1px rgba(255, 255, 255, 0.92), inset 0 -1px 1.5px rgba(14, 116, 144, 0.12), 0 0 0 1px rgba(14, 38, 54, 0.12), 0 24px 58px rgba(12, 38, 56, 0.14)',
              backdropFilter: 'blur(22px) saturate(165%)',
              WebkitBackdropFilter: 'blur(22px) saturate(165%)',
              color: inkPrimary,
            }
      }
    >
      <div className="mb-4 text-center">
        <h1
          className="font-title font-bold text-[1.25rem] tracking-[-0.02em]"
          style={{ color: inkPrimary }}
        >
          {heading}
        </h1>
        <p className="text-[0.84rem] mt-1" style={{ color: inkSecondary }}>
          {subtitle}
        </p>
      </div>

      {showGoogleSection && (
        <>
          {/* Google OAuth CTA */}
          <button
            type="button"
            onClick={() => void handleGoogleAuth()}
            disabled={busy || !cloudConfigured}
            data-auth-google-btn="true"
            className={`w-full h-11 px-4 rounded-2xl border font-semibold text-[0.9375rem] flex items-center justify-center gap-2.5 cursor-pointer transition-colors active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed ${
              isNight ? 'hover:bg-white/[0.12]' : 'hover:bg-white/85'
            }`}
            style={{
              background: googleBg,
              borderColor: googleBorder,
              boxShadow: isNight ? undefined : 'inset 0 1px 0 rgba(255, 255, 255, 0.85)',
              color: inkPrimary,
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
            <span className="h-px flex-1" style={{ background: dividerLine }} />
            <span className="text-[0.78rem] font-medium" style={{ color: inkMuted }}>
              {pick('Hoặc dùng email', 'Or use email')}
            </span>
            <span className="h-px flex-1" style={{ background: dividerLine }} />
          </div>
        </>
      )}

      {!cloudConfigured && (
        <div
          role="alert"
          className="mb-3.5 rounded-2xl px-3.5 py-2.5 text-[0.8125rem] border flex items-start gap-2"
          style={
            isNight
              ? {
                  background: 'rgba(251, 191, 36, 0.12)',
                  borderColor: 'rgba(251, 191, 36, 0.34)',
                  color: '#fde68a',
                }
              : {
                  background: 'rgba(217, 119, 6, 0.1)',
                  borderColor: 'rgba(217, 119, 6, 0.32)',
                  color: '#92400e',
                }
          }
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

      {/* Email / Password / Recovery Form */}
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3">
        {mode !== 'recovery' && (
          <div>
            <label
              htmlFor="tide-auth-email"
              className="block text-[0.8125rem] font-semibold mb-1.5"
              style={{ color: inkLabel }}
            >
              Email
            </label>
            <div className="relative">
              <Mail
                aria-hidden="true"
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: inkMuted }}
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
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border text-[0.9375rem] disabled:opacity-60 transition-colors"
                style={{
                  background: inputBg,
                  borderColor: inputBorder,
                  color: inkPrimary,
                }}
              />
            </div>
          </div>
        )}

        {mode !== 'forgot' && (
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="tide-auth-password"
                className="block text-[0.8125rem] font-semibold"
                style={{ color: inkLabel }}
              >
                {mode === 'recovery'
                  ? pick('Mật khẩu mới', 'New password')
                  : pick('Mật khẩu', 'Password')}
              </label>

              {mode === 'signin' && (
                <button
                  type="button"
                  disabled={busy}
                  data-auth-forgot-btn="true"
                  onClick={() => handleSwitchMode('forgot')}
                  className="tide-auth-accent-btn text-[0.78rem] font-semibold rounded px-1 py-0.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  {pick('Quên mật khẩu?', 'Forgot password?')}
                </button>
              )}

              {(mode === 'signup' || mode === 'recovery') && (
                <span className="text-[0.75rem]" style={{ color: inkMuted }}>
                  {pick('Tối thiểu 6 ký tự', 'Min 6 characters')}
                </span>
              )}
            </div>
            <div className="relative">
              <Lock
                aria-hidden="true"
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: inkMuted }}
              />
              <input
                id="tide-auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                disabled={busy || !cloudConfigured}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={
                  mode === 'recovery'
                    ? pick('Nhập mật khẩu mới...', 'Enter new password...')
                    : pick('Nhập mật khẩu...', 'Enter password...')
                }
                className="w-full h-11 pl-10 pr-10 rounded-xl border text-[0.9375rem] disabled:opacity-60 transition-colors"
                style={{
                  background: inputBg,
                  borderColor: inputBorder,
                  color: inkPrimary,
                }}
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
                className={`absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                  isNight ? 'hover:bg-white/10' : 'hover:bg-black/8'
                }`}
                style={{ color: inkMuted }}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}

        {/* Symmetric smooth expand/collapse for Confirm Password field */}
        <div
          className="tide-collapse-grid"
          data-open={showConfirmField ? 'true' : 'false'}
          aria-hidden={!showConfirmField}
        >
          <div className="tide-collapse-inner">
            <div className="pt-0.5">
              <label
                htmlFor="tide-auth-confirm"
                className="block text-[0.8125rem] font-semibold mb-1.5"
                style={{ color: inkLabel }}
              >
                {mode === 'recovery'
                  ? pick('Nhập lại mật khẩu mới', 'Confirm new password')
                  : pick('Nhập lại mật khẩu', 'Confirm password')}
              </label>
              <div className="relative">
                <Lock
                  aria-hidden="true"
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: inkMuted }}
                />
                <input
                  id="tide-auth-confirm"
                  name="confirmPassword"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  tabIndex={showConfirmField ? 0 : -1}
                  required={showConfirmField}
                  disabled={!showConfirmField || busy || !cloudConfigured}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={pick('Nhập lại mật khẩu...', 'Re-enter password...')}
                  className="w-full h-11 pl-10 pr-10 rounded-xl border text-[0.9375rem] disabled:opacity-60 transition-colors"
                  style={{
                    background: inputBg,
                    borderColor: inputBorder,
                    color: inkPrimary,
                  }}
                />
                <button
                  type="button"
                  tabIndex={showConfirmField ? 0 : -1}
                  onClick={() => setShowConfirm((v) => !v)}
                  disabled={!showConfirmField || busy}
                  aria-label={
                    showConfirm
                      ? pick('Ẩn mật khẩu xác nhận', 'Hide confirmation password')
                      : pick('Hiện mật khẩu xác nhận', 'Show confirmation password')
                  }
                  className={`absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                    isNight ? 'hover:bg-white/10' : 'hover:bg-black/8'
                  }`}
                  style={{ color: inkMuted }}
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {errorPresence.mounted && displayError && (
          <div
            role="alert"
            data-auth-error="true"
            data-closing={errorPresence.closing ? 'true' : undefined}
            className="rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-medium border flex items-start gap-2 tide-expand-panel"
            style={
              isNight
                ? {
                    background: 'rgba(244, 63, 94, 0.14)',
                    borderColor: 'rgba(251, 113, 133, 0.36)',
                    color: '#fecdd3',
                  }
                : {
                    background: 'rgba(225, 29, 72, 0.09)',
                    borderColor: 'rgba(225, 29, 72, 0.28)',
                    color: '#9f1239',
                  }
            }
          >
            <AlertCircle
              className={`w-4 h-4 shrink-0 mt-0.5 ${isNight ? 'text-rose-300' : 'text-rose-600'}`}
            />
            <span>{displayError}</span>
          </div>
        )}

        {noticePresence.mounted && displayNotice && (
          <div
            role="status"
            data-auth-notice="true"
            data-closing={noticePresence.closing ? 'true' : undefined}
            className="rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-medium border flex items-start gap-2 tide-expand-panel"
            style={
              isNight
                ? {
                    background: 'rgba(16, 185, 129, 0.14)',
                    borderColor: 'rgba(52, 211, 153, 0.36)',
                    color: '#a7f3d0',
                  }
                : {
                    background: 'rgba(5, 150, 105, 0.09)',
                    borderColor: 'rgba(5, 150, 105, 0.28)',
                    color: '#065f46',
                  }
            }
          >
            <CheckCircle2
              className={`w-4 h-4 shrink-0 mt-0.5 ${isNight ? 'text-emerald-300' : 'text-emerald-600'}`}
            />
            <span>{displayNotice}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !cloudConfigured}
          data-auth-submit-btn="true"
          className="w-full h-11 px-4 rounded-2xl font-bold text-[0.9375rem] flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-95 active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed mt-1 shadow-sm"
          style={
            isNight
              ? { background: '#f2f8fc', color: '#0b1929' }
              : { background: '#0f1d24', color: '#ffffff' }
          }
        >
          {submitting === 'password' ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{submittingLabel}</span>
            </>
          ) : (
            primarySubmitLabel
          )}
        </button>
      </form>

      {/* Card Footer: ONLY the sign-up / sign-in switcher, cleanly spaced 10px apart without default underline */}
      <div
        className="mt-4 pt-3.5 border-t text-center text-[0.84rem]"
        style={{ borderColor: dividerLine, color: inkSecondary }}
      >
        {mode === 'signin' && (
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5">
            <span>{pick('Chưa có tài khoản?', "Don't have an account?")}</span>
            <button
              type="button"
              disabled={busy}
              data-auth-switch-btn="signup"
              onClick={() => handleSwitchMode('signup')}
              className="tide-auth-accent-btn font-bold no-underline rounded-md px-1 py-0.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              {pick('Đăng ký Tide', 'Sign up for Tide')}
            </button>
          </div>
        )}

        {mode === 'signup' && (
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5">
            <span>{pick('Đã có tài khoản?', 'Already have an account?')}</span>
            <button
              type="button"
              disabled={busy}
              data-auth-switch-btn="signin"
              onClick={() => handleSwitchMode('signin')}
              className="tide-auth-accent-btn font-bold no-underline rounded-md px-1 py-0.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              {pick('Đăng nhập', 'Sign in')}
            </button>
          </div>
        )}

        {(mode === 'forgot' || mode === 'recovery') && (
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5">
            <span>
              {mode === 'forgot'
                ? pick('Nhớ lại mật khẩu?', 'Remembered your password?')
                : pick('Muốn dùng mật khẩu khác?', 'Want to sign in instead?')}
            </span>
            <button
              type="button"
              disabled={busy}
              data-auth-switch-btn="signin"
              onClick={() => handleSwitchMode('signin')}
              className="tide-auth-accent-btn font-bold no-underline rounded-md px-1 py-0.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              {pick('Quay lại đăng nhập', 'Back to sign in')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
