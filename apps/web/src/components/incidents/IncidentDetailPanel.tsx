import {
  INCIDENT_CLASSIFICATION_LABELS,
  INCIDENT_NOTE_TYPE_LABELS,
  INCIDENT_NOTE_TYPES,
  INCIDENT_STATUS_LABELS,
  OBSERVATION_TYPE_LABELS,
  type ActorSummary,
  type CreateIncidentNoteInput,
  type IncidentDetail,
  type IncidentEvent,
  type IncidentNoteType,
  type IncidentSeverity,
  type IncidentStatus,
} from '@battery-teardown/shared';
import { useState } from 'react';

import { LinkedEvidenceSection } from '../evidence/LinkedEvidenceSection';

interface IncidentDetailPanelProps {
  incident: IncidentDetail;
  events: IncidentEvent[];
  investigators: ActorSummary[];
  canManage: boolean;
  canManageSafety: boolean;
  onAcknowledge: (notes?: string) => Promise<void>;
  onAssign: (investigatorId: string, notes?: string) => Promise<void>;
  onStartInvestigation: (notes?: string) => Promise<void>;
  onAddNote: (input: CreateIncidentNoteInput) => Promise<void>;
  onResolve: (resolutionSummary: string) => Promise<void>;
  onClose: (notes?: string) => Promise<void>;
  onReopen: (reason: string) => Promise<void>;
}

const STATUS_CLASS: Record<IncidentStatus, string> = {
  OPEN: 'proc-status proc-status--rejected',
  ACKNOWLEDGED: 'proc-status proc-status--draft',
  UNDER_INVESTIGATION: 'proc-status proc-status--review',
  RESOLVED: 'proc-status proc-status--approved',
  CLOSED: 'proc-status proc-status--archived',
};

