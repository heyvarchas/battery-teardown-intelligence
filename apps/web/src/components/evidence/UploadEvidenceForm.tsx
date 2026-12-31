import {
  EVIDENCE_CATEGORIES,
  EVIDENCE_CATEGORY_LABELS,
  type BatteryPack,
  type EvidenceCategory,
  type EvidenceTargetType,
  type IncidentSummary,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import { useState } from 'react';

import type { UploadEvidenceFormPayload } from '../../api/evidence';

interface UploadEvidenceFormProps {
  batteries: BatteryPack[];
  sessions: TeardownSessionSummary[];
  incidents: IncidentSummary[];
  onSubmit: (payload: UploadEvidenceFormPayload) => Promise<void>;
  onCancel: () => void;
}

export function UploadEvidenceForm({
  batteries,
  sessions,
  incidents,
  onSubmit,
  onCancel,
}: UploadEvidenceFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [evidenceCode, setEvidenceCode] = useState('');
  const [category, setCategory] = useState<EvidenceCategory | ''>('');
  const [description, setDescription] = useState('');
  const [isDemo, setIsDemo] = useState(true);
  const [targetType, setTargetType] = useState<EvidenceTargetType | ''>('');
  const [targetId, setTargetId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!file) {
      setErrorMessage('Select a file to upload.');
      return;
    }
    if (!category) {
      setErrorMessage('Explicitly select an evidence category.');
      return;
    }
    if (targetType && !targetId) {
      setErrorMessage('Select the specific record to link this evidence to.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        file,
        evidenceCode: evidenceCode.trim() || undefined,
        category,
        description: description.trim() || undefined,
        isDemo,
        ...(targetType && targetId ? { targetType, targetId } : {}),
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to upload evidence.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form className="catalogue-panel stack-4" onSubmit={handleSubmit}>
      <div className="catalogue-panel-head">
        <div className="stack-1">
          <h2 className="type-heading-md">Upload evidence file</h2>
          <p className="type-small">
            Allowed formats: PNG, JPEG, WEBP, PDF, TXT, CSV. Server validates magic-byte signatures,
            generates an opaque storage key, and computes SHA-256 on upload.
          </p>
        </div>
      </div>

      {errorMessage ? (
        <div role="alert" className="catalogue-alert">
          {errorMessage}
        </div>
      ) : null}

      <div className="form-field">
        <label htmlFor="evd-file" className="form-label">
          File <span aria-hidden="true">*</span>
        </label>
        <input
          id="evd-file"
          type="file"
          className="form-input"
          accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.csv,image/png,image/jpeg,image/webp,application/pdf,text/plain,text/csv"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          required
        />
      </div>

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="evd-category" className="form-label">
            Evidence category <span aria-hidden="true">*</span>
          </label>
          <select
            id="evd-category"
            className="form-input"
            value={category}
            onChange={(e) => setCategory(e.target.value as EvidenceCategory | '')}
            required
          >
            <option value="">Select category...</option>
            {EVIDENCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EVIDENCE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="evd-code" className="form-label">
            Evidence code (optional)
          </label>
          <input
            id="evd-code"
            type="text"
            className="form-input"
            value={evidenceCode}
            onChange={(e) => setEvidenceCode(e.target.value)}
            placeholder="Auto-generated if left blank"
          />
        </div>
      </div>

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="evd-target-type" className="form-label">
            Initial record association (optional)
          </label>
          <select
            id="evd-target-type"
            className="form-input"
            value={targetType}
            onChange={(e) => {
              setTargetType(e.target.value as EvidenceTargetType | '');
              setTargetId('');
            }}
          >
            <option value="">None (upload standalone)</option>
            <option value="BATTERY_PACK">Battery pack</option>
            <option value="TEARDOWN_SESSION">Teardown session</option>
            <option value="INCIDENT">Incident</option>
          </select>
        </div>

        {targetType ? (
          <div className="form-field">
            <label htmlFor="evd-target-id" className="form-label">
              Select target record <span aria-hidden="true">*</span>
            </label>
            <select
              id="evd-target-id"
              className="form-input"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              required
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
        ) : null}
      </div>

      <div className="form-field">
        <label htmlFor="evd-desc" className="form-label">
          Description (optional)
        </label>
        <textarea
          id="evd-desc"
          rows={2}
          className="form-input form-textarea"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Factual description of what this file documents"
        />
      </div>

      <label className="form-checkbox-row">
        <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
        <span className="type-small">Mark as synthetic DEMO evidence</span>
      </label>

      <div className="form-actions">
        <button type="submit" className="btn-3d btn-3d--primary" disabled={isSubmitting}>
          {isSubmitting ? 'Uploading & hashing...' : 'Upload evidence'}
        </button>
        <button type="button" className="btn-3d btn-3d--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
