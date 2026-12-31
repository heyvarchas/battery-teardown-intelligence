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
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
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
          <rect
            x="3"
            y="4"
            width="26"
            height="5.5"
            rx="2"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <rect
            x="7"
            y="13"
            width="8"
            height="6"
            rx="1"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="18"
            y="13"
            width="7"
            height="6"
            rx="1"
            fill="var(--color-desktop-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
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
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <rect
            x="3"
            y="8"
            width="23"
            height="16"
            rx="3"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <rect
            x="26"
            y="12.5"
            width="3"
            height="7"
            rx="1"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <rect
            x="6.5"
            y="11.5"
            width="4.5"
            height="9"
            rx="1"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="13"
            y="11.5"
            width="4.5"
            height="9"
            rx="1"
            fill="var(--color-border-olive)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="19.5"
            y="11.5"
            width="3.5"
            height="9"
            rx="1"
            fill="var(--color-desktop-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
        </svg>
      );
    case 'procedures':
      return (
        <svg
          className="desktop-icon-glyph"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <rect
            x="6"
            y="5"
            width="20"
            height="23"
            rx="3"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <rect
            x="11"
            y="3"
            width="10"
            height="4.5"
            rx="1.5"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.6"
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
          <line
            x1="10"
            y1="18"
            x2="22"
            y2="18"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <line
            x1="10"
            y1="23"
            x2="17"
            y2="23"
            stroke="var(--color-text-secondary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'teardown-sessions':
      return (
        <svg
          className="desktop-icon-glyph"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M4 9C4 7.34315 5.34315 6 7 6H12.5L15 9H25C26.6569 9 28 10.3431 28 12V24C28 25.6569 26.6569 27 25 27H7C5.34315 27 4 25.6569 4 24V9Z"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <rect
            x="7"
            y="13"
            width="18"
            height="11"
            rx="1.5"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
          <line
            x1="11"
            y1="17"
            x2="21"
            y2="17"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <line
            x1="11"
            y1="20.5"
            x2="17"
            y2="20.5"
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
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M16 4L29 26H3L16 4Z"
            fill="var(--color-highlight-yellow)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <line
            x1="16"
            y1="12"
            x2="16"
            y2="19"
            stroke="var(--color-text-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="16" cy="22.5" r="1.4" fill="var(--color-text-primary)" />
        </svg>
      );
    case 'analytics':
      return (
        <svg
          className="desktop-icon-glyph"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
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
          <rect
            x="8"
            y="16"
            width="4"
            height="7"
            rx="1"
            fill="var(--color-desktop-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="14"
            y="12"
            width="4"
            height="11"
            rx="1"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <rect
            x="20"
            y="8.5"
            width="4"
            height="14.5"
            rx="1"
            fill="var(--color-border-olive)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
        </svg>
      );
    case 'evidence':
      return (
        <svg
          className="desktop-icon-glyph"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <rect
            x="4"
            y="6"
            width="24"
            height="20"
            rx="3"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <circle
            cx="11"
            cy="12"
            r="2.5"
            fill="var(--color-highlight-yellow)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.4"
          />
          <path
            d="M6.5 23L13 16.5L17.5 20.5L21 17L25.5 23H6.5Z"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'activity':
      return (
        <svg
          className="desktop-icon-glyph"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M16 5C11.58 5 8 8.58 8 13V18.5L5.5 22.5H26.5L24 18.5V13C24 8.58 20.42 5 16 5Z"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M13 22.5C13 24.43 14.34 26 16 26C17.66 26 19 24.43 19 22.5"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle
            cx="24"
            cy="9"
            r="3"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
        </svg>
      );
    case 'settings':
      return (
        <svg
          className="desktop-icon-glyph"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <rect
            x="4"
            y="5"
            width="24"
            height="22"
            rx="4"
            fill="var(--color-window-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
          />
          <line
            x1="9"
            y1="12"
            x2="23"
            y2="12"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle
            cx="13"
            cy="12"
            r="2.75"
            fill="var(--color-titlebar-bg)"
            stroke="var(--color-text-primary)"
            strokeWidth="1.5"
          />
          <line
            x1="9"
            y1="20"
            x2="23"
            y2="20"
            stroke="var(--color-text-primary)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle
            cx="19"
            cy="20"
            r="2.75"
            fill="var(--color-border-olive)"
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
