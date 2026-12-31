/**
 * Rich, layered retro-illustrated green desktop wallpaper for Tearbat.
 * Deep forest, olive, and sage hills with stylized trees, clouds, a warm horizon sun,
 * and subtle teardown-lab & wind-turbine details so bright #FDFDF8 windows pop cleanly.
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
        {/* Rich forest-sage sky */}
        <rect x="0" y="0" width="1440" height="900" fill="var(--color-wallpaper-sky)" />

        {/* Warm mid-horizon atmospheric band */}
        <path
          d="M0 320 C 320 290, 680 350, 1060 308 C 1240 288, 1360 300, 1440 310 L 1440 900 L 0 900 Z"
          fill="var(--color-wallpaper-sky-band)"
        />

        {/* Warm retro sun peeking near left-upper horizon */}
        <circle cx="240" cy="245" r="46" fill="var(--color-wallpaper-sun)" opacity="0.88" />
        <circle cx="240" cy="245" r="64" fill="var(--color-wallpaper-sun)" opacity="0.16" />

        {/* Layered flat-vector clouds */}
        <g fill="var(--color-wallpaper-cloud)" opacity="0.32">
          <rect x="115" y="132" width="156" height="28" rx="14" />
          <rect x="155" y="112" width="84" height="28" rx="14" />

          <rect x="520" y="96" width="136" height="24" rx="12" />
          <rect x="556" y="80" width="66" height="22" rx="11" />

          <rect x="1040" y="152" width="188" height="30" rx="15" />
          <rect x="1088" y="130" width="96" height="28" rx="14" />

          <rect x="1280" y="236" width="114" height="22" rx="11" />
        </g>

        {/* Distant deep-sage mountain ridge */}
        <path
          d="M0 535 C 180 462, 390 482, 610 532 C 840 584, 1080 448, 1310 492 C 1370 504, 1412 512, 1440 518 L 1440 900 L 0 900 Z"
          fill="var(--color-wallpaper-hill-far)"
        />

        {/* Subtle distant wind turbine & battery-lab workshop silhouette on right ridge */}
        <g fill="var(--color-wallpaper-structure)">
          {/* Wind turbine */}
          <rect x="1158" y="424" width="4" height="68" rx="2" />
          <circle cx="1160" cy="424" r="4" />
          <path d="M1160 424 L1144 402 L1149 400 L1162 422 Z" />
          <path d="M1160 424 L1184 416 L1185 421 L1161 426 Z" />
          <path d="M1160 424 L1153 449 L1149 447 L1158 424 Z" />

          {/* Lab workshop & annex */}
          <rect x="1210" y="468" width="58" height="44" rx="4" />
          <polygon points="1206,468 1239,446 1272,468" />
          <rect x="1274" y="482" width="38" height="30" rx="4" />
          <rect x="1294" y="464" width="10" height="20" rx="2" />

          {/* Warm lit workshop windows */}
          <rect
            x="1222"
            y="479"
            width="11"
            height="11"
            rx="2"
            fill="var(--color-wallpaper-sun)"
            opacity="0.82"
          />
          <rect
            x="1241"
            y="479"
            width="11"
            height="11"
            rx="2"
            fill="var(--color-wallpaper-sun)"
            opacity="0.82"
          />
          <rect
            x="1284"
            y="491"
            width="9"
            height="9"
            rx="2"
            fill="var(--color-wallpaper-sun)"
            opacity="0.72"
          />
        </g>

        {/* Distant treeline along left far ridge */}
        <g fill="var(--color-wallpaper-tree-mid)">
          <circle cx="98" cy="492" r="24" />
          <circle cx="132" cy="482" r="28" />
          <circle cx="168" cy="494" r="22" />
          <circle cx="294" cy="494" r="20" />
          <circle cx="322" cy="498" r="16" />
        </g>

        {/* Mid-ground rolling olive-forest hills */}
        <path
          d="M0 642 C 250 568, 490 658, 780 612 C 1030 572, 1230 634, 1440 598 L 1440 900 L 0 900 Z"
          fill="var(--color-wallpaper-hill-mid)"
        />

        {/* Gentle winding olive hillside trail */}
        <path
          d="M1190 626 C 1100 662, 1020 692, 955 752 L 1018 756 C 1068 704, 1138 666, 1222 630 Z"
          fill="var(--color-wallpaper-path)"
          opacity="0.55"
        />

        {/* Mid-ground stylized pine & rounded woodland clusters (left & right edges) */}
        <g>
          {/* Left pine trio */}
          <rect
            x="66"
            y="612"
            width="8"
            height="32"
            rx="3"
            fill="var(--color-wallpaper-tree-dark)"
          />
          <polygon points="70,540 44,606 96,606" fill="var(--color-wallpaper-tree-light)" />
          <polygon points="70,566 40,624 100,624" fill="var(--color-wallpaper-tree-mid)" />

          <rect
            x="130"
            y="630"
            width="7"
            height="28"
            rx="3"
            fill="var(--color-wallpaper-tree-dark)"
          />
          <circle cx="134" cy="604" r="28" fill="var(--color-wallpaper-foliage-accent)" />
          <circle cx="144" cy="614" r="20" fill="var(--color-wallpaper-tree-light)" />

          <rect
            x="194"
            y="646"
            width="6"
            height="22"
            rx="3"
            fill="var(--color-wallpaper-tree-dark)"
          />
          <polygon points="197,594 178,650 216,650" fill="var(--color-wallpaper-tree-light)" />

          {/* Right woodland cluster */}
          <rect
            x="1256"
            y="622"
            width="7"
            height="30"
            rx="3"
            fill="var(--color-wallpaper-tree-dark)"
          />
          <polygon points="1260,552 1236,614 1284,614" fill="var(--color-wallpaper-tree-light)" />
          <polygon points="1260,578 1232,634 1288,634" fill="var(--color-wallpaper-tree-mid)" />

          <rect
            x="1334"
            y="606"
            width="9"
            height="38"
            rx="3"
            fill="var(--color-wallpaper-tree-dark)"
          />
          <circle cx="1338" cy="576" r="34" fill="var(--color-wallpaper-foliage-accent)" />
          <circle cx="1352" cy="590" r="24" fill="var(--color-wallpaper-tree-light)" />

          <rect
            x="1396"
            y="632"
            width="7"
            height="26"
            rx="3"
            fill="var(--color-wallpaper-tree-dark)"
          />
          <polygon points="1400,576 1380,636 1420,636" fill="var(--color-wallpaper-tree-light)" />
        </g>

        {/* Foreground deep forest-green meadow */}
        <path
          d="M0 756 C 310 704, 620 792, 970 738 C 1180 706, 1340 738, 1440 724 L 1440 900 L 0 900 Z"
          fill="var(--color-wallpaper-hill-near)"
        />

        {/* Foreground stylized bushes & grass tufts for layered retro depth */}
        <g fill="var(--color-wallpaper-tree-dark)">
          <circle cx="48" cy="792" r="42" />
          <circle cx="102" cy="808" r="32" />
          <circle cx="156" cy="826" r="26" />

          <circle cx="1306" cy="810" r="34" />
          <circle cx="1364" cy="792" r="44" />
          <circle cx="1420" cy="808" r="36" />
        </g>

        <g fill="var(--color-wallpaper-tree-light)" opacity="0.65">
          <circle cx="76" cy="812" r="22" />
          <circle cx="242" cy="844" r="18" />
          <circle cx="268" cy="852" r="14" />
          <circle cx="1186" cy="848" r="20" />
          <circle cx="1216" cy="854" r="15" />
          <circle cx="1338" cy="814" r="24" />
        </g>
      </svg>
    </div>
  );
}
