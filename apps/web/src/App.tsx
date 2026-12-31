import { useCallback, useEffect, useState } from 'react';

import { AppShell } from './components/AppShell';
import { AuthProvider } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { useAuth } from './context/useAuth';
import { getRouteById, resolveRouteFromHash, type RouteId } from './navigation/routes';
import { ActivityCenterPage } from './pages/ActivityCenterPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { BatteryCataloguePage } from './pages/BatteryCataloguePage';
import { EvidencePage } from './pages/EvidencePage';
import { IncidentsPage } from './pages/IncidentsPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProceduresPage } from './pages/ProceduresPage';
import { SectionPlaceholderPage } from './pages/SectionPlaceholderPage';
import { SettingsPage } from './pages/SettingsPage';
import { TeardownSessionsPage } from './pages/TeardownSessionsPage';

function WorkspaceApp() {
  const { activeOrganization } = useAuth();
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
  const orgKey = activeOrganization?.organizationId ?? 'no-org';

  useEffect(() => {
    document.title =
      activeRoute === 'overview'
        ? `${currentRoute.label} | Tearbat -- Battery Operations Intelligence Platform`
        : `${currentRoute.label} | Tearbat`;
  }, [activeRoute, currentRoute.label]);

  return (
    <AppShell activeRoute={activeRoute} onNavigate={navigate}>
      <div key={orgKey}>
        {activeRoute === 'overview' ? (
          <OverviewPage onNavigate={navigate} />
        ) : activeRoute === 'battery-catalogue' ? (
          <BatteryCataloguePage onNavigate={navigate} />
        ) : activeRoute === 'procedures' ? (
          <ProceduresPage onNavigate={navigate} />
        ) : activeRoute === 'teardown-sessions' ? (
          <TeardownSessionsPage onNavigate={navigate} />
        ) : activeRoute === 'incidents' ? (
          <IncidentsPage onNavigate={navigate} />
        ) : activeRoute === 'analytics' ? (
          <AnalyticsPage onNavigate={navigate} />
        ) : activeRoute === 'evidence' ? (
          <EvidencePage onNavigate={navigate} />
        ) : activeRoute === 'activity' ? (
          <ActivityCenterPage onNavigate={navigate} />
        ) : activeRoute === 'settings' ? (
          <SettingsPage />
        ) : (
          <SectionPlaceholderPage route={currentRoute} />
        )}
      </div>
    </AppShell>
  );
}

export function App() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <WorkspaceApp />
      </NotificationProvider>
    </AuthProvider>
  );
}
