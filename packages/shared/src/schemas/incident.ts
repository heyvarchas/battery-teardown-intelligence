import { z } from 'zod';

import { actorSummarySchema, batteryLinkSummarySchema } from './procedure.js';
import {
  observationReferenceMetadataSchema,
  sessionObservationTypeSchema,
  teardownSessionStatusSchema,
} from './session.js';

export const INCIDENT_CLASSIFICATIONS = [
  'ANOMALY',
  'EQUIPMENT_FAILURE',
  'PROCESS_DEVIATION',
  'SAFETY_CONCERN',
  'DATA_INTEGRITY',
  'OTHER',
] as const;

export const incidentClassificationSchema = z.enum(INCIDENT_CLASSIFICATIONS);
export type IncidentClassification = z.infer<typeof incidentClassificationSchema>;

export const INCIDENT_CLASSIFICATION_LABELS: Record<IncidentClassification, string> = {
  ANOMALY: 'Anomaly',
  EQUIPMENT_FAILURE: 'Equipment failure',
  PROCESS_DEVIATION: 'Process deviation',
  SAFETY_CONCERN: 'Safety concern',
  DATA_INTEGRITY: 'Data integrity',
  OTHER: 'Other',
};

export const INCIDENT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

export const incidentSeveritySchema = z.enum(INCIDENT_SEVERITIES);
export type IncidentSeverity = z.infer<typeof incidentSeveritySchema>;

export const INCIDENT_STATUSES = [
  'OPEN',
  'ACKNOWLEDGED',
  'UNDER_INVESTIGATION',
  'RESOLVED',
  'CLOSED',
] as const;

export const incidentStatusSchema = z.enum(INCIDENT_STATUSES);
export type IncidentStatus = z.infer<typeof incidentStatusSchema>;

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  OPEN: 'Open',
  ACKNOWLEDGED: 'Acknowledged',
  UNDER_INVESTIGATION: 'Under investigation',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export const INCIDENT_NOTE_TYPES = [
  'INVESTIGATION_UPDATE',
  'EVIDENCE_REFERENCE',
  'SAFETY_ASSESSMENT',
  'COORDINATION',
  'OTHER',
] as const;

export const incidentNoteTypeSchema = z.enum(INCIDENT_NOTE_TYPES);
export type IncidentNoteType = z.infer<typeof incidentNoteTypeSchema>;

export const INCIDENT_NOTE_TYPE_LABELS: Record<IncidentNoteType, string> = {
  INVESTIGATION_UPDATE: 'Investigation update',
  EVIDENCE_REFERENCE: 'Evidence reference',
  SAFETY_ASSESSMENT: 'Safety assessment',
  COORDINATION: 'Coordination',
  OTHER: 'Other',
};

export const INCIDENT_ELIGIBLE_OBSERVATION_TYPES = [
  'ANOMALY',
  'EQUIPMENT_ISSUE',
  'PROCESS_DEVIATION',
] as const;

export type IncidentEligibleObservationType = (typeof INCIDENT_ELIGIBLE_OBSERVATION_TYPES)[number];

export function isObservationEligibleForIncident(type: string): boolean {
  return (INCIDENT_ELIGIBLE_OBSERVATION_TYPES as readonly string[]).includes(type);
}

function optionalNullableTrimmed(maxLength: number, label: string) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine((val) => val === undefined || val === null || val.length <= maxLength, {
      message: `${label} must be at most ${maxLength} characters.`,
    });
}

export const incidentSessionLinkSchema = z.object({
  id: z.string().uuid(),
  sessionCode: z.string(),
  status: teardownSessionStatusSchema,
  assignedOperatorId: z.string().uuid(),
  isDemo: z.boolean(),
});

export const incidentObservationLinkSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  observationType: sessionObservationTypeSchema,
  description: z.string(),
  referenceMetadata: observationReferenceMetadataSchema.nullable(),
  recordedBy: actorSummarySchema,
  recordedAt: z.string().datetime(),
});

export const incidentNoteSchema = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  noteType: incidentNoteTypeSchema,
  description: z.string(),
  metadata: z.record(z.unknown()).nullable(),
  author: actorSummarySchema,
  createdAt: z.string().datetime(),
});

