import { z } from 'zod';

import {
  actorSummarySchema,
  batteryLinkSummarySchema,
  procedureSourceReferenceSchema,
  procedureStatusSchema,
  procedureStepSchema,
} from './procedure.js';

export const TEARDOWN_SESSION_STATUSES = [
  'PLANNED',
  'IN_PROGRESS',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
] as const;

export const teardownSessionStatusSchema = z.enum(TEARDOWN_SESSION_STATUSES);
export type TeardownSessionStatus = z.infer<typeof teardownSessionStatusSchema>;

export const SESSION_OBSERVATION_TYPES = [
  'GENERAL_OBSERVATION',
  'ANOMALY',
  'EQUIPMENT_ISSUE',
  'PROCESS_DEVIATION',
  'OTHER',
] as const;

export const sessionObservationTypeSchema = z.enum(SESSION_OBSERVATION_TYPES);
export type SessionObservationType = z.infer<typeof sessionObservationTypeSchema>;

export const OBSERVATION_TYPE_LABELS: Record<SessionObservationType, string> = {
  GENERAL_OBSERVATION: 'General observation',
  ANOMALY: 'Anomaly',
  EQUIPMENT_ISSUE: 'Equipment issue',
  PROCESS_DEVIATION: 'Process deviation',
  OTHER: 'Other',
};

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

export const observationReferenceMetadataSchema = z
  .object({
    label: optionalNullableTrimmed(160, 'Reference label').transform((v) => v ?? null),
    referenceId: optionalNullableTrimmed(160, 'Reference ID').transform((v) => v ?? null),
    mimeType: optionalNullableTrimmed(100, 'MIME type').transform((v) => v ?? null),
    uri: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((val) => {
        if (val === undefined || val === null) return null;
        const trimmed = val.trim();
        return trimmed.length === 0 ? null : trimmed;
      })
      .refine((val) => val === null || val.length <= 500, {
        message: 'Attachment URI must be at most 500 characters.',
      }),
  })
  .strict();

export const sessionProcedureVersionSnapshotSchema = z.object({
  id: z.string().uuid(),
  procedureId: z.string().uuid(),
  procedureCode: z.string(),
  procedureTitle: z.string(),
  procedureIsArchived: z.boolean(),
  procedureIsDemo: z.boolean(),
  versionNumber: z.number().int().positive(),
  status: procedureStatusSchema,
  scope: z.string(),
  steps: z.array(procedureStepSchema),
  sourceReferences: z.array(procedureSourceReferenceSchema),
  contentHash: z.string().length(64),
  approvedAt: z.string().datetime().nullable(),
  approvedBy: actorSummarySchema.nullable(),
});

export const sessionObservationSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  observationType: sessionObservationTypeSchema,
  description: z.string(),
  referenceMetadata: observationReferenceMetadataSchema.nullable(),
  recordedBy: actorSummarySchema,
  recordedAt: z.string().datetime(),
});

