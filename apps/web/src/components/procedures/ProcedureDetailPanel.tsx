import type { ProcedureDetail, ProcedureStatus, ProcedureVersion } from '@battery-teardown/shared';
import { useState } from 'react';

import { LinkedEvidenceSection } from '../evidence/LinkedEvidenceSection';

interface ProcedureDetailPanelProps {
  procedure: ProcedureDetail;
  canDraftWrite: boolean;
  canArchive: boolean;
  onEditDraft: (version: ProcedureVersion) => void;
  onCreateNewVersion: (baseVersion: ProcedureVersion) => void;
  onSubmitForReview: (versionId: string) => Promise<void>;
  onArchive: () => Promise<void>;
}

const STATUS_CLASS: Record<ProcedureStatus, string> = {
  DRAFT: 'proc-status proc-status--draft',
  IN_REVIEW: 'proc-status proc-status--review',
  APPROVED: 'proc-status proc-status--approved',
  REJECTED: 'proc-status proc-status--rejected',
  ARCHIVED: 'proc-status proc-status--archived',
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

export function ProcedureDetailPanel({
  procedure,
  canDraftWrite,
  canArchive,
  onEditDraft,
  onCreateNewVersion,
  onSubmitForReview,
  onArchive,
}: ProcedureDetailPanelProps) {
  const [selectedVersionId, setSelectedVersionId] = useState<string>(
    procedure.latestVersion?.id ?? procedure.versions[0]?.id ?? '',
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);

  const selectedVersion =
    procedure.versions.find((v) => v.id === selectedVersionId) ?? procedure.versions[0] ?? null;

  const batteryLabel = procedure.batteryPack
    ? `${procedure.batteryPack.manufacturer} -- ${procedure.batteryPack.modelName}`
    : (procedure.batteryModelLabel ?? 'Unassigned');

  const handleSubmitDraft = async () => {
    if (!selectedVersion) return;
    setActionError(null);
    setIsBusy(true);
    try {
      await onSubmitForReview(selectedVersion.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to submit draft.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleArchiveConfirm = async () => {
    setActionError(null);
    setIsBusy(true);
    try {
      await onArchive();
      setConfirmingArchive(false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to archive procedure.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <article className="catalogue-panel stack-4">
      <div className="catalogue-panel-head">
        <div className="stack-2">
          <div className="catalogue-badge-row">
            {procedure.isDemo ? <span className="demo-badge">DEMO</span> : null}
            <span className="badge-pill">{procedure.code}</span>
            {procedure.isArchived ? <span className={STATUS_CLASS.ARCHIVED}>ARCHIVED</span> : null}
          </div>
          <h2 className="type-heading-md">{procedure.title}</h2>
          <p className="type-small">Battery target: {batteryLabel}</p>
        </div>
      </div>

      {procedure.isDemo ? (
        <div className="demo-notice" role="note">
          <strong>DEMO procedure:</strong> Synthetic demonstration workflow only. Not a real-world
          teardown instruction.
        </div>
      ) : null}

      {actionError ? (
        <div role="alert" className="catalogue-alert">
          {actionError}
        </div>
      ) : null}

      {/* Version History Selector */}
      <div className="stack-2">
        <h3 className="type-label">Version history ({procedure.versions.length})</h3>
        <div className="proc-version-pills" role="group" aria-label="Procedure versions">
          {procedure.versions.map((ver) => {
            const isSelected = selectedVersion?.id === ver.id;
            return (
              <button
                key={ver.id}
                type="button"
                className={`proc-version-btn${isSelected ? ' proc-version-btn--selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedVersionId(ver.id)}
              >
                <span>v{ver.versionNumber}</span>
                <span className={STATUS_CLASS[ver.status]}>{ver.status}</span>
              </button>
            );
          })}
        </div>
      </div>

      {selectedVersion ? (
        <div className="stack-4">
          <dl className="detail-list">
            <div className="detail-row">
              <dt className="detail-term">Version status</dt>
              <dd className="detail-value">
                <span className={STATUS_CLASS[selectedVersion.status]}>
                  {selectedVersion.status}
                </span>
              </dd>
            </div>
            <div className="detail-row">
              <dt className="detail-term">Author</dt>
              <dd className="detail-value">{selectedVersion.author.displayName}</dd>
            </div>
            {selectedVersion.submittedBy ? (
              <div className="detail-row">
                <dt className="detail-term">Submitted by</dt>
                <dd className="detail-value">
                  {selectedVersion.submittedBy.displayName} (
                  {formatDate(selectedVersion.submittedAt)})
                </dd>
              </div>
            ) : null}
            {selectedVersion.approvedBy ? (
              <div className="detail-row">
                <dt className="detail-term">Approved by</dt>
                <dd className="detail-value">
                  {selectedVersion.approvedBy.displayName} ({formatDate(selectedVersion.approvedAt)}
                  )
                </dd>
              </div>
            ) : null}
            {selectedVersion.rejectedBy ? (
              <div className="detail-row">
                <dt className="detail-term">Rejected by</dt>
                <dd className="detail-value">
                  {selectedVersion.rejectedBy.displayName} ({formatDate(selectedVersion.rejectedAt)}
                  )
                </dd>
              </div>
            ) : null}
            <div className="detail-row">
              <dt className="detail-term">Content origin</dt>
              <dd className="detail-value">
                {selectedVersion.contentOrigin}
                {selectedVersion.isAiGenerated ? ' (AI-flagged -- non-approvable)' : ''}
              </dd>
            </div>
            <div className="detail-row">
              <dt className="detail-term">Integrity SHA-256</dt>
              <dd className="detail-value proc-hash">
                {selectedVersion.contentHash.slice(0, 16)}…
              </dd>
            </div>
          </dl>

          <div className="stack-2">
            <h3 className="type-label">Scope</h3>
            <p className="type-small">{selectedVersion.scope}</p>
          </div>

          <div className="stack-2">
            <h3 className="type-label">Steps ({selectedVersion.steps.length})</h3>
            {selectedVersion.steps.length === 0 ? (
              <p className="type-small">No steps authored yet.</p>
            ) : (
              <ol className="proc-step-list">
                {selectedVersion.steps.map((step) => (
                  <li key={step.stepNumber} className="proc-subcard stack-1">
                    <strong className="type-label">
                      {step.stepNumber}. {step.title}
                    </strong>
                    <p className="type-small">{step.description}</p>
                    {step.safetyNote ? (
                      <p className="proc-safety-note">Safety note: {step.safetyNote}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="stack-2">
            <h3 className="type-label">
              Source references ({selectedVersion.sourceReferences.length})
            </h3>
            {selectedVersion.sourceReferences.length === 0 ? (
              <p className="type-small">No source references attached.</p>
            ) : (
              <ul className="proc-ref-list" role="list">
                {selectedVersion.sourceReferences.map((ref, idx) => (
                  <li key={idx} className="type-small">
                    <strong>{ref.title}</strong> -- {ref.citation}
                    {ref.url ? (
                      <>
                        {' '}
                        (
                        <a href={ref.url} target="_blank" rel="noreferrer">
                          link
                        </a>
                        )
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Review History */}
          {selectedVersion.reviews.length > 0 ? (
            <div className="stack-2">
              <h3 className="type-label">Review history</h3>
              <ul className="admin-user-list" role="list">
                {selectedVersion.reviews.map((rev) => (
                  <li key={rev.id} className="proc-subcard stack-1">
                    <div className="catalogue-item-top">
                      <span className={STATUS_CLASS[rev.decision]}>{rev.decision}</span>
                      <span className="setup-status-note">{formatDate(rev.createdAt)}</span>
                    </div>
                    <p className="type-small">
                      <strong>{rev.reviewer.displayName}:</strong> {rev.comments}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Lifecycle Action Bar */}
          {!procedure.isArchived ? (
            <div className="catalogue-detail-actions">
              {canDraftWrite && selectedVersion.status === 'DRAFT' ? (
                <>
                  <button
                    type="button"
                    className="btn-3d btn-3d--secondary"
                    disabled={isBusy}
                    onClick={() => onEditDraft(selectedVersion)}
                  >
                    Edit draft
                  </button>
                  <button
                    type="button"
                    className="btn-3d btn-3d--primary"
                    disabled={isBusy}
                    onClick={() => {
                      void handleSubmitDraft();
                    }}
                  >
                    {isBusy ? 'Submitting...' : 'Submit for review'}
                  </button>
                </>
              ) : null}

              {canDraftWrite && selectedVersion.status !== 'DRAFT' ? (
                <button
                  type="button"
                  className="btn-3d btn-3d--primary"
                  disabled={isBusy}
                  onClick={() => onCreateNewVersion(selectedVersion)}
                >
                  Create new version (v{procedure.versionCount + 1})
                </button>
              ) : null}

              {canArchive && !confirmingArchive ? (
                <button
                  type="button"
                  className="btn-3d btn-3d--danger"
                  disabled={isBusy}
                  onClick={() => setConfirmingArchive(true)}
                >
                  Archive procedure
                </button>
              ) : null}

              {canArchive && confirmingArchive ? (
                <div className="delete-confirm-bar">
                  <span className="type-small">
                    Archive this procedure? Technicians will no longer see it as active.
                  </span>
                  <div className="delete-confirm-buttons">
                    <button
                      type="button"
                      className="btn-3d btn-3d--danger btn-3d--sm"
                      disabled={isBusy}
                      onClick={() => {
                        void handleArchiveConfirm();
                      }}
                    >
                      {isBusy ? 'Archiving...' : 'Confirm archive'}
                    </button>
                    <button
                      type="button"
                      className="btn-3d btn-3d--secondary btn-3d--sm"
                      disabled={isBusy}
                      onClick={() => setConfirmingArchive(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {selectedVersion.status === 'APPROVED' ? (
            <p className="type-small">
              Approved versions are immutable. Create a new version and complete independent review
              to publish changes.
            </p>
          ) : null}
        </div>
      ) : null}

      <LinkedEvidenceSection filter={{ procedureId: procedure.id }} />
    </article>
  );
}
