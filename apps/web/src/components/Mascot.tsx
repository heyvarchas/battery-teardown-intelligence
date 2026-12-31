/**
 * Tearbat cartoon mascot:
 * a cheerful cylindrical battery-cell character wearing lab safety goggles,
 * peeking playfully over the top-right edge of the Overview tab frame.
 * Coloured strictly using the centralised Tearbat design tokens.
 */
export function Mascot({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="84"
      height="74"
      viewBox="0 0 96 86"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Orange positive terminal cap */}
      <rect
        x="36"
        y="4"
        width="24"
        height="11"
        rx="4"
        fill="var(--color-orange)"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
      />
      <line
        x1="44"
        y1="9.5"
        x2="52"
        y2="9.5"
        stroke="var(--color-text-primary)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <line
        x1="48"
        y1="6.5"
        x2="48"
        y2="12.5"
        stroke="var(--color-text-primary)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Rounded cell body */}
      <path
        d="M21 24C21 17.3726 26.3726 12 33 12H63C69.6274 12 75 17.3726 75 24V84H21V24Z"
        fill="var(--color-titlebar-bg)"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
      />

      {/* Subtle top highlight stripe */}
      <rect
        x="27"
        y="19"
        width="42"
        height="6.5"
        rx="3.25"
        fill="var(--color-window-bg)"
        opacity="0.72"
      />

      {/* Goggle strap */}
      <rect
        x="19"
        y="32"
        width="58"
        height="7"
        rx="3"
        fill="var(--color-text-secondary)"
        stroke="var(--color-text-primary)"
        strokeWidth="2"
      />

      {/* Left goggle lens */}
      <circle
        cx="37"
        cy="37"
        r="10.5"
        fill="var(--color-highlight-blue)"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
      />
      <circle cx="38.5" cy="37.5" r="3.4" fill="var(--color-text-primary)" />
      <circle cx="39.7" cy="36.1" r="1.2" fill="var(--color-white)" />

      {/* Right goggle lens */}
      <circle
        cx="59"
        cy="37"
        r="10.5"
        fill="var(--color-highlight-blue)"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
      />
      <circle cx="60.5" cy="37.5" r="3.4" fill="var(--color-text-primary)" />
      <circle cx="61.7" cy="36.1" r="1.2" fill="var(--color-white)" />

      {/* Goggle nose bridge */}
      <path
        d="M47.5 37H48.5"
        stroke="var(--color-text-primary)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Friendly smile */}
      <path
        d="M41.5 53.5C44.5 57.5 51.5 57.5 54.5 53.5"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Purple active tab badge on chest */}
      <rect
        x="40"
        y="64"
        width="16"
        height="7.5"
        rx="3.75"
        fill="var(--color-purple)"
        stroke="var(--color-text-primary)"
        strokeWidth="1.8"
      />

      {/* Little gloved hands gripping the panel rim */}
      <rect
        x="11"
        y="71"
        width="18"
        height="13"
        rx="6.5"
        fill="var(--color-window-bg)"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
      />
      <rect
        x="67"
        y="71"
        width="18"
        height="13"
        rx="6.5"
        fill="var(--color-window-bg)"
        stroke="var(--color-text-primary)"
        strokeWidth="2.2"
      />
    </svg>
  );
}
