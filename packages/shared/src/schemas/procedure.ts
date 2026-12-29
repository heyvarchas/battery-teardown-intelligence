import { z } from 'zod';

export const PROCEDURE_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'APPROVED',
  'REJECTED',
  'ARCHIVED',
] as const;

export const procedureStatusSchema = z.enum(PROCEDURE_STATUSES);
export type ProcedureStatus = z.infer<typeof procedureStatusSchema>;

export const REVIEW_DECISIONS = ['APPROVED', 'REJECTED'] as const;
export const reviewDecisionSchema = z.enum(REVIEW_DECISIONS);
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;

export const CONTENT_ORIGINS = ['HUMAN_AUTHORED', 'DEMO_SYNTHETIC', 'AI_ASSISTED'] as const;
export const contentOriginSchema = z.enum(CONTENT_ORIGINS);
export type ContentOrigin = z.infer<typeof contentOriginSchema>;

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

export const procedureStepSchema = z
  .object({
    stepNumber: z.number().int().positive('Step number must be a positive integer.'),
    title: z
      .string()
      .trim()
      .min(1, 'Step title is required.')
      .max(160, 'Step title must be at most 160 characters.'),
    description: z
      .string()
      .trim()
      .min(1, 'Step description is required.')
      .max(2000, 'Step description must be at most 2000 characters.'),
    safetyNote: optionalNullableTrimmed(1000, 'Safety note').transform((v) => v ?? null),
  })
  .strict();

export const procedureSourceReferenceSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Reference title is required.')
      .max(180, 'Reference title must be at most 180 characters.'),
    citation: z
      .string()
      .trim()
      .min(1, 'Reference citation is required.')
      .max(500, 'Reference citation must be at most 500 characters.'),
    url: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((val) => {
        if (val === undefined || val === null) return null;
        const trimmed = val.trim();
        return trimmed.length === 0 ? null : trimmed;
      })
      .refine(
        (val) => {
          if (val === null) return true;
          try {
            const parsed = new URL(val);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
          } catch {
            return false;
          }
        },
        { message: 'Reference URL must be a valid http or https URL.' },
      ),
  })
  .strict();

export const actorSummarySchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  email: z.string().email(),
});

export const batteryLinkSummarySchema = z.object({
  id: z.string().uuid(),
  manufacturer: z.string(),
  modelName: z.string(),
  isDemo: z.boolean(),
});

export const procedureReviewSchema = z.object({
  id: z.string().uuid(),
  procedureVersionId: z.string().uuid(),
  reviewer: actorSummarySchema,
  decision: reviewDecisionSchema,
  comments: z.string(),
  verifiedContentHash: z.string().length(64),
  createdAt: z.string().datetime(),
});

export const procedureVersionSchema = z.object({
  id: z.string().uuid(),
  procedureId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  status: procedureStatusSchema,
  scope: z.string(),
  steps: z.array(procedureStepSchema),
  sourceReferences: z.array(procedureSourceReferenceSchema),
  changeSummary: z.string().nullable(),
  contentOrigin: contentOriginSchema,
  isAiGenerated: z.boolean(),
  contentHash: z.string().length(64),
  author: actorSummarySchema,
  submittedBy: actorSummarySchema.nullable(),
  approvedBy: actorSummarySchema.nullable(),
  rejectedBy: actorSummarySchema.nullable(),
  submittedAt: z.string().datetime().nullable(),
  approvedAt: z.string().datetime().nullable(),
  rejectedAt: z.string().datetime().nullable(),
  archivedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  reviews: z.array(procedureReviewSchema),
});

export const procedureSummarySchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  title: z.string(),
  summary: z.string().nullable(),
  batteryPackId: z.string().uuid().nullable(),
  batteryPack: batteryLinkSummarySchema.nullable(),
  batteryModelLabel: z.string().nullable(),
  isDemo: z.boolean(),
  isArchived: z.boolean(),
  archivedAt: z.string().datetime().nullable(),
  archivedBy: actorSummarySchema.nullable(),
  createdBy: actorSummarySchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  latestVersion: procedureVersionSchema.nullable(),
  activeApprovedVersion: procedureVersionSchema.nullable(),
  versionCount: z.number().int().nonnegative(),
});

