/**
 * Subtle flat-vector landscape backdrop for the Tearbat retro desktop.
 * Built strictly from the centralised structural palette (#EEEFE9, #FDFDF8, #D3DAC6, #B8C2A5)
 * so the desktop canvas stays calm and cohesive without competing green shades.
 */
export function DesktopBackdrop() {
  return (
    <div className="desktop-backdrop" aria-hidden="true">
      <svg
        className="desktop-backdrop-svg"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMax slice"
        fill="none"
        focusable="false"
      >
        {/* Soft stylized clouds in window cream */}
        <g fill="var(--color-desktop-cloud)" opacity="0.82">
          <rect x="140" y="116" width="132" height="26" rx="13" />
          <rect x="174" y="98" width="68" height="24" rx="12" />

          <rect x="1080" y="146" width="164" height="28" rx="14" />
          <rect x="1122" y="126" width="86" height="26" rx="13" />

          <rect x="640" y="94" width="112" height="22" rx="11" />
        </g>

        {/* Distant structural sage horizon */}
        <path
          d="M0 660 C 240 595, 480 612, 720 652 C 970 694, 1210 604, 1440 636 L 1440 900 L 0 900 Z"
          fill="var(--color-desktop-hill-far)"
          opacity="0.72"
        />

        {/* Subtle geometric teardown lab silhouette on right ridge */}
        <g fill="var(--color-desktop-hill-near)" opacity="0.7">
          <rect x="1220" y="636" width="44" height="44" rx="4" />
          <rect x="1270" y="652" width="28" height="28" rx="4" />
          <rect x="1230" y="646" width="10" height="10" rx="2" fill="var(--color-desktop-bg)" />
          <rect x="1246" y="646" width="10" height="10" rx="2" fill="var(--color-desktop-bg)" />
        </g>

        {/* Foreground structural olive meadow */}
        <path
          d="M0 778 C 330 738, 630 812, 980 760 C 1190 730, 1340 756, 1440 746 L 1440 900 L 0 900 Z"
          fill="var(--color-desktop-hill-near)"
          opacity="0.52"
        />
      </svg>
    </div>
  );
}
