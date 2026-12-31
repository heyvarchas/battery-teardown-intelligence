import type { BatteryPack } from '@battery-teardown/shared';
import { useState } from 'react';

import { LinkedEvidenceSection } from '../evidence/LinkedEvidenceSection';

interface BatteryDetailPanelProps {
  battery: BatteryPack;
  canWrite: boolean;
  onEdit: () => void;
  onDelete: (id: string) => Promise<void>;
  onOpenSessions?: () => void;
  onCloseMobile?: () => void;
}

function formatMetric(value: number | null, unit: string): string {
  if (value === null) {
    return 'Not specified';
  }
  return `${value} ${unit}`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function BatteryDetailPanel({
  battery,
  canWrite,
  onEdit,
  onDelete,
  onOpenSessions,
  onCloseMobile,
}: BatteryDetailPanelProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await onDelete(battery.id);
      setConfirmingDelete(false);
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : 'Unable to delete this battery pack.',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <article
      className="catalogue-panel stack-4"
      aria-label={`${battery.manufacturer} ${battery.modelName} details`}
    >
      <div className="catalogue-panel-head">
        <div className="stack-2">
          <div className="catalogue-badge-row">
            {battery.isDemo ? <span className="demo-badge">DEMO</span> : null}
            <span className="badge-pill">{battery.manufacturer}</span>
          </div>
          <h2 className="type-heading-md">{battery.modelName}</h2>
        </div>

        <div className="pill-actions">
          {onOpenSessions ? (
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm"
              onClick={onOpenSessions}
            >
              View sessions
            </button>
          ) : null}
          {onCloseMobile ? (
            <button
              type="button"
              className="btn-3d btn-3d--secondary btn-3d--sm catalogue-mobile-only"
              onClick={onCloseMobile}
            >
              Back to list
            </button>
          ) : null}
        </div>
      </div>

      {battery.isDemo ? (
        <div className="demo-notice" role="note">
          <strong>DEMO record:</strong> Synthetic demonstration entry for catalogue testing. Not a
          real OEM battery specification.
        </div>
      ) : null}

      {deleteError ? (
        <div role="alert" className="catalogue-alert">
          {deleteError}
        </div>
      ) : null}

      <dl className="detail-list">
        <div className="detail-row">
          <dt className="detail-term">Manufacturer</dt>
          <dd className="detail-value">{battery.manufacturer}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Model name</dt>
          <dd className="detail-value">{battery.modelName}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Battery chemistry</dt>
          <dd className="detail-value">{battery.chemistry ?? 'Not specified'}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Pack configuration</dt>
          <dd className="detail-value">{battery.packConfiguration ?? 'Not specified'}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Nominal voltage</dt>
          <dd className="detail-value">{formatMetric(battery.nominalVoltageV, 'V')}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Capacity</dt>
          <dd className="detail-value">{formatMetric(battery.capacityAh, 'Ah')}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Energy capacity</dt>
          <dd className="detail-value">{formatMetric(battery.energyCapacityKwh, 'kWh')}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Created</dt>
          <dd className="detail-value">{formatTimestamp(battery.createdAt)}</dd>
        </div>
        <div className="detail-row">
          <dt className="detail-term">Last updated</dt>
          <dd className="detail-value">{formatTimestamp(battery.updatedAt)}</dd>
        </div>
      </dl>

      <div className="stack-2">
        <h3 className="type-label">Source / reference</h3>
        <p className="type-small">{battery.sourceReference ?? 'Not specified'}</p>
      </div>

      <LinkedEvidenceSection filter={{ batteryPackId: battery.id }} />

      {canWrite ? (
        <div className="catalogue-detail-actions">
          {!confirmingDelete ? (
            <>
              <button type="button" className="btn-3d btn-3d--secondary" onClick={onEdit}>
                Edit battery
              </button>
              <button
                type="button"
                className="btn-3d btn-3d--danger"
                onClick={() => setConfirmingDelete(true)}
              >
                Delete
              </button>
            </>
          ) : (
            <div className="delete-confirm-bar">
              <span className="type-small">Delete this battery record permanently?</span>
              <div className="delete-confirm-buttons">
                <button
                  type="button"
                  className="btn-3d btn-3d--danger btn-3d--sm"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                >
                  {isDeleting ? 'Deleting...' : 'Confirm delete'}
                </button>
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  disabled={isDeleting}
                  onClick={() => setConfirmingDelete(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="type-small">
          Read-only access. Editing or deleting catalogue records requires Author, Supervisor,
          Safety Officer, or Administrator permissions.
        </p>
      )}
    </article>
  );
}
