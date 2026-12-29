import {
  createBatteryPackSchema,
  type BatteryPack,
  type CreateBatteryPackInput,
} from '@battery-teardown/shared';
import { useState } from 'react';

import { ApiClientError } from '../../api/batteries';

interface BatteryFormProps {
  mode: 'create' | 'edit';
  initialBattery?: BatteryPack;
  onSubmit: (payload: CreateBatteryPackInput) => Promise<void>;
  onCancel: () => void;
}

interface FormState {
  manufacturer: string;
  modelName: string;
  chemistry: string;
  packConfiguration: string;
  nominalVoltageV: string;
  capacityAh: string;
  energyCapacityKwh: string;
  sourceReference: string;
  isDemo: boolean;
}

type FieldErrors = Partial<Record<keyof FormState, string>>;

function toInitialState(battery?: BatteryPack): FormState {
  return {
    manufacturer: battery?.manufacturer ?? '',
    modelName: battery?.modelName ?? '',
    chemistry: battery?.chemistry ?? '',
    packConfiguration: battery?.packConfiguration ?? '',
    nominalVoltageV: battery?.nominalVoltageV != null ? String(battery.nominalVoltageV) : '',
    capacityAh: battery?.capacityAh != null ? String(battery.capacityAh) : '',
    energyCapacityKwh: battery?.energyCapacityKwh != null ? String(battery.energyCapacityKwh) : '',
    sourceReference: battery?.sourceReference ?? '',
    isDemo: battery?.isDemo ?? false,
  };
}

function parseOptionalNumber(raw: string, label: string): { value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { value: null, error: `${label} must be a valid number.` };
  }
  return { value: parsed };
}

