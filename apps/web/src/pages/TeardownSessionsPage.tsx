import {
  TEARDOWN_SESSION_STATUSES,
  type ActorSummary,
  type ApprovedProcedureView,
  type BatteryPack,
  type CreateIncidentFromObservationInput,
  type CreateSessionObservationInput,
  type CreateTeardownSessionInput,
  type SessionEvent,
  type TeardownSessionDetail,
  type TeardownSessionStatus,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import { useCallback, useEffect, useState } from 'react';

import { ApiClientError, listBatteries } from '../api/batteries';
import { createIncidentFromObservation } from '../api/incidents';
import { listApprovedProcedures } from '../api/procedures';
import {
  cancelSession,
  completeSession,
  createSession,
  getSession,
  getSessionHistory,
  listAssignableOperators,
  listSessions,
  pauseSession,
  reassignSessionOperator,
  recordSessionObservation,
  resumeSession,
  startSession,
} from '../api/sessions';
import { CreateSessionForm } from '../components/sessions/CreateSessionForm';
import { SessionDetailPanel } from '../components/sessions/SessionDetailPanel';
import { useAuth } from '../context/useAuth';
import { getRouteById, type RouteId } from '../navigation/routes';

interface TeardownSessionsPageProps {
  onNavigate: (routeId: RouteId) => void;
}

export function TeardownSessionsPage({ onNavigate }: TeardownSessionsPageProps) {
  const route = getRouteById('teardown-sessions');
  const { user, isLoading: authLoading, can } = useAuth();

  const canManage = can('sessions:manage');
  const canExecute = can('sessions:execute');
  const hasSessionAccess = canManage || canExecute;

  const [sessions, setSessions] = useState<TeardownSessionSummary[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TeardownSessionStatus | ''>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<TeardownSessionDetail | null>(null);
  const [selectedEvents, setSelectedEvents] = useState<SessionEvent[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [batteries, setBatteries] = useState<BatteryPack[]>([]);
  const [approvedProcedures, setApprovedProcedures] = useState<ApprovedProcedureView[]>([]);
  const [operators, setOperators] = useState<ActorSummary[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    if (!user || !hasSessionAccess) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await listSessions({
        search: search || undefined,
        status: statusFilter || undefined,
      });
      setSessions(res.items);
      setSelectedId((prev) => {
        if (prev && res.items.some((s) => s.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (error) {
      setErrorMessage(
        error instanceof ApiClientError ? error.message : 'Failed to load teardown sessions.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, hasSessionAccess, search, statusFilter]);

  useEffect(() => {
    if (!authLoading && user && hasSessionAccess) {
      void loadSessions();
    }
  }, [authLoading, user, hasSessionAccess, loadSessions]);

  const loadCreationReferences = useCallback(async () => {
    if (!user || !canManage) return;
    try {
      const [batRes, procRes, opRes] = await Promise.all([
        listBatteries(),
        listApprovedProcedures(),
        listAssignableOperators(),
      ]);
      setBatteries(batRes.items);
      setApprovedProcedures(procRes.items);
      setOperators(opRes.items);
    } catch {
      // Handled inline when opening create form
    }
  }, [user, canManage]);

  useEffect(() => {
    if (!authLoading && user && canManage) {
      void loadCreationReferences();
    }
  }, [authLoading, user, canManage, loadCreationReferences]);

  const loadSelectedSession = useCallback(async (id: string, signal?: AbortSignal) => {
    const [detail, history] = await Promise.all([
      getSession(id, signal),
      getSessionHistory(id, signal),
    ]);
    setSelectedDetail(detail);
    setSelectedEvents(history.events);
  }, []);

  useEffect(() => {
    if (!selectedId || !user || !hasSessionAccess) {
      setSelectedDetail(null);
      setSelectedEvents([]);
      return;
    }

    const controller = new AbortController();
    void loadSelectedSession(selectedId, controller.signal).catch((error) => {
      if (!controller.signal.aborted) {
        setErrorMessage(
          error instanceof ApiClientError ? error.message : 'Failed to load session details.',
        );
      }
    });
    return () => controller.abort();
  }, [selectedId, user, hasSessionAccess, loadSelectedSession]);

  const handleCreate = async (payload: CreateTeardownSessionInput) => {
    const created = await createSession(payload);
    setShowCreateForm(false);
    setSelectedId(created.id);
    setSelectedDetail(created);
    await loadSessions();
    await loadSelectedSession(created.id);
  };

  const refreshAfterMutation = async (updated: TeardownSessionDetail) => {
    setSelectedDetail(updated);
    await Promise.all([loadSessions(), loadSelectedSession(updated.id)]);
  };

  const canExecuteSelected = Boolean(
    user &&
    selectedDetail &&
    (canManage || (canExecute && selectedDetail.assignedOperator.id === user.id)),
  );

  return (
    <div className="catalogue-root stack-5">
      <header className="catalogue-header">
        <div className="stack-2">
          <h1 id="main-content" tabIndex={-1} className="type-heading">
            {route.label}
          </h1>
          <p className="type-lead">{route.summary}</p>
        </div>

        {user && canManage ? (
          <button
            type="button"
            className="btn-3d btn-3d--primary"
            onClick={() => {
              void loadCreationReferences();
              setShowCreateForm(true);
            }}
          >
            + Plan session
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
            <h2 className="type-heading-md">Sign in to access Teardown Sessions</h2>
            <p className="type-body">
              Operational teardown sessions and append-only observation logs require an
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
      ) : !hasSessionAccess ? (
        <div className="catalogue-panel stack-3">
          <span className="badge-pill">Access restricted</span>
          <h2 className="type-heading-md">Session permissions required</h2>
          <p className="type-body">
            Your assigned roles do not include teardown session management or execution permissions.
            Contact an Administrator if you need Technician or Supervisor access.
          </p>
        </div>
      ) : (
        <div className="stack-4">
          {!canManage ? (
            <div className="demo-notice" role="note">
              <strong>Operator view:</strong> Showing teardown sessions assigned directly to you.
            </div>
          ) : null}

          <div className="catalogue-toolbar">
            <div className="catalogue-search-group">
              <label htmlFor="session-search" className="sr-only">
                Search teardown sessions
              </label>
              <input
                id="session-search"
                type="search"
                className="form-input"
                placeholder="Search by session code, battery, or procedure..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="pill-actions">
              <label htmlFor="session-status-filter" className="sr-only">
                Filter by status
              </label>
              <select
                id="session-status-filter"
                className="form-input"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as TeardownSessionStatus | '')}
              >
                <option value="">All statuses</option>
                {TEARDOWN_SESSION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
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
            <section aria-label="Teardown session list">
              {isLoading ? (
                <div className="catalogue-state-box" role="status">
                  <p className="type-small">Loading teardown sessions...</p>
                </div>
              ) : sessions.length === 0 ? (
                <div className="catalogue-state-box stack-3">
                  <h2 className="type-heading-sm">{route.emptyTitle}</h2>
                  <p className="type-small">{route.emptyDescription}</p>
                </div>
              ) : (
                <ul className="catalogue-list" role="list">
                  {sessions.map((item) => {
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
                            <span className="catalogue-item-manufacturer">{item.sessionCode}</span>
                            <div className="catalogue-badge-row">
                              {item.isDemo ? <span className="demo-badge">DEMO</span> : null}
                              <span className="badge-pill">{item.status}</span>
                            </div>
                          </div>
                          <span className="catalogue-item-model">
                            {item.batteryPack.manufacturer} -- {item.batteryPack.modelName}
                          </span>
                          <span className="catalogue-item-meta">
                            {item.procedureVersion.procedureCode} v
                            {item.procedureVersion.versionNumber} ·{' '}
                            {item.assignedOperator.displayName}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-label="Session detail and execution controls">
              {showCreateForm && canManage ? (
                <CreateSessionForm
                  batteries={batteries}
                  approvedProcedures={approvedProcedures}
                  operators={operators}
                  onSubmit={handleCreate}
                  onCancel={() => setShowCreateForm(false)}
                />
              ) : selectedDetail ? (
                <SessionDetailPanel
                  key={`${selectedDetail.id}-${selectedDetail.updatedAt}`}
                  session={selectedDetail}
                  events={selectedEvents}
                  operators={operators}
                  canManage={canManage}
                  canExecuteThisSession={canExecuteSelected}
                  canReportIncident={can('incidents:report')}
                  onStart={async () => {
                    const updated = await startSession(selectedDetail.id);
                    await refreshAfterMutation(updated);
                  }}
                  onPause={async () => {
                    const updated = await pauseSession(selectedDetail.id);
                    await refreshAfterMutation(updated);
                  }}
                  onResume={async () => {
                    const updated = await resumeSession(selectedDetail.id);
                    await refreshAfterMutation(updated);
                  }}
                  onComplete={async (summary) => {
                    const updated = await completeSession(selectedDetail.id, summary);
                    await refreshAfterMutation(updated);
                  }}
                  onCancel={async (reason) => {
                    const updated = await cancelSession(selectedDetail.id, reason);
                    await refreshAfterMutation(updated);
                  }}
                  onReassignOperator={async (operatorId, notes) => {
                    const updated = await reassignSessionOperator(
                      selectedDetail.id,
                      operatorId,
                      notes,
                    );
                    await refreshAfterMutation(updated);
                  }}
                  onRecordObservation={async (input: CreateSessionObservationInput) => {
                    await recordSessionObservation(selectedDetail.id, input);
                    await loadSelectedSession(selectedDetail.id);
                    await loadSessions();
                  }}
                  onCreateIncidentFromObservation={async (
                    input: CreateIncidentFromObservationInput,
                  ) => {
                    const created = await createIncidentFromObservation(input);
                    return created.incidentCode;
                  }}
                  onOpenProcedures={() => onNavigate('procedures')}
                  onOpenIncidents={() => onNavigate('incidents')}
                />
              ) : (
                <div className="catalogue-state-box">
                  <p className="type-small">
                    Select a teardown session to view pinned procedure details, controls, and
                    observations.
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
