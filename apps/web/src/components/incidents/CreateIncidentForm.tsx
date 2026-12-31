import {
  INCIDENT_CLASSIFICATION_LABELS,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_SEVERITIES,
  type BatteryPack,
  type CreateIncidentInput,
  type IncidentClassification,
  type IncidentSeverity,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import { useState } from 'react';

interface CreateIncidentFormProps {
  batteries: BatteryPack[];
  sessions: TeardownSessionSummary[];
  onSubmit: (payload: CreateIncidentInput) => Promise<void>;
  onCancel: () => void;
}

export function CreateIncidentForm({
  batteries,
  sessions,
  onSubmit,
  onCancel,
}: CreateIncidentFormProps) {
  const [incidentCode, setIncidentCode] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [classification, setClassification] = useState<IncidentClassification | ''>('');
  const [severity, setSeverity] = useState<IncidentSeverity | ''>('');
  const [teardownSessionId, setTeardownSessionId] = useState('');
  const [batteryPackId, setBatteryPackId] = useState('');
  const [isDemo, setIsDemo] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedSession = sessions.find((s) => s.id === teardownSessionId) ?? null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!classification) {
      setErrorMessage('Explicitly select an incident classification.');
      return;
    }
    if (!severity) {
      setErrorMessage('Explicitly select an incident severity.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        incidentCode: incidentCode.trim().toUpperCase(),
        title: title.trim(),
        description: description.trim(),
        classification,
        severity,
        teardownSessionId: teardownSessionId || null,
        batteryPackId: selectedSession ? selectedSession.batteryPackId : batteryPackId || null,
        isDemo,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to create incident.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form className="catalogue-panel stack-4" onSubmit={handleSubmit}>
      <div className="catalogue-panel-head">
        <div className="stack-1">
          <h2 className="type-heading-md">Report incident</h2>
          <p className="type-small">
            Record factual incident details. Severity and classification must be chosen explicitly
            by an authorized reporter.
          </p>
        </div>
      </div>

      {errorMessage ? (
        <div role="alert" className="catalogue-alert">
          {errorMessage}
        </div>
      ) : null}

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="inc-code" className="form-label">
            Incident code <span aria-hidden="true">*</span>
          </label>
          <input
            id="inc-code"
            type="text"
            className="form-input"
            value={incidentCode}
            onChange={(e) => setIncidentCode(e.target.value)}
            placeholder="e.g. DEMO-INC-001"
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor="inc-classification" className="form-label">
            Classification <span aria-hidden="true">*</span>
          </label>
          <select
            id="inc-classification"
            className="form-input"
            value={classification}
            onChange={(e) => setClassification(e.target.value as IncidentClassification | '')}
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
          <label htmlFor="inc-severity" className="form-label">
            Severity <span aria-hidden="true">*</span>
          </label>
          <select
            id="inc-severity"
            className="form-input"
            value={severity}
            onChange={(e) => setSeverity(e.target.value as IncidentSeverity | '')}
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

        <div className="form-field">
          <label htmlFor="inc-session" className="form-label">
            Linked teardown session (optional)
          </label>
          <select
            id="inc-session"
            className="form-input"
            value={teardownSessionId}
            onChange={(e) => {
              const nextId = e.target.value;
              setTeardownSessionId(nextId);
              const matched = sessions.find((s) => s.id === nextId);
              if (matched) {
                setBatteryPackId(matched.batteryPackId);
              }
            }}
          >
            <option value="">None</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.isDemo ? '[DEMO] ' : ''}
                {s.sessionCode} -- {s.batteryPack.manufacturer} {s.batteryPack.modelName} (
                {s.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="inc-battery" className="form-label">
          Linked battery pack (optional)
        </label>
        <select
          id="inc-battery"
          className="form-input"
          value={selectedSession ? selectedSession.batteryPackId : batteryPackId}
          disabled={Boolean(selectedSession)}
          onChange={(e) => setBatteryPackId(e.target.value)}
        >
          <option value="">None</option>
          {batteries.map((b) => (
            <option key={b.id} value={b.id}>
              {b.isDemo ? '[DEMO] ' : ''}
              {b.manufacturer} -- {b.modelName}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="inc-title" className="form-label">
          Incident title <span aria-hidden="true">*</span>
        </label>
        <input
          id="inc-title"
          type="text"
          className="form-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Concise factual summary of the incident"
          required
        />
      </div>

      <div className="form-field">
        <label htmlFor="inc-description" className="form-label">
          Description <span aria-hidden="true">*</span>
        </label>
        <textarea
          id="inc-description"
          rows={3}
          className="form-input form-textarea"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe factual observations, context, and affected equipment or records"
          required
        />
      </div>

      <label className="form-checkbox-row">
        <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
        <span className="type-small">Mark as synthetic DEMO record</span>
      </label>

      <div className="form-actions">
        <button type="submit" className="btn-3d btn-3d--primary" disabled={isSubmitting}>
          {isSubmitting ? 'Reporting...' : 'Report incident'}
        </button>
        <button type="button" className="btn-3d btn-3d--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
