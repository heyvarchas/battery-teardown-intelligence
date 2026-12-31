import { z } from 'zod';

import { analyticsDataScopeSchema } from './dataScope.js';
import { actorSummarySchema } from './procedure.js';

export const EVIDENCE_CATEGORIES = [
  'BATTERY_PHOTO',
  'TEARDOWN_PHOTO',
  'INSPECTION_DOCUMENT',
  'INCIDENT_EVIDENCE',
  'PROCEDURE_REFERENCE',
  'OTHER',
] as const;

export const evidenceCategorySchema = z.enum(EVIDENCE_CATEGORIES);
export type EvidenceCategory = z.infer<typeof evidenceCategorySchema>;

export const EVIDENCE_CATEGORY_LABELS: Record<EvidenceCategory, string> = {
  BATTERY_PHOTO: 'Battery photo',
  TEARDOWN_PHOTO: 'Teardown photo',
  INSPECTION_DOCUMENT: 'Inspection document',
  INCIDENT_EVIDENCE: 'Incident evidence',
  PROCEDURE_REFERENCE: 'Procedure reference',
  OTHER: 'Other',
};

export const EVIDENCE_STORAGE_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export const evidenceStorageStatusSchema = z.enum(EVIDENCE_STORAGE_STATUSES);
export type EvidenceStorageStatus = z.infer<typeof evidenceStorageStatusSchema>;

export const EVIDENCE_TARGET_TYPES = [
  'BATTERY_PACK',
  'TEARDOWN_SESSION',
  'SESSION_OBSERVATION',
  'INCIDENT',
  'PROCEDURE',
  'PROCEDURE_VERSION',
] as const;

export const evidenceTargetTypeSchema = z.enum(EVIDENCE_TARGET_TYPES);
export type EvidenceTargetType = z.infer<typeof evidenceTargetTypeSchema>;

export const EVIDENCE_TARGET_TYPE_LABELS: Record<EvidenceTargetType, string> = {
  BATTERY_PACK: 'Battery pack',
  TEARDOWN_SESSION: 'Teardown session',
  SESSION_OBSERVATION: 'Session observation',
  INCIDENT: 'Incident',
  PROCEDURE: 'Procedure',
  PROCEDURE_VERSION: 'Procedure version',
};

export const ALLOWED_EVIDENCE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
] as const;

export type AllowedEvidenceMimeType = (typeof ALLOWED_EVIDENCE_MIME_TYPES)[number];

