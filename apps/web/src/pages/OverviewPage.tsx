import { ROLE_LABELS } from '@battery-teardown/shared';
import { useState } from 'react';

import { BrandLogo } from '../components/BrandLogo';
import { ArrowRightIcon, RouteIcon } from '../components/Icons';
import { Mascot } from '../components/Mascot';
import { useAuth } from '../context/useAuth';
import { getRouteById, NAV_ROUTES, type RouteId } from '../navigation/routes';

interface OverviewPageProps {
  onNavigate: (routeId: RouteId) => void;
}

type OverviewTabId = 'operational' | 'modules' | 'status';

const OVERVIEW_TABS: readonly { id: OverviewTabId; label: string }[] = [
  { id: 'operational', label: 'Operational Data' },
  { id: 'modules', label: 'Workspace Modules' },
  { id: 'status', label: 'Workspace Status' },
];

export function OverviewPage({ onNavigate }: OverviewPageProps) {
  const [activeTab, setActiveTab] = useState<OverviewTabId>('operational');
  const { user } = useAuth();
  const overviewRoute = getRouteById('overview');
  const workspaceModules = NAV_ROUTES.filter((route) => route.id !== 'overview');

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
        document.getElementById(`overview-tab-${target.id}`)?.focus();
      }
    }
  };

  return (
    <div className="overview-window-content">
      {/* Window Intro + Right "Set Up" Checklist Card */}
      <section className="overview-top-grid">
        <div className="stack-4">
          <div className="overview-brand-row">
            <span className="overview-brand-badge">
              <BrandLogo size={16} />
            </span>
            <span className="type-label">Overview · Workspace</span>
          </div>

          <h1 id="main-content" tabIndex={-1} className="type-heading">
            Battery Teardown <mark className="highlight-yellow">Intelligence Platform</mark>
          </h1>

          <p className="type-lead">
            Central workspace for structuring{' '}
            <mark className="highlight-blue">battery teardown intelligence</mark>, engineering
            procedures, disassembly records, and safety incident logs.
          </p>
        </div>

        <aside className="setup-card stack-4" aria-label="Workspace setup checklist">
          <div className="setup-card-header">
            <h2 className="type-heading-sm">Workspace setup</h2>
            <span className="badge-pill">Foundation</span>
          </div>

          <ul className="setup-checklist">
            <li className="setup-check-item">
              <span className="setup-checkbox setup-checkbox--done" aria-hidden="true">
                ✓
              </span>
              <span>Platform shell ready</span>
              <span className="setup-status-note">Done</span>
            </li>
            <li className="setup-check-item">
              <span className="setup-checkbox setup-checkbox--done" aria-hidden="true">
                ✓
              </span>
              <span>Battery catalogue API &amp; database</span>
              <span className="setup-status-note">Ready</span>
            </li>
            <li className="setup-check-item">
              <span
                className={`setup-checkbox${user ? ' setup-checkbox--done' : ''}`}
                aria-hidden="true"
              >
                {user ? '✓' : ''}
              </span>
              <span>Workspace authentication &amp; RBAC</span>
              <span className="setup-status-note">{user ? 'Signed in' : 'Sign in'}</span>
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
          </div>
        </aside>
      </section>

      {/* Vivid Purple Tabbed Panel with Peeking Cartoon Mascot */}
      <section className="purple-tabs-section">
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
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          id={`overview-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`overview-tab-${activeTab}`}
          className="purple-tabpanel"
        >
          <div className="purple-tabpanel-content">
            {activeTab === 'operational' ? (
              <div className="stack-3">
                <div>
                  <span className="badge-pill">{overviewRoute.emptyStatusLabel}</span>
                </div>
                <h2 className="type-heading-md">{overviewRoute.emptyTitle}</h2>
                <p className="type-body">{overviewRoute.emptyDescription}</p>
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
                    <dt className="detail-term">Environment</dt>
                    <dd className="detail-value">Foundation</dd>
                  </div>
                  <div className="detail-row">
                    <dt className="detail-term">Data sources</dt>
                    <dd className="detail-value">Not connected</dd>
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

          <Mascot className="mascot-peeker" />
        </div>
      </section>
    </div>
  );
}
