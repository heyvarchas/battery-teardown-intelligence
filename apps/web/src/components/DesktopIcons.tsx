import { NAV_ROUTES, type RouteId } from '../navigation/routes';

interface DesktopIconsProps {
  side: 'left' | 'right';
  activeRoute: RouteId;
  onSelect: (routeId: RouteId) => void;
}

const LEFT_ROUTES: readonly RouteId[] = ['overview', 'battery-catalogue', 'procedures', 'evidence'];
const RIGHT_ROUTES: readonly RouteId[] = [
  'teardown-sessions',
  'incidents',
  'analytics',
  'activity',
  'settings',
];

function DesktopPictogram({ routeId }: { routeId: RouteId }) {
  switch (routeId) {
    case 'overview':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Retro monitor casing */}
          <rect
            x="3"
            y="4"
            width="26"
            height="19"
            rx="3"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Sage title bar */}
          <rect
            x="3"
            y="4"
            width="26"
            height="5"
            rx="2"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Colourful app tiles on screen */}
          <rect
            x="6.5"
            y="12"
            width="8.5"
            height="7.5"
            rx="1.25"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="17.5"
            y="12"
            width="8"
            height="7.5"
            rx="1.25"
            fill="var(--color-icon-sky)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          {/* Monitor stand */}
          <path
            d="M12 23V27M20 23V27M9 27H23"
            stroke="var(--color-window-bg)"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M12 23V27M20 23V27M9 27H23"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'battery-catalogue':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Battery pack casing */}
          <rect
            x="3"
            y="7.5"
            width="23"
            height="17"
            rx="3.25"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Positive terminal cap */}
          <rect
            x="26"
            y="12"
            width="3.25"
            height="8"
            rx="1.25"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Three colourful charge cells */}
          <rect
            x="6.25"
            y="11"
            width="4.5"
            height="10"
            rx="1"
            fill="var(--color-icon-olive)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="12.5"
            y="11"
            width="4.5"
            height="10"
            rx="1"
            fill="var(--color-icon-yellow)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="18.75"
            y="11"
            width="4.25"
            height="10"
            rx="1"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
        </svg>
      );
    case 'procedures':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Warm clipboard backing */}
          <rect
            x="5"
            y="5"
            width="22"
            height="24"
            rx="3.25"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Paper sheet */}
          <rect
            x="8"
            y="8"
            width="16"
            height="18"
            rx="1.5"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          {/* Top metal clip */}
          <rect
            x="11"
            y="2.75"
            width="10"
            height="4.75"
            rx="1.5"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.6"
          />
          {/* Checklist rows with mint-teal check squares */}
          <rect
            x="10.5"
            y="11.5"
            width="3.25"
            height="3.25"
            rx="0.75"
            fill="var(--color-icon-teal)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.2"
          />
          <line
            x1="15.75"
            y1="13.1"
            x2="21.5"
            y2="13.1"
            stroke="var(--color-text-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <rect
            x="10.5"
            y="16.75"
            width="3.25"
            height="3.25"
            rx="0.75"
            fill="var(--color-icon-teal)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.2"
          />
          <line
            x1="15.75"
            y1="18.4"
            x2="21.5"
            y2="18.4"
            stroke="var(--color-text-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <line
            x1="10.5"
            y1="23"
            x2="18.5"
            y2="23"
            stroke="var(--color-text-secondary)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'teardown-sessions':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Classic retro amber OS folder */}
          <path
            d="M4 9C4 7.34315 5.34315 6 7 6H12.5L15 9H25C26.6569 9 28 10.3431 28 12V24C28 25.6569 26.6569 27 25 27H7C5.34315 27 4 25.6569 4 24V9Z"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Crisp log sheet tucked inside folder */}
          <rect
            x="7"
            y="12.5"
            width="18"
            height="11.5"
            rx="1.5"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
          {/* Teal accent bar & log lines */}
          <rect x="9.5" y="15" width="4.5" height="6.5" rx="0.75" fill="var(--color-icon-teal)" />
          <line
            x1="16"
            y1="16.75"
            x2="22.5"
            y2="16.75"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <line
            x1="16"
            y1="20"
            x2="20.5"
            y2="20"
            stroke="var(--color-text-secondary)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'incidents':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Bright retro sunflower hazard triangle */}
          <path
            d="M16 4L29 26.5H3L16 4Z"
            fill="var(--color-icon-yellow)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          {/* Warm coral inner accent badge */}
          <path
            d="M16 8.5L25 24H7L16 8.5Z"
            fill="var(--color-icon-coral)"
            opacity="0.28"
            strokeLinejoin="round"
          />
          <line
            x1="16"
            y1="12.5"
            x2="16"
            y2="19.25"
            stroke="var(--color-text-primary)"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <circle cx="16" cy="22.75" r="1.5" fill="var(--color-text-primary)" />
        </svg>
      );
    case 'analytics':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Chart app card */}
          <rect
            x="4"
            y="5"
            width="24"
            height="22"
            rx="3.5"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Three colourful data bars */}
          <rect
            x="7.5"
            y="16"
            width="4.5"
            height="7.5"
            rx="1"
            fill="var(--color-icon-sky)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="13.75"
            y="12"
            width="4.5"
            height="11.5"
            rx="1"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="20"
            y="8.5"
            width="4.5"
            height="15"
            rx="1"
            fill="var(--color-icon-olive)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
        </svg>
      );
    case 'evidence':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Polaroid / framed photo */}
          <rect
            x="4"
            y="5.5"
            width="24"
            height="21"
            rx="3"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Sky-blue photo backdrop */}
          <rect
            x="6.5"
            y="8"
            width="19"
            height="14.5"
            rx="1.25"
            fill="var(--color-icon-sky)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.3"
          />
          {/* Sunflower sun */}
          <circle
            cx="11.5"
            cy="12.5"
            r="2.4"
            fill="var(--color-icon-yellow)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.3"
          />
          {/* Lush olive landscape hills */}
          <path
            d="M6.5 22.5L13 16.5L17.5 20L21 16.75L25.5 22.5H6.5Z"
            fill="var(--color-icon-olive)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'activity':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Cheerful sunflower brass bell */}
          <path
            d="M16 5C11.58 5 8 8.58 8 13V18.5L5.5 22.5H26.5L24 18.5V13C24 8.58 20.42 5 16 5Z"
            fill="var(--color-icon-yellow)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          {/* Bell clapper */}
          <path
            d="M13 22.5C13 24.43 14.34 26 16 26C17.66 26 19 24.43 19 22.5"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          {/* Coral notification pip */}
          <circle
            cx="24"
            cy="9"
            r="3.5"
            fill="var(--color-icon-coral)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
        </svg>
      );
    case 'settings':
      return (
        <svg
          className="desktop-icon-glyph"
          width="36"
          height="36"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          {/* Retro control panel housing */}
          <rect
            x="4"
            y="5"
            width="24"
            height="22"
            rx="4"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          {/* Cream inner switchboard */}
          <rect
            x="7"
            y="8"
            width="18"
            height="16"
            rx="2"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.3"
          />
          <line
            x1="10"
            y1="13"
            x2="22"
            y2="13"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle
            cx="13.5"
            cy="13"
            r="2.75"
            fill="var(--color-icon-sky)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
          <line
            x1="10"
            y1="19.5"
            x2="22"
            y2="19.5"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle
            cx="18.5"
            cy="19.5"
            r="2.75"
            fill="var(--color-icon-amber)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
        </svg>
      );
  }
}

export function DesktopIcons({ side, activeRoute, onSelect }: DesktopIconsProps) {
  const routeIds = side === 'left' ? LEFT_ROUTES : RIGHT_ROUTES;
  const routes = routeIds
    .map((id) => NAV_ROUTES.find((route) => route.id === id))
    .filter((route): route is (typeof NAV_ROUTES)[number] => Boolean(route));

  return (
    <nav
      className={`desktop-icon-rail desktop-icon-rail--${side}`}
      aria-label={side === 'left' ? 'Desktop shortcuts left' : 'Desktop shortcuts right'}
    >
      <ul className="desktop-icon-list">
        {routes.map((route) => {
          const isCurrent = route.id === activeRoute;
          return (
            <li key={route.id}>
              <a
                href={`#/${route.id}`}
                className="desktop-icon"
                aria-current={isCurrent ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onSelect(route.id);
                }}
              >
                <span className="desktop-icon-frame">
                  <DesktopPictogram routeId={route.id} />
                </span>
                <span className="desktop-icon-label">{route.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
