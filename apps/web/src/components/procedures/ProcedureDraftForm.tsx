import {
  createProcedureSchema,
  createProcedureVersionSchema,
  updateProcedureDraftSchema,
  type BatteryPack,
  type ContentOrigin,
  type CreateProcedureInput,
  type CreateProcedureVersionInput,
  type ProcedureDetail,
  type ProcedureSourceReference,
  type ProcedureStep,
  type ProcedureVersion,
  type UpdateProcedureDraftInput,
} from '@battery-teardown/shared';
import { useState } from 'react';

import { ApiClientError } from '../../api/batteries';

interface ProcedureDraftFormProps {
  mode: 'create' | 'edit' | 'new-version';
  batteries: BatteryPack[];
  initialProcedure?: ProcedureDetail;
  initialVersion?: ProcedureVersion;
  onCreate?: (payload: CreateProcedureInput) => Promise<void>;
  onUpdateDraft?: (payload: UpdateProcedureDraftInput) => Promise<void>;
  onCreateVersion?: (payload: CreateProcedureVersionInput) => Promise<void>;
  onCancel: () => void;
}

interface StepDraft {
  title: string;
  description: string;
  safetyNote: string;
}

interface RefDraft {
  title: string;
  citation: string;
  url: string;
}

function toStepDrafts(steps?: ProcedureStep[]): StepDraft[] {
  if (!steps || steps.length === 0) {
    return [{ title: '', description: '', safetyNote: '' }];
  }
  return steps.map((s) => ({
    title: s.title,
    description: s.description,
    safetyNote: s.safetyNote ?? '',
  }));
}

function toRefDrafts(refs?: ProcedureSourceReference[]): RefDraft[] {
  if (!refs || refs.length === 0) {
    return [{ title: '', citation: '', url: '' }];
  }
  return refs.map((r) => ({
    title: r.title,
    citation: r.citation,
    url: r.url ?? '',
  }));
}

