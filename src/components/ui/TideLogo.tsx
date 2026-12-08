import { useI18n } from '../../lib/i18n';

export const TIDE_MARK_VIEWBOX = '0 0 32 32';

/**
 * Dual Tide Layers (Hai Lớp Triều) — upper rising stratum & lower receding stratum
 * separated by a rhythmic negative-space tidal channel. Pure single-color `currentColor`.
 */
export const TIDE_MARK_UPPER_PATH =
  'M2 9 A7 7 0 0 1 9 2 H23 A7 7 0 0 1 30 9 V12.8 C25.9 18.4 20.1 18.4 16 13 C11.9 7.6 6.1 7.6 2 13.2 Z';

export const TIDE_MARK_LOWER_PATH =
  'M2 18.8 C6.1 13.2 11.9 13.2 16 18.6 C20.1 24 25.9 24 30 18.4 V23 A7 7 0 0 1 23 30 H9 A7 7 0 0 1 2 23 Z';

export interface TideMarkProps {
  size?: number;
  className?: string;
  label?: string;
  decorative?: boolean;
}

export function TideMark({
  size = 26,
  className,
  label,
  decorative = false,
}: TideMarkProps) {
  const { pick } = useI18n();
  const ariaLabel = label ?? pick('Biểu tượng Tide', 'Tide logo');

  return (
    <svg
      width={size}
      height={size}
      viewBox={TIDE_MARK_VIEWBOX}
      fill="none"
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : ariaLabel}
      className={className}
    >
      {!decorative && <title>Tide</title>}
      <path d={TIDE_MARK_UPPER_PATH} fill="currentColor" />
      <path d={TIDE_MARK_LOWER_PATH} fill="currentColor" />
    </svg>
  );
}

export interface TideLogoProps {
  compact?: boolean;
  size?: 'sm' | 'default' | 'hero';
}

export function TideLogo({ compact = false, size = 'default' }: TideLogoProps) {
  const isHero = size === 'hero';
  const isSm = size === 'sm';

  const markPixelSize = isHero ? 52 : isSm ? 20 : 26;
  const markClassName = isHero
    ? 'w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] shrink-0'
    : isSm
      ? 'w-5 h-5 shrink-0'
      : 'w-6 h-6 sm:w-7 sm:h-7 shrink-0';

  const gapClassName = isHero
    ? 'gap-3.5 sm:gap-4'
    : isSm
      ? 'gap-2'
      : 'gap-2 sm:gap-2.5';

  const wordmarkClassName = isHero
    ? 'text-[2.65rem] sm:text-[3.35rem]'
    : isSm
      ? 'text-[1.125rem]'
      : 'text-[1.35rem] sm:text-[1.75rem]';

  return (
    <div className={`flex items-center select-none ${gapClassName}`}>
      <TideMark size={markPixelSize} className={markClassName} />
      {!compact && (
        <span
          data-tide-wordmark="true"
          className={`font-title font-extrabold tracking-[-0.04em] leading-none ${wordmarkClassName}`}
        >
          Tide
        </span>
      )}
    </div>
  );
}
