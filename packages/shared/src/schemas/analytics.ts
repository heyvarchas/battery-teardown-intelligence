import { z } from 'zod';

import {
  ANALYTICS_DATA_SCOPES,
  analyticsDataScopeSchema,
  type AnalyticsDataScope,
} from './dataScope.js';
import { evidenceCategorySchema, evidenceTargetTypeSchema } from './evidence.js';
import {
  incidentClassificationSchema,
  incidentSeveritySchema,
  incidentStatusSchema,
} from './incident.js';
import { procedureStatusSchema } from './procedure.js';
import { teardownSessionStatusSchema } from './session.js';

export { ANALYTICS_DATA_SCOPES, analyticsDataScopeSchema, type AnalyticsDataScope };

export const ANALYTICS_GRANULARITIES = ['day', 'week', 'month'] as const;
export const analyticsGranularitySchema = z.enum(ANALYTICS_GRANULARITIES);
export type AnalyticsGranularity = z.infer<typeof analyticsGranularitySchema>;

export interface MetricDefinition {
  key: string;
  label: string;
  category: 'battery' | 'session' | 'incident' | 'procedure' | 'evidence' | 'operator';
  formula: string;
  notes: string;
}

export const ANALYTICS_METRIC_DEFINITIONS: readonly MetricDefinition[] = [
  {
    key: 'battery_record_split',
    label: 'Operational vs DEMO battery records',
    category: 'battery',
    formula: 'COUNT(battery_packs WHERE is_demo = false) vs COUNT(WHERE is_demo = true)',
    notes:
      'Operational views exclude DEMO records by default. Nullable chemistry fields are grouped as "Unspecified".',
  },
  {
    key: 'session_completion_rate',
    label: 'Session completion rate',
    category: 'session',
    formula: '(Completed sessions / Eligible started sessions) × 100',
    notes:
      'Eligible started sessions have startedAt recorded (IN_PROGRESS, PAUSED, COMPLETED, or CANCELLED after start). PLANNED sessions are excluded from the denominator. Returns null when 0 sessions have started.',
  },
  {
    key: 'session_cancellation_rate',
    label: 'Session cancellation rate',
    category: 'session',
    formula: '(Cancelled sessions / Total sessions) × 100',
    notes:
      'Includes sessions cancelled before or after start. Returns null when total sessions = 0.',
  },
  {
    key: 'average_session_duration',
    label: 'Average session duration',
    category: 'session',
    formula: 'AVG(completedAt − startedAt) in minutes for COMPLETED sessions',
    notes:
      'Calculated strictly from completed sessions with non-null startedAt and completedAt where completedAt >= startedAt. Elapsed wall-clock duration includes paused intervals; cancelled and unfinished sessions are excluded. Returns null when sample size = 0.',
  },
  {
    key: 'incident_session_link_rate',
    label: 'Incidents linked to teardown sessions',
    category: 'incident',
    formula: '(COUNT(incidents WHERE teardownSessionId IS NOT NULL) / Total incidents) × 100',
    notes:
      'Returns null when total incidents = 0. Unlinked battery packs are grouped as "Unlinked".',
  },
  {
    key: 'average_incident_resolution_time',
    label: 'Average incident time to resolution',
    category: 'incident',
    formula: 'AVG(resolvedAt − createdAt) in hours for RESOLVED or CLOSED incidents',
    notes:
      'Calculated only for incidents in RESOLVED or CLOSED status with non-null resolvedAt >= createdAt. Open, acknowledged, and active investigations are excluded. Returns null when sample size = 0.',
  },
  {
    key: 'procedure_approval_rate',
    label: 'Procedure review approval rate',
    category: 'procedure',
    formula: '(APPROVED review decisions / Total review decisions) × 100',
    notes:
      'Calculated from immutable procedure_reviews records. Returns null when total reviews = 0.',
  },
  {
    key: 'operator_completion_rate',
    label: 'Operator session completion rate',
    category: 'operator',
    formula:
      '(Completed sessions assigned to operator / Started sessions assigned to operator) × 100',
    notes:
      'Returns null when an operator has 0 started sessions. Only non-sensitive display names and identifiers are exposed.',
  },
  {
    key: 'battery_pack_configuration',
    label: 'Battery packs by pack configuration',
    category: 'battery',
    formula:
      'COUNT(battery_packs) grouped by COALESCE(NULLIF(TRIM(pack_configuration), ""), "Unspecified")',
    notes:
      'Missing or blank pack configuration values are preserved and explicitly reported under "Unspecified" rather than omitted.',
  },
  {
    key: 'incident_observation_linkage',
    label: 'Incident & observation linkage',
    category: 'incident',
    formula:
      'Incidents with/without sessionObservationId; session observations with/without >= 1 linked incident',
    notes:
      'Descriptive linkage count only. Multiple incidents may reference the same observation when an authorized duplicate override is recorded; does not infer root causes.',
  },
  {
    key: 'evidence_inventory_and_associations',
    label: 'Evidence inventory and relational associations',
    category: 'evidence',
    formula:
      'COUNT(evidence) by category and MIME type; COUNT(evidence_associations WHERE removed_at IS NULL) by entity type',
    notes:
      'Scoped to the active organization, dataset scope (OPERATIONAL/DEMO/ALL), and upload date range. Archived files remain counted in total and reported separately from active records.',
  },
  {
    key: 'evidence_record_coverage',
    label: 'Records with vs. without associated evidence',
    category: 'evidence',
    formula:
      'COUNT(DISTINCT entities with >= 1 active evidence association in scope) vs. entities with 0 active associations',
    notes:
      'Indicates only whether an active file attachment is linked. An evidence association does not prove that a record is complete, accurate, or compliant.',
  },
] as const;

