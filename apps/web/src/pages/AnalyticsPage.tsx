import {
  ANALYTICS_DATA_SCOPES,
  ANALYTICS_GRANULARITIES,
  ANALYTICS_METRIC_DEFINITIONS,
  EVIDENCE_CATEGORY_LABELS,
  EVIDENCE_TARGET_TYPE_LABELS,
  INCIDENT_CLASSIFICATION_LABELS,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUS_LABELS,
  TEARDOWN_SESSION_STATUSES,
  type AnalyticsDataScope,
  type AnalyticsGranularity,
  type AnalyticsOverviewResponse,
  type BatteryAnalyticsResponse,
  type EvidenceAnalyticsResponse,
  type IncidentAnalyticsResponse,
  type IncidentClassification,
  type IncidentSeverity,
  type OperatorAnalyticsResponse,
  type ProcedureAnalyticsResponse,
  type SessionAnalyticsResponse,
  type TeardownSessionStatus,
  type TimeSeriesAnalyticsResponse,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import {
  getAnalyticsOverview,
  getBatteryAnalytics,
  getEvidenceAnalytics,
  getIncidentAnalytics,
  getOperatorAnalytics,
  getProcedureAnalytics,
  getSessionAnalytics,
  getTimeSeriesAnalytics,
  type AnalyticsQueryParams,
} from '../api/analytics';
import { ApiClientError } from '../api/batteries';
import {
  HorizontalBarChart,
  KpiCard,
  TrendBarChart,
} from '../components/analytics/AnalyticsCharts';
import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';

interface AnalyticsPageProps {
  onNavigate: (routeId: RouteId) => void;
}

type AnalyticsTabId =
  'overview' | 'sessions' | 'incidents' | 'procedures' | 'evidence' | 'operators';

const ANALYTICS_TABS: readonly { id: AnalyticsTabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'procedures', label: 'Procedures' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'operators', label: 'Operators' },
];

const SCOPE_LABELS: Record<AnalyticsDataScope, string> = {
  OPERATIONAL: 'Operational only (default)',
  DEMO: 'DEMO records only',
  ALL: 'Combined (Operational + DEMO)',
};

function fmtPercent(val: number | null): string {
  return val === null ? 'Insufficient data' : `${val.toFixed(1)}%`;
}

function fmtMinutes(val: number | null): string {
  return val === null ? 'Insufficient data' : `${val.toFixed(1)} min`;
}

