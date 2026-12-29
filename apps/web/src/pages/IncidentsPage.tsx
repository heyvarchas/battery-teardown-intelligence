import {
  INCIDENT_CLASSIFICATION_LABELS,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUSES,
  type ActorSummary,
  type BatteryPack,
  type CreateIncidentInput,
  type CreateIncidentNoteInput,
  type IncidentClassification,
  type IncidentDetail,
  type IncidentEvent,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentSummary,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError, listBatteries } from '../api/batteries';
import {
  acknowledgeIncident,
  addIncidentNote,
  assignIncidentInvestigator,
  closeIncident,
  createIncident,
  getIncident,
  getIncidentHistory,
  listAssignableInvestigators,
  listIncidents,
  reopenIncident,
  resolveIncident,
  updateIncidentStatus,
} from '../api/incidents';
import { listSessions } from '../api/sessions';
import { CreateIncidentForm } from '../components/incidents/CreateIncidentForm';
import { IncidentDetailPanel } from '../components/incidents/IncidentDetailPanel';
import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';

interface IncidentsPageProps {
  onNavigate: (routeId: RouteId) => void;
}

export function IncidentsPage({ onNavigate }: IncidentsPageProps) {
  const route = getRouteById('incidents');
  const { user, isLoading: authLoading, can } = useAuth();

  const canManage = can('incidents:manage');
  const canReport = can('incidents:report');
  const canManageSafety = can('safety:manage');
  const hasIncidentAccess = canManage || canReport;

  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | ''>('');
  const [severityFilter, setSeverityFilter] = useState<IncidentSeverity | ''>('');
  const [classificationFilter, setClassificationFilter] = useState<IncidentClassification | ''>('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<IncidentDetail | null>(null);
  const [selectedEvents, setSelectedEvents] = useState<IncidentEvent[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [batteries, setBatteries] = useState<BatteryPack[]>([]);
  const [sessions, setSessions] = useState<TeardownSessionSummary[]>([]);
  const [investigators, setInvestigators] = useState<ActorSummary[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadIncidents = useCallback(async () => {
    if (!user || !hasIncidentAccess) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await listIncidents({
        search: search || undefined,
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        classification: classificationFilter || undefined,
      });
      setIncidents(res.items);
      setSelectedId((prev) => {
        if (prev && res.items.some((i) => i.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load incidents.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, hasIncidentAccess, search, statusFilter, severityFilter, classificationFilter]);

  useEffect(() => {
    if (!authLoading && user && hasIncidentAccess) {
      void loadIncidents();
    }
  }, [authLoading, user, hasIncidentAccess, loadIncidents]);

  const loadReferences = useCallback(async () => {
    if (!user || !hasIncidentAccess) return;
    try {
      const batPromise = listBatteries().catch(() => ({ items: [] as BatteryPack[], total: 0 }));
      const sesPromise =
        can('sessions:manage') || can('sessions:execute')
          ? listSessions().catch(() => ({ items: [] as TeardownSessionSummary[], total: 0 }))
          : Promise.resolve({ items: [] as TeardownSessionSummary[], total: 0 });
      const invPromise = canManage
        ? listAssignableInvestigators().catch(() => ({ items: [] as ActorSummary[], total: 0 }))
        : Promise.resolve({ items: [] as ActorSummary[], total: 0 });

      const [batRes, sesRes, invRes] = await Promise.all([batPromise, sesPromise, invPromise]);
      setBatteries(batRes.items);
      setSessions(sesRes.items);
      setInvestigators(invRes.items);
    } catch {
      // Handled inline where needed
    }
  }, [user, hasIncidentAccess, canManage, can]);

  useEffect(() => {
    if (!authLoading && user && hasIncidentAccess) {
      void loadReferences();
    }
  }, [authLoading, user, hasIncidentAccess, loadReferences]);

  const loadSelectedIncident = useCallback(async (id: string, signal?: AbortSignal) => {
    const [detail, history] = await Promise.all([
      getIncident(id, signal),
      getIncidentHistory(id, signal),
    ]);
    setSelectedDetail(detail);
    setSelectedEvents(history.events);
  }, []);

  useEffect(() => {
    if (!selectedId || !user || !hasIncidentAccess) {
      setSelectedDetail(null);
      setSelectedEvents([]);
      return;
    }

    const controller = new AbortController();
    void loadSelectedIncident(selectedId, controller.signal).catch((error) => {
      if (!controller.signal.aborted) {
        setErrorMessage(
          error instanceof ApiClientError ? error.message : 'Failed to load incident details.',
        );
      }
    });
    return () => controller.abort();
  }, [selectedId, user, hasIncidentAccess, loadSelectedIncident]);

  const handleCreate = async (payload: CreateIncidentInput) => {
    const created = await createIncident(payload);
    setShowCreateForm(false);
    setSelectedId(created.id);
    setSelectedDetail(created);
    await Promise.all([loadIncidents(), loadSelectedIncident(created.id)]);
  };

  const refreshAfterMutation = async (updated: IncidentDetail) => {
    setSelectedDetail(updated);
    await Promise.all([loadIncidents(), loadSelectedIncident(updated.id)]);
  };

  return (
    <div className="catalogue-root stack-5">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            {route.label}
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>

        {user && canReport ? (
          <button
            type="button"
            className="btn-3d btn-3d--primary"
            onClick={() => {
              void loadReferences();
              setShowCreateForm(true);
            }}
          >
            + Report incident
          </button>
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
            <h2 className="type-heading-md">Sign in to access Incident Management</h2>
            <p className="type-body">
              Incident reports, investigation notes, and immutable event histories require an
              authenticated workspace session.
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
      ) : !hasIncidentAccess ? (
        <div className="catalogue-panel stack-3">
          <span className="badge-pill">Access restricted</span>
          <h2 className="type-heading-md">Incident permissions required</h2>
          <p className="type-body">
            Your assigned roles do not include incident reporting or management permissions. Contact
            an Administrator if you need access.
          </p>
        </div>
      ) : (
        <div className="stack-4">
          {!canManage ? (
            <div className="demo-notice" role="note">
              <strong>Reporter view:</strong> Showing incidents you reported or that are linked to
              your assigned teardown sessions.
            </div>
          ) : null}

          <div className="catalogue-toolbar">
            <div className="catalogue-search-group">
              <label htmlFor="incident-search" className="sr-only">
                Search incidents
              </label>
              <input
                id="incident-search"
                type="search"
                className="form-input"
                placeholder="Search by code, title, session, or battery..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="pill-actions">
              <label htmlFor="incident-status-filter" className="sr-only">
                Filter by status
              </label>
              <select
                id="incident-status-filter"
                className="form-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as IncidentStatus | '')}
              >
                <option value="">All statuses</option>
                {INCIDENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {INCIDENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>

              <label htmlFor="incident-severity-filter" className="sr-only">
                Filter by severity
              </label>
              <select
                id="incident-severity-filter"
                className="form-input"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value as IncidentSeverity | '')}
              >
                <option value="">All severities</option>
                {INCIDENT_SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>
                    {sev}
                  </option>
                ))}
              </select>

              <label htmlFor="incident-class-filter" className="sr-only">
                Filter by classification
              </label>
              <select
                id="incident-class-filter"
                className="form-input"
                value={classificationFilter}
                onChange={(e) =>
                  setClassificationFilter(e.target.value as IncidentClassification | '')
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
          </div>

          {errorMessage ? (
            <div role="alert" className="catalogue-alert">
              {errorMessage}
            </div>
          ) : null}

          <div className="catalogue-workspace">
            <section aria-label="Incident list">
              {isLoading ? (
                <div className="catalogue-state-box" role="status">
                  <p className="type-small">Loading incidents...</p>
                </div>
              ) : incidents.length === 0 ? (
                <div className="catalogue-state-box stack-3">
                  <h2 className="type-heading-sm">{route.emptyTitle}</h2>
                  <p className="type-small">{route.emptyDescription}</p>
                </div>
              ) : (
                <ul className="catalogue-list" role="list">
                  {incidents.map((item) => {
                    const isSelected = !showCreateForm && item.id === selectedId;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={`catalogue-list-item${
                            isSelected ? ' catalogue-list-item--selected' : ''
                          }`}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedId(item.id);
                            setShowCreateForm(false);
                          }}
                        >
                          <div className="catalogue-item-top">
                            <span className="catalogue-item-manufacturer">{item.incidentCode}</span>
                            <div className="catalogue-badge-row">
                              {item.isDemo ? <span className="demo-badge">DEMO</span> : null}
                              <span className="badge-pill">{item.severity}</span>
                              <span className="badge-pill">
                                {INCIDENT_STATUS_LABELS[item.status]}
                              </span>
                            </div>
                          </div>
                          <span className="catalogue-item-model">{item.title}</span>
                          <span className="catalogue-item-meta">
                            {INCIDENT_CLASSIFICATION_LABELS[item.classification]}
                            {item.teardownSession ? ` · ${item.teardownSession.sessionCode}` : ''}
                            {item.assignedInvestigator
                              ? ` · Inv: ${item.assignedInvestigator.displayName}`
                              : ' · Unassigned'}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-label="Incident details and investigation">
              {showCreateForm && canReport ? (
                <CreateIncidentForm
                  batteries={batteries}
                  sessions={sessions}
                  onSubmit={handleCreate}
                  onCancel={() => setShowCreateForm(false)}
                />
              ) : selectedDetail ? (
                <IncidentDetailPanel
                  key={`${selectedDetail.id}-${selectedDetail.updatedAt}`}
                  incident={selectedDetail}
                  events={selectedEvents}
                  investigators={investigators}
                  canManage={canManage}
                  canManageSafety={canManageSafety}
                  onAcknowledge={async (notes) => {
                    const updated = await acknowledgeIncident(selectedDetail.id, notes);
                    await refreshAfterMutation(updated);
                  }}
                  onAssign={async (investigatorId, notes) => {
                    const updated = await assignIncidentInvestigator(
                      selectedDetail.id,
                      investigatorId,
                      notes,
                    );
                    await refreshAfterMutation(updated);
                  }}
                  onStartInvestigation={async (notes) => {
                    const updated = await updateIncidentStatus(
                      selectedDetail.id,
                      'UNDER_INVESTIGATION',
                      notes,
                    );
                    await refreshAfterMutation(updated);
                  }}
                  onAddNote={async (input: CreateIncidentNoteInput) => {
                    await addIncidentNote(selectedDetail.id, input);
                    await Promise.all([loadSelectedIncident(selectedDetail.id), loadIncidents()]);
                  }}
                  onResolve={async (resolutionSummary) => {
                    const updated = await resolveIncident(selectedDetail.id, resolutionSummary);
                    await refreshAfterMutation(updated);
                  }}
                  onClose={async (notes) => {
                    const updated = await closeIncident(selectedDetail.id, notes);
                    await refreshAfterMutation(updated);
                  }}
                  onReopen={async (reason) => {
                    const updated = await reopenIncident(selectedDetail.id, reason);
                    await refreshAfterMutation(updated);
                  }}
                />
              ) : (
                <div className="catalogue-state-box">
                  <p className="type-small">
                    Select an incident to review linked records, investigation notes, and event
                    history.
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
