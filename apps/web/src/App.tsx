import { useCallback, useEffect, useState } from 'react';

import { AppShell } from './components/AppShell';
import { getRouteById, resolveRouteFromHash, type RouteId } from './navigation/routes';
import { OverviewPage } from './pages/OverviewPage';
import { SectionPlaceholderPage } from './pages/SectionPlaceholderPage';

export function App() {
  const [activeRoute, setActiveRoute] = useState<RouteId>(() =>
    resolveRouteFromHash(window.location.hash),
  );

  const navigate = useCallback((routeId: RouteId) => {
    setActiveRoute(routeId);
    const nextHash = `#/${routeId}`;
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, '', nextHash);
    }
  }, []);

  useEffect(() => {
    const syncRouteFromLocation = () => {
      setActiveRoute(resolveRouteFromHash(window.location.hash));
    };

    window.addEventListener('hashchange', syncRouteFromLocation);
    window.addEventListener('popstate', syncRouteFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncRouteFromLocation);
      window.removeEventListener('popstate', syncRouteFromLocation);
    };
  }, []);

  const currentRoute = getRouteById(activeRoute);

  useEffect(() => {
    document.title = `${currentRoute.label} | Battery Teardown Intelligence Platform`;
  }, [currentRoute.label]);

  return (
    <AppShell activeRoute={activeRoute} onNavigate={navigate}>
      {activeRoute === 'overview' ? (
        <OverviewPage onNavigate={navigate} />
      ) : (
        <SectionPlaceholderPage route={currentRoute} />
      )}
    </AppShell>
  );
}
