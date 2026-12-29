import { NAV_ROUTES, type RouteId } from '../navigation/routes';
import { RouteIcon } from './Icons';

interface NavListProps {
  activeRoute: RouteId;
  onSelect: (routeId: RouteId) => void;
  variant: 'desktop' | 'mobile';
}

export function NavList({ activeRoute, onSelect, variant }: NavListProps) {
  const listClass =
    variant === 'desktop' ? 'nav-list nav-list--desktop' : 'nav-list nav-list--mobile';
  const linkClass =
    variant === 'desktop' ? 'nav-link nav-link--desktop' : 'nav-link nav-link--mobile';

  return (
    <ul className={listClass}>
      {NAV_ROUTES.map((route) => {
        const isCurrent = route.id === activeRoute;
        return (
          <li key={route.id}>
            <a
              href={`#/${route.id}`}
              className={linkClass}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                onSelect(route.id);
              }}
            >
              {variant === 'mobile' ? (
                <RouteIcon routeId={route.id} className="nav-link-icon" />
              ) : null}
              <span>{route.label}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