function fmtHours(val: number | null): string {
  return val === null ? 'Insufficient data' : `${val.toFixed(2)} hr`;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AnalyticsPage({ onNavigate }: AnalyticsPageProps) {
  const route = getRouteById('analytics');
  const { user, activeOrganization, isLoading: authLoading, can } = useAuth();
  const canReadAnalytics = can('analytics:read');

  const [activeTab, setActiveTab] = useState<AnalyticsTabId>('overview');

  // Filters
  const [dataScope, setDataScope] = useState<AnalyticsDataScope>('OPERATIONAL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('day');
  const [manufacturer, setManufacturer] = useState('');
  const [chemistry, setChemistry] = useState('');
  const [modelName, setModelName] = useState('');
  const [sessionStatus, setSessionStatus] = useState<TeardownSessionStatus | ''>('');
  const [incidentSeverity, setIncidentSeverity] = useState<IncidentSeverity | ''>('');
  const [incidentClassification, setIncidentClassification] = useState<IncidentClassification | ''>(
    '',
  );
  const [procedureId, setProcedureId] = useState('');

  // Data state
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [batteries, setBatteries] = useState<BatteryAnalyticsResponse | null>(null);
  const [sessions, setSessions] = useState<SessionAnalyticsResponse | null>(null);
  const [incidents, setIncidents] = useState<IncidentAnalyticsResponse | null>(null);
  const [procedures, setProcedures] = useState<ProcedureAnalyticsResponse | null>(null);
  const [evidence, setEvidence] = useState<EvidenceAnalyticsResponse | null>(null);
  const [operators, setOperators] = useState<OperatorAnalyticsResponse | null>(null);
  const [timeSeries, setTimeSeries] = useState<TimeSeriesAnalyticsResponse | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showDefinitions, setShowDefinitions] = useState(false);

  const loadAnalytics = useCallback(
    async (signal?: AbortSignal) => {
      if (!user || !canReadAnalytics) return;
      setIsLoading(true);
      setErrorMessage(null);

      const params: AnalyticsQueryParams = {
        dataScope,
        from: from || undefined,
        to: to || undefined,
        granularity,
        manufacturer: manufacturer || undefined,
        chemistry: chemistry || undefined,
        modelName: modelName || undefined,
        sessionStatus: sessionStatus || undefined,
        incidentSeverity: incidentSeverity || undefined,
        incidentClassification: incidentClassification || undefined,
        procedureId: procedureId || undefined,
      };

      try {
        const [ov, bat, ses, inc, proc, evd, ops, ts] = await Promise.all([
          getAnalyticsOverview(params, signal),
          getBatteryAnalytics(params, signal),
          getSessionAnalytics(params, signal),
          getIncidentAnalytics(params, signal),
          getProcedureAnalytics(params, signal),
          getEvidenceAnalytics(params, signal),
          getOperatorAnalytics(params, signal),
          getTimeSeriesAnalytics(params, signal),
        ]);
        setOverview(ov);
        setBatteries(bat);
        setSessions(ses);
        setIncidents(inc);
        setProcedures(proc);
        setEvidence(evd);
        setOperators(ops);
        setTimeSeries(ts);
      } catch (error) {
        if (!signal?.aborted) {
          setErrorMessage(
            error instanceof ApiClientError
              ? error.message
              : 'Failed to load operational analytics.',
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [
      user,
      canReadAnalytics,
      dataScope,
      from,
      to,
      granularity,
      manufacturer,
      chemistry,
      modelName,
      sessionStatus,
      incidentSeverity,
      incidentClassification,
      procedureId,
    ],
  );

  useEffect(() => {
    if (!authLoading && user && canReadAnalytics) {
      const controller = new AbortController();
      void loadAnalytics(controller.signal);
      return () => controller.abort();
    }
  }, [authLoading, user, canReadAnalytics, loadAnalytics]);

  const resetFilters = () => {
    setDataScope('OPERATIONAL');
    setFrom('');
    setTo('');
    setGranularity('day');
    setManufacturer('');
    setChemistry('');
    setModelName('');
    setSessionStatus('');
    setIncidentSeverity('');
    setIncidentClassification('');
    setProcedureId('');
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let targetIndex: number | null = null;
    if (event.key === 'ArrowRight') targetIndex = (index + 1) % ANALYTICS_TABS.length;
    else if (event.key === 'ArrowLeft')
      targetIndex = (index - 1 + ANALYTICS_TABS.length) % ANALYTICS_TABS.length;
    else if (event.key === 'Home') targetIndex = 0;
    else if (event.key === 'End') targetIndex = ANALYTICS_TABS.length - 1;

    if (targetIndex !== null) {
      event.preventDefault();
      const target = ANALYTICS_TABS[targetIndex];
      if (target) {
        setActiveTab(target.id);
        document.getElementById(`analytics-tab-${target.id}`)?.focus();
      }
    }
  };

  const filterOpts = overview?.filterOptions;
  const activeFilterSummary: string[] = [];
  if (manufacturer) activeFilterSummary.push(`Manufacturer: ${manufacturer}`);
  if (chemistry) activeFilterSummary.push(`Chemistry: ${chemistry}`);
  if (modelName) activeFilterSummary.push(`Model: ${modelName}`);
  if (sessionStatus) activeFilterSummary.push(`Session status: ${sessionStatus}`);
  if (incidentSeverity) activeFilterSummary.push(`Severity: ${incidentSeverity}`);
  if (incidentClassification) {
    activeFilterSummary.push(
      `Classification: ${INCIDENT_CLASSIFICATION_LABELS[incidentClassification]}`,
    );
  }
  if (procedureId) {
    const matchedProc = filterOpts?.procedures.find((p) => p.id === procedureId);
    activeFilterSummary.push(`Procedure: ${matchedProc ? matchedProc.code : procedureId}`);
  }
  const dateRangeLabel =
    from && to
      ? `${from} to ${to} (UTC)`
      : from
        ? `From ${from} (UTC)`
        : to
          ? `Up to ${to} (UTC)`
          : 'All recorded dates (UTC)';

  return (
    <div className="catalogue-root stack-5">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            Operational {route.label}
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>

        {user && canReadAnalytics ? (
          <div className="pill-actions">
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm"
              aria-expanded={showDefinitions}
              onClick={() => setShowDefinitions((v) => !v)}
            >
              {showDefinitions ? 'Hide metric definitions' : 'Metric definitions'}
            </button>
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm"
              onClick={resetFilters}
            >
              Reset filters
            </button>
          </div>
        ) : null}
      </header>

      {authLoading ? (
        <div className="catalogue-state-box" role="status" aria-busy="true">
          <p className="type-small">Checking session...</p>
        </div>
      ) : !user ? (
        <div className="catalogue-panel stack-4">
          <div className="stack-2">
            <span className="badge-pill">Authentication required</span>
            <h2 className="type-heading-md">Sign in to access Operational Analytics</h2>
            <p className="type-body">
              Organization-wide operational metrics and trend reports require an authorized
              workspace session.
            </p>
          </div>
          <div className="form-actions">
            <a
              href="#/settings"
              className="btn-3d btn-3d--primary"
              onClick={(event) => {
                event.preventDefault();
                onNavigate('settings');
              }}
            >
              Sign in / Register
            </a>
          </div>
        </div>
      ) : !canReadAnalytics ? (
        <div className="catalogue-panel stack-3">
          <span className="badge-pill">Access restricted</span>
          <h2 className="type-heading-md">Analytics authorization required</h2>
          <p className="type-body">
            Organization-wide operational analytics are restricted to Supervisors, Safety Officers,
            and Administrators.
          </p>
        </div>
      ) : (
        <div className="stack-4">
          {/* Active Scope & Filter Context Summary */}
          <div
            className="catalogue-panel stack-2"
            role="region"
            aria-label="Active analytics scope"
          >
            <div className="catalogue-item-top">
              <div className="catalogue-badge-row">
                {activeOrganization ? (
                  <span className="badge-pill">
                    Workspace: {activeOrganization.organizationName}
                  </span>
                ) : null}
                {activeOrganization?.isDemo || dataScope === 'DEMO' ? (
                  <span className="demo-badge">DEMO</span>
                ) : null}
                <span className="badge-pill">Scope: {SCOPE_LABELS[dataScope]}</span>
                <span className="badge-pill">Window: {dateRangeLabel}</span>
                <span className="badge-pill">Bucket: {granularity} (UTC)</span>
              </div>
            </div>
            {activeFilterSummary.length > 0 ? (
              <p className="setup-status-note">Active filters: {activeFilterSummary.join(' · ')}</p>
            ) : null}
          </div>

          {/* Dataset Scope Notice */}
          {dataScope === 'DEMO' ? (
            <div className="demo-notice" role="note">
              <strong>Synthetic DEMO dataset active:</strong> Displaying demonstration records only.
              These figures do not represent real customer or facility performance.
            </div>
          ) : dataScope === 'ALL' ? (
            <div className="demo-notice" role="note">
              <strong>Combined dataset active:</strong> Operational metrics are combined with
              synthetic DEMO records. Switch back to Operational only for production figures.
            </div>
          ) : null}

          {/* Metric Definitions Disclosure */}
          {showDefinitions ? (
            <section className="catalogue-panel stack-3" aria-label="Analytical metric definitions">
              <h2 className="type-heading-sm">Analytical Definitions &amp; Calculation Rules</h2>
              <dl className="detail-list">
                {ANALYTICS_METRIC_DEFINITIONS.map((def) => (
                  <div key={def.key} className="detail-row">
                    <dt className="detail-term">{def.label}</dt>
                    <dd className="detail-value">
                      <strong>{def.formula}</strong>
                      <div className="setup-status-note">{def.notes}</div>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {/* Unified Analytics Filter Bar */}
          <section className="catalogue-panel stack-3" aria-label="Analytics filters">
            <div className="analytics-filter-grid">
              <div className="form-field">
                <label htmlFor="an-scope" className="form-label">
                  Dataset scope
                </label>
                <select
                  id="an-scope"
                  className="form-input"
                  value={dataScope}
                  onChange={(e) => setDataScope(e.target.value as AnalyticsDataScope)}
                >
                  {ANALYTICS_DATA_SCOPES.map((s) => (
                    <option key={s} value={s}>
                      {SCOPE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-from" className="form-label">
                  From date
                </label>
                <input
                  id="an-from"
                  type="date"
                  className="form-input"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="an-to" className="form-label">
                  To date
                </label>
                <input
                  id="an-to"
                  type="date"
                  className="form-input"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="an-granularity" className="form-label">
                  Time bucket
                </label>
                <select
                  id="an-granularity"
                  className="form-input"
                  value={granularity}
                  onChange={(e) => setGranularity(e.target.value as AnalyticsGranularity)}
                >
                  {ANALYTICS_GRANULARITIES.map((g) => (
                    <option key={g} value={g}>
                      {g.charAt(0).toUpperCase() + g.slice(1)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-mfg" className="form-label">
                  Manufacturer
                </label>
                <select
                  id="an-mfg"
                  className="form-input"
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                >
                  <option value="">All manufacturers</option>
                  {(filterOpts?.manufacturers ?? []).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-chem" className="form-label">
                  Chemistry
                </label>
                <select
                  id="an-chem"
                  className="form-input"
                  value={chemistry}
                  onChange={(e) => setChemistry(e.target.value)}
                >
                  <option value="">All chemistries</option>
                  {(filterOpts?.chemistries ?? []).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-model" className="form-label">
                  Battery model
                </label>
                <select
                  id="an-model"
                  className="form-input"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                >
                  <option value="">All models</option>
                  {(filterOpts?.models ?? []).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-session-status" className="form-label">
                  Session status
                </label>
                <select
                  id="an-session-status"
                  className="form-input"
                  value={sessionStatus}
                  onChange={(e) => setSessionStatus(e.target.value as TeardownSessionStatus | '')}
                >
                  <option value="">All statuses</option>
                  {TEARDOWN_SESSION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-inc-sev" className="form-label">
                  Incident severity
                </label>
                <select
                  id="an-inc-sev"
                  className="form-input"
                  value={incidentSeverity}
                  onChange={(e) => setIncidentSeverity(e.target.value as IncidentSeverity | '')}
                >
                  <option value="">All severities</option>
                  {INCIDENT_SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-inc-class" className="form-label">
                  Incident classification
                </label>
                <select
                  id="an-inc-class"
                  className="form-input"
                  value={incidentClassification}
                  onChange={(e) =>
                    setIncidentClassification(e.target.value as IncidentClassification | '')
                  }
                >
                  <option value="">All classifications</option>
                  {INCIDENT_CLASSIFICATIONS.map((c) => (
                    <option key={c} value={c}>
                      {INCIDENT_CLASSIFICATION_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="an-proc" className="form-label">
                  Procedure
                </label>
                <select
                  id="an-proc"
                  className="form-input"
                  value={procedureId}
                  onChange={(e) => setProcedureId(e.target.value)}
                >
                  <option value="">All procedures</option>
                  {(filterOpts?.procedures ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.isDemo ? '[DEMO] ' : ''}
                      {p.code} -- {p.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {errorMessage ? (
            <div role="alert" className="catalogue-alert">
              {errorMessage}
            </div>
          ) : null}

          {/* Retro Purple Tabbed Analytics Workspace */}
          <section className="purple-tabs-section">
            <div role="tablist" aria-label="Analytics sections" className="purple-tablist">
              {ANALYTICS_TABS.map((tab, index) => {
                const isSelected = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    id={`analytics-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    className="purple-tab"
                    aria-selected={isSelected}
                    aria-controls={`analytics-panel-${tab.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              id={`analytics-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`analytics-tab-${activeTab}`}
              className="purple-tabpanel"
            >
              {isLoading && !overview ? (
                <div className="catalogue-state-box" role="status" aria-busy="true">
                  <p className="type-small">Aggregating PostgreSQL analytics...</p>
                </div>
              ) : (
                <div className="stack-5">
                  {/* 1. OVERVIEW TAB */}
                  {activeTab === 'overview' && overview && batteries && sessions ? (
                    <>
                      <div className="analytics-kpi-grid">
                        <KpiCard
                          label="Battery packs"
                          value={overview.batteries.totalBatteryPacks}
                          subtext={`${overview.batteries.operationalCount} operational · ${overview.batteries.demoCount} DEMO`}
                        />
                        <KpiCard
                          label="Teardown sessions"
                          value={overview.sessions.totalSessions}
                          subtext={`${overview.sessions.completedCount} completed · ${overview.sessions.activeCount} active · ${overview.sessions.cancelledCount} cancelled`}
                        />
                        <KpiCard
                          label="Session completion rate"
                          value={fmtPercent(overview.sessions.completionRatePercent)}
                          subtext={`Avg wall-clock: ${fmtMinutes(overview.sessions.averageDurationMinutes)} (n=${overview.sessions.durationSampleSize})`}
                        />
                        <KpiCard
                          label="Incidents"
                          value={overview.incidents.totalIncidents}
                          subtext={`${overview.incidents.openCount} open/unresolved · ${overview.incidents.highOrCriticalCount} high/critical`}
                        />
                        <KpiCard
                          label="Avg resolution time"
                          value={fmtHours(overview.incidents.averageResolutionHours)}
                          subtext={`Sample size: ${overview.incidents.resolutionSampleSize} resolved/closed`}
                        />
                        <KpiCard
                          label="Procedures"
                          value={overview.procedures.totalProcedures}
                          subtext={`${overview.procedures.approvedVersionsCount} approved · ${overview.procedures.inReviewVersionsCount} in review · Review approval: ${fmtPercent(overview.procedures.approvalRatePercent)}`}
                        />
                        <KpiCard
                          label="Evidence records"
                          value={overview.evidence.totalEvidence}
                          subtext={`${overview.evidence.activeCount} active · ${overview.evidence.totalActiveAssociations} active links`}
                        />
                      </div>

                      {overview.batteries.totalBatteryPacks === 0 &&
                      overview.sessions.totalSessions === 0 &&
                      overview.incidents.totalIncidents === 0 &&
                      overview.procedures.totalProcedures === 0 &&
                      overview.evidence.totalEvidence === 0 ? (
                        <div className="catalogue-state-box stack-3">
                          <h2 className="type-heading-sm">{route.emptyTitle}</h2>
                          <p className="type-small">
                            {dataScope === 'OPERATIONAL' && overview.batteries.demoCount > 0
                              ? `No operational records match these filters (${overview.batteries.demoCount} synthetic DEMO battery records exist in this workspace).`
                              : route.emptyDescription}
                          </p>
                          {dataScope === 'OPERATIONAL' && overview.batteries.demoCount > 0 ? (
                            <div>
                              <button
                                type="button"
                                className="btn-3d btn-3d--primary btn-3d--sm"
                                onClick={() => setDataScope('DEMO')}
                              >
                                Switch to DEMO dataset
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <>
                          <div className="analytics-two-col">
                            <HorizontalBarChart
                              title="Battery packs by chemistry"
                              items={batteries.byChemistry.map((c) => ({
                                key: c.key,
                                label: c.label,
                                value: c.count,
                                tone: c.key === 'Unspecified' ? 'blue' : 'purple',
                              }))}
                            />
                            <HorizontalBarChart
                              title="Battery packs by manufacturer"
                              items={batteries.byManufacturer.map((m) => ({
                                key: m.key,
                                label: m.label,
                                value: m.count,
                                tone: 'orange',
                              }))}
                            />
                            <HorizontalBarChart
                              title="Battery packs by pack configuration"
                              items={batteries.byPackConfiguration.map((cfg) => ({
                                key: cfg.key,
                                label: cfg.label,
                                value: cfg.count,
                                tone: cfg.key === 'Unspecified' ? 'blue' : 'olive',
                              }))}
                            />
                            <HorizontalBarChart
                              title="Sessions by status"
                              items={sessions.byStatus.map((s) => ({
                                key: s.status,
                                label: s.status,
                                value: s.count,
                                tone:
                                  s.status === 'COMPLETED'
                                    ? 'olive'
                                    : s.status === 'CANCELLED'
                                      ? 'danger'
                                      : 'orange',
                              }))}
                            />
                          </div>
                          {timeSeries ? (
                            <TrendBarChart
                              title="Session activity over time"
                              points={timeSeries.sessionsOverTime.map((p) => ({
                                bucket: p.bucket,
                                primary: p.total,
                                secondary: p.completed,
                              }))}
                              primaryLabel="Total sessions"
                              secondaryLabel="Completed"
                            />
                          ) : null}
                        </>
                      )}
                    </>
                  ) : null}

                  {/* 2. SESSIONS TAB */}
                  {activeTab === 'sessions' && sessions && timeSeries ? (
                    <>
                      <div className="analytics-kpi-grid">
                        <KpiCard label="Total sessions" value={sessions.totalSessions} />
                        <KpiCard
                          label="Completed vs cancelled"
                          value={`${sessions.completedCount} / ${sessions.cancelledCount}`}
                          subtext={`Cancellation rate: ${fmtPercent(sessions.cancellationRatePercent)}`}
                        />
                        <KpiCard
                          label="Completion rate"
                          value={fmtPercent(sessions.completionRatePercent)}
                          subtext={`Denominator: ${sessions.eligibleStartedCount} started sessions`}
                        />
                        <KpiCard
                          label="Avg duration (wall-clock)"
                          value={fmtMinutes(sessions.durationStats.averageMinutes)}
                          subtext={
                            sessions.durationStats.sampleSize > 0
                              ? `Min ${fmtMinutes(sessions.durationStats.minMinutes)} · Max ${fmtMinutes(sessions.durationStats.maxMinutes)} (n=${sessions.durationStats.sampleSize})`
                              : 'No completed sessions with valid timestamps'
                          }
                        />
                      </div>

                      <div className="analytics-two-col">
                        <HorizontalBarChart
                          title="Sessions by status"
                          items={sessions.byStatus.map((s) => ({
                            key: s.status,
                            label: s.status,
                            value: s.count,
                            tone:
                              s.status === 'COMPLETED'
                                ? 'olive'
                                : s.status === 'CANCELLED'
                                  ? 'danger'
                                  : 'orange',
                          }))}
                        />
                        <TrendBarChart
                          title="Session completion trend"
                          points={timeSeries.sessionsOverTime.map((p) => ({
                            bucket: p.bucket,
                            primary: p.total,
                            secondary: p.completed,
                          }))}
                          primaryLabel="Created"
                          secondaryLabel="Completed"
                        />
                      </div>

                      <div className="analytics-two-col">
                        <section
                          className="proc-subcard stack-2"
                          aria-label="Sessions by battery model"
                        >
                          <h3 className="type-label">Sessions by battery model</h3>
                          {sessions.byBatteryModel.length === 0 ? (
                            <p className="type-small">
                              No session records match the active filters.
                            </p>
                          ) : (
                            <div className="analytics-table-wrap">
                              <table className="analytics-table">
                                <thead>
                                  <tr>
                                    <th>Battery model</th>
                                    <th>Total</th>
                                    <th>Completed</th>
                                    <th>Cancelled</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {sessions.byBatteryModel.map((row) => (
                                    <tr key={row.batteryPackId}>
                                      <td>
                                        {row.manufacturer} -- {row.modelName}
                                      </td>
                                      <td>{row.totalSessions}</td>
                                      <td>{row.completedSessions}</td>
                                      <td>{row.cancelledSessions}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </section>

                        <section
                          className="proc-subcard stack-2"
                          aria-label="Sessions by procedure version"
                        >
                          <h3 className="type-label">Sessions by pinned procedure version</h3>
                          {sessions.byProcedureVersion.length === 0 ? (
                            <p className="type-small">
                              No session records match the active filters.
                            </p>
                          ) : (
                            <div className="analytics-table-wrap">
                              <table className="analytics-table">
                                <thead>
                                  <tr>
                                    <th>Procedure version</th>
                                    <th>Status</th>
                                    <th>Sessions</th>
                                    <th>Completed</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {sessions.byProcedureVersion.map((row) => (
                                    <tr key={row.procedureVersionId}>
                                      <td>
                                        {row.procedureCode} v{row.versionNumber}
                                      </td>
                                      <td>{row.status}</td>
                                      <td>{row.sessionCount}</td>
                                      <td>{row.completedCount}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </section>
                      </div>
                    </>
                  ) : null}

                  {/* 3. INCIDENTS TAB */}
                  {activeTab === 'incidents' && incidents && timeSeries ? (
                    <>
                      <div className="demo-notice" role="note">
                        <strong>Descriptive metrics only:</strong> Incident counts, classifications,
                        and resolution durations summarize recorded administrative and operational
                        entries. They do not infer root causes, systemic facility issues, or safety
                        conclusions.
                      </div>

                      <div className="analytics-kpi-grid">
                        <KpiCard label="Total incidents" value={incidents.totalIncidents} />
                        <KpiCard
                          label="Linked to sessions"
                          value={incidents.linkedToSessionCount}
                          subtext={`${fmtPercent(incidents.linkedToSessionPercent)} · ${incidents.linkedToObservationCount} observation-linked · ${incidents.unlinkedFromObservationCount} manual`}
                        />
                        <KpiCard
                          label="Session observations linked"
                          value={`${incidents.observationCoverage.linkedObservationCount} / ${incidents.observationCoverage.totalObservations}`}
                          subtext={`${incidents.observationCoverage.unlinkedObservationCount} observations without linked incidents`}
                        />
                        <KpiCard
                          label="Avg time to resolution"
                          value={fmtHours(incidents.resolutionTimeStats.averageHours)}
                          subtext={
                            incidents.resolutionTimeStats.sampleSize > 0
                              ? `Min ${fmtHours(incidents.resolutionTimeStats.minHours)} · Max ${fmtHours(incidents.resolutionTimeStats.maxHours)} (n=${incidents.resolutionTimeStats.sampleSize})`
                              : 'No resolved incidents in scope'
                          }
                        />
                      </div>

                      <div className="analytics-two-col">
                        <HorizontalBarChart
                          title="Incidents by severity"
                          items={incidents.bySeverity.map((s) => ({
                            key: s.severity,
                            label: s.severity,
                            value: s.count,
                            tone:
                              s.severity === 'CRITICAL'
                                ? 'danger'
                                : s.severity === 'HIGH'
                                  ? 'orange'
                                  : 'blue',
                          }))}
                        />
                        <HorizontalBarChart
                          title="Incidents by classification"
                          items={incidents.byClassification.map((c) => ({
                            key: c.classification,
                            label: INCIDENT_CLASSIFICATION_LABELS[c.classification],
                            value: c.count,
                            tone: 'purple',
                          }))}
                        />
                        <HorizontalBarChart
                          title="Incidents by status"
                          items={incidents.byStatus.map((s) => ({
                            key: s.status,
                            label: INCIDENT_STATUS_LABELS[s.status],
                            value: s.count,
                            tone: 'olive',
                          }))}
                        />
                        <HorizontalBarChart
                          title="Session observations: linked vs. unlinked to incidents"
                          items={[
                            {
                              key: 'linked_obs',
                              label: 'Observations linked to >= 1 incident',
                              value: incidents.observationCoverage.linkedObservationCount,
                              tone: 'orange',
                            },
                            {
                              key: 'unlinked_obs',
                              label: 'Observations without linked incident',
                              value: incidents.observationCoverage.unlinkedObservationCount,
                              tone: 'blue',
                            },
                          ]}
                        />
                      </div>

                      <TrendBarChart
                        title="Incidents over time"
                        points={timeSeries.incidentsOverTime.map((p) => ({
                          bucket: p.bucket,
                          primary: p.total,
                          secondary: p.highOrCritical,
                        }))}
                        primaryLabel="Total incidents"
                        secondaryLabel="High / Critical"
                      />

                      <section
                        className="proc-subcard stack-2"
                        aria-label="Incidents by battery model"
                      >
                        <h3 className="type-label">Incidents by battery model</h3>
                        {incidents.byBatteryModel.length === 0 ? (
                          <p className="type-small">No incidents match the active filters.</p>
                        ) : (
                          <div className="analytics-table-wrap">
                            <table className="analytics-table">
                              <thead>
                                <tr>
                                  <th>Manufacturer</th>
                                  <th>Model</th>
                                  <th>Incidents</th>
                                </tr>
                              </thead>
                              <tbody>
                                {incidents.byBatteryModel.map((row) => (
                                  <tr key={`${row.manufacturer}-${row.modelName}`}>
                                    <td>{row.manufacturer}</td>
                                    <td>{row.modelName}</td>
                                    <td>{row.count}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    </>
                  ) : null}

                  {/* 4. PROCEDURES TAB */}
                  {activeTab === 'procedures' && procedures && timeSeries ? (
                    <>
                      <div className="demo-notice" role="note">
                        <strong>Documentation &amp; governance metrics only:</strong> These figures
                        track procedure authoring, review workflow outcomes, and session version
                        pinning. They do not measure physical safety or procedure effectiveness.
                      </div>

                      <div className="analytics-kpi-grid">
                        <KpiCard
                          label="Total procedures"
                          value={procedures.totalProcedures}
                          subtext={`${procedures.activeProceduresCount} active · ${procedures.archivedProceduresCount} archived`}
                        />
                        <KpiCard
                          label="Total versions"
                          value={procedures.totalVersions}
                          subtext={
                            procedures.averageVersionsPerProcedure !== null
                              ? `Avg ${procedures.averageVersionsPerProcedure.toFixed(2)} versions / procedure`
                              : 'Insufficient data'
                          }
                        />
                        <KpiCard
                          label="Review approval rate"
                          value={fmtPercent(procedures.reviewSummary.approvalRatePercent)}
                          subtext={`${procedures.reviewSummary.approvedCount} approved · ${procedures.reviewSummary.rejectedCount} rejected (${procedures.reviewSummary.totalReviews} reviews)`}
                        />
                      </div>

                      <div className="analytics-two-col">
                        <HorizontalBarChart
                          title="Procedures by latest lifecycle status"
                          items={procedures.proceduresByLatestStatus.map((s) => ({
                            key: s.status,
                            label: s.status,
                            value: s.count,
                            tone:
                              s.status === 'APPROVED'
                                ? 'olive'
                                : s.status === 'REJECTED'
                                  ? 'danger'
                                  : 'orange',
                          }))}
                        />
                        <HorizontalBarChart
                          title="All procedure versions by lifecycle status"
                          items={procedures.byLifecycleStatus.map((s) => ({
                            key: s.status,
                            label: s.status,
                            value: s.count,
                            tone:
                              s.status === 'APPROVED'
                                ? 'olive'
                                : s.status === 'REJECTED'
                                  ? 'danger'
                                  : 'purple',
                          }))}
                        />
                        <HorizontalBarChart
                          title="Version count distribution across procedures"
                          items={procedures.versionDistribution.map((d) => ({
                            key: String(d.versionCount),
                            label: `${d.versionCount} version${d.versionCount === 1 ? '' : 's'}`,
                            value: d.procedureCount,
                            tone: 'blue',
                          }))}
                        />
                        <TrendBarChart
                          title="Procedure approval vs rejection trend"
                          points={timeSeries.procedureReviewsOverTime.map((p) => ({
                            bucket: p.bucket,
                            primary: p.approved,
                            secondary: p.rejected,
                          }))}
                          primaryLabel="Approved"
                          secondaryLabel="Rejected"
                        />
                      </div>

                      <section
                        className="proc-subcard stack-2"
                        aria-label="Most frequently referenced approved procedure versions"
                      >
                        <h3 className="type-label">
                          Procedure-version usage across sessions (approved versions)
                        </h3>
                        {procedures.mostReferencedApprovedVersions.length === 0 ? (
                          <p className="type-small">
                            No approved procedure versions have been referenced by sessions in this
                            scope.
                          </p>
                        ) : (
                          <div className="analytics-table-wrap">
                            <table className="analytics-table">
                              <thead>
                                <tr>
                                  <th>Procedure version</th>
                                  <th>Status</th>
                                  <th>Sessions</th>
                                  <th>Completed</th>
                                </tr>
                              </thead>
                              <tbody>
                                {procedures.mostReferencedApprovedVersions.map((row) => (
                                  <tr key={row.procedureVersionId}>
                                    <td>
                                      {row.procedureCode} v{row.versionNumber} --{' '}
                                      {row.procedureTitle}
                                    </td>
                                    <td>{row.status}</td>
                                    <td>{row.sessionCount}</td>
                                    <td>{row.completedCount}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    </>
                  ) : null}

                  {/* 5. EVIDENCE TAB */}
                  {activeTab === 'evidence' && evidence ? (
                    <>
                      <div className="demo-notice" role="note">
                        <strong>Traceability metrics only:</strong> Evidence counts and record
                        coverage indicate whether at least one active file attachment is linked. An
                        evidence association is not proof that a record is complete, accurate, or
                        compliant.
                      </div>

                      <div className="analytics-kpi-grid">
                        <KpiCard
                          label="Total evidence records"
                          value={evidence.totalEvidence}
                          subtext={`${evidence.activeCount} active · ${evidence.archivedCount} archived · ${fmtBytes(evidence.totalFileSizeBytes)}`}
                        />
                        <KpiCard
                          label="Active associations"
                          value={evidence.totalActiveAssociations}
                          subtext="Non-removed links across workspace entities"
                        />
                        <KpiCard
                          label="Sessions with evidence"
                          value={`${evidence.recordCoverage.teardownSessions.withEvidence} / ${evidence.recordCoverage.teardownSessions.total}`}
                          subtext={`${evidence.recordCoverage.teardownSessions.withoutEvidence} without linked evidence`}
                        />
                        <KpiCard
                          label="Incidents with evidence"
                          value={`${evidence.recordCoverage.incidents.withEvidence} / ${evidence.recordCoverage.incidents.total}`}
                          subtext={`${evidence.recordCoverage.incidents.withoutEvidence} without linked evidence`}
                        />
                      </div>

                      <div className="analytics-two-col">
                        <HorizontalBarChart
                          title="Evidence by category"
                          items={evidence.byCategory.map((c) => ({
                            key: c.category,
                            label: EVIDENCE_CATEGORY_LABELS[c.category],
                            value: c.count,
                            tone: 'purple',
                          }))}
                        />
                        <HorizontalBarChart
                          title="Evidence by file type (MIME)"
                          items={evidence.byMimeType.map((m) => ({
                            key: m.key,
                            label: m.label,
                            value: m.count,
                            tone: 'blue',
                          }))}
                        />
                        <HorizontalBarChart
                          title="Active evidence associations by entity type"
                          items={evidence.associationsByEntityType.map((a) => ({
                            key: a.targetType,
                            label: EVIDENCE_TARGET_TYPE_LABELS[a.targetType],
                            value: a.count,
                            tone: 'orange',
                          }))}
                        />
                        <section
                          className="proc-subcard stack-2"
                          aria-label="Records with and without associated evidence"
                        >
                          <h3 className="type-label">
                            Records with vs. without associated evidence
                          </h3>
                          <div className="analytics-table-wrap">
                            <table className="analytics-table">
                              <thead>
                                <tr>
                                  <th>Entity type</th>
                                  <th>Total in scope</th>
                                  <th>With evidence</th>
                                  <th>Without evidence</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr>
                                  <td>Battery packs</td>
                                  <td>{evidence.recordCoverage.batteryPacks.total}</td>
                                  <td>{evidence.recordCoverage.batteryPacks.withEvidence}</td>
                                  <td>{evidence.recordCoverage.batteryPacks.withoutEvidence}</td>
                                </tr>
                                <tr>
                                  <td>Teardown sessions</td>
                                  <td>{evidence.recordCoverage.teardownSessions.total}</td>
                                  <td>{evidence.recordCoverage.teardownSessions.withEvidence}</td>
                                  <td>
                                    {evidence.recordCoverage.teardownSessions.withoutEvidence}
                                  </td>
                                </tr>
                                <tr>
                                  <td>Incidents</td>
                                  <td>{evidence.recordCoverage.incidents.total}</td>
                                  <td>{evidence.recordCoverage.incidents.withEvidence}</td>
                                  <td>{evidence.recordCoverage.incidents.withoutEvidence}</td>
                                </tr>
                                <tr>
                                  <td>Procedures</td>
                                  <td>{evidence.recordCoverage.procedures.total}</td>
                                  <td>{evidence.recordCoverage.procedures.withEvidence}</td>
                                  <td>{evidence.recordCoverage.procedures.withoutEvidence}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </section>
                      </div>
                    </>
                  ) : null}

                  {/* 5. OPERATORS TAB */}
                  {activeTab === 'operators' && operators && timeSeries ? (
                    <>
                      <div className="analytics-kpi-grid">
                        <KpiCard
                          label="Active operators in scope"
                          value={operators.totalActiveOperators}
                          subtext="Users with assigned sessions or reported incidents"
                        />
                      </div>

                      <TrendBarChart
                        title="Session activity over time"
                        points={timeSeries.operatorActivityOverTime.map((p) => ({
                          bucket: p.bucket,
                          primary: p.sessionsCreated,
                          secondary: p.sessionsCompleted,
                        }))}
                        primaryLabel="Sessions created"
                        secondaryLabel="Sessions completed"
                      />

                      <section className="proc-subcard stack-2" aria-label="Operator metrics table">
                        <h3 className="type-label">
                          Operator session &amp; incident reporting activity
                        </h3>
                        {operators.operators.length === 0 ? (
                          <p className="type-small">
                            No operator session or incident activity matches the active filters.
                          </p>
                        ) : (
                          <div className="analytics-table-wrap">
                            <table className="analytics-table">
                              <thead>
                                <tr>
                                  <th>Operator</th>
                                  <th>Assigned</th>
                                  <th>Completed</th>
                                  <th>Cancelled</th>
                                  <th>Completion rate</th>
                                  <th>Reported incidents</th>
                                </tr>
                              </thead>
                              <tbody>
                                {operators.operators.map((op) => (
                                  <tr key={op.operatorId}>
                                    <td>{op.displayName}</td>
                                    <td>{op.assignedSessions}</td>
                                    <td>{op.completedSessions}</td>
                                    <td>{op.cancelledSessions}</td>
                                    <td>{fmtPercent(op.completionRatePercent)}</td>
                                    <td>{op.reportedIncidents}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
