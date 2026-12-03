/**
 * Odometer-style rolling number display (pure React + CSS, zero animation libraries).
 * Smoothly rolls each 0–9 digit vertically while keeping separators & currency glyphs crisp.
 * Respects prefers-reduced-motion and Tide's data-motion="reduced" via CSS rules in tokens.css.
 */
interface AnimatedNumberProps {
  value: string;
  className?: string;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function AnimatedNumber({ value, className = '' }: AnimatedNumberProps) {
  const chars = [...value];

  return (
    <span className={`inline-flex items-baseline tabular-nums ${className}`} aria-label={value}>
      <span aria-hidden="true" className="inline-flex items-baseline">
        {chars.map((ch, idx) => {
          const digit = ch >= '0' && ch <= '9' ? Number(ch) : -1;
          if (digit === -1) {
            return (
              <span key={`s-${chars.length - idx}-${ch}`} className="inline-block whitespace-pre">
                {ch}
              </span>
            );
          }

          return (
            <span
              key={`d-${chars.length - idx}`}
              className="relative inline-block overflow-hidden h-[1.15em] leading-[1.15em] align-bottom"
            >
              <span
                className="flex flex-col tide-digit-strip"
                style={{ transform: `translateY(-${digit * 10}%)` }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="block h-[1.15em] leading-[1.15em] text-center">
                    {d}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
