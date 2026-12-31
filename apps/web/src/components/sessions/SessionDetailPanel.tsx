import {
  INCIDENT_CLASSIFICATION_LABELS,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_SEVERITIES,
  isObservationEligibleForIncident,
  OBSERVATION_TYPE_LABELS,
  SESSION_OBSERVATION_TYPES,
  type ActorSummary,
  type CreateIncidentFromObservationInput,
  type CreateSessionObservationInput,
  type IncidentClassification,
  type IncidentSeverity,
  type SessionEvent,
  type SessionObservationType,
  type TeardownSessionDetail,
  type TeardownSessionStatus,
} from '@battery-teardown/shared';
import { useState } from 'react';

import { LinkedEvidenceSection } from '../evidence/LinkedEvidenceSection';

interface SessionDetailPanelProps {
  session: TeardownSessionDetail;
  events: SessionEvent[];
  operators: ActorSummary[];
  canManage: boolean;
  canExecuteThisSession: boolean;
  canReportIncident: boolean;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onComplete: (summary?: string) => Promise<void>;
  onCancel: (reason: string) => Promise<void>;
  onReassignOperator: (operatorId: string, notes?: string) => Promise<void>;
  onRecordObservation: (input: CreateSessionObservationInput) => Promise<void>;
  onCreateIncidentFromObservation: (input: CreateIncidentFromObservationInput) => Promise<string>;
  onOpenProcedures: () => void;
  onOpenIncidents: () => void;
}

const SESSION_STATUS_CLASS: Record<TeardownSessionStatus, string> = {
  PLANNED: 'proc-status proc-status--draft',
  IN_PROGRESS: 'proc-status proc-status--review',
  PAUSED: 'proc-status proc-status--archived',
  COMPLETED: 'proc-status proc-status--approved',
  CANCELLED: 'proc-status proc-status--rejected',
};

function formatDate(iso: string | null): string {
  if (!iso) return '--';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
}

