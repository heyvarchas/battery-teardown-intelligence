import {
  EVIDENCE_CATEGORY_LABELS,
  EVIDENCE_TARGET_TYPE_LABELS,
  type BatteryPack,
  type EvidenceDetail,
  type EvidenceEvent,
  type EvidenceTargetType,
  type IncidentSummary,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import { useState } from 'react';

import { getEvidenceDownloadUrl } from '../../api/evidence';

interface EvidenceDetailPanelProps {
  evidence: EvidenceDetail;
  events: EvidenceEvent[];
  batteries: BatteryPack[];
  sessions: TeardownSessionSummary[];
  incidents: IncidentSummary[];
  canManageAssociations: boolean;
  canArchive: boolean;
  onAddAssociation: (targetType: EvidenceTargetType, targetId: string) => Promise<void>;
  onRemoveAssociation: (associationId: string, reason?: string) => Promise<void>;
  onArchive: (reason: string) => Promise<void>;
}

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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function EvidenceDetailPanel({
  evidence,
  events,
  batteries,
  sessions,
  incidents,
  canManageAssociations,
  canArchive,
  onAddAssociation,
  onRemoveAssociation,
  onArchive,
}: EvidenceDetailPanelProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [targetType, setTargetType] = useState<EvidenceTargetType>('BATTERY_PACK');
  const [targetId, setTargetId] = useState('');

  const [showArchiveForm, setShowArchiveForm] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');

  const runAction = async (fn: () => Promise<void>) => {
    setActionError(null);
    setIsBusy(true);
    try {
      await fn();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Evidence action failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleAssociateSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!targetId) {
      setActionError('Select a target record to associate.');
      return;
    }
    await runAction(async () => {
      await onAddAssociation(targetType, targetId);
      setTargetId('');
    });
  };

  const handleArchiveSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (archiveReason.trim().length < 5) {
      setActionError('Archival reason must be at least 5 characters.');
      return;
    }
    await runAction(async () => {
      await onArchive(archiveReason.trim());
      setShowArchiveForm(false);
      setArchiveReason('');
    });
  };

  return (
    <article className="catalogue-panel stack-5">
      <div className="catalogue-panel-head">
        <div className="stack-2">
          <div className="catalogue-badge-row">
            {evidence.isDemo ? (
              <span className="demo-badge">DEMO</span>
            ) : (
              <span className="badge-pill">OPERATIONAL</span>
            )}
            <span className="badge-pill">{evidence.evidenceCode}</span>
            <span className="badge-pill">{EVIDENCE_CATEGORY_LABELS[evidence.category]}</span>
            <span
              className={
                evidence.storageStatus === 'ACTIVE'
                  ? 'proc-status proc-status--approved'
                  : 'proc-status proc-status--archived'
              }
            >
              {evidence.storageStatus}
            </span>
          </div>
          <h2 className="type-heading-md">{evidence.originalFilename}</h2>
          {evidence.description ? <p className="type-small">{evidence.description}</p> : null}
        </div>
      </div>

      {evidence.isDemo ? (
        <div className="demo-notice" role="note">
          <strong>DEMO evidence:</strong> Synthetic demonstration artifact. Not real operational
          inspection or safety evidence.
        </div>
      ) : null}

      {actionError ? (
        <div role="alert" className="catalogue-alert">
          {actionError}
        </div>
      ) : null}

      {/* Safe Image Preview (PNG / JPEG / WEBP only, served through authenticated download endpoint) */}
      {evidence.isPreviewableImage ? (
        <figure className="proc-subcard stack-2">
          <img
            src={getEvidenceDownloadUrl(evidence.id, true)}
            alt={`${evidence.originalFilename} authenticated preview`}
            className="evidence-preview-img"
          />
          <figcaption className="setup-status-note">
            Raw uploaded image record (SHA-256 verified on retrieval). Images do not automatically
            certify battery condition or safety status.
          </figcaption>
        </figure>
      ) : null}

      {/* Metadata & Hash Verification */}
      <dl className="detail-list">
        <div className="detail-row">
          <dt className="detail-term">MIME type</dt>
          <dd className="detail-value">{evidence.mimeType}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">File size</dt>
          <dd className="detail-value">{formatBytes(evidence.fileSizeBytes)}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">SHA-256 hash</dt>
          <dd className="detail-value proc-hash">{evidence.sha256Hash}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Uploaded by</dt>
          <dd className="detail-value">
            {evidence.uploadedBy.displayName} ({formatDate(evidence.uploadedAt)})
          </dd>
        </div>
        {evidence.archivedAt ? (
          <div className="detail-row">
            <dt className="detail-term">Archived</dt>
            <dd className="detail-value">
              {evidence.archivedBy?.displayName ?? 'Manager'} ({formatDate(evidence.archivedAt)})
              {evidence.archiveReason ? ` -- ${evidence.archiveReason}` : ''}
            </dd>
          </div>
        ) : null}
      </dl>

      {/* Authorized Download & Archive Actions */}
      <div className="catalogue-detail-actions">
        <a href={getEvidenceDownloadUrl(evidence.id, false)} className="btn-3d btn-3d--primary">
          Download verified file
        </a>

        {canArchive && evidence.storageStatus === 'ACTIVE' ? (
          <button
            type="button"
            className="btn-3d btn-3d--danger"
            disabled={isBusy}
            onClick={() => setShowArchiveForm((v) => !v)}
          >
            Archive evidence
          </button>
        ) : null}
      </div>

      {showArchiveForm ? (
        <form className="delete-confirm-bar stack-3" onSubmit={handleArchiveSubmit}>
          <label htmlFor="evd-archive-reason" className="form-label">
            Archival reason <span aria-hidden="true">*</span>
          </label>
          <input
            id="evd-archive-reason"
            type="text"
            className="form-input"
            value={archiveReason}
            onChange={(e) => setArchiveReason(e.target.value)}
            placeholder="State why this evidence is being archived (original file & hash remain preserved)"
            required
          />
          <div className="delete-confirm-buttons">
            <button type="submit" className="btn-3d btn-3d--danger btn-3d--sm" disabled={isBusy}>
              Confirm archive
            </button>
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm"
              onClick={() => setShowArchiveForm(false)}
            >
              Dismiss
            </button>
          </div>
        </form>
      ) : null}

      {/* Explicit Relational Associations */}
      <section className="stack-3" aria-label="Linked platform records">
        <h3 className="type-label">Active associations ({evidence.associations.length})</h3>
        {evidence.associations.length === 0 ? (
          <p className="type-small">No active record associations.</p>
        ) : (
          <ul className="proc-step-list" role="list">
            {evidence.associations.map((assoc) => (
              <li key={assoc.id} className="proc-subcard">
                <div className="catalogue-item-top">
                  <div className="stack-1">
                    <span className="badge-pill">
                      {EVIDENCE_TARGET_TYPE_LABELS[assoc.targetType]}
                    </span>
                    <strong className="type-small">{assoc.targetLabel}</strong>
                    <span className="setup-status-note">
                      Linked by {assoc.associatedBy.displayName} · {formatDate(assoc.associatedAt)}
                    </span>
                  </div>
                  {canManageAssociations ? (
                    <button
                      type="button"
                      className="btn-3d btn-3d--secondary btn-3d--sm"
                      disabled={isBusy}
                      onClick={() => {
                        void runAction(() => onRemoveAssociation(assoc.id));
                      }}
                    >
                      Remove link
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}

        {canManageAssociations && evidence.storageStatus === 'ACTIVE' ? (
          <form className="proc-subcard stack-3" onSubmit={handleAssociateSubmit}>
            <strong className="type-label">Link to record</strong>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="evd-link-type" className="form-label">
                  Record type
                </label>
                <select
                  id="evd-link-type"
                  className="form-input"
                  value={targetType}
                  onChange={(e) => {
                    setTargetType(e.target.value as EvidenceTargetType);
                    setTargetId('');
                  }}
                >
                  <option value="BATTERY_PACK">Battery pack</option>
                  <option value="TEARDOWN_SESSION">Teardown session</option>
                  <option value="INCIDENT">Incident</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="evd-link-id" className="form-label">
                  Record
                </label>
                <select
                  id="evd-link-id"
                  className="form-input"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  <option value="">Select record...</option>
                  {targetType === 'BATTERY_PACK'
                    ? batteries.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.isDemo ? '[DEMO] ' : ''}
                          {b.manufacturer} -- {b.modelName}
                        </option>
                      ))
                    : targetType === 'TEARDOWN_SESSION'
                      ? sessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.isDemo ? '[DEMO] ' : ''}
                            {s.sessionCode} ({s.status})
                          </option>
                        ))
                      : incidents.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.isDemo ? '[DEMO] ' : ''}
                            {i.incidentCode} -- {i.title}
                          </option>
                        ))}
                </select>
              </div>
            </div>
            <div className="form-actions">
              <button
                type="submit"
                className="btn-3d btn-3d--secondary btn-3d--sm"
                disabled={isBusy}
              >
                Add association
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Immutable Chronological History */}
      {events.length > 0 ? (
        <section className="stack-2" aria-label="Evidence history">
          <h3 className="type-label">Evidence history ({events.length})</h3>
          <ul className="audit-log-list" role="list">
            {events.map((ev) => (
              <li key={ev.id} className="audit-log-row">
                <span className="audit-action">{ev.eventType}</span>
                <span className="type-small">
                  {ev.actor.displayName} · {ev.description}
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
