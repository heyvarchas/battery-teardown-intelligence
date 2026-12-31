import { ROLE_LABELS, type AnalyticsOverviewResponse } from '@battery-teardown/shared';
import { useEffect, useState } from 'react';

import { getAnalyticsOverview } from '../api/analytics';
import { listBatteries } from '../api/batteries';
import { listEvidence } from '../api/evidence';
import { listIncidents } from '../api/incidents';
import { listApprovedProcedures } from '../api/procedures';
import { listSessions } from '../api/sessions';
import { KpiCard } from '../components/analytics/AnalyticsCharts';
import { BrandWordmark } from '../components/BrandLogo';
import { ArrowRightIcon, RouteIcon } from '../components/Icons';
import { Mascot } from '../components/Mascot';
import { useAuth } from '../context/useAuth';
import { NAV_ROUTES, type RouteId } from '../navigation/routes';

interface OverviewPageProps {
  onNavigate: (routeId: RouteId) => void;
}

type OverviewTabId = 'operational' | 'modules' | 'status';

const OVERVIEW_TABS: readonly { id: OverviewTabId; label: string }[] = [
  { id: 'operational', label: 'Workspace Summary' },
  { id: 'modules', label: 'Workspace Modules' },
  { id: 'status', label: 'Workspace Status' },
];

interface RoleScopedSnapshot {
  batteryCount: number;
  approvedProcedureCount: number;
  sessionCount: number | null;
  incidentCount: number | null;
  evidenceCount: number;
}