export const procedureDetailSchema = procedureSummarySchema.extend({
  versions: z.array(procedureVersionSchema),
});

export const procedureListResponseSchema = z.object({
  items: z.array(procedureSummarySchema),
  total: z.number().int().nonnegative(),
});

export const procedureVersionListResponseSchema = z.object({
  procedureId: z.string().uuid(),
  items: z.array(procedureVersionSchema),
  total: z.number().int().nonnegative(),
});

export const reviewQueueItemSchema = z.object({
  procedure: z.object({
    id: z.string().uuid(),
    code: z.string(),
    title: z.string(),
    batteryPack: batteryLinkSummarySchema.nullable(),
    batteryModelLabel: z.string().nullable(),
    isDemo: z.boolean(),
  }),
  version: procedureVersionSchema,
  canCurrentUserReview: z.boolean(),
});

export const reviewQueueResponseSchema = z.object({
  items: z.array(reviewQueueItemSchema),
  total: z.number().int().nonnegative(),
});

export const approvedProcedureViewSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  title: z.string(),
  summary: z.string().nullable(),
  batteryPackId: z.string().uuid().nullable(),
  batteryPack: batteryLinkSummarySchema.nullable(),
  batteryModelLabel: z.string().nullable(),
  isDemo: z.boolean(),
  integrityVerified: z.literal(true),
  approvedVersion: procedureVersionSchema.extend({
    status: z.literal('APPROVED'),
    isAiGenerated: z.literal(false),
    approvedAt: z.string().datetime(),
    approvedBy: actorSummarySchema,
  }),
});

export const approvedProcedureListResponseSchema = z.object({
  items: z.array(approvedProcedureViewSchema),
  total: z.number().int().nonnegative(),
});

export const createProcedureSchema = z
  .object({
    code: z
      .string({ required_error: 'Procedure code is required.' })
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z0-9][A-Z0-9-]{2,59}$/,
        'Procedure code must be 3-60 characters (uppercase letters, digits, hyphens).',
      ),
    title: z
      .string({ required_error: 'Procedure title is required.' })
      .trim()
      .min(3, 'Procedure title must be at least 3 characters.')
      .max(180, 'Procedure title must be at most 180 characters.'),
    summary: optionalNullableTrimmed(2000, 'Summary'),
    batteryPackId: z.string().uuid('Battery pack ID must be a valid UUID.').nullable().optional(),
    batteryModelLabel: optionalNullableTrimmed(180, 'Battery model label'),
    isDemo: z.boolean().optional().default(false),
    scope: z
      .string({ required_error: 'Scope is required.' })
      .trim()
      .min(1, 'Scope is required.')
      .max(2000, 'Scope must be at most 2000 characters.'),
    steps: z
      .array(procedureStepSchema)
      .max(100, 'A procedure version may contain at most 100 steps.')
      .default([]),
    sourceReferences: z
      .array(procedureSourceReferenceSchema)
      .max(50, 'A procedure version may contain at most 50 source references.')
      .default([]),
    changeSummary: optionalNullableTrimmed(1000, 'Change summary'),
    contentOrigin: contentOriginSchema.optional().default('HUMAN_AUTHORED'),
    isAiGenerated: z.boolean().optional().default(false),
  })
  .strict()
  .refine((data) => Boolean(data.batteryPackId) || Boolean(data.batteryModelLabel), {
    message: 'Associate each procedure with a battery pack or a clearly defined battery model.',
    path: ['batteryModelLabel'],
  });

export const updateProcedureDraftSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Procedure title must be at least 3 characters.')
      .max(180, 'Procedure title must be at most 180 characters.')
      .optional(),
    summary: optionalNullableTrimmed(2000, 'Summary'),
    batteryPackId: z.string().uuid('Battery pack ID must be a valid UUID.').nullable().optional(),
    batteryModelLabel: optionalNullableTrimmed(180, 'Battery model label'),
    scope: z
      .string()
      .trim()
      .min(1, 'Scope cannot be empty.')
      .max(2000, 'Scope must be at most 2000 characters.')
      .optional(),
    steps: z
      .array(procedureStepSchema)
      .max(100, 'A procedure version may contain at most 100 steps.')
      .optional(),
    sourceReferences: z
      .array(procedureSourceReferenceSchema)
      .max(50, 'A procedure version may contain at most 50 source references.')
      .optional(),
    changeSummary: optionalNullableTrimmed(1000, 'Change summary'),
    contentOrigin: contentOriginSchema.optional(),
    isAiGenerated: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((val) => val !== undefined), {
    message: 'At least one field must be provided to update a draft.',
  });