export const SAFE_PREVIEW_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export function isSafePreviewImageMime(mimeType: string): boolean {
  return (SAFE_PREVIEW_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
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

export const evidenceAssociationSchema = z.object({
  id: z.string().uuid(),
  evidenceId: z.string().uuid(),
  targetType: evidenceTargetTypeSchema,
  targetId: z.string().uuid(),
  targetLabel: z.string(),
  batteryPackId: z.string().uuid().nullable(),
  teardownSessionId: z.string().uuid().nullable(),
  sessionObservationId: z.string().uuid().nullable(),
  incidentId: z.string().uuid().nullable(),
  procedureId: z.string().uuid().nullable(),
  procedureVersionId: z.string().uuid().nullable(),
  associatedBy: actorSummarySchema,
  associatedAt: z.string().datetime(),
  removedAt: z.string().datetime().nullable(),
  removedBy: actorSummarySchema.nullable(),
  removalReason: z.string().nullable(),
});

export const evidenceEventSchema = z.object({
  id: z.string().uuid(),
  evidenceId: z.string().uuid(),
  eventType: z.string(),
  description: z.string(),
  metadata: z.record(z.unknown()).nullable(),
  actor: actorSummarySchema,
  createdAt: z.string().datetime(),
});

export const evidenceSummarySchema = z.object({
  id: z.string().uuid(),
  evidenceCode: z.string(),
  originalFilename: z.string(),
  mimeType: z.string(),
  fileSizeBytes: z.number().int().nonnegative(),
  sha256Hash: z.string().length(64),
  category: evidenceCategorySchema,
  description: z.string().nullable(),
  storageStatus: evidenceStorageStatusSchema,
  isDemo: z.boolean(),
  isPreviewableImage: z.boolean(),
  uploadedBy: actorSummarySchema,
  uploadedAt: z.string().datetime(),
  archivedBy: actorSummarySchema.nullable(),
  archivedAt: z.string().datetime().nullable(),
  archiveReason: z.string().nullable(),
  associationCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const evidenceDetailSchema = evidenceSummarySchema.extend({
  associations: z.array(evidenceAssociationSchema),
});

export const evidenceListResponseSchema = z.object({
  items: z.array(evidenceDetailSchema),
  total: z.number().int().nonnegative(),
});

export const evidenceHistoryResponseSchema = z.object({
  evidenceId: z.string().uuid(),
  events: z.array(evidenceEventSchema),
  associations: z.array(evidenceAssociationSchema),
});

export const uploadEvidenceMetadataSchema = z
  .object({
    evidenceCode: z
      .union([z.string(), z.undefined()])
      .transform((v) => {
        if (!v) return undefined;
        const trimmed = v.trim().toUpperCase();
        return trimmed.length === 0 ? undefined : trimmed;
      })
      .refine((v) => v === undefined || /^[A-Z0-9][A-Z0-9-]{2,59}$/.test(v), {
        message: 'Evidence code must be 3-60 characters (uppercase letters, digits, hyphens).',
      }),
    category: evidenceCategorySchema,
    description: optionalNullableTrimmed(2000, 'Description'),
    isDemo: z.union([z.boolean(), z.string(), z.undefined()]).transform((v) => {
      if (typeof v === 'boolean') return v;
      if (typeof v === 'string') return v.toLowerCase() === 'true' || v === '1';
      return false;
    }),
    targetType: evidenceTargetTypeSchema.optional(),
    targetId: z.string().uuid('Target ID must be a valid UUID.').optional(),
  })
  .refine(
    (data) =>
      (data.targetType === undefined && data.targetId === undefined) ||
      (data.targetType !== undefined && data.targetId !== undefined),
    {
      message: 'Both targetType and targetId must be provided together when associating evidence.',
      path: ['targetId'],
    },
  );

export const createEvidenceAssociationSchema = z
  .object({
    targetType: evidenceTargetTypeSchema,
    targetId: z.string().uuid('Target ID must be a valid UUID.'),
  })
  .strict();

export const removeEvidenceAssociationSchema = z
  .object({
    reason: optionalNullableTrimmed(1000, 'Removal reason'),
  })
  .strict();

export const archiveEvidenceSchema = z
  .object({
    reason: z
      .string({ required_error: 'Archival reason is required.' })
      .trim()
      .min(5, 'Archival reason must be at least 5 characters.')
      .max(1000, 'Archival reason must be at most 1000 characters.'),
  })
  .strict();

export const evidenceIdParamSchema = z.object({
  id: z.string().uuid('Evidence ID must be a valid UUID.'),
});

export const evidenceAssociationParamsSchema = z.object({
  id: z.string().uuid('Evidence ID must be a valid UUID.'),
  associationId: z.string().uuid('Association ID must be a valid UUID.'),
});

export const listEvidenceQuerySchema = z.object({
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
  category: evidenceCategorySchema.optional(),
  storageStatus: evidenceStorageStatusSchema.optional(),
  dataScope: analyticsDataScopeSchema.optional(),
  batteryPackId: z.string().uuid().optional(),
  teardownSessionId: z.string().uuid().optional(),
  sessionObservationId: z.string().uuid().optional(),
  incidentId: z.string().uuid().optional(),
  procedureId: z.string().uuid().optional(),
  procedureVersionId: z.string().uuid().optional(),
});

export type EvidenceAssociation = z.infer<typeof evidenceAssociationSchema>;
export type EvidenceEvent = z.infer<typeof evidenceEventSchema>;
export type EvidenceSummary = z.infer<typeof evidenceSummarySchema>;
export type EvidenceDetail = z.infer<typeof evidenceDetailSchema>;
export type EvidenceListResponse = z.infer<typeof evidenceListResponseSchema>;
export type EvidenceHistoryResponse = z.infer<typeof evidenceHistoryResponseSchema>;
export type UploadEvidenceMetadata = z.output<typeof uploadEvidenceMetadataSchema>;
export type CreateEvidenceAssociationInput = z.input<typeof createEvidenceAssociationSchema>;
export type ArchiveEvidenceInput = z.input<typeof archiveEvidenceSchema>;