export function OverviewPage({ onNavigate }: OverviewPageProps) {
  const [activeTab, setActiveTab] = useState<OverviewTabId>('operational');
  const { user, activeOrganization, isLoading: authLoading, can } = useAuth();

  const canReadAnalytics = can('analytics:read');
  const canReadSessions = can('sessions:manage') || can('sessions:execute');
  const canReadIncidents = can('incidents:manage') || can('incidents:report');
  const isDemoWorkspace = Boolean(activeOrganization?.isDemo);

  const [analyticsOverview, setAnalyticsOverview] = useState<AnalyticsOverviewResponse | null>(
    null,
  );
  const [roleSnapshot, setRoleSnapshot] = useState<RoleScopedSnapshot | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const workspaceModules = NAV_ROUTES.filter((route) => route.id !== 'overview');

  useEffect(() => {
    if (authLoading || !user || !activeOrganization) {
      setAnalyticsOverview(null);
      setRoleSnapshot(null);
      setSummaryLoading(false);
      setSummaryError(null);
      return;
    }

    const controller = new AbortController();
    setSummaryLoading(true);
    setSummaryError(null);

    if (canReadAnalytics) {
      const scope = isDemoWorkspace ? 'DEMO' : 'OPERATIONAL';
      void getAnalyticsOverview({ dataScope: scope }, controller.signal)
        .then((res) => {
          setAnalyticsOverview(res);
          setRoleSnapshot(null);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSummaryError('Unable to load live workspace summary metrics.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSummaryLoading(false);
          }
        });
    } else {
      void Promise.all([
        listBatteries('', controller.signal).catch(() => ({ items: [], total: 0 })),
        listApprovedProcedures('', controller.signal).catch(() => ({ items: [], total: 0 })),
        canReadSessions
          ? listSessions({}, controller.signal)
              .then((r) => r.total)
              .catch(() => 0)
          : Promise.resolve(null),
        canReadIncidents
          ? listIncidents({}, controller.signal)
              .then((r) => r.total)
              .catch(() => 0)
          : Promise.resolve(null),
        listEvidence({ storageStatus: 'ACTIVE', dataScope: 'ALL' }, controller.signal).catch(
          () => ({ items: [], total: 0 }),
        ),
      ])
        .then(([bats, procs, sesTotal, incTotal, evd]) => {
          setAnalyticsOverview(null);
          setRoleSnapshot({
            batteryCount: bats.total,
            approvedProcedureCount: procs.total,
            sessionCount: sesTotal,
            incidentCount: incTotal,
            evidenceCount: evd.total,
          });
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSummaryError('Unable to load workspace counts.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSummaryLoading(false);
          }
        });
    }

    return () => controller.abort();
  }, [
    authLoading,
    user,
    activeOrganization,
    canReadAnalytics,
    canReadSessions,
    canReadIncidents,
    isDemoWorkspace,
  ]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let targetIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      targetIndex = (index + 1) % OVERVIEW_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      targetIndex = (index - 1 + OVERVIEW_TABS.length) % OVERVIEW_TABS.length;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = OVERVIEW_TABS.length - 1;
    }

    if (targetIndex !== null) {
      event.preventDefault();
      const target = OVERVIEW_TABS[targetIndex];
      if (target) {
        setActiveTab(target.id);
        const targetEl = document.getElementById(`overview-tab-${target.id}`);
        targetEl?.focus();
        targetEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
  };

  return (
    <div className="overview-window-content">
      {/* Window Intro + Right Workspace Card */}
      <section className="overview-top-grid">
        <div className="overview-hero-copy stack-4">
          <div className="overview-brand-row">
            <BrandWordmark size="sm" />
            <span className="overview-brand-sep" aria-hidden="true">
              /
            </span>
            <span className="overview-workspace-context">
              Overview · {activeOrganization ? activeOrganization.organizationName : 'Workspace'}
            </span>
            {isDemoWorkspace ? <span className="demo-badge">DEMO</span> : null}
          </div>

          <h1 id="main-content" tabIndex={-1} className="overview-hero-title">
            <span className="overview-hero-brand">Tearbat</span>
            <span className="sr-only"> -- </span>
            <span className="overview-hero-descriptor">
              Battery Operations <mark className="highlight-yellow">Intelligence Platform</mark>
            </span>
          </h1>

          <p className="type-lead overview-hero-lead">
            Central workspace for{' '}
            <mark className="highlight-blue">battery operations intelligence</mark>, governed
            documentation procedures, teardown session logs, evidence traceability, and incident
            workflows.
          </p>
        </div>

        <aside className="setup-card stack-4" aria-label="Workspace readiness summary">
          <div className="setup-card-header">
            <h2 className="type-heading-sm">Workspace readiness</h2>
            <span className={isDemoWorkspace ? 'demo-badge' : 'badge-pill'}>
              {isDemoWorkspace ? 'Synthetic DEMO' : user ? 'Active' : 'Sign in'}
            </span>
          </div>

          <ul className="setup-checklist">
            <li className="setup-check-item">
              <span
                className={`setup-checkbox${user ? ' setup-checkbox--done' : ''}`}
                aria-hidden="true"
              >
                {user ? '✓' : ''}
              </span>
              <span className="setup-check-label">Workspace authentication &amp; RBAC</span>
              <span className="setup-status-note">
                {user ? user.roles.map((r) => ROLE_LABELS[r]).join(', ') : 'Signed out'}
              </span>
            </li>
            <li className="setup-check-item">
              <span
                className={`setup-checkbox${activeOrganization ? ' setup-checkbox--done' : ''}`}
                aria-hidden="true"
              >
                {activeOrganization ? '✓' : ''}
              </span>
              <span className="setup-check-label">Active tenant workspace</span>
              <span className="setup-status-note">
                {activeOrganization ? activeOrganization.organizationSlug : 'None'}
              </span>
            </li>
            <li className="setup-check-item">
              <span
                className={`setup-checkbox${analyticsOverview || roleSnapshot ? ' setup-checkbox--done' : ''}`}
                aria-hidden="true"
              >
                {analyticsOverview || roleSnapshot ? '✓' : ''}
              </span>
              <span className="setup-check-label">PostgreSQL data &amp; evidence APIs</span>
              <span className="setup-status-note">
                {user ? (summaryLoading ? 'Loading…' : 'Connected') : 'Sign in'}
              </span>
            </li>
          </ul>

          <div className="setup-actions">
            <a
              href="#/battery-catalogue"
              className="btn-3d btn-3d--primary"
              onClick={(event) => {
                event.preventDefault();
                onNavigate('battery-catalogue');
              }}
            >
              <span>Battery Catalogue</span>
            </a>
            {canReadAnalytics ? (
              <a
                href="#/analytics"
                className="btn-3d btn-3d--secondary"
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate('analytics');
                }}
              >
                <span>Analytics</span>
              </a>
            ) : (
              <a
                href="#/procedures"
                className="btn-3d btn-3d--secondary"
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate('procedures');
                }}
              >
                <span>Procedures</span>
              </a>
            )}
          </div>
        </aside>
      </section>

      {/* Vivid Purple Tabbed Panel with Peeking Tearbat Mascot */}
      <section className="purple-tabs-section">
        <div className="purple-tabs-header">
          <div role="tablist" aria-label="Overview sections" className="purple-tablist">
            {OVERVIEW_TABS.map((tab, index) => {
              const isSelected = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  id={`overview-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  className="purple-tab"
                  aria-selected={isSelected}
                  aria-controls={`overview-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={(event) => {
                    setActiveTab(tab.id);
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  }}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  <span className="purple-tab-label">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <Mascot className="mascot-peeker" />
        </div>

        <div
          id={`overview-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`overview-tab-${activeTab}`}
          className="purple-tabpanel"
        >
          <div className="purple-tabpanel-content">
            {activeTab === 'operational' ? (
              <div className="stack-4">
                {authLoading || summaryLoading ? (
                  <p className="type-small" role="status" aria-busy="true">
                    Loading live workspace summary...
                  </p>
                ) : !user ? (
                  <div className="stack-3">
                    <div>
                      <span className="badge-pill">Authentication required</span>
                    </div>
                    <h2 className="type-heading-md">Sign in to inspect workspace activity</h2>
                    <p className="type-body">
                      Authenticate in Settings to view organization-scoped battery specifications,
                      governed procedures, teardown sessions, evidence files, and incidents.
                    </p>
                    <div>
                      <a
                        href="#/settings"
                        className="btn-3d btn-3d--primary btn-3d--sm"
                        onClick={(event) => {
                          event.preventDefault();
                          onNavigate('settings');
                        }}
                      >
                        Sign in / Switch workspace
                      </a>
                    </div>
                  </div>
                ) : summaryError ? (
                  <div role="alert" className="catalogue-alert">
                    {summaryError}
                  </div>
                ) : analyticsOverview ? (
                  <div className="stack-4">
                    <div className="catalogue-badge-row">
                      {isDemoWorkspace ? <span className="demo-badge">DEMO</span> : null}
                      <span className="badge-pill">
                        {activeOrganization?.organizationName ?? 'Active workspace'}
                      </span>
                      <span className="badge-pill">
                        Scope:{' '}
                        {isDemoWorkspace ? 'Synthetic DEMO dataset' : 'Operational records only'}
                      </span>
                    </div>

                    {isDemoWorkspace ? (
                      <div className="demo-notice" role="note">
                        <strong>Synthetic DEMO workspace:</strong> All VoltWorks figures below
                        reflect synthetic demonstration records only and do not represent live
                        facility performance.
                      </div>
                    ) : null}

                    <div className="analytics-kpi-grid">
                      <KpiCard
                        label="Battery packs"
                        value={analyticsOverview.batteries.totalBatteryPacks}
                        subtext={`${analyticsOverview.batteries.manufacturerCount} manufacturers`}
                      />
                      <KpiCard
                        label="Procedures"
                        value={analyticsOverview.procedures.totalProcedures}
                        subtext={`${analyticsOverview.procedures.approvedVersionsCount} approved · ${analyticsOverview.procedures.inReviewVersionsCount} in review`}
                      />
                      <KpiCard
                        label="Teardown sessions"
                        value={analyticsOverview.sessions.totalSessions}
                        subtext={`${analyticsOverview.sessions.completedCount} completed · ${analyticsOverview.sessions.activeCount} active`}
                      />
                      <KpiCard
                        label="Evidence records"
                        value={analyticsOverview.evidence.totalEvidence}
                        subtext={`${analyticsOverview.evidence.totalActiveAssociations} active links`}
                      />
                      <KpiCard
                        label="Incidents"
                        value={analyticsOverview.incidents.totalIncidents}
                        subtext={`${analyticsOverview.incidents.openCount} open/active · ${analyticsOverview.incidents.highOrCriticalCount} high/critical`}
                      />
                    </div>
                  </div>
                ) : roleSnapshot ? (
                  <div className="stack-4">
                    <div className="catalogue-badge-row">
                      {isDemoWorkspace ? <span className="demo-badge">DEMO</span> : null}
                      <span className="badge-pill">
                        {activeOrganization?.organizationName ?? 'Active workspace'}
                      </span>
                      <span className="badge-pill">Role-scoped summary</span>
                    </div>

                    <div className="analytics-kpi-grid">
                      <KpiCard
                        label="Battery packs"
                        value={roleSnapshot.batteryCount}
                        subtext="Catalogue entries in workspace"
                      />
                      <KpiCard
                        label="Approved procedures"
                        value={roleSnapshot.approvedProcedureCount}
                        subtext="Integrity-verified active versions"
                      />
                      {roleSnapshot.sessionCount !== null ? (
                        <KpiCard
                          label="Assigned sessions"
                          value={roleSnapshot.sessionCount}
                          subtext="Visible to your role"
                        />
                      ) : null}
                      {roleSnapshot.incidentCount !== null ? (
                        <KpiCard
                          label="Accessible incidents"
                          value={roleSnapshot.incidentCount}
                          subtext="Reported or assigned to you"
                        />
                      ) : null}
                      <KpiCard
                        label="Authorized evidence"
                        value={roleSnapshot.evidenceCount}
                        subtext="Active accessible files"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {activeTab === 'modules' ? (
              <div className="stack-4">
                <h2 className="type-heading-md">Workspace modules</h2>
                <ul className="tab-module-grid" role="list">
                  {workspaceModules.map((module) => (
                    <li key={module.id}>
                      <a
                        href={`#/${module.id}`}
                        className="tab-module-link"
                        onClick={(event) => {
                          event.preventDefault();
                          onNavigate(module.id);
                        }}
                      >
                        <div className="tab-module-head">
                          <span className="overview-brand-row">
                            <RouteIcon routeId={module.id} />
                            <strong className="type-label">{module.label}</strong>
                          </span>
                          <ArrowRightIcon />
                        </div>
                        <p className="type-small">{module.summary}</p>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {activeTab === 'status' ? (
              <div className="stack-4">
                <h2 className="type-heading-md">Workspace readiness</h2>
                <dl className="detail-list">
                  <div className="detail-row">
                    <dt className="detail-term">Active organization</dt>
                    <dd className="detail-value">
                      {activeOrganization
                        ? `${activeOrganization.organizationName} (${activeOrganization.organizationSlug})`
                        : 'Not selected'}
                    </dd>
                  </div>
                  <div className="detail-row">
                    <dt className="detail-term">Workspace classification</dt>
                    <dd className="detail-value">
                      {activeOrganization
                        ? activeOrganization.isDemo
                          ? 'Synthetic DEMO workspace (non-operational)'
                          : 'Operational workspace'
                        : 'Unavailable while signed out'}
                    </dd>
                  </div>
                  <div className="detail-row">
                    <dt className="detail-term">API &amp; PostgreSQL</dt>
                    <dd className="detail-value">
                      {user ? 'Connected (organization-scoped)' : 'Sign in to connect'}
                    </dd>
                  </div>
                  <div className="detail-row">
                    <dt className="detail-term">Authentication</dt>
                    <dd className="detail-value">
                      {user
                        ? `${user.displayName} (${user.roles.map((r) => ROLE_LABELS[r]).join(', ')})`
                        : 'Signed out'}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
