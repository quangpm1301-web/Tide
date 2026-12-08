import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { resolveLoadingAppearance } from '../../lib/theme';
import { useUiStore } from '../../store/uiStore';
import { LanguageToggle } from '../../components/ui/LanguageToggle';
import { TideLogo } from '../../components/ui/TideLogo';
import { FeedbackBoard } from './FeedbackBoard';

interface PublicFeedbackPageProps {
  onOpenApp: () => void;
  onOpenWelcome: () => void;
}

export function PublicFeedbackPage({ onOpenApp, onOpenWelcome }: PublicFeedbackPageProps) {
  const { pick } = useI18n();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const colorPalette = useUiStore((s) => s.colorPalette);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const bg = resolveLoadingAppearance(theme, colorPalette).welcomeFallback;

  return (
    <div className="min-h-dvh flex flex-col relative" style={{ background: bg, color: 'var(--ink)' }}>
      <a href="#main-content" className="tide-skip-link">
        {pick('Bỏ qua đến nội dung chính', 'Skip to main content')}
      </a>

      <div className="w-full max-w-[780px] mx-auto px-4 sm:px-5 pt-5 pb-10 flex-1 flex flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <a
            href="/welcome"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onOpenWelcome();
              }
            }}
            aria-label={pick('Về trang giới thiệu Tide', 'Back to Tide welcome page')}
            className="rounded-xl hover:opacity-85 transition-opacity"
          >
            <TideLogo />
          </a>

          <nav aria-label={pick('Điều hướng trang công khai', 'Public navigation')} className="flex flex-wrap items-center gap-2">
            <a
              href="/help"
              className="glass-panel rounded-full px-3.5 py-1.5 text-[0.875rem] font-semibold hover:opacity-90 transition-opacity"
            >
              {pick('Hướng dẫn', 'Help')}
            </a>
            <LanguageToggle size="sm" />
            <button
              type="button"
              onClick={() => toggleTheme()}
              aria-label={
                theme === 'night'
                  ? pick('Chuyển sang Biển Sáng', 'Switch to Light theme')
                  : pick('Chuyển sang Biển Đêm', 'Switch to Night theme')
              }
              className="glass-panel w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center cursor-pointer"
            >
              {theme === 'night' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onOpenApp();
                }
              }}
              className="rounded-full px-4 py-1.5 text-[0.875rem] font-bold transition-opacity hover:opacity-90"
              style={{
                background: 'var(--active-pill-bg)',
                color: 'var(--active-pill-ink)',
              }}
            >
              {pick('Mở Tide', 'Open Tide')}
            </a>
          </nav>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1">
          <FeedbackBoard
            onSubmitted={() => {
              setToast(
                pick('Đã gửi góp ý ẩn danh. Cảm ơn bạn!', 'Anonymous feedback posted. Thank you!')
              );
            }}
          />
        </main>

        <footer
          role="contentinfo"
          className="mt-10 pt-4 border-t flex flex-wrap items-center justify-between gap-3 text-[0.8125rem]"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <span>{pick('Tide — Nhẹ nhàng theo nhịp riêng của bạn', 'Tide — Move gently at your own rhythm')}</span>
          <nav aria-label={pick('Liên kết cuối trang', 'Footer links')} className="flex flex-wrap items-center gap-4 font-semibold" style={{ color: 'var(--ink)' }}>
            <a
              href="/welcome"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onOpenWelcome();
                }
              }}
              className="tide-line-link"
            >
              {pick('Giới thiệu', 'Welcome')}
            </a>
            <a href="/help" className="tide-line-link">
              {pick('Hướng dẫn', 'Help')}
            </a>
            <a href="/terms" className="tide-line-link">
              {pick('Điều khoản', 'Terms')}
            </a>
            <a href="/privacy" className="tide-line-link">
              {pick('Quyền riêng tư', 'Privacy')}
            </a>
          </nav>
        </footer>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-full px-4 py-2.5 text-[0.875rem] font-semibold shadow-lg"
          style={{
            background: 'var(--active-pill-bg)',
            color: 'var(--active-pill-ink)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default PublicFeedbackPage;
