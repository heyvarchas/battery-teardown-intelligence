/**
 * Original soft illustrated landscape in olive and sage greens over #D9DDCF.
 * Pure flat vector artwork positioned behind the retro desktop environment.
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
        {/* Soft stylized clouds */}
        <g fill="#EAEDE1">
          <rect x="140" y="120" width="132" height="28" rx="14" />
          <rect x="174" y="102" width="68" height="26" rx="13" />

          <rect x="1080" y="148" width="164" height="30" rx="15" />
          <rect x="1122" y="128" width="86" height="28" rx="14" />

          <rect x="640" y="96" width="112" height="22" rx="11" />
        </g>

        {/* Distant sage horizon hills */}
        <path
          d="M0 640 C 210 560, 420 575, 660 628 C 910 682, 1180 565, 1440 605 L 1440 900 L 0 900 Z"
          fill="#C6CDB7"
        />

        {/* Mid-ground olive ridge */}
        <path
          d="M0 710 C 260 645, 520 715, 810 668 C 1070 626, 1270 688, 1440 662 L 1440 900 L 0 900 Z"
          fill="#B4BE9F"
        />

        {/* Subtle geometric lab silhouette on far right hill */}
        <g fill="#A8B393">
          <rect x="1220" y="612" width="44" height="44" rx="4" />
          <rect x="1270" y="628" width="28" height="28" rx="4" />
          <rect x="1230" y="622" width="10" height="10" rx="2" fill="#D9DDCF" />
          <rect x="1246" y="622" width="10" height="10" rx="2" fill="#D9DDCF" />
        </g>

        {/* Foreground warm olive-sage meadow */}
        <path
          d="M0 785 C 320 742, 620 822, 980 765 C 1190 732, 1340 760, 1440 748 L 1440 900 L 0 900 Z"
          fill="#A2AF8B"
        />
      </svg>
    </div>
  );
}
