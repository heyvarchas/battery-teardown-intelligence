import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import type { NavRoute, RouteId } from '../navigation/routes';

interface SectionPlaceholderPageProps {
  route: NavRoute;
}

const SECTION_ACCENTS: Record<RouteId, 'green' | 'aqua'> = {
  overview: 'green',
  'battery-catalogue': 'green',
  procedures: 'aqua',
  'teardown-sessions': 'aqua',
  incidents: 'aqua',
  analytics: 'aqua',
  evidence: 'aqua',
  activity: 'aqua',
  settings: 'green',
};

export function SectionPlaceholderPage({ route }: SectionPlaceholderPageProps) {
  const accent = SECTION_ACCENTS[route.id];

  return (
    <div>
      <PageHeader
        routeId={route.id}
        badgeText={route.emptyStatusLabel}
        title={route.label}
        description={route.summary}
        accent={accent}
      />

      <div className="page-container">
        <section>
          <div className="asymmetric-grid">
            <div className="span-8">
              <EmptyState
                headingLevel="h2"
                badgeVariant={accent}
                statusLabel={route.emptyStatusLabel}
                title={route.emptyTitle}
                description={route.emptyDescription}
              />
            </div>

            <div className="span-4 card card--large stack-4">
              <h2 className="type-heading-md">Section status</h2>
              <dl className="detail-list">
                <div className="detail-row">
                  <dt className="detail-term">Module</dt>
                  <dd className="detail-value">{route.label}</dd>
                </div>
                <div className="detail-row">
                  <dt className="detail-term">Status</dt>
                  <dd className="detail-value">{route.emptyStatusLabel}</dd>
                </div>
                <div className="detail-row">
                  <dt className="detail-term">Data connection</dt>
                  <dd className="detail-value">Pending</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