export function ProcedureDraftForm({
  mode,
  batteries,
  initialProcedure,
  initialVersion,
  onCreate,
  onUpdateDraft,
  onCreateVersion,
  onCancel,
}: ProcedureDraftFormProps) {
  const [code, setCode] = useState(initialProcedure?.code ?? '');
  const [title, setTitle] = useState(initialProcedure?.title ?? '');
  const [summary, setSummary] = useState(initialProcedure?.summary ?? '');
  const [batteryPackId, setBatteryPackId] = useState(initialProcedure?.batteryPackId ?? '');
  const [batteryModelLabel, setBatteryModelLabel] = useState(
    initialProcedure?.batteryModelLabel ?? '',
  );
  const [isDemo, setIsDemo] = useState(initialProcedure?.isDemo ?? true);
  const [scope, setScope] = useState(initialVersion?.scope ?? '');
  const [changeSummary, setChangeSummary] = useState(
    mode === 'new-version' ? '' : (initialVersion?.changeSummary ?? ''),
  );
  const [contentOrigin, setContentOrigin] = useState<ContentOrigin>(
    initialVersion?.contentOrigin ?? 'DEMO_SYNTHETIC',
  );
  const [isAiGenerated, setIsAiGenerated] = useState(initialVersion?.isAiGenerated ?? false);
  const [steps, setSteps] = useState<StepDraft[]>(() => toStepDrafts(initialVersion?.steps));
  const [refs, setRefs] = useState<RefDraft[]>(() => toRefDrafts(initialVersion?.sourceReferences));
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const normalizedSteps: ProcedureStep[] = steps
    .filter((s) => s.title.trim().length > 0 || s.description.trim().length > 0)
    .map((s, idx) => ({
      stepNumber: idx + 1,
      title: s.title.trim(),
      description: s.description.trim(),
      safetyNote: s.safetyNote.trim() || null,
    }));

  const normalizedRefs: ProcedureSourceReference[] = refs
    .filter((r) => r.title.trim().length > 0 || r.citation.trim().length > 0)
    .map((r) => ({
      title: r.title.trim(),
      citation: r.citation.trim(),
      url: r.url.trim() || null,
    }));

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    try {
      setIsSubmitting(true);

      if (mode === 'create' && onCreate) {
        const payload: CreateProcedureInput = {
          code,
          title,
          summary: summary.trim() || null,
          batteryPackId: batteryPackId || null,
          batteryModelLabel: batteryModelLabel.trim() || null,
          isDemo,
          scope,
          steps: normalizedSteps,
          sourceReferences: normalizedRefs,
          changeSummary: changeSummary.trim() || null,
          contentOrigin,
          isAiGenerated,
        };
        const parsed = createProcedureSchema.safeParse(payload);
        if (!parsed.success) {
          setSubmitError(parsed.error.issues.map((i) => i.message).join(' '));
          return;
        }
        await onCreate(payload);
      } else if (mode === 'edit' && onUpdateDraft) {
        const payload: UpdateProcedureDraftInput = {
          title,
          summary: summary.trim() || null,
          batteryPackId: batteryPackId || null,
          batteryModelLabel: batteryModelLabel.trim() || null,
          scope,
          steps: normalizedSteps,
          sourceReferences: normalizedRefs,
          changeSummary: changeSummary.trim() || null,
          contentOrigin,
          isAiGenerated,
        };
        const parsed = updateProcedureDraftSchema.safeParse(payload);
        if (!parsed.success) {
          setSubmitError(parsed.error.issues.map((i) => i.message).join(' '));
          return;
        }
        await onUpdateDraft(payload);
      } else if (mode === 'new-version' && onCreateVersion) {
        const payload: CreateProcedureVersionInput = {
          scope,
          steps: normalizedSteps,
          sourceReferences: normalizedRefs,
          changeSummary: changeSummary.trim() || null,
          contentOrigin,
          isAiGenerated,
        };
        const parsed = createProcedureVersionSchema.safeParse(payload);
        if (!parsed.success) {
          setSubmitError(parsed.error.issues.map((i) => i.message).join(' '));
          return;
        }
        await onCreateVersion(payload);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        const detailText =
          error.details.length > 0 ? ` ${error.details.map((d) => d.message).join(' ')}` : '';
        setSubmitError(`${error.message}${detailText}`);
      } else {
        setSubmitError('Failed to save procedure draft.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form className="catalogue-panel stack-4" onSubmit={handleSubmit} noValidate>
      <div className="catalogue-panel-head">
        <div className="stack-1">
          <h2 className="type-heading-md">
            {mode === 'create'
              ? 'Create procedure draft'
              : mode === 'edit'
                ? `Edit draft v${initialVersion?.versionNumber ?? ''}`
                : `Create new version for ${initialProcedure?.code ?? ''}`}
          </h2>
          <p className="type-small">
            Use clearly labelled synthetic DEMO content for testing. Never enter unverified
            real-world teardown steps.
          </p>
        </div>
      </div>

      {submitError ? (
        <div role="alert" className="catalogue-alert">
          {submitError}
        </div>
      ) : null}

      {mode !== 'new-version' ? (
        <div className="form-grid">
          {mode === 'create' ? (
            <div className="form-field">
              <label htmlFor="proc-code" className="form-label">
                Procedure code <span aria-hidden="true">*</span>
              </label>
              <input
                id="proc-code"
                type="text"
                className="form-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. PROC-DEMO-001"
                required
              />
            </div>
          ) : null}

          <div className="form-field">
            <label htmlFor="proc-title" className="form-label">
              Title <span aria-hidden="true">*</span>
            </label>
            <input
              id="proc-title"
              type="text"
              className="form-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. DEMO Inspection Checklist"
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="proc-battery-pack" className="form-label">
              Linked battery pack (catalogue)
            </label>
            <select
              id="proc-battery-pack"
              className="form-input"
              value={batteryPackId}
              onChange={(e) => setBatteryPackId(e.target.value)}
            >
              <option value="">None (specify battery model below)</option>
              {batteries.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.manufacturer} -- {b.modelName}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="proc-battery-model" className="form-label">
              Battery model label
            </label>
            <input
              id="proc-battery-model"
              type="text"
              className="form-input"
              value={batteryModelLabel}
              onChange={(e) => setBatteryModelLabel(e.target.value)}
              placeholder="Required if no catalogue battery is linked"
            />
          </div>
        </div>
      ) : null}

      {mode !== 'new-version' ? (
        <div className="form-field">
          <label htmlFor="proc-summary" className="form-label">
            Summary
          </label>
          <input
            id="proc-summary"
            type="text"
            className="form-input"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Concise overview of what this procedure covers"
          />
        </div>
      ) : null}

      <div className="form-field">
        <label htmlFor="proc-scope" className="form-label">
          Version scope <span aria-hidden="true">*</span>
        </label>
        <textarea
          id="proc-scope"
          rows={2}
          className="form-input form-textarea"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          placeholder="Applicable pack state, environment, and governance boundaries"
          required
        />
      </div>

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="proc-origin" className="form-label">
            Content origin
          </label>
          <select
            id="proc-origin"
            className="form-input"
            value={contentOrigin}
            onChange={(e) => {
              const next = e.target.value as ContentOrigin;
              setContentOrigin(next);
              if (next === 'AI_ASSISTED') {
                setIsAiGenerated(true);
              }
            }}
          >
            <option value="DEMO_SYNTHETIC">DEMO synthetic</option>
            <option value="HUMAN_AUTHORED">Human authored</option>
            <option value="AI_ASSISTED">AI assisted (blocked from approval)</option>
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="proc-change-summary" className="form-label">
            Change summary
          </label>
          <input
            id="proc-change-summary"
            type="text"
            className="form-input"
            value={changeSummary}
            onChange={(e) => setChangeSummary(e.target.value)}
            placeholder="What changed in this version"
          />
        </div>
      </div>

      {/* Steps Editor */}
      <div className="stack-3">
        <div className="catalogue-panel-head">
          <h3 className="type-label">Procedure steps</h3>
          <button
            type="button"
            className="btn-3d btn-3d--secondary btn-3d--sm"
            onClick={() =>
              setSteps((prev) => [...prev, { title: '', description: '', safetyNote: '' }])
            }
          >
            + Add step
          </button>
        </div>

        {steps.map((step, idx) => (
          <div key={idx} className="proc-subcard stack-2">
            <div className="catalogue-item-top">
              <strong className="type-label">Step {idx + 1}</strong>
              {steps.length > 1 ? (
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <input
              type="text"
              className="form-input"
              aria-label={`Step ${idx + 1} title`}
              placeholder="Step title (e.g. DEMO Step -- Verify labelling)"
              value={step.title}
              onChange={(e) =>
                setSteps((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)),
                )
              }
            />
            <textarea
              rows={2}
              className="form-input form-textarea"
              aria-label={`Step ${idx + 1} description`}
              placeholder="Step description"
              value={step.description}
              onChange={(e) =>
                setSteps((prev) =>
                  prev.map((item, i) =>
                    i === idx ? { ...item, description: e.target.value } : item,
                  ),
                )
              }
            />
            <input
              type="text"
              className="form-input"
              aria-label={`Step ${idx + 1} safety note`}
              placeholder="Optional safety note"
              value={step.safetyNote}
              onChange={(e) =>
                setSteps((prev) =>
                  prev.map((item, i) =>
                    i === idx ? { ...item, safetyNote: e.target.value } : item,
                  ),
                )
              }
            />
          </div>
        ))}
      </div>

      {/* Source References Editor */}
      <div className="stack-3">
        <div className="catalogue-panel-head">
          <h3 className="type-label">Source references</h3>
          <button
            type="button"
            className="btn-3d btn-3d--secondary btn-3d--sm"
            onClick={() => setRefs((prev) => [...prev, { title: '', citation: '', url: '' }])}
          >
            + Add reference
          </button>
        </div>

        {refs.map((ref, idx) => (
          <div key={idx} className="proc-subcard stack-2">
            <div className="catalogue-item-top">
              <strong className="type-label">Reference {idx + 1}</strong>
              {refs.length > 1 ? (
                <button
                  type="button"
                  className="btn-3d btn-3d--secondary btn-3d--sm"
                  onClick={() => setRefs((prev) => prev.filter((_, i) => i !== idx))}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <div className="form-grid">
              <input
                type="text"
                className="form-input"
                aria-label={`Reference ${idx + 1} title`}
                placeholder="Document title"
                value={ref.title}
                onChange={(e) =>
                  setRefs((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)),
                  )
                }
              />
              <input
                type="text"
                className="form-input"
                aria-label={`Reference ${idx + 1} citation`}
                placeholder="Citation / Document ID"
                value={ref.citation}
                onChange={(e) =>
                  setRefs((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, citation: e.target.value } : item,
                    ),
                  )
                }
              />
            </div>
            <input
              type="url"
              className="form-input"
              aria-label={`Reference ${idx + 1} URL`}
              placeholder="Optional https:// reference URL"
              value={ref.url}
              onChange={(e) =>
                setRefs((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item)),
                )
              }
            />
          </div>
        ))}
      </div>

      <div className="stack-2">
        {mode === 'create' ? (
          <label className="form-checkbox-row" htmlFor="proc-is-demo">
            <input
              id="proc-is-demo"
              type="checkbox"
              checked={isDemo}
              onChange={(e) => setIsDemo(e.target.checked)}
            />
            <span className="type-small">Mark as synthetic DEMO demonstration procedure</span>
          </label>
        ) : null}

        <label className="form-checkbox-row" htmlFor="proc-is-ai">
          <input
            id="proc-is-ai"
            type="checkbox"
            checked={isAiGenerated}
            onChange={(e) => setIsAiGenerated(e.target.checked)}
          />
          <span className="type-small">
            Contains AI-generated text (cannot be submitted or approved)
          </span>
        </label>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn-3d btn-3d--primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : 'Save draft'}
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
