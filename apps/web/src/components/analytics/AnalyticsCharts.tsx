export interface BarItem {
  key: string;
  label: string;
  value: number;
  tone?: 'orange' | 'purple' | 'olive' | 'danger' | 'blue';
}

interface KpiCardProps {
  label: string;
  value: string | number;
  subtext?: string;
}

export function KpiCard({ label, value, subtext }: KpiCardProps) {
  return (
    <div className="analytics-kpi-card">
      <div className="analytics-kpi-main">
        <span className="analytics-kpi-label">{label}</span>
        <span className="analytics-kpi-value">{value}</span>
      </div>
      {subtext ? <p className="analytics-kpi-subtext">{subtext}</p> : null}
    </div>
  );
}

interface HorizontalBarChartProps {
  title: string;
  items: BarItem[];
  emptyMessage?: string;
}

export function HorizontalBarChart({
  title,
  items,
  emptyMessage = 'No records match the active filters.',
}: HorizontalBarChartProps) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const max = Math.max(0, ...items.map((i) => i.value));

  return (
    <section className="proc-subcard stack-3" aria-label={title}>
      <div className="catalogue-item-top">
        <h3 className="type-label">{title}</h3>
        <span className="setup-status-note">Total: {total}</span>
      </div>

      {total === 0 ? (
        <p className="type-small">{emptyMessage}</p>
      ) : (
        <ul className="analytics-bar-list" role="list">
          {items.map((item) => {
            const widthPct =
              max > 0 ? Math.max(item.value > 0 ? 4 : 0, (item.value / max) * 100) : 0;
            return (
              <li key={item.key} className="analytics-bar-row">
                <div className="analytics-bar-head">
                  <span className="type-small">{item.label}</span>
                  <span className="audit-action">{item.value}</span>
                </div>
                <div className="analytics-bar-track" aria-hidden="true">
                  <div
                    className={`analytics-bar-fill analytics-bar-fill--${item.tone ?? 'orange'}`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export interface TrendPoint {
  bucket: string;
  primary: number;
  secondary?: number;
}

interface TrendBarChartProps {
  title: string;
  points: TrendPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  emptyMessage?: string;
}

export function TrendBarChart({
  title,
  points,
  primaryLabel,
  secondaryLabel,
  emptyMessage = 'No time-series data for the selected period and filters.',
}: TrendBarChartProps) {
  const maxVal = Math.max(1, ...points.map((p) => Math.max(p.primary, p.secondary ?? 0)));

  return (
    <section className="proc-subcard stack-3" aria-label={title}>
      <div className="catalogue-item-top">
        <h3 className="type-label">{title}</h3>
        <div className="analytics-legend">
          <span className="analytics-legend-item">
            <span className="analytics-swatch analytics-swatch--orange" aria-hidden="true" />
            {primaryLabel}
          </span>
          {secondaryLabel ? (
            <span className="analytics-legend-item">
              <span className="analytics-swatch analytics-swatch--purple" aria-hidden="true" />
              {secondaryLabel}
            </span>
          ) : null}
        </div>
      </div>

      {points.length === 0 ? (
        <p className="type-small">{emptyMessage}</p>
      ) : (
        <div className="analytics-trend-scroll">
          <div className="analytics-trend-bars" role="list" aria-label={`${title} timeline`}>
            {points.map((pt) => {
              const pHeight = Math.round((pt.primary / maxVal) * 100);
              const sHeight =
                pt.secondary !== undefined ? Math.round((pt.secondary / maxVal) * 100) : null;
              return (
                <div key={pt.bucket} className="analytics-trend-col" role="listitem">
                  <div className="analytics-trend-pair">
                    <div
                      className="analytics-trend-bar-wrap"
                      title={`${pt.bucket} · ${primaryLabel}: ${pt.primary}`}
                    >
                      <span className="analytics-trend-num">{pt.primary}</span>
                      <div
                        className="analytics-trend-bar analytics-bar-fill--orange"
                        style={{ height: `${Math.max(pt.primary > 0 ? 8 : 0, pHeight)}%` }}
                      />
                    </div>
                    {sHeight !== null && secondaryLabel ? (
                      <div
                        className="analytics-trend-bar-wrap"
                        title={`${pt.bucket} · ${secondaryLabel}: ${pt.secondary}`}
                      >
                        <span className="analytics-trend-num">{pt.secondary}</span>
                        <div
                          className="analytics-trend-bar analytics-bar-fill--purple"
                          style={{
                            height: `${Math.max((pt.secondary ?? 0) > 0 ? 8 : 0, sHeight)}%`,
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                  <span className="analytics-trend-bucket">{pt.bucket}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
