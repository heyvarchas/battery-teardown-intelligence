interface BrandLogoProps {
  className?: string;
  size?: number;
}

/**
 * Original 3x3 chequered geometric brand mark for the Battery Teardown Intelligence Platform.
 * Built solely from solid squares and quarter circles meeting at single corner points,
 * quietly suggesting the initial "B" without gradients, thin strokes, or literal iconography.
 */
export function BrandLogo({ className, size = 20 }: BrandLogoProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Row 0: (0,0) square, (0,2) top-right quarter circle */}
      <rect x="0" y="0" width="8" height="8" fill="currentColor" />
      <path d="M16 0 A8 8 0 0 1 24 8 L16 8 Z" fill="currentColor" />
      {/* Row 1: (1,1) center square */}
      <rect x="8" y="8" width="8" height="8" fill="currentColor" />
      {/* Row 2: (2,0) square, (2,2) bottom-right quarter circle */}
      <rect x="0" y="16" width="8" height="8" fill="currentColor" />
      <path d="M16 16 L24 16 A8 8 0 0 1 16 24 Z" fill="currentColor" />
    </svg>
  );
}