const SEVERITY_CLASS: Record<IncidentSeverity, string> = {
  LOW: 'proc-status proc-status--archived',
  MEDIUM: 'proc-status proc-status--draft',
  HIGH: 'proc-status proc-status--review',
  CRITICAL: 'proc-status proc-status--rejected',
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

export function IncidentDetailPanel({
  incident,
  events,
  investigators,
  canManage,
  canManageSafety,
  onAcknowledge,
  onAssign,
  onStartInvestigation,
  onAddNote,
  onResolve,
  onClose,
  onReopen,
}: IncidentDetailPanelProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [selectedInvestigatorId, setSelectedInvestigatorId] = useState(
    incident.assignedInvestigator?.id ?? '',
  );
  const [assignNotes, setAssignNotes] = useState('');

  const [noteType, setNoteType] = useState<IncidentNoteType>('INVESTIGATION_UPDATE');
  const [noteDesc, setNoteDesc] = useState('');

  const [showResolveForm, setShowResolveForm] = useState(false);
  const [resolutionSummary, setResolutionSummary] = useState('');

  const [showReopenForm, setShowReopenForm] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const isSafetyConcern = incident.classification === 'SAFETY_CONCERN';
  const canResolveOrClose = canManage && (!isSafetyConcern || canManageSafety);

  const runAction = async (fn: () => Promise<void>) => {
    setActionError(null);
    setIsBusy(true);
    try {
      await fn();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Incident action failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleAssignSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedInvestigatorId) {
      setActionError('Select an investigator to assign.');
      return;
    }
    await runAction(async () => {
      await onAssign(selectedInvestigatorId, assignNotes.trim() || undefined);
      setAssignNotes('');
    });
  };

  const handleNoteSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (noteDesc.trim().length < 3) {
      setActionError('Investigation note must be at least 3 characters.');
      return;
    }
    await runAction(async () => {
      await onAddNote({
        noteType,
        description: noteDesc.trim(),
      });
      setNoteDesc('');
    });
  };

  const handleResolveSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (resolutionSummary.trim().length < 10) {
      setActionError('Resolution summary must be at least 10 characters.');
      return;
    }
    await runAction(async () => {
      await onResolve(resolutionSummary.trim());
      setShowResolveForm(false);
      setResolutionSummary('');
    });
  };

  const handleReopenSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (reopenReason.trim().length < 10) {
      setActionError('Reopening reason must be at least 10 characters.');
      return;
    }
    await runAction(async () => {
      await onReopen(reopenReason.trim());
      setShowReopenForm(false);
      setReopenReason('');
    });
  };

  return (
    <article className="catalogue-panel stack-5">
      <div className="catalogue-panel-head">
        <div className="stack-2">
          <div className="catalogue-badge-row">
            {incident.isDemo ? (
              <span className="demo-badge">DEMO</span>
            ) : (
              <span className="badge-pill">OPERATIONAL</span>
            )}
            <span className="badge-pill">{incident.incidentCode}</span>
            <span className={STATUS_CLASS[incident.status]}>
              {INCIDENT_STATUS_LABELS[incident.status]}
            </span>
            <span className={SEVERITY_CLASS[incident.severity]}>{incident.severity}</span>
            <span className="badge-pill">
              {INCIDENT_CLASSIFICATION_LABELS[incident.classification]}
            </span>
          </div>
          <h2 className="type-heading-md">{incident.title}</h2>
          <p className="type-small">{incident.description}</p>
        </div>
      </div>

      {incident.isDemo ? (
        <div className="demo-notice" role="note">
          <strong>DEMO incident:</strong> Synthetic demonstration record. Not real operational
          safety or incident data.
        </div>
      ) : null}

      {isSafetyConcern && canManage && !canManageSafety ? (
        <div className="demo-notice" role="note">
          <strong>Safety authority required for closure:</strong> Resolution and closure of Safety
          Concern incidents require a Safety Officer or authorized safety role.
        </div>
      ) : null}

      {actionError ? (
        <div role="alert" className="catalogue-alert">
          {actionError}
        </div>
      ) : null}

      {/* Core Metadata */}
      <dl className="detail-list">
        <div className="detail-row">
          <dt className="detail-term">Reporter</dt>
          <dd className="detail-value">
            {incident.reporter.displayName} ({formatDate(incident.createdAt)})
          </dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Assigned investigator</dt>
          <dd className="detail-value">
            {incident.assignedInvestigator
              ? incident.assignedInvestigator.displayName
              : 'Unassigned'}
          </dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Linked battery pack</dt>
          <dd className="detail-value">
            {incident.batteryPack
              ? `${incident.batteryPack.isDemo ? '[DEMO] ' : ''}${incident.batteryPack.manufacturer} -- ${incident.batteryPack.modelName}`
              : 'None'}
          </dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Linked teardown session</dt>
          <dd className="detail-value">
            {incident.teardownSession
              ? `${incident.teardownSession.isDemo ? '[DEMO] ' : ''}${incident.teardownSession.sessionCode} (${incident.teardownSession.status})`
              : 'None'}
          </dd>
        </div>
        {incident.acknowledgedAt ? (
          <div className="detail-row">
            <dt className="detail-term">Acknowledged</dt>
            <dd className="detail-value">
              {incident.acknowledgedBy?.displayName ?? 'Manager'} (
              {formatDate(incident.acknowledgedAt)})
            </dd>
          </div>
        ) : null}
        {incident.resolvedAt ? (
          <div className="detail-row">
            <dt className="detail-term">Resolved</dt>
            <dd className="detail-value">
              {incident.resolvedBy?.displayName ?? 'Investigator'} (
              {formatDate(incident.resolvedAt)})
            </dd>
          </div>
        ) : null}
        {incident.closedAt ? (
          <div className="detail-row">
            <dt className="detail-term">Closed</dt>
            <dd className="detail-value">
              {incident.closedBy?.displayName ?? 'Manager'} ({formatDate(incident.closedAt)})
            </dd>
          </div>
        ) : null}
        {incident.reopenedAt ? (
          <div className="detail-row">
            <dt className="detail-term">Last reopened</dt>
            <dd className="detail-value">
              {incident.reopenedBy?.displayName ?? 'Manager'} ({formatDate(incident.reopenedAt)})
            </dd>
          </div>
        ) : null}
      </dl>

      {/* Linked Original Observation (Read-Only Preserved) */}
      {incident.sessionObservation ? (
        <section className="proc-subcard stack-2" aria-label="Linked session observation">
          <div className="catalogue-item-top">
            <strong className="type-label">Source session observation (immutable)</strong>
            <span className="badge-pill">
              {OBSERVATION_TYPE_LABELS[incident.sessionObservation.observationType]}
            </span>
          </div>
          <p className="type-small">{incident.sessionObservation.description}</p>
          <p className="setup-status-note">
            Recorded by {incident.sessionObservation.recordedBy.displayName} ·{' '}
            {formatDate(incident.sessionObservation.recordedAt)}
          </p>
        </section>
      ) : null}

      {incident.resolutionSummary ? (
        <div className="proc-subcard stack-1">
          <strong className="type-label">Resolution summary</strong>
          <p className="type-small">{incident.resolutionSummary}</p>
        </div>
      ) : null}

      {incident.reopenReason ? (
        <div className="catalogue-alert" role="note">
          <strong>Reopen reason:</strong> {incident.reopenReason}
        </div>
      ) : null}

      {/* Management & Investigation Controls */}
      {canManage ? (
        <section className="stack-3" aria-label="Incident workflow controls">
          <div className="catalogue-detail-actions">
            {incident.status === 'OPEN' ? (
              <button
                type="button"
                className="btn-3d btn-3d--primary"
                disabled={isBusy}
                onClick={() => {
                  void runAction(() => onAcknowledge());
                }}
              >
                Acknowledge
              </button>
            ) : null}

            {incident.status === 'OPEN' || incident.status === 'ACKNOWLEDGED' ? (
              <button
                type="button"
                className="btn-3d btn-3d--secondary"
                disabled={isBusy}
                onClick={() => {
                  void runAction(() => onStartInvestigation());
                }}
              >
                Start investigation
              </button>
            ) : null}

            {(incident.status === 'ACKNOWLEDGED' || incident.status === 'UNDER_INVESTIGATION') &&
            canResolveOrClose ? (
              <button
                type="button"
                className="btn-3d btn-3d--primary"
                disabled={isBusy}
                onClick={() => {
                  setShowReopenForm(false);
                  setShowResolveForm((v) => !v);
                }}
              >
                Resolve incident
              </button>
            ) : null}

            {incident.status === 'RESOLVED' && canResolveOrClose ? (
              <button
                type="button"
                className="btn-3d btn-3d--primary"
                disabled={isBusy}
                onClick={() => {
                  void runAction(() => onClose());
                }}
              >
                Close incident
              </button>
            ) : null}

            {incident.status === 'RESOLVED' || incident.status === 'CLOSED' ? (
              <button
                type="button"
                className="btn-3d btn-3d--danger"
                disabled={isBusy}
                onClick={() => {
                  setShowResolveForm(false);
                  setShowReopenForm((v) => !v);
                }}
              >
                Reopen incident
              </button>
            ) : null}
          </div>

          {showResolveForm ? (
            <form className="proc-subcard stack-3" onSubmit={handleResolveSubmit}>
              <label htmlFor="inc-resolve-summary" className="form-label">
                Resolution summary <span aria-hidden="true">*</span>
              </label>
              <textarea
                id="inc-resolve-summary"
                rows={3}
                className="form-input form-textarea"
                value={resolutionSummary}
                onChange={(e) => setResolutionSummary(e.target.value)}
                placeholder="Document verified factual findings and basis for resolution (min 10 characters)"
                required
              />
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn-3d btn-3d--primary btn-3d--sm"
                  disabled={isBusy}
                >
                  Confirm resolution
                </button>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setShowResolveForm(false)}
                >
                  Dismiss
                </button>
              </div>
            </form>
          ) : null}

          {showReopenForm ? (
            <form className="delete-confirm-bar stack-3" onSubmit={handleReopenSubmit}>
              <label htmlFor="inc-reopen-reason" className="form-label">
                Reopening reason <span aria-hidden="true">*</span>
              </label>
              <textarea
                id="inc-reopen-reason"
                rows={2}
                className="form-input form-textarea"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Explain why this incident is being reopened (min 10 characters)"
                required
              />
              <div className="delete-confirm-buttons">
                <button
                  type="submit"
                  className="btn-3d btn-3d--danger btn-3d--sm"
                  disabled={isBusy}
                >
                  Confirm reopen
                </button>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setShowReopenForm(false)}
                >
                  Dismiss
                </button>
              </div>
            </form>
          ) : null}

          {/* Investigator Assignment */}
          {incident.status !== 'RESOLVED' && incident.status !== 'CLOSED' ? (
            <form className="proc-subcard stack-3" onSubmit={handleAssignSubmit}>
              <strong className="type-label">
                {incident.assignedInvestigator ? 'Reassign investigator' : 'Assign investigator'}
              </strong>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="inc-investigator" className="form-label">
                    Investigator
                  </label>
                  <select
                    id="inc-investigator"
                    className="form-input"
                    value={selectedInvestigatorId}
                    onChange={(e) => setSelectedInvestigatorId(e.target.value)}
                  >
                    <option value="">Select investigator...</option>
                    {investigators.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.displayName} ({inv.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="inc-assign-notes" className="form-label">
                    Assignment note (optional)
                  </label>
                  <input
                    id="inc-assign-notes"
                    type="text"
                    className="form-input"
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                    placeholder="Optional handover note"
                  />
                </div>
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  disabled={isBusy}
                >
                  Save assignment
                </button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}

      {/* Append-Only Investigation Notes */}
      <section className="stack-3" aria-label="Investigation notes">
        <h3 className="type-label">
          Investigation notes ({incident.notes.length}) -- append-only log
        </h3>

        {incident.notes.length === 0 ? (
          <p className="type-small">No investigation notes recorded yet.</p>
        ) : (
          <ol className="proc-step-list">
            {incident.notes.map((note) => (
              <li key={note.id} className="proc-subcard stack-1">
                <div className="catalogue-item-top">
                  <span className="badge-pill">{INCIDENT_NOTE_TYPE_LABELS[note.noteType]}</span>
                  <span className="setup-status-note">
                    {note.author.displayName} · {formatDate(note.createdAt)}
                  </span>
                </div>
                <p className="type-small">{note.description}</p>
              </li>
            ))}
          </ol>
        )}

        {canManage && incident.status !== 'CLOSED' ? (
          <form className="proc-subcard stack-3" onSubmit={handleNoteSubmit}>
            <strong className="type-label">Append investigation note</strong>
            <div className="form-field">
              <label htmlFor="inc-note-type" className="form-label">
                Note type
              </label>
              <select
                id="inc-note-type"
                className="form-input"
                value={noteType}
                onChange={(e) => setNoteType(e.target.value as IncidentNoteType)}
              >
                {INCIDENT_NOTE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {INCIDENT_NOTE_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="inc-note-desc" className="form-label">
                Description <span aria-hidden="true">*</span>
              </label>
              <textarea
                id="inc-note-desc"
                rows={2}
                className="form-input form-textarea"
                value={noteDesc}
                onChange={(e) => setNoteDesc(e.target.value)}
                placeholder="Record factual investigation notes (append-only, cannot be edited)"
                required
              />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-3d btn-3d--primary btn-3d--sm" disabled={isBusy}>
                Append note
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Linked Evidence & Media */}
      <LinkedEvidenceSection filter={{ incidentId: incident.id }} />

      {/* Immutable Chronological Incident Event History */}
      {events.length > 0 ? (
        <section className="stack-2" aria-label="Incident event history">
          <h3 className="type-label">Incident event history ({events.length})</h3>
          <ul className="audit-log-list" role="list">
            {events.map((ev) => (
              <li key={ev.id} className="audit-log-row">
                <span className="audit-action">{ev.eventType}</span>
                <span className="type-small">
                  {ev.actor.displayName}
                  {ev.fromStatus && ev.toStatus && ev.fromStatus !== ev.toStatus
                    ? ` · ${ev.fromStatus} → ${ev.toStatus}`
                    : ''}
                  {` · ${ev.description}`}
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
