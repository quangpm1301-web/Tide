import { useI18n } from '../../lib/i18n';

export interface TideLogoProps {
  compact?: boolean;
  size?: 'default' | 'hero';
}

export function TideLogo({ compact = false, size = 'default' }: TideLogoProps) {
  const { pick } = useI18n();
  const isHero = size === 'hero';

  return (
    <div
      className={`flex items-center select-none ${
        isHero ? 'gap-3.5 sm:gap-4' : 'gap-2 sm:gap-3'
      }`}
    >
      {/* Geometric 2x2 Ocean Glyph: wave, sun, sail, droplet */}
      <svg
        width={isHero ? 52 : 26}
        height={isHero ? 52 : 26}
        viewBox="0 0 26 26"
        fill="none"
        role="img"
        aria-label={pick('Biểu tượng Tide', 'Tide logo')}
        className={
          isHero
            ? 'w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] shrink-0'
            : 'w-6 h-6 sm:w-7 sm:h-7 shrink-0'
        }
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
        <span
          data-tide-wordmark="true"
          className={`font-title font-extrabold tracking-[-0.04em] leading-none ${
            isHero
              ? 'text-[2.65rem] sm:text-[3.35rem]'
              : 'text-[1.35rem] sm:text-[1.75rem]'
          }`}
        >
          Tide
        </span>
      )}
    </div>
  );
}