export const createProcedureVersionSchema = z
  .object({
    scope: z
      .string({ required_error: 'Scope is required.' })
      .trim()
      .min(1, 'Scope is required.')
      .max(2000, 'Scope must be at most 2000 characters.'),
    steps: z
      .array(procedureStepSchema)
      .max(100, 'A procedure version may contain at most 100 steps.')
      .default([]),
    sourceReferences: z
      .array(procedureSourceReferenceSchema)
      .max(50, 'A procedure version may contain at most 50 source references.')
      .default([]),
    changeSummary: optionalNullableTrimmed(1000, 'Change summary'),
    contentOrigin: contentOriginSchema.optional().default('HUMAN_AUTHORED'),
    isAiGenerated: z.boolean().optional().default(false),
  })
  .strict();

export const reviewProcedureVersionSchema = z
  .object({
    decision: reviewDecisionSchema,
    comments: z
      .string({ required_error: 'Review comments are required.' })
      .trim()
      .min(3, 'Review comments must be at least 3 characters.')
      .max(2000, 'Review comments must be at most 2000 characters.'),
  })
  .strict();

export const procedureIdParamSchema = z.object({
  id: z.string().uuid('Procedure ID must be a valid UUID.'),
});

export const procedureVersionParamsSchema = z.object({
  id: z.string().uuid('Procedure ID must be a valid UUID.'),
  versionId: z.string().uuid('Procedure version ID must be a valid UUID.'),
});

export const listProceduresQuerySchema = z.object({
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
  status: procedureStatusSchema.optional(),
  includeArchived: z
    .union([z.enum(['true', 'false']), z.undefined()])
    .transform((v) => v === 'true'),
});

export type ProcedureStep = z.infer<typeof procedureStepSchema>;
export type ProcedureSourceReference = z.infer<typeof procedureSourceReferenceSchema>;
export type ActorSummary = z.infer<typeof actorSummarySchema>;
export type BatteryLinkSummary = z.infer<typeof batteryLinkSummarySchema>;
export type ProcedureReview = z.infer<typeof procedureReviewSchema>;
export type ProcedureVersion = z.infer<typeof procedureVersionSchema>;
export type ProcedureSummary = z.infer<typeof procedureSummarySchema>;
export type ProcedureDetail = z.infer<typeof procedureDetailSchema>;
export type ProcedureListResponse = z.infer<typeof procedureListResponseSchema>;
export type ProcedureVersionListResponse = z.infer<typeof procedureVersionListResponseSchema>;
export type ReviewQueueItem = z.infer<typeof reviewQueueItemSchema>;
export type ReviewQueueResponse = z.infer<typeof reviewQueueResponseSchema>;
export type ApprovedProcedureView = z.infer<typeof approvedProcedureViewSchema>;
export type ApprovedProcedureListResponse = z.infer<typeof approvedProcedureListResponseSchema>;
export type CreateProcedureInput = z.input<typeof createProcedureSchema>;
export type CreateProcedureData = z.output<typeof createProcedureSchema>;
export type UpdateProcedureDraftInput = z.input<typeof updateProcedureDraftSchema>;
export type UpdateProcedureDraftData = z.output<typeof updateProcedureDraftSchema>;
export type CreateProcedureVersionInput = z.input<typeof createProcedureVersionSchema>;
export type CreateProcedureVersionData = z.output<typeof createProcedureVersionSchema>;
export type ReviewProcedureVersionInput = z.input<typeof reviewProcedureVersionSchema>;
export type ReviewProcedureVersionData = z.output<typeof reviewProcedureVersionSchema>;
