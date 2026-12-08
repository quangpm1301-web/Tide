import type { SVGProps } from 'react';

export interface FeedbackIconProps extends SVGProps<SVGSVGElement> {
  strokeWidth?: number;
}

/**
 * Custom Tide "Wave Whisper" feedback icon:
 * A softly rounded speech bubble carrying Tide's ocean wave stroke inside,
 * optically matched to Lucide's 24x24 stroke grid for the floating Glass Dock.
 */
export function FeedbackIcon({
  className = 'w-5 h-5',
  strokeWidth = 1.9,
  ...rest
}: FeedbackIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <path d="M4.5 7.2A3.7 3.7 0 0 1 8.2 3.5h7.6a3.7 3.7 0 0 1 3.7 3.7v5.3a3.7 3.7 0 0 1-3.7 3.7h-4.7l-3.65 3.05a.75.75 0 0 1-1.23-.58V16.2A3.7 3.7 0 0 1 4.5 12.5V7.2Z" />
      <path d="M8.1 10.1c1.15-1.2 2.45-1.2 3.9 0s2.75 1.2 3.9 0" />
    </svg>
  );
}
