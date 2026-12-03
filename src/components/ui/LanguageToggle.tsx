import type { KeyboardEvent } from 'react';
import { useI18n, type TideLang } from '../../lib/i18n';

interface LanguageToggleProps {
  size?: 'sm' | 'md';
  className?: string;
}

export function LanguageToggle({ size = 'sm', className = '' }: LanguageToggleProps) {
  const { lang, setLang, pick } = useI18n();
  const isEn = lang === 'en';

  const select = (next: TideLang) => {
    if (next !== lang) setLang(next);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'Home') {
      e.preventDefault();
      select('vi');
    } else if (e.key === 'ArrowRight' || e.key === 'End') {
      e.preventDefault();
      select('en');
    }
  };

  const isMd = size === 'md';

  return (
    <div
      role="group"
      aria-label={pick('Chuyển ngôn ngữ Tiếng Việt hoặc Tiếng Anh', 'Switch language between Vietnamese and English')}
      onKeyDown={handleKeyDown}
      className={`relative inline-grid grid-cols-2 items-center rounded-full p-0.5 sm:p-1 glass-panel select-none ${
        isMd ? 'min-w-[144px] h-10' : 'min-w-[74px] sm:min-w-[96px] h-8 sm:h-9'
      } ${className}`}
    >
      {/* Animated sliding pill indicator */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 sm:top-1 sm:bottom-1 sm:left-1 w-[calc(50%-2px)] sm:w-[calc(50%-4px)] rounded-full shadow-sm tide-lang-thumb"
        style={{
          background: 'var(--active-pill-bg)',
          transform: isEn ? 'translateX(100%)' : 'translateX(0%)',
        }}
      />

      <button
        type="button"
        onClick={() => select('vi')}
        aria-pressed={!isEn}
        title="Tiếng Việt"
        className={`relative z-10 flex items-center justify-center rounded-full font-title font-bold tracking-[0.05em] cursor-pointer transition-colors duration-200 ${
          isMd ? 'text-[0.875rem] h-8 px-3' : 'text-[0.6875rem] sm:text-[0.75rem] h-7 px-1.5 sm:px-2.5'
        }`}
        style={{
          color: !isEn ? 'var(--active-pill-ink)' : 'var(--ink)',
          opacity: !isEn ? 1 : 0.72,
        }}
      >
        VIE
      </button>

      <button
        type="button"
        onClick={() => select('en')}
        aria-pressed={isEn}
        title="English"
        className={`relative z-10 flex items-center justify-center rounded-full font-title font-bold tracking-[0.05em] cursor-pointer transition-colors duration-200 ${
          isMd ? 'text-[0.875rem] h-8 px-3' : 'text-[0.6875rem] sm:text-[0.75rem] h-7 px-1.5 sm:px-2.5'
        }`}
        style={{
          color: isEn ? 'var(--active-pill-ink)' : 'var(--ink)',
          opacity: isEn ? 1 : 0.72,
        }}
      >
        ENG
      </button>
    </div>
  );
}
