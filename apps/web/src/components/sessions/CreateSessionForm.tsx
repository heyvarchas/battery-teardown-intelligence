import {
  createTeardownSessionSchema,
  type ActorSummary,
  type ApprovedProcedureView,
  type BatteryPack,
  type CreateTeardownSessionInput,
} from '@battery-teardown/shared';
import { useState } from 'react';

import { ApiClientError } from '../../api/batteries';

interface CreateSessionFormProps {
  batteries: BatteryPack[];
  approvedProcedures: ApprovedProcedureView[];
  operators: ActorSummary[];
  onSubmit: (payload: CreateTeardownSessionInput) => Promise<void>;
  onCancel: () => void;
}

export function CreateSessionForm({
  batteries,
  approvedProcedures,
  operators,
  onSubmit,
  onCancel,
}: CreateSessionFormProps) {
  const [sessionCode, setSessionCode] = useState('');
  const [batteryPackId, setBatteryPackId] = useState(batteries[0]?.id ?? '');
  const [procedureVersionId, setProcedureVersionId] = useState(
    approvedProcedures[0]?.approvedVersion.id ?? '',
  );
  const [assignedOperatorId, setAssignedOperatorId] = useState(operators[0]?.id ?? '');
  const [summary, setSummary] = useState('');
  const [isDemo, setIsDemo] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const payload: CreateTeardownSessionInput = {
      sessionCode,
      batteryPackId,
      procedureVersionId,
      assignedOperatorId,
      summary: summary.trim() || null,
      isDemo,
    };

    const parsed = createTeardownSessionSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues.map((i) => i.message).join(' '));
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit(payload);
    } catch (error) {
      if (error instanceof ApiClientError) {
        const details =
          error.details.length > 0 ? ` ${error.details.map((d) => d.message).join(' ')}` : '';
        setErrorMessage(`${error.message}${details}`);
      } else {
        setErrorMessage('Failed to create teardown session.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form className="catalogue-panel stack-4" onSubmit={handleSubmit} noValidate>
      <div className="catalogue-panel-head">
        <div className="stack-1">
          <h2 className="type-heading-md">Plan teardown session</h2>
          <p className="type-small">
            Only active, integrity-verified approved procedure versions can be selected. The exact
            version is pinned to the session record permanently.
          </p>
        </div>
      </div>

      {errorMessage ? (
        <div role="alert" className="catalogue-alert">
          {errorMessage}
        </div>
      ) : null}

      {approvedProcedures.length === 0 ? (
        <div className="demo-notice" role="note">
          No active approved procedures are available yet. Approve a procedure version before
          planning a teardown session.
        </div>
      ) : null}

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="session-code" className="form-label">
            Session code <span aria-hidden="true">*</span>
          </label>
          <input
            id="session-code"
            type="text"
            className="form-input"
            value={sessionCode}
            onChange={(e) => setSessionCode(e.target.value)}
            placeholder="e.g. SES-DEMO-001"
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor="session-battery" className="form-label">
            Battery pack <span aria-hidden="true">*</span>
          </label>
          <select
            id="session-battery"
            className="form-input"
            value={batteryPackId}
            onChange={(e) => setBatteryPackId(e.target.value)}
            required
          >
            <option value="">Select a battery pack</option>
            {batteries.map((b) => (
              <option key={b.id} value={b.id}>
                {b.manufacturer} -- {b.modelName}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="session-procedure" className="form-label">
            Approved procedure version <span aria-hidden="true">*</span>
          </label>
          <select
            id="session-procedure"
            className="form-input"
            value={procedureVersionId}
            onChange={(e) => setProcedureVersionId(e.target.value)}
            required
          >
            <option value="">Select an approved procedure version</option>
            {approvedProcedures.map((proc) => (
              <option key={proc.approvedVersion.id} value={proc.approvedVersion.id}>
                {proc.code} · v{proc.approvedVersion.versionNumber} -- {proc.title}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="session-operator" className="form-label">
            Assigned operator <span aria-hidden="true">*</span>
          </label>
          <select
            id="session-operator"
            className="form-input"
            value={assignedOperatorId}
            onChange={(e) => setAssignedOperatorId(e.target.value)}
            required
          >
            <option value="">Select an operator</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.displayName} ({op.email})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="session-summary" className="form-label">
          Session summary
        </label>
        <textarea
          id="session-summary"
          rows={2}
          className="form-input form-textarea"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Optional staging context or session objective"
        />
      </div>

      <label className="form-checkbox-row" htmlFor="session-is-demo">
        <input
          id="session-is-demo"
          type="checkbox"
          checked={isDemo}
          onChange={(e) => setIsDemo(e.target.checked)}
        />
        <span className="type-small">Mark as synthetic DEMO demonstration session</span>
      </label>

      <div className="form-actions">
        <button
          type="submit"
          className="btn-3d btn-3d--primary"
          disabled={isSubmitting || approvedProcedures.length === 0 || batteries.length === 0}
        >
          {isSubmitting ? 'Creating...' : 'Create session'}
        </button>
        <button
          type="button"
          className="btn-3d btn-3d--secondary"
          disabled={isSubmitting}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