export const sessionEventSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  eventType: z.string(),
  fromStatus: teardownSessionStatusSchema.nullable(),
  toStatus: teardownSessionStatusSchema.nullable(),
  actor: actorSummarySchema,
  notes: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export const teardownSessionSummarySchema = z.object({
  id: z.string().uuid(),
  sessionCode: z.string(),
  batteryPackId: z.string().uuid(),
  batteryPack: batteryLinkSummarySchema,
  procedureVersionId: z.string().uuid(),
  procedureVersion: sessionProcedureVersionSnapshotSchema,
  status: teardownSessionStatusSchema,
  assignedOperator: actorSummarySchema,
  createdBy: actorSummarySchema,
  startedBy: actorSummarySchema.nullable(),
  completedBy: actorSummarySchema.nullable(),
  cancelledBy: actorSummarySchema.nullable(),
  startedAt: z.string().datetime().nullable(),
  pausedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  cancelledAt: z.string().datetime().nullable(),
  summary: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  isDemo: z.boolean(),
  observationCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const teardownSessionDetailSchema = teardownSessionSummarySchema.extend({
  observations: z.array(sessionObservationSchema),
});

export const teardownSessionListResponseSchema = z.object({
  items: z.array(teardownSessionSummarySchema),
  total: z.number().int().nonnegative(),
});

export const sessionHistoryResponseSchema = z.object({
  sessionId: z.string().uuid(),
  events: z.array(sessionEventSchema),
  observations: z.array(sessionObservationSchema),
});

export const sessionOperatorsResponseSchema = z.object({
  items: z.array(actorSummarySchema),
  total: z.number().int().nonnegative(),
});

export const createTeardownSessionSchema = z
  .object({
    sessionCode: z
      .string({ required_error: 'Session code is required.' })
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z0-9][A-Z0-9-]{2,59}$/,
        'Session code must be 3-60 characters (uppercase letters, digits, hyphens).',
      ),
    batteryPackId: z.string().uuid('Select a valid battery pack.'),
    procedureVersionId: z.string().uuid('Select a valid approved procedure version.'),
    assignedOperatorId: z.string().uuid('Select a valid operator.'),
    summary: optionalNullableTrimmed(2000, 'Session summary'),
    isDemo: z.boolean().optional().default(false),
  })
  .strict();

export const sessionTransitionNotesSchema = z
  .object({
    notes: optionalNullableTrimmed(1000, 'Transition notes'),
  })
  .strict();

export const completeSessionSchema = z
  .object({
    summary: optionalNullableTrimmed(2000, 'Completion summary'),
  })
  .strict();

export const cancelSessionSchema = z
  .object({
    reason: z
      .string({ required_error: 'Cancellation reason is required.' })
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters.')
      .max(1000, 'Cancellation reason must be at most 1000 characters.'),
  })
  .strict();

export const reassignSessionOperatorSchema = z
  .object({
    operatorId: z.string().uuid('Assigned operator must be a valid user ID.'),
    notes: optionalNullableTrimmed(1000, 'Reassignment notes'),
  })
  .strict();

export const createSessionObservationSchema = z
  .object({
    observationType: sessionObservationTypeSchema,
    description: z
      .string({ required_error: 'Observation description is required.' })
      .trim()
      .min(3, 'Observation description must be at least 3 characters.')
      .max(2000, 'Observation description must be at most 2000 characters.'),
    referenceMetadata: observationReferenceMetadataSchema.nullable().optional(),
  })
  .strict();

export const sessionIdParamSchema = z.object({
  id: z.string().uuid('Session ID must be a valid UUID.'),
});

export const listSessionsQuerySchema = z.object({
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
  status: teardownSessionStatusSchema.optional(),
});

export type ObservationReferenceMetadata = z.infer<typeof observationReferenceMetadataSchema>;
export type SessionProcedureVersionSnapshot = z.infer<typeof sessionProcedureVersionSnapshotSchema>;
export type SessionObservation = z.infer<typeof sessionObservationSchema>;
export type SessionEvent = z.infer<typeof sessionEventSchema>;
export type TeardownSessionSummary = z.infer<typeof teardownSessionSummarySchema>;
export type TeardownSessionDetail = z.infer<typeof teardownSessionDetailSchema>;
export type TeardownSessionListResponse = z.infer<typeof teardownSessionListResponseSchema>;
export type SessionHistoryResponse = z.infer<typeof sessionHistoryResponseSchema>;
export type SessionOperatorsResponse = z.infer<typeof sessionOperatorsResponseSchema>;
export type CreateTeardownSessionInput = z.input<typeof createTeardownSessionSchema>;
export type CreateTeardownSessionData = z.output<typeof createTeardownSessionSchema>;
export type CompleteSessionInput = z.input<typeof completeSessionSchema>;
export type CancelSessionInput = z.input<typeof cancelSessionSchema>;
export type CreateSessionObservationInput = z.input<typeof createSessionObservationSchema>;
export type CreateSessionObservationData = z.output<typeof createSessionObservationSchema>;
