import type { RouteId } from '../navigation/routes';
import { RouteIcon } from './Icons';

interface PageHeaderProps {
  routeId: RouteId;
  badgeText: string;
  title: string;
  description: string;
  accent?: 'green' | 'aqua';
}

export function PageHeader({
  routeId,
  badgeText,
  title,
  description,
  accent = 'green',
}: PageHeaderProps) {
  const iconClass =
    accent === 'aqua' ? 'icon-circle icon-circle--aqua' : 'icon-circle icon-circle--green';
  const badgeClass =
    accent === 'aqua' ? 'badge-pill badge-pill--aqua' : 'badge-pill badge-pill--green';

  return (
    <header className="section-header">
      <div className="page-container">
        <div className="section-header-card stack-5">
          <div className="pill-actions">
            <span className={iconClass}>
              <RouteIcon routeId={routeId} />
            </span>
            <span className={badgeClass}>{badgeText}</span>
          </div>

          <div className="stack-3">
            <h1 id="main-content" tabIndex={-1} className="type-page-title">
              {title}
            </h1>
            <p className="type-lead">{description}</p>
          </div>
        </div>
      </div>
    </header>
  );
}