export function BatteryForm({ mode, initialBattery, onSubmit, onCancel }: BatteryFormProps) {
  const [form, setForm] = useState<FormState>(() => toInitialState(initialBattery));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: FieldErrors = {};

    const voltage = parseOptionalNumber(form.nominalVoltageV, 'Nominal voltage (V)');
    if (voltage.error) nextErrors.nominalVoltageV = voltage.error;

    const capacity = parseOptionalNumber(form.capacityAh, 'Capacity (Ah)');
    if (capacity.error) nextErrors.capacityAh = capacity.error;

    const energy = parseOptionalNumber(form.energyCapacityKwh, 'Energy capacity (kWh)');
    if (energy.error) nextErrors.energyCapacityKwh = energy.error;

    const candidate: CreateBatteryPackInput = {
      manufacturer: form.manufacturer,
      modelName: form.modelName,
      chemistry: form.chemistry.trim() || null,
      packConfiguration: form.packConfiguration.trim() || null,
      nominalVoltageV: voltage.value,
      capacityAh: capacity.value,
      energyCapacityKwh: energy.value,
      sourceReference: form.sourceReference.trim() || null,
      isDemo: form.isDemo,
    };

    const parsed = createBatteryPackSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FormState | undefined;
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      await onSubmit(candidate);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.details.length > 0) {
          const apiFieldErrors: FieldErrors = {};
          for (const detail of error.details) {
            const key = detail.field as keyof FormState | undefined;
            if (key && !apiFieldErrors[key]) {
              apiFieldErrors[key] = detail.message;
            }
          }
          setFieldErrors(apiFieldErrors);
        }
        setSubmitError(error.message);
      } else {
        setSubmitError('Failed to save battery pack. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form className="catalogue-panel stack-4" onSubmit={handleSubmit} noValidate>
      <div className="catalogue-panel-head">
        <div>
          <h2 className="type-heading-md">
            {mode === 'create' ? 'Add battery pack' : 'Edit battery pack'}
          </h2>
          <p className="type-small">
            Leave technical specifications blank if verified values are unavailable.
          </p>
        </div>
      </div>

      {submitError ? (
        <div role="alert" className="catalogue-alert">
          {submitError}
        </div>
      ) : null}

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="battery-manufacturer" className="form-label">
            Manufacturer <span aria-hidden="true">*</span>
          </label>
          <input
            id="battery-manufacturer"
            name="manufacturer"
            type="text"
            className="form-input"
            value={form.manufacturer}
            onChange={(e) => updateField('manufacturer', e.target.value)}
            required
            maxLength={120}
            aria-invalid={Boolean(fieldErrors.manufacturer)}
            aria-describedby={fieldErrors.manufacturer ? 'err-manufacturer' : undefined}
          />
          {fieldErrors.manufacturer ? (
            <p id="err-manufacturer" className="form-error">
              {fieldErrors.manufacturer}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="battery-model" className="form-label">
            Model name <span aria-hidden="true">*</span>
          </label>
          <input
            id="battery-model"
            name="modelName"
            type="text"
            className="form-input"
            value={form.modelName}
            onChange={(e) => updateField('modelName', e.target.value)}
            required
            maxLength={160}
            aria-invalid={Boolean(fieldErrors.modelName)}
            aria-describedby={fieldErrors.modelName ? 'err-modelName' : undefined}
          />
          {fieldErrors.modelName ? (
            <p id="err-modelName" className="form-error">
              {fieldErrors.modelName}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="battery-chemistry" className="form-label">
            Battery chemistry
          </label>
          <input
            id="battery-chemistry"
            name="chemistry"
            type="text"
            className="form-input"
            value={form.chemistry}
            onChange={(e) => updateField('chemistry', e.target.value)}
            maxLength={80}
            placeholder="e.g. LFP, NMC"
            aria-invalid={Boolean(fieldErrors.chemistry)}
            aria-describedby={fieldErrors.chemistry ? 'err-chemistry' : undefined}
          />
          {fieldErrors.chemistry ? (
            <p id="err-chemistry" className="form-error">
              {fieldErrors.chemistry}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="battery-config" className="form-label">
            Pack configuration
          </label>
          <input
            id="battery-config"
            name="packConfiguration"
            type="text"
            className="form-input"
            value={form.packConfiguration}
            onChange={(e) => updateField('packConfiguration', e.target.value)}
            maxLength={120}
            placeholder="e.g. 96S2P"
            aria-invalid={Boolean(fieldErrors.packConfiguration)}
            aria-describedby={fieldErrors.packConfiguration ? 'err-packConfiguration' : undefined}
          />
          {fieldErrors.packConfiguration ? (
            <p id="err-packConfiguration" className="form-error">
              {fieldErrors.packConfiguration}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="battery-voltage" className="form-label">
            Nominal voltage (V)
          </label>
          <input
            id="battery-voltage"
            name="nominalVoltageV"
            type="number"
            step="any"
            min="0"
            className="form-input"
            value={form.nominalVoltageV}
            onChange={(e) => updateField('nominalVoltageV', e.target.value)}
            aria-invalid={Boolean(fieldErrors.nominalVoltageV)}
            aria-describedby={fieldErrors.nominalVoltageV ? 'err-nominalVoltageV' : undefined}
          />
          {fieldErrors.nominalVoltageV ? (
            <p id="err-nominalVoltageV" className="form-error">
              {fieldErrors.nominalVoltageV}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="battery-capacity" className="form-label">
            Capacity (Ah)
          </label>
          <input
            id="battery-capacity"
            name="capacityAh"
            type="number"
            step="any"
            min="0"
            className="form-input"
            value={form.capacityAh}
            onChange={(e) => updateField('capacityAh', e.target.value)}
            aria-invalid={Boolean(fieldErrors.capacityAh)}
            aria-describedby={fieldErrors.capacityAh ? 'err-capacityAh' : undefined}
          />
          {fieldErrors.capacityAh ? (
            <p id="err-capacityAh" className="form-error">
              {fieldErrors.capacityAh}
            </p>
          ) : null}
        </div>

        <div className="form-field">
          <label htmlFor="battery-energy" className="form-label">
            Energy capacity (kWh)
          </label>
          <input
            id="battery-energy"
            name="energyCapacityKwh"
            type="number"
            step="any"
            min="0"
            className="form-input"
            value={form.energyCapacityKwh}
            onChange={(e) => updateField('energyCapacityKwh', e.target.value)}
            aria-invalid={Boolean(fieldErrors.energyCapacityKwh)}
            aria-describedby={fieldErrors.energyCapacityKwh ? 'err-energyCapacityKwh' : undefined}
          />
          {fieldErrors.energyCapacityKwh ? (
            <p id="err-energyCapacityKwh" className="form-error">
              {fieldErrors.energyCapacityKwh}
            </p>
          ) : null}
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="battery-source" className="form-label">
          Source / reference information
        </label>
        <textarea
          id="battery-source"
          name="sourceReference"
          rows={3}
          className="form-input form-textarea"
          value={form.sourceReference}
          onChange={(e) => updateField('sourceReference', e.target.value)}
          maxLength={2000}
          placeholder="Datasheet citation, lab report ID, or reference notes"
          aria-invalid={Boolean(fieldErrors.sourceReference)}
          aria-describedby={fieldErrors.sourceReference ? 'err-sourceReference' : undefined}
        />
        {fieldErrors.sourceReference ? (
          <p id="err-sourceReference" className="form-error">
            {fieldErrors.sourceReference}
          </p>
        ) : null}
      </div>

      <label className="form-checkbox-row" htmlFor="battery-is-demo">
        <input
          id="battery-is-demo"
          name="isDemo"
          type="checkbox"
          checked={form.isDemo}
          onChange={(e) => updateField('isDemo', e.target.checked)}
        />
        <span className="type-small">Mark as synthetic DEMO demonstration record</span>
      </label>

      <div className="form-actions">
        <button type="submit" className="btn-3d btn-3d--primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : mode === 'create' ? 'Save battery pack' : 'Save changes'}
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