export const incidentEventSchema = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  eventType: z.string(),
  fromStatus: incidentStatusSchema.nullable(),
  toStatus: incidentStatusSchema.nullable(),
  description: z.string(),
  metadata: z.record(z.unknown()).nullable(),
  actor: actorSummarySchema,
  createdAt: z.string().datetime(),
});

export const incidentSummarySchema = z.object({
  id: z.string().uuid(),
  incidentCode: z.string(),
  title: z.string(),
  description: z.string(),
  classification: incidentClassificationSchema,
  severity: incidentSeveritySchema,
  status: incidentStatusSchema,
  teardownSessionId: z.string().uuid().nullable(),
  teardownSession: incidentSessionLinkSchema.nullable(),
  sessionObservationId: z.string().uuid().nullable(),
  sessionObservation: incidentObservationLinkSchema.nullable(),
  batteryPackId: z.string().uuid().nullable(),
  batteryPack: batteryLinkSummarySchema.nullable(),
  reporter: actorSummarySchema,
  assignedInvestigator: actorSummarySchema.nullable(),
  acknowledgedBy: actorSummarySchema.nullable(),
  resolvedBy: actorSummarySchema.nullable(),
  closedBy: actorSummarySchema.nullable(),
  reopenedBy: actorSummarySchema.nullable(),
  acknowledgedAt: z.string().datetime().nullable(),
  resolvedAt: z.string().datetime().nullable(),
  closedAt: z.string().datetime().nullable(),
  reopenedAt: z.string().datetime().nullable(),
  resolutionSummary: z.string().nullable(),
  reopenReason: z.string().nullable(),
  isDemo: z.boolean(),
  noteCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const incidentDetailSchema = incidentSummarySchema.extend({
  notes: z.array(incidentNoteSchema),
});

export const incidentListResponseSchema = z.object({
  items: z.array(incidentSummarySchema),
  total: z.number().int().nonnegative(),
});

export const incidentHistoryResponseSchema = z.object({
  incidentId: z.string().uuid(),
  events: z.array(incidentEventSchema),
  notes: z.array(incidentNoteSchema),
});

export const incidentInvestigatorsResponseSchema = z.object({
  items: z.array(actorSummarySchema),
  total: z.number().int().nonnegative(),
});

const incidentCodeField = z
  .string({ required_error: 'Incident code is required.' })
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9][A-Z0-9-]{2,59}$/,
    'Incident code must be 3-60 characters (uppercase letters, digits, hyphens).',
  );

export const createIncidentSchema = z
  .object({
    incidentCode: incidentCodeField,
    title: z
      .string({ required_error: 'Title is required.' })
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(180, 'Title must be at most 180 characters.'),
    description: z
      .string({ required_error: 'Description is required.' })
      .trim()
      .min(5, 'Description must be at least 5 characters.')
      .max(4000, 'Description must be at most 4000 characters.'),
    classification: incidentClassificationSchema,
    severity: incidentSeveritySchema,
    teardownSessionId: z.string().uuid('Invalid teardown session ID.').nullable().optional(),
    batteryPackId: z.string().uuid('Invalid battery pack ID.').nullable().optional(),
    isDemo: z.boolean().optional().default(false),
  })
  .strict();

export const createIncidentFromObservationSchema = z
  .object({
    sessionId: z.string().uuid('Select a valid teardown session.'),
    observationId: z.string().uuid('Select a valid observation.'),
    incidentCode: incidentCodeField,
    title: z
      .string({ required_error: 'Title is required.' })
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(180, 'Title must be at most 180 characters.'),
    description: optionalNullableTrimmed(4000, 'Description'),
    classification: incidentClassificationSchema,
    severity: incidentSeveritySchema,
    allowDuplicate: z.boolean().optional().default(false),
    duplicateJustification: optionalNullableTrimmed(1000, 'Duplicate justification'),
    isDemo: z.boolean().optional().default(false),
  })
  .strict();

export const acknowledgeIncidentSchema = z
  .object({
    notes: optionalNullableTrimmed(1000, 'Acknowledgement notes'),
  })
  .strict();