const optionalDateParam = z
  .union([z.string(), z.undefined()])
  .transform((val) => {
    if (!val) return undefined;
    const trimmed = val.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .refine(
    (val) => {
      if (val === undefined) return true;
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return !Number.isNaN(Date.parse(`${val}T00:00:00.000Z`));
      return !Number.isNaN(Date.parse(val));
    },
    { message: 'Provide a valid ISO date (YYYY-MM-DD) or ISO timestamp.' },
  );

const optionalShortString = z
  .union([z.string(), z.undefined()])
  .transform((val) => {
    if (!val) return undefined;
    const trimmed = val.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .refine((val) => val === undefined || val.length <= 160, {
    message: 'Filter value must be at most 160 characters.',
  });

export const analyticsFilterQuerySchema = z
  .object({
    dataScope: analyticsDataScopeSchema.optional().default('OPERATIONAL'),
    from: optionalDateParam,
    to: optionalDateParam,
    manufacturer: optionalShortString,
    modelName: optionalShortString,
    chemistry: optionalShortString,
    sessionStatus: teardownSessionStatusSchema.optional(),
    incidentSeverity: incidentSeveritySchema.optional(),
    incidentClassification: incidentClassificationSchema.optional(),
    procedureId: z.string().uuid('Procedure filter must be a valid UUID.').optional(),
    granularity: analyticsGranularitySchema.optional().default('day'),
  })
  .refine(
    (q) => {
      if (!q.from || !q.to) return true;
      const fromMs = Date.parse(q.from.length === 10 ? `${q.from}T00:00:00.000Z` : q.from);
      const toMs = Date.parse(q.to.length === 10 ? `${q.to}T23:59:59.999Z` : q.to);
      return fromMs <= toMs;
    },
    { message: '"from" date must be earlier than or equal to "to" date.', path: ['from'] },
  );

export const countBucketSchema = z.object({
  key: z.string(),
  label: z.string(),
  count: z.number().int().nonnegative(),
});

export const batteryModelCountSchema = z.object({
  batteryPackId: z.string().uuid().nullable(),
  manufacturer: z.string(),
  modelName: z.string(),
  count: z.number().int().nonnegative(),
});

export const sessionBatteryModelCountSchema = z.object({
  batteryPackId: z.string().uuid(),
  manufacturer: z.string(),
  modelName: z.string(),
  totalSessions: z.number().int().nonnegative(),
  completedSessions: z.number().int().nonnegative(),
  cancelledSessions: z.number().int().nonnegative(),
});

export const sessionProcedureVersionCountSchema = z.object({
  procedureVersionId: z.string().uuid(),
  procedureId: z.string().uuid(),
  procedureCode: z.string(),
  procedureTitle: z.string(),
  versionNumber: z.number().int().positive(),
  status: procedureStatusSchema,
  sessionCount: z.number().int().nonnegative(),
  completedCount: z.number().int().nonnegative(),
});

export const analyticsAppliedFiltersSchema = z.object({
  dataScope: analyticsDataScopeSchema,
  from: z.string().nullable(),
  to: z.string().nullable(),
  manufacturer: z.string().nullable(),
  modelName: z.string().nullable(),
  chemistry: z.string().nullable(),
  sessionStatus: teardownSessionStatusSchema.nullable(),
  incidentSeverity: incidentSeveritySchema.nullable(),
  incidentClassification: incidentClassificationSchema.nullable(),
  procedureId: z.string().uuid().nullable(),
  granularity: analyticsGranularitySchema,
});

export const batteryAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  totalBatteryPacks: z.number().int().nonnegative(),
  recordSplit: z.object({
    operationalCount: z.number().int().nonnegative(),
    demoCount: z.number().int().nonnegative(),
    totalAllCount: z.number().int().nonnegative(),
  }),
  byManufacturer: z.array(countBucketSchema),
  byChemistry: z.array(countBucketSchema),
  byPackConfiguration: z.array(countBucketSchema),
  byModel: z.array(batteryModelCountSchema),
});

export const sessionAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  totalSessions: z.number().int().nonnegative(),
  byStatus: z.array(
    z.object({
      status: teardownSessionStatusSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  completedCount: z.number().int().nonnegative(),
  cancelledCount: z.number().int().nonnegative(),
  eligibleStartedCount: z.number().int().nonnegative(),
  completionRatePercent: z.number().nullable(),
  cancellationRatePercent: z.number().nullable(),
  durationStats: z.object({
    averageMinutes: z.number().nullable(),
    minMinutes: z.number().nullable(),
    maxMinutes: z.number().nullable(),
    sampleSize: z.number().int().nonnegative(),
  }),
  byBatteryModel: z.array(sessionBatteryModelCountSchema),
  byProcedureVersion: z.array(sessionProcedureVersionCountSchema),
});

export const incidentAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  totalIncidents: z.number().int().nonnegative(),
  bySeverity: z.array(
    z.object({
      severity: incidentSeveritySchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  byClassification: z.array(
    z.object({
      classification: incidentClassificationSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  byStatus: z.array(
    z.object({
      status: incidentStatusSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  linkedToSessionCount: z.number().int().nonnegative(),
  linkedToSessionPercent: z.number().nullable(),
  linkedToObservationCount: z.number().int().nonnegative(),
  unlinkedFromObservationCount: z.number().int().nonnegative(),
  observationCoverage: z.object({
    totalObservations: z.number().int().nonnegative(),
    linkedObservationCount: z.number().int().nonnegative(),
    unlinkedObservationCount: z.number().int().nonnegative(),
  }),
  byBatteryModel: z.array(batteryModelCountSchema),
  resolutionTimeStats: z.object({
    averageHours: z.number().nullable(),
    minHours: z.number().nullable(),
    maxHours: z.number().nullable(),
    sampleSize: z.number().int().nonnegative(),
  }),
});

export const procedureAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  totalProcedures: z.number().int().nonnegative(),
  activeProceduresCount: z.number().int().nonnegative(),
  archivedProceduresCount: z.number().int().nonnegative(),
  totalVersions: z.number().int().nonnegative(),
  averageVersionsPerProcedure: z.number().nullable(),
  byLifecycleStatus: z.array(
    z.object({
      status: procedureStatusSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  proceduresByLatestStatus: z.array(
    z.object({
      status: procedureStatusSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  versionDistribution: z.array(
    z.object({
      versionCount: z.number().int().positive(),
      procedureCount: z.number().int().nonnegative(),
    }),
  ),
  mostReferencedApprovedVersions: z.array(sessionProcedureVersionCountSchema),
  reviewSummary: z.object({
    totalReviews: z.number().int().nonnegative(),
    approvedCount: z.number().int().nonnegative(),
    rejectedCount: z.number().int().nonnegative(),
    approvalRatePercent: z.number().nullable(),
  }),
});

export const entityEvidenceCoverageSchema = z.object({
  total: z.number().int().nonnegative(),
  withEvidence: z.number().int().nonnegative(),
  withoutEvidence: z.number().int().nonnegative(),
});

export const evidenceAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  totalEvidence: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  archivedCount: z.number().int().nonnegative(),
  totalFileSizeBytes: z.number().int().nonnegative(),
  byCategory: z.array(
    z.object({
      category: evidenceCategorySchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  byMimeType: z.array(countBucketSchema),
  totalActiveAssociations: z.number().int().nonnegative(),
  associationsByEntityType: z.array(
    z.object({
      targetType: evidenceTargetTypeSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  recordCoverage: z.object({
    batteryPacks: entityEvidenceCoverageSchema,
    teardownSessions: entityEvidenceCoverageSchema,
    incidents: entityEvidenceCoverageSchema,
    procedures: entityEvidenceCoverageSchema,
  }),
});

export const operatorAnalyticsRowSchema = z.object({
  operatorId: z.string().uuid(),
  displayName: z.string(),
  assignedSessions: z.number().int().nonnegative(),
  startedSessions: z.number().int().nonnegative(),
  completedSessions: z.number().int().nonnegative(),
  cancelledSessions: z.number().int().nonnegative(),
  activeSessions: z.number().int().nonnegative(),
  completionRatePercent: z.number().nullable(),
  reportedIncidents: z.number().int().nonnegative(),
});

export const operatorAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  totalActiveOperators: z.number().int().nonnegative(),
  operators: z.array(operatorAnalyticsRowSchema),
});

export const sessionTimeSeriesPointSchema = z.object({
  bucket: z.string(),
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
});

export const incidentTimeSeriesPointSchema = z.object({
  bucket: z.string(),
  total: z.number().int().nonnegative(),
  highOrCritical: z.number().int().nonnegative(),
  resolved: z.number().int().nonnegative(),
});

export const procedureReviewTimeSeriesPointSchema = z.object({
  bucket: z.string(),
  approved: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
});

export const operatorActivityTimeSeriesPointSchema = z.object({
  bucket: z.string(),
  activeOperators: z.number().int().nonnegative(),
  sessionsCreated: z.number().int().nonnegative(),
  sessionsCompleted: z.number().int().nonnegative(),
});

export const timeSeriesAnalyticsSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  granularity: analyticsGranularitySchema,
  sessionsOverTime: z.array(sessionTimeSeriesPointSchema),
  incidentsOverTime: z.array(incidentTimeSeriesPointSchema),
  procedureReviewsOverTime: z.array(procedureReviewTimeSeriesPointSchema),
  operatorActivityOverTime: z.array(operatorActivityTimeSeriesPointSchema),
});

export const analyticsOverviewSchema = z.object({
  appliedFilters: analyticsAppliedFiltersSchema,
  generatedAt: z.string().datetime(),
  batteries: z.object({
    totalBatteryPacks: z.number().int().nonnegative(),
    operationalCount: z.number().int().nonnegative(),
    demoCount: z.number().int().nonnegative(),
    manufacturerCount: z.number().int().nonnegative(),
  }),
  sessions: z.object({
    totalSessions: z.number().int().nonnegative(),
    completedCount: z.number().int().nonnegative(),
    cancelledCount: z.number().int().nonnegative(),
    activeCount: z.number().int().nonnegative(),
    completionRatePercent: z.number().nullable(),
    averageDurationMinutes: z.number().nullable(),
    durationSampleSize: z.number().int().nonnegative(),
  }),
  incidents: z.object({
    totalIncidents: z.number().int().nonnegative(),
    openCount: z.number().int().nonnegative(),
    highOrCriticalCount: z.number().int().nonnegative(),
    linkedToSessionCount: z.number().int().nonnegative(),
    averageResolutionHours: z.number().nullable(),
    resolutionSampleSize: z.number().int().nonnegative(),
  }),
  procedures: z.object({
    totalProcedures: z.number().int().nonnegative(),
    approvedVersionsCount: z.number().int().nonnegative(),
    inReviewVersionsCount: z.number().int().nonnegative(),
    approvalRatePercent: z.number().nullable(),
  }),
  evidence: z.object({
    totalEvidence: z.number().int().nonnegative(),
    activeCount: z.number().int().nonnegative(),
    archivedCount: z.number().int().nonnegative(),
    totalActiveAssociations: z.number().int().nonnegative(),
  }),
  filterOptions: z.object({
    manufacturers: z.array(z.string()),
    chemistries: z.array(z.string()),
    models: z.array(z.string()),
    procedures: z.array(
      z.object({
        id: z.string().uuid(),
        code: z.string(),
        title: z.string(),
        isDemo: z.boolean(),
      }),
    ),
  }),
});

export type AnalyticsFilterQueryInput = z.input<typeof analyticsFilterQuerySchema>;
export type AnalyticsFilterQuery = z.output<typeof analyticsFilterQuerySchema>;
export type AnalyticsAppliedFilters = z.infer<typeof analyticsAppliedFiltersSchema>;
export type CountBucket = z.infer<typeof countBucketSchema>;
export type BatteryModelCount = z.infer<typeof batteryModelCountSchema>;
export type SessionBatteryModelCount = z.infer<typeof sessionBatteryModelCountSchema>;
export type SessionProcedureVersionCount = z.infer<typeof sessionProcedureVersionCountSchema>;
export type BatteryAnalyticsResponse = z.infer<typeof batteryAnalyticsSchema>;
export type SessionAnalyticsResponse = z.infer<typeof sessionAnalyticsSchema>;
export type IncidentAnalyticsResponse = z.infer<typeof incidentAnalyticsSchema>;
export type ProcedureAnalyticsResponse = z.infer<typeof procedureAnalyticsSchema>;
export type EntityEvidenceCoverage = z.infer<typeof entityEvidenceCoverageSchema>;
export type EvidenceAnalyticsResponse = z.infer<typeof evidenceAnalyticsSchema>;
export type OperatorAnalyticsRow = z.infer<typeof operatorAnalyticsRowSchema>;
export type OperatorAnalyticsResponse = z.infer<typeof operatorAnalyticsSchema>;
export type SessionTimeSeriesPoint = z.infer<typeof sessionTimeSeriesPointSchema>;
export type IncidentTimeSeriesPoint = z.infer<typeof incidentTimeSeriesPointSchema>;
export type ProcedureReviewTimeSeriesPoint = z.infer<typeof procedureReviewTimeSeriesPointSchema>;
export type OperatorActivityTimeSeriesPoint = z.infer<typeof operatorActivityTimeSeriesPointSchema>;
export type TimeSeriesAnalyticsResponse = z.infer<typeof timeSeriesAnalyticsSchema>;
export type AnalyticsOverviewResponse = z.infer<typeof analyticsOverviewSchema>;
