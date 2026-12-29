/**
 * Original cartoon mascot for the Battery Teardown Intelligence Platform:
 * a cheerful cylindrical battery-cell character wearing lab safety goggles,
 * peeking up playfully from the bottom-right corner of the Overview panel.
 */
export function Mascot({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="96"
      height="92"
      viewBox="0 0 96 92"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Orange positive terminal cap */}
      <rect
        x="36"
        y="6"
        width="24"
        height="11"
        rx="4"
        fill="#EB9D2A"
        stroke="#111827"
        strokeWidth="2.2"
      />
      <line
        x1="44"
        y1="11.5"
        x2="52"
        y2="11.5"
        stroke="#111827"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <line
        x1="48"
        y1="8.5"
        x2="48"
        y2="14.5"
        stroke="#111827"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Rounded cell body */}
      <path
        d="M21 26C21 19.3726 26.3726 14 33 14H63C69.6274 14 75 19.3726 75 26V90H21V26Z"
        fill="#D3DAC6"
        stroke="#111827"
        strokeWidth="2.2"
      />

      {/* Subtle top highlight stripe */}
      <rect x="27" y="21" width="42" height="7" rx="3.5" fill="#FDFDF8" opacity="0.65" />

      {/* Goggle strap */}
      <rect
        x="19"
        y="34"
        width="58"
        height="7"
        rx="3"
        fill="#65675E"
        stroke="#111827"
        strokeWidth="2"
      />

      {/* Left goggle lens */}
      <circle cx="37" cy="39" r="10.5" fill="#BAE6FD" stroke="#111827" strokeWidth="2.2" />
      <circle cx="38.5" cy="39.5" r="3.4" fill="#111827" />
      <circle cx="39.7" cy="38.1" r="1.2" fill="#FFFFFF" />

      {/* Right goggle lens */}
      <circle cx="59" cy="39" r="10.5" fill="#BAE6FD" stroke="#111827" strokeWidth="2.2" />
      <circle cx="60.5" cy="39.5" r="3.4" fill="#111827" />
      <circle cx="61.7" cy="38.1" r="1.2" fill="#FFFFFF" />

      {/* Goggle nose bridge */}
      <path d="M47.5 39H48.5" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />

      {/* Friendly smile */}
      <path
        d="M41.5 55.5C44.5 59.5 51.5 59.5 54.5 55.5"
        stroke="#111827"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Purple lab badge dot on chest */}
      <rect
        x="40"
        y="67"
        width="16"
        height="8"
        rx="4"
        fill="#B62AD9"
        stroke="#111827"
        strokeWidth="1.8"
      />

      {/* Little gloved hands peeking over the rim */}
      <rect
        x="11"
        y="74"
        width="18"
        height="13"
        rx="6.5"
        fill="#FDFDF8"
        stroke="#111827"
        strokeWidth="2.2"
      />
      <rect
        x="67"
        y="74"
        width="18"
        height="13"
        rx="6.5"
        fill="#FDFDF8"
        stroke="#111827"
        strokeWidth="2.2"
      />
    </svg>
  );
}