export const assignIncidentSchema = z
  .object({
    investigatorId: z.string().uuid('Select a valid investigator.'),
    notes: optionalNullableTrimmed(1000, 'Assignment notes'),
  })
  .strict();

export const updateIncidentStatusSchema = z
  .object({
    status: z.enum(['ACKNOWLEDGED', 'UNDER_INVESTIGATION']),
    notes: optionalNullableTrimmed(1000, 'Status update notes'),
  })
  .strict();

export const createIncidentNoteSchema = z
  .object({
    noteType: incidentNoteTypeSchema,
    description: z
      .string({ required_error: 'Note description is required.' })
      .trim()
      .min(3, 'Note description must be at least 3 characters.')
      .max(4000, 'Note description must be at most 4000 characters.'),
    metadata: z.record(z.unknown()).nullable().optional(),
  })
  .strict();

export const resolveIncidentSchema = z
  .object({
    resolutionSummary: z
      .string({ required_error: 'Resolution summary is required.' })
      .trim()
      .min(10, 'Resolution summary must be at least 10 characters.')
      .max(4000, 'Resolution summary must be at most 4000 characters.'),
  })
  .strict();

export const closeIncidentSchema = z
  .object({
    notes: optionalNullableTrimmed(1000, 'Closure notes'),
  })
  .strict();

export const reopenIncidentSchema = z
  .object({
    reason: z
      .string({ required_error: 'Reopening reason is required.' })
      .trim()
      .min(10, 'Reopening reason must be at least 10 characters.')
      .max(2000, 'Reopening reason must be at most 2000 characters.'),
  })
  .strict();

export const incidentIdParamSchema = z.object({
  id: z.string().uuid('Incident ID must be a valid UUID.'),
});

export const listIncidentsQuerySchema = z.object({
  search: z
    .union([z.string(), z.undefined()])
    .transform((v) => {
      if (!v) return undefined;
      const trimmed = v.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    })
    .refine((v) => v === undefined || v.length <= 120, {
      message: 'Search query must be at most 120 characters.',
    }),
  status: incidentStatusSchema.optional(),
  severity: incidentSeveritySchema.optional(),
  classification: incidentClassificationSchema.optional(),
  sessionId: z.string().uuid().optional(),
  batteryPackId: z.string().uuid().optional(),
});

export type IncidentSessionLink = z.infer<typeof incidentSessionLinkSchema>;
export type IncidentObservationLink = z.infer<typeof incidentObservationLinkSchema>;
export type IncidentNote = z.infer<typeof incidentNoteSchema>;
export type IncidentEvent = z.infer<typeof incidentEventSchema>;
export type IncidentSummary = z.infer<typeof incidentSummarySchema>;
export type IncidentDetail = z.infer<typeof incidentDetailSchema>;
export type IncidentListResponse = z.infer<typeof incidentListResponseSchema>;
export type IncidentHistoryResponse = z.infer<typeof incidentHistoryResponseSchema>;
export type IncidentInvestigatorsResponse = z.infer<typeof incidentInvestigatorsResponseSchema>;
export type CreateIncidentInput = z.input<typeof createIncidentSchema>;
export type CreateIncidentData = z.output<typeof createIncidentSchema>;
export type CreateIncidentFromObservationInput = z.input<
  typeof createIncidentFromObservationSchema
>;
export type CreateIncidentFromObservationData = z.output<
  typeof createIncidentFromObservationSchema
>;
export type AcknowledgeIncidentInput = z.input<typeof acknowledgeIncidentSchema>;
export type AssignIncidentInput = z.input<typeof assignIncidentSchema>;
export type UpdateIncidentStatusInput = z.input<typeof updateIncidentStatusSchema>;
export type CreateIncidentNoteInput = z.input<typeof createIncidentNoteSchema>;
export type CreateIncidentNoteData = z.output<typeof createIncidentNoteSchema>;
export type ResolveIncidentInput = z.input<typeof resolveIncidentSchema>;
export type CloseIncidentInput = z.input<typeof closeIncidentSchema>;
export type ReopenIncidentInput = z.input<typeof reopenIncidentSchema>;