export function SessionDetailPanel({
  session,
  events,
  operators,
  canManage,
  canExecuteThisSession,
  canReportIncident,
  onStart,
  onPause,
  onResume,
  onComplete,
  onCancel,
  onReassignOperator,
  onRecordObservation,
  onCreateIncidentFromObservation,
  onOpenProcedures,
  onOpenIncidents,
}: SessionDetailPanelProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [showCompleteForm, setShowCompleteForm] = useState(false);
  const [completionSummary, setCompletionSummary] = useState(session.summary ?? '');

  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [selectedOperatorId, setSelectedOperatorId] = useState(session.assignedOperator.id);
  const [reassignNotes, setReassignNotes] = useState('');

  const [obsType, setObsType] = useState<SessionObservationType>('GENERAL_OBSERVATION');
  const [obsDesc, setObsDesc] = useState('');
  const [obsRefLabel, setObsRefLabel] = useState('');
  const [obsRefId, setObsRefId] = useState('');

  const [escalatingObsId, setEscalatingObsId] = useState<string | null>(null);
  const [incCode, setIncCode] = useState('');
  const [incTitle, setIncTitle] = useState('');
  const [incClass, setIncClass] = useState<IncidentClassification | ''>('');
  const [incSeverity, setIncSeverity] = useState<IncidentSeverity | ''>('');
  const [escalatedMessage, setEscalatedMessage] = useState<string | null>(null);

  const runAction = async (fn: () => Promise<void>) => {
    setActionError(null);
    setIsBusy(true);
    try {
      await fn();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Session action failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCompleteSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    await runAction(async () => {
      await onComplete(completionSummary.trim() || undefined);
      setShowCompleteForm(false);
    });
  };

  const handleCancelSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (cancelReason.trim().length < 3) {
      setActionError('Cancellation reason must be at least 3 characters.');
      return;
    }
    await runAction(async () => {
      await onCancel(cancelReason.trim());
      setShowCancelForm(false);
      setCancelReason('');
    });
  };

  const handleReassignSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOperatorId) {
      setActionError('Select an operator to assign.');
      return;
    }
    if (selectedOperatorId === session.assignedOperator.id) {
      setActionError('Select a different operator to reassign this session.');
      return;
    }
    await runAction(async () => {
      await onReassignOperator(selectedOperatorId, reassignNotes.trim() || undefined);
      setReassignNotes('');
    });
  };

  const handleObservationSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (obsDesc.trim().length < 3) {
      setActionError('Observation description must be at least 3 characters.');
      return;
    }

    const hasMeta = obsRefLabel.trim().length > 0 || obsRefId.trim().length > 0;
    await runAction(async () => {
      await onRecordObservation({
        observationType: obsType,
        description: obsDesc.trim(),
        referenceMetadata: hasMeta
          ? {
              label: obsRefLabel.trim() || null,
              referenceId: obsRefId.trim() || null,
              mimeType: null,
              uri: null,
            }
          : null,
      });
      setObsDesc('');
      setObsRefLabel('');
      setObsRefId('');
    });
  };

  const handleEscalateSubmit = async (event: React.FormEvent, observationId: string) => {
    event.preventDefault();
    if (!incClass) {
      setActionError('Explicitly select an incident classification.');
      return;
    }
    if (!incSeverity) {
      setActionError('Explicitly select an incident severity.');
      return;
    }

    await runAction(async () => {
      const createdCode = await onCreateIncidentFromObservation({
        sessionId: session.id,
        observationId,
        incidentCode: incCode.trim().toUpperCase(),
        title: incTitle.trim(),
        classification: incClass,
        severity: incSeverity,
        isDemo: session.isDemo,
      });
      setEscalatingObsId(null);
      setIncCode('');
      setIncTitle('');
      setIncClass('');
      setIncSeverity('');
      setEscalatedMessage(`Incident ${createdCode} created from observation.`);
    });
  };

  const canRecordObservations =
    canExecuteThisSession && (session.status === 'IN_PROGRESS' || session.status === 'PAUSED');

  return (
    <article className="catalogue-panel stack-5">
      <div className="catalogue-panel-head">
        <div className="stack-2">
          <div className="catalogue-badge-row">
            {session.isDemo ? <span className="demo-badge">DEMO</span> : null}
            <span className="badge-pill">{session.sessionCode}</span>
            <span className={SESSION_STATUS_CLASS[session.status]}>{session.status}</span>
          </div>
          <h2 className="type-heading-md">
            {session.batteryPack.manufacturer} -- {session.batteryPack.modelName}
          </h2>
          <p className="type-small">
            Pinned procedure:{' '}
            <strong>
              {session.procedureVersion.procedureCode} · v{session.procedureVersion.versionNumber}
            </strong>{' '}
            ({session.procedureVersion.procedureTitle})
          </p>
        </div>
        <div className="pill-actions">
          <button
            type="button"
            className="btn-3d btn-3d--secondary btn-3d--sm"
            onClick={onOpenProcedures}
          >
            View procedures
          </button>
          <button
            type="button"
            className="btn-3d btn-3d--secondary btn-3d--sm"
            onClick={onOpenIncidents}
          >
            View incidents
          </button>
        </div>
      </div>

      {session.isDemo || session.procedureVersion.procedureIsDemo ? (
        <div className="demo-notice" role="note">
          <strong>DEMO session:</strong> Synthetic demonstration workflow record. Not real
          operational teardown data.
        </div>
      ) : null}

      {session.procedureVersion.status !== 'APPROVED' ||
      session.procedureVersion.procedureIsArchived ? (
        <div className="demo-notice" role="note">
          <strong>Historical procedure reference preserved:</strong> This session remains pinned to{' '}
          {session.procedureVersion.procedureCode} v{session.procedureVersion.versionNumber} (now{' '}
          {session.procedureVersion.procedureIsArchived
            ? 'archived'
            : session.procedureVersion.status}
          ).
        </div>
      ) : null}

      {actionError ? (
        <div role="alert" className="catalogue-alert">
          {actionError}
        </div>
      ) : null}

      {/* Session Metadata */}
      <dl className="detail-list">
        <div className="detail-row">
          <dt className="detail-term">Exact procedure version</dt>
          <dd className="detail-value">
            {session.procedureVersion.procedureCode} v{session.procedureVersion.versionNumber} (
            {session.procedureVersion.status})
          </dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Procedure SHA-256</dt>
          <dd className="detail-value proc-hash">
            {session.procedureVersion.contentHash.slice(0, 16)}…
          </dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Assigned operator</dt>
          <dd className="detail-value">{session.assignedOperator.displayName}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Created by</dt>
          <dd className="detail-value">
            {session.createdBy.displayName} ({formatDate(session.createdAt)})
          </dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Started</dt>
          <dd className="detail-value">
            {session.startedAt
              ? `${session.startedBy?.displayName ?? 'Operator'} (${formatDate(session.startedAt)})`
              : 'Not started'}
          </dd>
        </div>
        {session.completedAt ? (
          <div className="detail-row">
            <dt className="detail-term">Completed</dt>
            <dd className="detail-value">
              {session.completedBy?.displayName ?? 'Operator'} ({formatDate(session.completedAt)})
            </dd>
          </div>
        ) : null}
        {session.cancelledAt ? (
          <div className="detail-row">
            <dt className="detail-term">Cancelled</dt>
            <dd className="detail-value">
              {session.cancelledBy?.displayName ?? 'Supervisor'} ({formatDate(session.cancelledAt)})
            </dd>
          </div>
        ) : null}
      </dl>

      {session.summary ? (
        <div className="stack-1">
          <h3 className="type-label">Summary</h3>
          <p className="type-small">{session.summary}</p>
        </div>
      ) : null}

      {session.cancellationReason ? (
        <div className="catalogue-alert" role="note">
          <strong>Cancellation reason:</strong> {session.cancellationReason}
        </div>
      ) : null}

      {/* Permission-Gated Lifecycle Controls */}
      {session.status !== 'COMPLETED' && session.status !== 'CANCELLED' ? (
        <div className="stack-3">
          <div className="catalogue-detail-actions">
            {canExecuteThisSession && session.status === 'PLANNED' ? (
              <button
                type="button"
                className="btn-3d btn-3d--primary"
                disabled={isBusy}
                onClick={() => {
                  void runAction(onStart);
                }}
              >
                {isBusy ? 'Starting...' : 'Start session'}
              </button>
            ) : null}

            {canExecuteThisSession && session.status === 'IN_PROGRESS' ? (
              <>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary"
                  disabled={isBusy}
                  onClick={() => {
                    void runAction(onPause);
                  }}
                >
                  Pause
                </button>
                <button
                  type="button"
                  className="btn-3d btn-3d--primary"
                  disabled={isBusy}
                  onClick={() => {
                    setShowCancelForm(false);
                    setShowCompleteForm((v) => !v);
                  }}
                >
                  Complete session
                </button>
              </>
            ) : null}

            {canExecuteThisSession && session.status === 'PAUSED' ? (
              <button
                type="button"
                className="btn-3d btn-3d--primary"
                disabled={isBusy}
                onClick={() => {
                  void runAction(onResume);
                }}
              >
                Resume session
              </button>
            ) : null}

            {canManage ? (
              <button
                type="button"
                className="btn-3d btn-3d--danger"
                disabled={isBusy}
                onClick={() => {
                  setShowCompleteForm(false);
                  setShowCancelForm((v) => !v);
                }}
              >
                Cancel session
              </button>
            ) : null}
          </div>

          {showCompleteForm ? (
            <form className="proc-subcard stack-3" onSubmit={handleCompleteSubmit}>
              <label htmlFor="complete-summary" className="form-label">
                Completion summary (optional)
              </label>
              <textarea
                id="complete-summary"
                rows={2}
                className="form-input form-textarea"
                value={completionSummary}
                onChange={(e) => setCompletionSummary(e.target.value)}
                placeholder="Summarize session completion notes"
              />
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn-3d btn-3d--primary btn-3d--sm"
                  disabled={isBusy}
                >
                  Confirm completion
                </button>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setShowCompleteForm(false)}
                >
                  Dismiss
                </button>
              </div>
            </form>
          ) : null}

          {showCancelForm ? (
            <form className="delete-confirm-bar stack-3" onSubmit={handleCancelSubmit}>
              <label htmlFor="cancel-reason" className="form-label">
                Cancellation reason <span aria-hidden="true">*</span>
              </label>
              <input
                id="cancel-reason"
                type="text"
                className="form-input"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="State why this session is being cancelled"
                required
              />
              <div className="delete-confirm-buttons">
                <button
                  type="submit"
                  className="btn-3d btn-3d--danger btn-3d--sm"
                  disabled={isBusy}
                >
                  Confirm cancellation
                </button>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setShowCancelForm(false)}
                >
                  Dismiss
                </button>
              </div>
            </form>
          ) : null}

          {canManage && operators.length > 0 ? (
            <form className="proc-subcard stack-3" onSubmit={handleReassignSubmit}>
              <strong className="type-label">Reassign operator</strong>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="session-reassign-operator" className="form-label">
                    Assigned operator
                  </label>
                  <select
                    id="session-reassign-operator"
                    className="form-input"
                    value={selectedOperatorId}
                    onChange={(e) => setSelectedOperatorId(e.target.value)}
                  >
                    {operators.map((op) => (
                      <option key={op.id} value={op.id}>
                        {op.displayName} ({op.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="session-reassign-notes" className="form-label">
                    Handover note (optional)
                  </label>
                  <input
                    id="session-reassign-notes"
                    type="text"
                    className="form-input"
                    value={reassignNotes}
                    onChange={(e) => setReassignNotes(e.target.value)}
                    placeholder="Reason for shift handover or reassignment"
                  />
                </div>
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  disabled={isBusy || selectedOperatorId === session.assignedOperator.id}
                >
                  Save reassignment
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* Append-Only Observation Timeline */}
      <section className="stack-3" aria-label="Session observations">
        <h3 className="type-label">
          Observations ({session.observations.length}) -- append-only log
        </h3>

        {escalatedMessage ? (
          <div className="demo-notice" role="status">
            <span>{escalatedMessage} </span>
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm"
              onClick={onOpenIncidents}
            >
              View in Incidents
            </button>
          </div>
        ) : null}

        {session.observations.length === 0 ? (
          <p className="type-small">No observations recorded yet.</p>
        ) : (
          <ol className="proc-step-list">
            {session.observations.map((obs) => {
              const canEscalate =
                canReportIncident && isObservationEligibleForIncident(obs.observationType);
              const isEscalating = escalatingObsId === obs.id;

              return (
                <li key={obs.id} className="proc-subcard stack-2">
                  <div className="catalogue-item-top">
                    <span className="badge-pill">
                      {OBSERVATION_TYPE_LABELS[obs.observationType]}
                    </span>
                    <span className="setup-status-note">
                      {obs.recordedBy.displayName} · {formatDate(obs.recordedAt)}
                    </span>
                  </div>
                  <p className="type-small">{obs.description}</p>
                  {obs.referenceMetadata &&
                  (obs.referenceMetadata.label || obs.referenceMetadata.referenceId) ? (
                    <p className="setup-status-note">
                      Ref:{' '}
                      {[obs.referenceMetadata.label, obs.referenceMetadata.referenceId]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}

                  {canEscalate ? (
                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn-3d btn-3d--secondary btn-3d--sm"
                        disabled={isBusy}
                        onClick={() => {
                          setActionError(null);
                          setEscalatedMessage(null);
                          setEscalatingObsId(isEscalating ? null : obs.id);
                        }}
                      >
                        {isEscalating ? 'Hide incident form' : 'Create incident from observation'}
                      </button>
                    </div>
                  ) : null}

                  {isEscalating ? (
                    <form
                      className="proc-subcard stack-3"
                      onSubmit={(e) => {
                        void handleEscalateSubmit(e, obs.id);
                      }}
                    >
                      <strong className="type-label">Escalate observation to incident</strong>
                      <div className="form-grid">
                        <div className="form-field">
                          <label htmlFor={`esc-code-${obs.id}`} className="form-label">
                            Incident code <span aria-hidden="true">*</span>
                          </label>
                          <input
                            id={`esc-code-${obs.id}`}
                            type="text"
                            className="form-input"
                            value={incCode}
                            onChange={(e) => setIncCode(e.target.value)}
                            placeholder="e.g. DEMO-INC-001"
                            required
                          />
                        </div>
                        <div className="form-field">
                          <label htmlFor={`esc-title-${obs.id}`} className="form-label">
                            Title <span aria-hidden="true">*</span>
                          </label>
                          <input
                            id={`esc-title-${obs.id}`}
                            type="text"
                            className="form-input"
                            value={incTitle}
                            onChange={(e) => setIncTitle(e.target.value)}
                            placeholder="Concise incident title"
                            required
                          />
                        </div>
                        <div className="form-field">
                          <label htmlFor={`esc-class-${obs.id}`} className="form-label">
                            Classification <span aria-hidden="true">*</span>
                          </label>
                          <select
                            id={`esc-class-${obs.id}`}
                            className="form-input"
                            value={incClass}
                            onChange={(e) =>
                              setIncClass(e.target.value as IncidentClassification | '')
                            }
                            required
                          >
                            <option value="">Select classification...</option>
                            {INCIDENT_CLASSIFICATIONS.map((c) => (
                              <option key={c} value={c}>
                                {INCIDENT_CLASSIFICATION_LABELS[c]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="form-field">
                          <label htmlFor={`esc-sev-${obs.id}`} className="form-label">
                            Severity <span aria-hidden="true">*</span>
                          </label>
                          <select
                            id={`esc-sev-${obs.id}`}
                            className="form-input"
                            value={incSeverity}
                            onChange={(e) =>
                              setIncSeverity(e.target.value as IncidentSeverity | '')
                            }
                            required
                          >
                            <option value="">Select severity...</option>
                            {INCIDENT_SEVERITIES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="form-actions">
                        <button
                          type="submit"
                          className="btn-3d btn-3d--primary btn-3d--sm"
                          disabled={isBusy}
                        >
                          Confirm escalation
                        </button>
                        <button
                          type="button"
                          className="btn-3d btn-3d--secondary btn-3d--sm"
                          onClick={() => setEscalatingObsId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}

        {canRecordObservations ? (
          <form className="proc-subcard stack-3" onSubmit={handleObservationSubmit}>
            <strong className="type-label">Record observation</strong>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="obs-type" className="form-label">
                  Category
                </label>
                <select
                  id="obs-type"
                  className="form-input"
                  value={obsType}
                  onChange={(e) => setObsType(e.target.value as SessionObservationType)}
                >
                  {SESSION_OBSERVATION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {OBSERVATION_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="obs-ref-id" className="form-label">
                  Optional reference / attachment ID
                </label>
                <input
                  id="obs-ref-id"
                  type="text"
                  className="form-input"
                  value={obsRefId}
                  onChange={(e) => setObsRefId(e.target.value)}
                  placeholder="e.g. IMG-001 or LOG-REF"
                />
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="obs-ref-label" className="form-label">
                Optional attachment label
              </label>
              <input
                id="obs-ref-label"
                type="text"
                className="form-input"
                value={obsRefLabel}
                onChange={(e) => setObsRefLabel(e.target.value)}
                placeholder="e.g. Thermal reading photo metadata"
              />
            </div>
            <div className="form-field">
              <label htmlFor="obs-desc" className="form-label">
                Observation description <span aria-hidden="true">*</span>
              </label>
              <textarea
                id="obs-desc"
                rows={2}
                className="form-input form-textarea"
                value={obsDesc}
                onChange={(e) => setObsDesc(e.target.value)}
                placeholder="Record factual observation (append-only)"
                required
              />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-3d btn-3d--primary btn-3d--sm" disabled={isBusy}>
                Append observation
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Linked Evidence & Media */}
      <LinkedEvidenceSection filter={{ teardownSessionId: session.id }} />

      {/* Immutable Lifecycle History */}
      {events.length > 0 ? (
        <section className="stack-2" aria-label="Session lifecycle history">
          <h3 className="type-label">Session history ({events.length})</h3>
          <ul className="audit-log-list" role="list">
            {events.map((ev) => (
              <li key={ev.id} className="audit-log-row">
                <span className="audit-action">{ev.eventType}</span>
                <span className="type-small">
                  {ev.actor.displayName}
                  {ev.fromStatus && ev.toStatus ? ` · ${ev.fromStatus} → ${ev.toStatus}` : ''}
                  {ev.notes ? ` · ${ev.notes}` : ''}
                </span>
                <span className="setup-status-note">{formatDate(ev.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
