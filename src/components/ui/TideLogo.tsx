import { useI18n } from '../../lib/i18n';

export function TideLogo({ compact = false }: { compact?: boolean }) {
  const { pick } = useI18n();
  return (
    <div className="flex items-center gap-2 sm:gap-3 select-none">
      {/* Geometric 2x2 Ocean Glyph: wave, sun, sail, droplet */}
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        fill="none"
        role="img"
        aria-label={pick('Biểu tượng Tide', 'Tide logo')}
        className="w-6 h-6 sm:w-7 sm:h-7 shrink-0"
      >
        <title>Tide</title>
        <rect x="2" y="2" width="10" height="10" rx="3" fill="currentColor" />
        <circle cx="19" cy="7" r="5" fill="currentColor" opacity="0.82" />
        <path d="M2 24L7 14L12 24H2Z" fill="currentColor" opacity="0.88" />
        <path
          d="M14.5 19.5C16.2 17.5 18 17.5 19.5 19.5C21 21.5 22.8 21.5 24 19.5V24H14.5V19.5Z"
          fill="currentColor"
        />
      </svg>
      {!compact && (
        <span className="font-title font-extrabold text-[1.35rem] sm:text-[1.75rem] tracking-[-0.04em] leading-none">
          Tide
        </span>
      )}
    </div>
  );
}
