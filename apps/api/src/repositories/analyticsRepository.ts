import {
  EVIDENCE_CATEGORIES,
  EVIDENCE_TARGET_TYPES,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  PROCEDURE_STATUSES,
  TEARDOWN_SESSION_STATUSES,
  type AnalyticsAppliedFilters,
  type AnalyticsFilterQuery,
  type AnalyticsGranularity,
  type AnalyticsOverviewResponse,
  type BatteryAnalyticsResponse,
  type EvidenceAnalyticsResponse,
  type EvidenceCategory,
  type EvidenceTargetType,
  type IncidentAnalyticsResponse,
  type IncidentClassification,
  type IncidentSeverity,
  type IncidentStatus,
  type OperatorAnalyticsResponse,
  type ProcedureAnalyticsResponse,
  type ProcedureStatus,
  type SessionAnalyticsResponse,
  type TeardownSessionStatus,
  type TimeSeriesAnalyticsResponse,
} from '@battery-teardown/shared';
import { Prisma } from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface NormalizedAnalyticsFilters {
  organizationId: string;
  applied: AnalyticsAppliedFilters;
  fromDate: Date | null;
  toDate: Date | null;
}

export function normalizeAnalyticsFilters(
  organizationId: string,
  query: AnalyticsFilterQuery,
): NormalizedAnalyticsFilters {
  const fromDate = query.from
    ? new Date(query.from.length === 10 ? `${query.from}T00:00:00.000Z` : query.from)
    : null;
  const toDate = query.to
    ? new Date(query.to.length === 10 ? `${query.to}T23:59:59.999Z` : query.to)
    : null;

  return {
    organizationId,
    applied: {
      dataScope: query.dataScope,
      from: query.from ?? null,
      to: query.to ?? null,
      manufacturer: query.manufacturer ?? null,
      modelName: query.modelName ?? null,
      chemistry: query.chemistry ?? null,
      sessionStatus: query.sessionStatus ?? null,
      incidentSeverity: query.incidentSeverity ?? null,
      incidentClassification: query.incidentClassification ?? null,
      procedureId: query.procedureId ?? null,
      granularity: query.granularity,
    },
    fromDate,
    toDate,
  };
}

export function round2(val: number | null): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  return Math.round(val * 100) / 100;
}

export function safePercent(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10000) / 100;
}

export interface AnalyticsRepository {
  getOverview(filters: NormalizedAnalyticsFilters, now: Date): Promise<AnalyticsOverviewResponse>;
  getBatteryAnalytics(filters: NormalizedAnalyticsFilters): Promise<BatteryAnalyticsResponse>;
  getSessionAnalytics(filters: NormalizedAnalyticsFilters): Promise<SessionAnalyticsResponse>;
  getIncidentAnalytics(filters: NormalizedAnalyticsFilters): Promise<IncidentAnalyticsResponse>;
  getProcedureAnalytics(filters: NormalizedAnalyticsFilters): Promise<ProcedureAnalyticsResponse>;
  getEvidenceAnalytics(filters: NormalizedAnalyticsFilters): Promise<EvidenceAnalyticsResponse>;
  getOperatorAnalytics(filters: NormalizedAnalyticsFilters): Promise<OperatorAnalyticsResponse>;
  getTimeSeriesAnalytics(filters: NormalizedAnalyticsFilters): Promise<TimeSeriesAnalyticsResponse>;
}

function andWhere(clauses: Prisma.Sql[]): Prisma.Sql {
  if (clauses.length === 0) {
    return Prisma.sql`TRUE`;
  }
  return Prisma.join(clauses, ' AND ');
}

function buildDataScopeClause(
  alias: string,
  scope: AnalyticsAppliedFilters['dataScope'],
): Prisma.Sql | null {
  const col = Prisma.raw(`${alias}.is_demo`);
  if (scope === 'OPERATIONAL') return Prisma.sql`${col} = FALSE`;
  if (scope === 'DEMO') return Prisma.sql`${col} = TRUE`;
  return null;
}

function buildBatteryClauses(alias: string, applied: AnalyticsAppliedFilters): Prisma.Sql[] {
  const clauses: Prisma.Sql[] = [];
  const mfgCol = Prisma.raw(`${alias}.manufacturer`);
  const modelCol = Prisma.raw(`${alias}.model_name`);
  const chemCol = Prisma.raw(`${alias}.chemistry`);

  if (applied.manufacturer) {
    clauses.push(Prisma.sql`LOWER(TRIM(${mfgCol})) = LOWER(${applied.manufacturer})`);
  }
  if (applied.modelName) {
    clauses.push(Prisma.sql`LOWER(TRIM(${modelCol})) = LOWER(${applied.modelName})`);
  }
  if (applied.chemistry) {
    if (applied.chemistry.toLowerCase() === 'unspecified') {
      clauses.push(Prisma.sql`(${chemCol} IS NULL OR TRIM(${chemCol}) = '')`);
    } else {
      clauses.push(Prisma.sql`LOWER(TRIM(${chemCol})) = LOWER(${applied.chemistry})`);
    }
  }
  return clauses;
}

function buildDateClauses(
  alias: string,
  colName: string,
  filters: NormalizedAnalyticsFilters,
): Prisma.Sql[] {
  const clauses: Prisma.Sql[] = [];
  const col = Prisma.raw(`${alias}.${colName}`);
  if (filters.fromDate) {
    clauses.push(Prisma.sql`${col} >= ${filters.fromDate}`);
  }
  if (filters.toDate) {
    clauses.push(Prisma.sql`${col} <= ${filters.toDate}`);
  }
  return clauses;
}

function bucketExpression(
  alias: string,
  colName: string,
  granularity: AnalyticsGranularity,
): Prisma.Sql {
  const col = Prisma.raw(`${alias}.${colName}`);
  if (granularity === 'month') {
    return Prisma.sql`TO_CHAR(DATE_TRUNC('month', ${col} AT TIME ZONE 'UTC'), 'YYYY-MM')`;
  }
  if (granularity === 'week') {
    return Prisma.sql`TO_CHAR(DATE_TRUNC('week', ${col} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;
  }
  return Prisma.sql`TO_CHAR(DATE_TRUNC('day', ${col} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;
}

export class PrismaAnalyticsRepository implements AnalyticsRepository {
  private buildSessionWhere(filters: NormalizedAnalyticsFilters): Prisma.Sql {
    const clauses: Prisma.Sql[] = [
      Prisma.sql`ts.organization_id = ${filters.organizationId}::uuid`,
    ];
    const scopeClause = buildDataScopeClause('ts', filters.applied.dataScope);
    if (scopeClause) clauses.push(scopeClause);
    clauses.push(...buildDateClauses('ts', 'created_at', filters));
    clauses.push(...buildBatteryClauses('bp', filters.applied));
    if (filters.applied.sessionStatus) {
      clauses.push(
        Prisma.sql`ts.status = ${filters.applied.sessionStatus}::"TeardownSessionStatus"`,
      );
    }
    if (filters.applied.procedureId) {
      clauses.push(Prisma.sql`pv.procedure_id = ${filters.applied.procedureId}::uuid`);
    }
    return andWhere(clauses);
  }

  private buildIncidentWhere(filters: NormalizedAnalyticsFilters): Prisma.Sql {
    const clauses: Prisma.Sql[] = [
      Prisma.sql`inc.organization_id = ${filters.organizationId}::uuid`,
    ];
    const scopeClause = buildDataScopeClause('inc', filters.applied.dataScope);
    if (scopeClause) clauses.push(scopeClause);
    clauses.push(...buildDateClauses('inc', 'created_at', filters));
    clauses.push(...buildBatteryClauses('bp', filters.applied));
    if (filters.applied.incidentSeverity) {
      clauses.push(
        Prisma.sql`inc.severity = ${filters.applied.incidentSeverity}::"IncidentSeverity"`,
      );
    }
    if (filters.applied.incidentClassification) {
      clauses.push(
        Prisma.sql`inc.classification = ${filters.applied.incidentClassification}::"IncidentClassification"`,
      );
    }
    if (filters.applied.sessionStatus) {
      clauses.push(
        Prisma.sql`ts.status = ${filters.applied.sessionStatus}::"TeardownSessionStatus"`,
      );
    }
    if (filters.applied.procedureId) {
      clauses.push(Prisma.sql`pv.procedure_id = ${filters.applied.procedureId}::uuid`);
    }
    return andWhere(clauses);
  }

  private buildProcedureWhere(filters: NormalizedAnalyticsFilters): Prisma.Sql {
    const clauses: Prisma.Sql[] = [Prisma.sql`p.organization_id = ${filters.organizationId}::uuid`];
    const scopeClause = buildDataScopeClause('p', filters.applied.dataScope);
    if (scopeClause) clauses.push(scopeClause);
    clauses.push(...buildDateClauses('p', 'created_at', filters));
    clauses.push(...buildBatteryClauses('bp', filters.applied));
    if (filters.applied.procedureId) {
      clauses.push(Prisma.sql`p.id = ${filters.applied.procedureId}::uuid`);
    }
    return andWhere(clauses);
  }

  async getBatteryAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<BatteryAnalyticsResponse> {
    const baseClauses = [
      Prisma.sql`bp.organization_id = ${filters.organizationId}::uuid`,
      ...buildDateClauses('bp', 'created_at', filters),
      ...buildBatteryClauses('bp', filters.applied),
    ];
    const splitWhere = andWhere(baseClauses);

    const scopedClauses = [...baseClauses];
    const scopeClause = buildDataScopeClause('bp', filters.applied.dataScope);
    if (scopeClause) scopedClauses.push(scopeClause);
    const scopedWhere = andWhere(scopedClauses);

    const [splitRows, mfgRows, chemRows, configRows, modelRows] = await Promise.all([
      prisma.$queryRaw<
        Array<{ operational_count: number; demo_count: number; total_count: number }>
      >(
        Prisma.sql`
          SELECT
            COUNT(*) FILTER (WHERE bp.is_demo = FALSE)::int AS operational_count,
            COUNT(*) FILTER (WHERE bp.is_demo = TRUE)::int AS demo_count,
            COUNT(*)::int AS total_count
          FROM battery_packs bp
          WHERE ${splitWhere}
        `,
      ),
      prisma.$queryRaw<Array<{ manufacturer: string; count: number }>>(
        Prisma.sql`
          SELECT bp.manufacturer, COUNT(*)::int AS count
          FROM battery_packs bp
          WHERE ${scopedWhere}
          GROUP BY bp.manufacturer
          ORDER BY count DESC, bp.manufacturer ASC
        `,
      ),
      prisma.$queryRaw<Array<{ chemistry: string; count: number }>>(
        Prisma.sql`
          SELECT COALESCE(NULLIF(TRIM(bp.chemistry), ''), 'Unspecified') AS chemistry, COUNT(*)::int AS count
          FROM battery_packs bp
          WHERE ${scopedWhere}
          GROUP BY COALESCE(NULLIF(TRIM(bp.chemistry), ''), 'Unspecified')
          ORDER BY count DESC, chemistry ASC
        `,
      ),
      prisma.$queryRaw<Array<{ pack_configuration: string; count: number }>>(
        Prisma.sql`
          SELECT COALESCE(NULLIF(TRIM(bp.pack_configuration), ''), 'Unspecified') AS pack_configuration, COUNT(*)::int AS count
          FROM battery_packs bp
          WHERE ${scopedWhere}
          GROUP BY COALESCE(NULLIF(TRIM(bp.pack_configuration), ''), 'Unspecified')
          ORDER BY count DESC, pack_configuration ASC
        `,
      ),
      prisma.$queryRaw<
        Array<{ id: string; manufacturer: string; model_name: string; count: number }>
      >(
        Prisma.sql`
          SELECT MIN(bp.id::text) AS id, bp.manufacturer, bp.model_name, COUNT(*)::int AS count
          FROM battery_packs bp
          WHERE ${scopedWhere}
          GROUP BY bp.manufacturer, bp.model_name
          ORDER BY count DESC, bp.manufacturer ASC, bp.model_name ASC
        `,
      ),
    ]);

    const split = splitRows[0] ?? { operational_count: 0, demo_count: 0, total_count: 0 };
    const totalBatteryPacks = mfgRows.reduce((sum, r) => sum + Number(r.count), 0);

    return {
      appliedFilters: filters.applied,
      totalBatteryPacks,
      recordSplit: {
        operationalCount: Number(split.operational_count),
        demoCount: Number(split.demo_count),
        totalAllCount: Number(split.total_count),
      },
      byManufacturer: mfgRows.map((r) => ({
        key: r.manufacturer,
        label: r.manufacturer,
        count: Number(r.count),
      })),
      byChemistry: chemRows.map((r) => ({
        key: r.chemistry,
        label: r.chemistry,
        count: Number(r.count),
      })),
      byPackConfiguration: configRows.map((r) => ({
        key: r.pack_configuration,
        label: r.pack_configuration,
        count: Number(r.count),
      })),
      byModel: modelRows.map((r) => ({
        batteryPackId: r.id,
        manufacturer: r.manufacturer,
        modelName: r.model_name,
        count: Number(r.count),
      })),
    };
  }

  async getSessionAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<SessionAnalyticsResponse> {
    const whereSql = this.buildSessionWhere(filters);

    const [statusRows, summaryRows, batteryRows, procVerRows] = await Promise.all([
      prisma.$queryRaw<Array<{ status: TeardownSessionStatus; count: number }>>(
        Prisma.sql`
          SELECT ts.status, COUNT(*)::int AS count
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${whereSql}
          GROUP BY ts.status
        `,
      ),
      prisma.$queryRaw<
        Array<{
          total_sessions: number;
          completed_count: number;
          cancelled_count: number;
          eligible_started_count: number;
          duration_sample_size: number;
          avg_minutes: number | null;
          min_minutes: number | null;
          max_minutes: number | null;
        }>
      >(
        Prisma.sql`
          SELECT
            COUNT(*)::int AS total_sessions,
            COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS completed_count,
            COUNT(*) FILTER (WHERE ts.status = 'CANCELLED')::int AS cancelled_count,
            COUNT(*) FILTER (WHERE ts.started_at IS NOT NULL)::int AS eligible_started_count,
            COUNT(*) FILTER (
              WHERE ts.status = 'COMPLETED'
                AND ts.started_at IS NOT NULL
                AND ts.completed_at IS NOT NULL
                AND ts.completed_at >= ts.started_at
            )::int AS duration_sample_size,
            AVG(EXTRACT(EPOCH FROM (ts.completed_at - ts.started_at)) / 60.0) FILTER (
              WHERE ts.status = 'COMPLETED'
                AND ts.started_at IS NOT NULL
                AND ts.completed_at IS NOT NULL
                AND ts.completed_at >= ts.started_at
            ) AS avg_minutes,
            MIN(EXTRACT(EPOCH FROM (ts.completed_at - ts.started_at)) / 60.0) FILTER (
              WHERE ts.status = 'COMPLETED'
                AND ts.started_at IS NOT NULL
                AND ts.completed_at IS NOT NULL
                AND ts.completed_at >= ts.started_at
            ) AS min_minutes,
            MAX(EXTRACT(EPOCH FROM (ts.completed_at - ts.started_at)) / 60.0) FILTER (
              WHERE ts.status = 'COMPLETED'
                AND ts.started_at IS NOT NULL
                AND ts.completed_at IS NOT NULL
                AND ts.completed_at >= ts.started_at
            ) AS max_minutes
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${whereSql}
        `,
      ),
      prisma.$queryRaw<
        Array<{
          battery_pack_id: string;
          manufacturer: string;
          model_name: string;
          total_sessions: number;
          completed_sessions: number;
          cancelled_sessions: number;
        }>
      >(
        Prisma.sql`
          SELECT
            bp.id::text AS battery_pack_id,
            bp.manufacturer,
            bp.model_name,
            COUNT(*)::int AS total_sessions,
            COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS completed_sessions,
            COUNT(*) FILTER (WHERE ts.status = 'CANCELLED')::int AS cancelled_sessions
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${whereSql}
          GROUP BY bp.id, bp.manufacturer, bp.model_name
          ORDER BY total_sessions DESC, bp.manufacturer ASC, bp.model_name ASC
        `,
      ),
      prisma.$queryRaw<
        Array<{
          procedure_version_id: string;
          procedure_id: string;
          procedure_code: string;
          procedure_title: string;
          version_number: number;
          status: ProcedureStatus;
          session_count: number;
          completed_count: number;
        }>
      >(
        Prisma.sql`
          SELECT
            pv.id::text AS procedure_version_id,
            p.id::text AS procedure_id,
            p.code AS procedure_code,
            p.title AS procedure_title,
            pv.version_number::int AS version_number,
            pv.status,
            COUNT(*)::int AS session_count,
            COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS completed_count
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          INNER JOIN procedures p ON p.id = pv.procedure_id
          WHERE ${whereSql}
          GROUP BY pv.id, p.id, p.code, p.title, pv.version_number, pv.status
          ORDER BY session_count DESC, p.code ASC, pv.version_number DESC
        `,
      ),
    ]);

    const statusMap = new Map<TeardownSessionStatus, number>(
      statusRows.map((r) => [r.status, Number(r.count)]),
    );
    const agg = summaryRows[0] ?? {
      total_sessions: 0,
      completed_count: 0,
      cancelled_count: 0,
      eligible_started_count: 0,
      duration_sample_size: 0,
      avg_minutes: null,
      min_minutes: null,
      max_minutes: null,
    };

    const totalSessions = Number(agg.total_sessions);
    const completedCount = Number(agg.completed_count);
    const cancelledCount = Number(agg.cancelled_count);
    const eligibleStartedCount = Number(agg.eligible_started_count);

    return {
      appliedFilters: filters.applied,
      totalSessions,
      byStatus: TEARDOWN_SESSION_STATUSES.map((status) => ({
        status,
        count: statusMap.get(status) ?? 0,
      })),
      completedCount,
      cancelledCount,
      eligibleStartedCount,
      completionRatePercent: safePercent(completedCount, eligibleStartedCount),
      cancellationRatePercent: safePercent(cancelledCount, totalSessions),
      durationStats: {
        averageMinutes: agg.avg_minutes !== null ? round2(Number(agg.avg_minutes)) : null,
        minMinutes: agg.min_minutes !== null ? round2(Number(agg.min_minutes)) : null,
        maxMinutes: agg.max_minutes !== null ? round2(Number(agg.max_minutes)) : null,
        sampleSize: Number(agg.duration_sample_size),
      },
      byBatteryModel: batteryRows.map((r) => ({
        batteryPackId: r.battery_pack_id,
        manufacturer: r.manufacturer,
        modelName: r.model_name,
        totalSessions: Number(r.total_sessions),
        completedSessions: Number(r.completed_sessions),
        cancelledSessions: Number(r.cancelled_sessions),
      })),
      byProcedureVersion: procVerRows.map((r) => ({
        procedureVersionId: r.procedure_version_id,
        procedureId: r.procedure_id,
        procedureCode: r.procedure_code,
        procedureTitle: r.procedure_title,
        versionNumber: Number(r.version_number),
        status: r.status,
        sessionCount: Number(r.session_count),
        completedCount: Number(r.completed_count),
      })),
    };
  }

  async getIncidentAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<IncidentAnalyticsResponse> {
    const whereSql = this.buildIncidentWhere(filters);
    const sessionWhere = this.buildSessionWhere(filters);
    const obsScopeClause = buildDataScopeClause('inc', filters.applied.dataScope);
    const linkedObsIncidentJoin = obsScopeClause
      ? Prisma.sql`inc.session_observation_id = so.id AND inc.organization_id = ${filters.organizationId}::uuid AND ${obsScopeClause}`
      : Prisma.sql`inc.session_observation_id = so.id AND inc.organization_id = ${filters.organizationId}::uuid`;

    const [sevRows, classRows, statusRows, summaryRows, batteryRows, obsCoverageRows] =
      await Promise.all([
        prisma.$queryRaw<Array<{ severity: IncidentSeverity; count: number }>>(
          Prisma.sql`
            SELECT inc.severity, COUNT(*)::int AS count
            FROM incidents inc
            LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
            LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
            LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            WHERE ${whereSql}
            GROUP BY inc.severity
          `,
        ),
        prisma.$queryRaw<Array<{ classification: IncidentClassification; count: number }>>(
          Prisma.sql`
            SELECT inc.classification, COUNT(*)::int AS count
            FROM incidents inc
            LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
            LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
            LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            WHERE ${whereSql}
            GROUP BY inc.classification
          `,
        ),
        prisma.$queryRaw<Array<{ status: IncidentStatus; count: number }>>(
          Prisma.sql`
            SELECT inc.status, COUNT(*)::int AS count
            FROM incidents inc
            LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
            LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
            LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            WHERE ${whereSql}
            GROUP BY inc.status
          `,
        ),
        prisma.$queryRaw<
          Array<{
            total_incidents: number;
            linked_session_count: number;
            linked_observation_count: number;
            resolution_sample_size: number;
            avg_hours: number | null;
            min_hours: number | null;
            max_hours: number | null;
          }>
        >(
          Prisma.sql`
            SELECT
              COUNT(*)::int AS total_incidents,
              COUNT(*) FILTER (WHERE inc.teardown_session_id IS NOT NULL)::int AS linked_session_count,
              COUNT(*) FILTER (WHERE inc.session_observation_id IS NOT NULL)::int AS linked_observation_count,
              COUNT(*) FILTER (
                WHERE inc.status IN ('RESOLVED', 'CLOSED')
                  AND inc.resolved_at IS NOT NULL
                  AND inc.resolved_at >= inc.created_at
              )::int AS resolution_sample_size,
              AVG(EXTRACT(EPOCH FROM (inc.resolved_at - inc.created_at)) / 3600.0) FILTER (
                WHERE inc.status IN ('RESOLVED', 'CLOSED')
                  AND inc.resolved_at IS NOT NULL
                  AND inc.resolved_at >= inc.created_at
              ) AS avg_hours,
              MIN(EXTRACT(EPOCH FROM (inc.resolved_at - inc.created_at)) / 3600.0) FILTER (
                WHERE inc.status IN ('RESOLVED', 'CLOSED')
                  AND inc.resolved_at IS NOT NULL
                  AND inc.resolved_at >= inc.created_at
              ) AS min_hours,
              MAX(EXTRACT(EPOCH FROM (inc.resolved_at - inc.created_at)) / 3600.0) FILTER (
                WHERE inc.status IN ('RESOLVED', 'CLOSED')
                  AND inc.resolved_at IS NOT NULL
                  AND inc.resolved_at >= inc.created_at
              ) AS max_hours
            FROM incidents inc
            LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
            LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
            LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            WHERE ${whereSql}
          `,
        ),
        prisma.$queryRaw<
          Array<{
            battery_pack_id: string | null;
            manufacturer: string;
            model_name: string;
            count: number;
          }>
        >(
          Prisma.sql`
            SELECT
              bp.id::text AS battery_pack_id,
              COALESCE(bp.manufacturer, 'Unlinked') AS manufacturer,
              COALESCE(bp.model_name, 'No battery linked') AS model_name,
              COUNT(*)::int AS count
            FROM incidents inc
            LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
            LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
            LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            WHERE ${whereSql}
            GROUP BY bp.id, bp.manufacturer, bp.model_name
            ORDER BY count DESC, manufacturer ASC, model_name ASC
          `,
        ),
        prisma.$queryRaw<Array<{ total_observations: number; linked_observation_count: number }>>(
          Prisma.sql`
            SELECT
              COUNT(DISTINCT so.id)::int AS total_observations,
              COUNT(DISTINCT so.id) FILTER (WHERE inc.id IS NOT NULL)::int AS linked_observation_count
            FROM session_observations so
            INNER JOIN teardown_sessions ts ON ts.id = so.session_id
            INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
            INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            LEFT JOIN incidents inc ON ${linkedObsIncidentJoin}
            WHERE ${sessionWhere}
          `,
        ),
      ]);

    const sevMap = new Map(sevRows.map((r) => [r.severity, Number(r.count)]));
    const classMap = new Map(classRows.map((r) => [r.classification, Number(r.count)]));
    const statusMap = new Map(statusRows.map((r) => [r.status, Number(r.count)]));
    const agg = summaryRows[0] ?? {
      total_incidents: 0,
      linked_session_count: 0,
      linked_observation_count: 0,
      resolution_sample_size: 0,
      avg_hours: null,
      min_hours: null,
      max_hours: null,
    };
    const obsCov = obsCoverageRows[0] ?? {
      total_observations: 0,
      linked_observation_count: 0,
    };

    const totalIncidents = Number(agg.total_incidents);
    const linkedToSessionCount = Number(agg.linked_session_count);
    const linkedToObservationCount = Number(agg.linked_observation_count);
    const totalObservations = Number(obsCov.total_observations);
    const linkedObservations = Number(obsCov.linked_observation_count);

    return {
      appliedFilters: filters.applied,
      totalIncidents,
      bySeverity: INCIDENT_SEVERITIES.map((severity) => ({
        severity,
        count: sevMap.get(severity) ?? 0,
      })),
      byClassification: INCIDENT_CLASSIFICATIONS.map((classification) => ({
        classification,
        count: classMap.get(classification) ?? 0,
      })),
      byStatus: INCIDENT_STATUSES.map((status) => ({
        status,
        count: statusMap.get(status) ?? 0,
      })),
      linkedToSessionCount,
      linkedToSessionPercent: safePercent(linkedToSessionCount, totalIncidents),
      linkedToObservationCount,
      unlinkedFromObservationCount: Math.max(0, totalIncidents - linkedToObservationCount),
      observationCoverage: {
        totalObservations,
        linkedObservationCount: linkedObservations,
        unlinkedObservationCount: Math.max(0, totalObservations - linkedObservations),
      },
      byBatteryModel: batteryRows.map((r) => ({
        batteryPackId: r.battery_pack_id,
        manufacturer: r.manufacturer,
        modelName: r.model_name,
        count: Number(r.count),
      })),
      resolutionTimeStats: {
        averageHours: agg.avg_hours !== null ? round2(Number(agg.avg_hours)) : null,
        minHours: agg.min_hours !== null ? round2(Number(agg.min_hours)) : null,
        maxHours: agg.max_hours !== null ? round2(Number(agg.max_hours)) : null,
        sampleSize: Number(agg.resolution_sample_size),
      },
    };
  }

  async getProcedureAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<ProcedureAnalyticsResponse> {
    const procWhere = this.buildProcedureWhere(filters);
    const sessionWhere = this.buildSessionWhere(filters);

    const reviewClauses: Prisma.Sql[] = [
      Prisma.sql`pr.organization_id = ${filters.organizationId}::uuid`,
    ];
    const scopeClause = buildDataScopeClause('p', filters.applied.dataScope);
    if (scopeClause) reviewClauses.push(scopeClause);
    reviewClauses.push(...buildDateClauses('pr', 'created_at', filters));
    reviewClauses.push(...buildBatteryClauses('bp', filters.applied));
    if (filters.applied.procedureId) {
      reviewClauses.push(Prisma.sql`p.id = ${filters.applied.procedureId}::uuid`);
    }
    const reviewWhere = andWhere(reviewClauses);

    const [
      procSummaryRows,
      statusRows,
      latestProcStatusRows,
      distRows,
      topVersionsRows,
      reviewRows,
    ] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          total_procedures: number;
          active_procedures: number;
          archived_procedures: number;
          total_versions: number;
        }>
      >(
        Prisma.sql`
            SELECT
              COUNT(DISTINCT p.id)::int AS total_procedures,
              COUNT(DISTINCT p.id) FILTER (WHERE p.is_archived = FALSE)::int AS active_procedures,
              COUNT(DISTINCT p.id) FILTER (WHERE p.is_archived = TRUE)::int AS archived_procedures,
              COUNT(pv.id)::int AS total_versions
            FROM procedures p
            LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
            LEFT JOIN procedure_versions pv ON pv.procedure_id = p.id
            WHERE ${procWhere}
          `,
      ),
      prisma.$queryRaw<Array<{ status: ProcedureStatus; count: number }>>(
        Prisma.sql`
            SELECT pv.status, COUNT(*)::int AS count
            FROM procedure_versions pv
            INNER JOIN procedures p ON p.id = pv.procedure_id
            LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
            WHERE ${procWhere}
            GROUP BY pv.status
          `,
      ),
      prisma.$queryRaw<Array<{ status: ProcedureStatus; count: number }>>(
        Prisma.sql`
            SELECT latest.status, COUNT(*)::int AS count
            FROM (
              SELECT DISTINCT ON (pv.procedure_id)
                pv.procedure_id,
                pv.status
              FROM procedure_versions pv
              INNER JOIN procedures p ON p.id = pv.procedure_id
              LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
              WHERE ${procWhere}
              ORDER BY pv.procedure_id, pv.version_number DESC
            ) latest
            GROUP BY latest.status
          `,
      ),
      prisma.$queryRaw<Array<{ version_count: number; procedure_count: number }>>(
        Prisma.sql`
            SELECT version_count, COUNT(*)::int AS procedure_count
            FROM (
              SELECT p.id, COUNT(pv.id)::int AS version_count
              FROM procedures p
              LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
              LEFT JOIN procedure_versions pv ON pv.procedure_id = p.id
              WHERE ${procWhere}
              GROUP BY p.id
            ) sub
            WHERE version_count > 0
            GROUP BY version_count
            ORDER BY version_count ASC
          `,
      ),
      prisma.$queryRaw<
        Array<{
          procedure_version_id: string;
          procedure_id: string;
          procedure_code: string;
          procedure_title: string;
          version_number: number;
          status: ProcedureStatus;
          session_count: number;
          completed_count: number;
        }>
      >(
        Prisma.sql`
            SELECT
              pv.id::text AS procedure_version_id,
              p.id::text AS procedure_id,
              p.code AS procedure_code,
              p.title AS procedure_title,
              pv.version_number::int AS version_number,
              pv.status,
              COUNT(*)::int AS session_count,
              COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS completed_count
            FROM teardown_sessions ts
            INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
            INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
            INNER JOIN procedures p ON p.id = pv.procedure_id
            WHERE ${sessionWhere}
              AND pv.approved_at IS NOT NULL
            GROUP BY pv.id, p.id, p.code, p.title, pv.version_number, pv.status
            ORDER BY session_count DESC, p.code ASC, pv.version_number DESC
            LIMIT 10
          `,
      ),
      prisma.$queryRaw<
        Array<{ total_reviews: number; approved_count: number; rejected_count: number }>
      >(
        Prisma.sql`
            SELECT
              COUNT(*)::int AS total_reviews,
              COUNT(*) FILTER (WHERE pr.decision = 'APPROVED')::int AS approved_count,
              COUNT(*) FILTER (WHERE pr.decision = 'REJECTED')::int AS rejected_count
            FROM procedure_reviews pr
            INNER JOIN procedure_versions pv ON pv.id = pr.procedure_version_id
            INNER JOIN procedures p ON p.id = pv.procedure_id
            LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
            WHERE ${reviewWhere}
          `,
      ),
    ]);

    const summary = procSummaryRows[0] ?? {
      total_procedures: 0,
      active_procedures: 0,
      archived_procedures: 0,
      total_versions: 0,
    };
    const statusMap = new Map(statusRows.map((r) => [r.status, Number(r.count)]));
    const latestStatusMap = new Map(latestProcStatusRows.map((r) => [r.status, Number(r.count)]));
    const rev = reviewRows[0] ?? { total_reviews: 0, approved_count: 0, rejected_count: 0 };

    const totalProcedures = Number(summary.total_procedures);
    const totalVersions = Number(summary.total_versions);
    const totalReviews = Number(rev.total_reviews);
    const approvedCount = Number(rev.approved_count);
    const rejectedCount = Number(rev.rejected_count);

    return {
      appliedFilters: filters.applied,
      totalProcedures,
      activeProceduresCount: Number(summary.active_procedures),
      archivedProceduresCount: Number(summary.archived_procedures),
      totalVersions,
      averageVersionsPerProcedure:
        totalProcedures > 0 ? round2(totalVersions / totalProcedures) : null,
      byLifecycleStatus: PROCEDURE_STATUSES.map((status) => ({
        status,
        count: statusMap.get(status) ?? 0,
      })),
      proceduresByLatestStatus: PROCEDURE_STATUSES.map((status) => ({
        status,
        count: latestStatusMap.get(status) ?? 0,
      })),
      versionDistribution: distRows.map((r) => ({
        versionCount: Number(r.version_count),
        procedureCount: Number(r.procedure_count),
      })),
      mostReferencedApprovedVersions: topVersionsRows.map((r) => ({
        procedureVersionId: r.procedure_version_id,
        procedureId: r.procedure_id,
        procedureCode: r.procedure_code,
        procedureTitle: r.procedure_title,
        versionNumber: Number(r.version_number),
        status: r.status,
        sessionCount: Number(r.session_count),
        completedCount: Number(r.completed_count),
      })),
      reviewSummary: {
        totalReviews,
        approvedCount,
        rejectedCount,
        approvalRatePercent: safePercent(approvedCount, totalReviews),
      },
    };
  }

  async getEvidenceAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<EvidenceAnalyticsResponse> {
    const evClauses: Prisma.Sql[] = [
      Prisma.sql`e.organization_id = ${filters.organizationId}::uuid`,
    ];
    const evScopeClause = buildDataScopeClause('e', filters.applied.dataScope);
    if (evScopeClause) evClauses.push(evScopeClause);
    evClauses.push(...buildDateClauses('e', 'uploaded_at', filters));
    const evWhere = andWhere(evClauses);

    const evJoinScopeClause = evScopeClause
      ? Prisma.sql`e.id = ea.evidence_id AND e.organization_id = ${filters.organizationId}::uuid AND ${evScopeClause}`
      : Prisma.sql`e.id = ea.evidence_id AND e.organization_id = ${filters.organizationId}::uuid`;

    const batClauses: Prisma.Sql[] = [
      Prisma.sql`bp.organization_id = ${filters.organizationId}::uuid`,
      ...buildDateClauses('bp', 'created_at', filters),
      ...buildBatteryClauses('bp', filters.applied),
    ];
    const batScope = buildDataScopeClause('bp', filters.applied.dataScope);
    if (batScope) batClauses.push(batScope);
    const batWhere = andWhere(batClauses);

    const sessionWhere = this.buildSessionWhere(filters);
    const incidentWhere = this.buildIncidentWhere(filters);
    const procWhere = this.buildProcedureWhere(filters);

    const [
      summaryRows,
      catRows,
      mimeRows,
      assocRows,
      batCovRows,
      sesCovRows,
      incCovRows,
      procCovRows,
    ] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          total_evidence: number;
          active_count: number;
          archived_count: number;
          total_bytes: bigint | number;
        }>
      >(
        Prisma.sql`
          SELECT
            COUNT(*)::int AS total_evidence,
            COUNT(*) FILTER (WHERE e.storage_status = 'ACTIVE')::int AS active_count,
            COUNT(*) FILTER (WHERE e.storage_status = 'ARCHIVED')::int AS archived_count,
            COALESCE(SUM(e.file_size_bytes), 0)::bigint AS total_bytes
          FROM evidence e
          WHERE ${evWhere}
        `,
      ),
      prisma.$queryRaw<Array<{ category: EvidenceCategory; count: number }>>(
        Prisma.sql`
          SELECT e.category, COUNT(*)::int AS count
          FROM evidence e
          WHERE ${evWhere}
          GROUP BY e.category
        `,
      ),
      prisma.$queryRaw<Array<{ mime_type: string; count: number }>>(
        Prisma.sql`
          SELECT e.mime_type, COUNT(*)::int AS count
          FROM evidence e
          WHERE ${evWhere}
          GROUP BY e.mime_type
          ORDER BY count DESC, e.mime_type ASC
        `,
      ),
      prisma.$queryRaw<Array<{ target_type: EvidenceTargetType; count: number }>>(
        Prisma.sql`
          SELECT ea.target_type, COUNT(*)::int AS count
          FROM evidence_associations ea
          INNER JOIN evidence e ON e.id = ea.evidence_id
          WHERE ${evWhere}
            AND ea.organization_id = ${filters.organizationId}::uuid
            AND ea.removed_at IS NULL
          GROUP BY ea.target_type
        `,
      ),
      prisma.$queryRaw<Array<{ total: number; with_evidence: number }>>(
        Prisma.sql`
          SELECT
            COUNT(DISTINCT bp.id)::int AS total,
            COUNT(DISTINCT bp.id) FILTER (WHERE e.id IS NOT NULL)::int AS with_evidence
          FROM battery_packs bp
          LEFT JOIN evidence_associations ea
            ON ea.organization_id = bp.organization_id
            AND ea.target_type = 'BATTERY_PACK'
            AND ea.battery_pack_id = bp.id
            AND ea.removed_at IS NULL
          LEFT JOIN evidence e ON ${evJoinScopeClause}
          WHERE ${batWhere}
        `,
      ),
      prisma.$queryRaw<Array<{ total: number; with_evidence: number }>>(
        Prisma.sql`
          SELECT
            COUNT(DISTINCT ts.id)::int AS total,
            COUNT(DISTINCT ts.id) FILTER (WHERE e.id IS NOT NULL)::int AS with_evidence
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          LEFT JOIN evidence_associations ea
            ON ea.organization_id = ts.organization_id
            AND ea.target_type = 'TEARDOWN_SESSION'
            AND ea.teardown_session_id = ts.id
            AND ea.removed_at IS NULL
          LEFT JOIN evidence e ON ${evJoinScopeClause}
          WHERE ${sessionWhere}
        `,
      ),
      prisma.$queryRaw<Array<{ total: number; with_evidence: number }>>(
        Prisma.sql`
          SELECT
            COUNT(DISTINCT inc.id)::int AS total,
            COUNT(DISTINCT inc.id) FILTER (WHERE e.id IS NOT NULL)::int AS with_evidence
          FROM incidents inc
          LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
          LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
          LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          LEFT JOIN evidence_associations ea
            ON ea.organization_id = inc.organization_id
            AND ea.target_type = 'INCIDENT'
            AND ea.incident_id = inc.id
            AND ea.removed_at IS NULL
          LEFT JOIN evidence e ON ${evJoinScopeClause}
          WHERE ${incidentWhere}
        `,
      ),
      prisma.$queryRaw<Array<{ total: number; with_evidence: number }>>(
        Prisma.sql`
          SELECT
            COUNT(DISTINCT p.id)::int AS total,
            COUNT(DISTINCT p.id) FILTER (WHERE e.id IS NOT NULL)::int AS with_evidence
          FROM procedures p
          LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
          LEFT JOIN evidence_associations ea
            ON ea.organization_id = p.organization_id
            AND ea.target_type = 'PROCEDURE'
            AND ea.procedure_id = p.id
            AND ea.removed_at IS NULL
          LEFT JOIN evidence e ON ${evJoinScopeClause}
          WHERE ${procWhere}
        `,
      ),
    ]);

    const summary = summaryRows[0] ?? {
      total_evidence: 0,
      active_count: 0,
      archived_count: 0,
      total_bytes: 0,
    };
    const catMap = new Map(catRows.map((r) => [r.category, Number(r.count)]));
    const assocMap = new Map(assocRows.map((r) => [r.target_type, Number(r.count)]));
    const totalActiveAssociations = assocRows.reduce((acc, r) => acc + Number(r.count), 0);

    const toCov = (rows: Array<{ total: number; with_evidence: number }>) => {
      const r = rows[0] ?? { total: 0, with_evidence: 0 };
      const total = Number(r.total);
      const withEvidence = Number(r.with_evidence);
      return {
        total,
        withEvidence,
        withoutEvidence: Math.max(0, total - withEvidence),
      };
    };

    return {
      appliedFilters: filters.applied,
      totalEvidence: Number(summary.total_evidence),
      activeCount: Number(summary.active_count),
      archivedCount: Number(summary.archived_count),
      totalFileSizeBytes: Number(summary.total_bytes),
      byCategory: EVIDENCE_CATEGORIES.map((category) => ({
        category,
        count: catMap.get(category) ?? 0,
      })),
      byMimeType: mimeRows.map((r) => ({
        key: r.mime_type,
        label: r.mime_type,
        count: Number(r.count),
      })),
      totalActiveAssociations,
      associationsByEntityType: EVIDENCE_TARGET_TYPES.map((targetType) => ({
        targetType,
        count: assocMap.get(targetType) ?? 0,
      })),
      recordCoverage: {
        batteryPacks: toCov(batCovRows),
        teardownSessions: toCov(sesCovRows),
        incidents: toCov(incCovRows),
        procedures: toCov(procCovRows),
      },
    };
  }

  async getOperatorAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<OperatorAnalyticsResponse> {
    const sessionWhere = this.buildSessionWhere(filters);
    const incidentWhere = this.buildIncidentWhere(filters);

    const [sessionRows, incidentRows] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          operator_id: string;
          display_name: string;
          assigned_sessions: number;
          started_sessions: number;
          completed_sessions: number;
          cancelled_sessions: number;
          active_sessions: number;
        }>
      >(
        Prisma.sql`
          SELECT
            u.id::text AS operator_id,
            u.display_name,
            COUNT(*)::int AS assigned_sessions,
            COUNT(*) FILTER (WHERE ts.started_at IS NOT NULL)::int AS started_sessions,
            COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS completed_sessions,
            COUNT(*) FILTER (WHERE ts.status = 'CANCELLED')::int AS cancelled_sessions,
            COUNT(*) FILTER (WHERE ts.status IN ('IN_PROGRESS', 'PAUSED'))::int AS active_sessions
          FROM teardown_sessions ts
          INNER JOIN users u ON u.id = ts.assigned_operator_id
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${sessionWhere}
          GROUP BY u.id, u.display_name
        `,
      ),
      prisma.$queryRaw<
        Array<{
          reporter_id: string;
          display_name: string;
          reported_incidents: number;
        }>
      >(
        Prisma.sql`
          SELECT
            u.id::text AS reporter_id,
            u.display_name,
            COUNT(*)::int AS reported_incidents
          FROM incidents inc
          INNER JOIN users u ON u.id = inc.reporter_id
          LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
          LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
          LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${incidentWhere}
          GROUP BY u.id, u.display_name
        `,
      ),
    ]);

    const merged = new Map<
      string,
      {
        operatorId: string;
        displayName: string;
        assignedSessions: number;
        startedSessions: number;
        completedSessions: number;
        cancelledSessions: number;
        activeSessions: number;
        reportedIncidents: number;
      }
    >();

    for (const r of sessionRows) {
      merged.set(r.operator_id, {
        operatorId: r.operator_id,
        displayName: r.display_name,
        assignedSessions: Number(r.assigned_sessions),
        startedSessions: Number(r.started_sessions),
        completedSessions: Number(r.completed_sessions),
        cancelledSessions: Number(r.cancelled_sessions),
        activeSessions: Number(r.active_sessions),
        reportedIncidents: 0,
      });
    }

    for (const r of incidentRows) {
      const existing = merged.get(r.reporter_id);
      if (existing) {
        existing.reportedIncidents = Number(r.reported_incidents);
      } else {
        merged.set(r.reporter_id, {
          operatorId: r.reporter_id,
          displayName: r.display_name,
          assignedSessions: 0,
          startedSessions: 0,
          completedSessions: 0,
          cancelledSessions: 0,
          activeSessions: 0,
          reportedIncidents: Number(r.reported_incidents),
        });
      }
    }

    const operators = Array.from(merged.values())
      .map((op) => ({
        ...op,
        completionRatePercent: safePercent(op.completedSessions, op.startedSessions),
      }))
      .sort(
        (a, b) =>
          b.assignedSessions - a.assignedSessions ||
          b.reportedIncidents - a.reportedIncidents ||
          a.displayName.localeCompare(b.displayName),
      );

    return {
      appliedFilters: filters.applied,
      totalActiveOperators: operators.length,
      operators,
    };
  }

  async getTimeSeriesAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<TimeSeriesAnalyticsResponse> {
    const granularity = filters.applied.granularity;
    const sessionWhere = this.buildSessionWhere(filters);
    const incidentWhere = this.buildIncidentWhere(filters);

    const reviewClauses: Prisma.Sql[] = [
      Prisma.sql`pr.organization_id = ${filters.organizationId}::uuid`,
    ];
    const scopeClause = buildDataScopeClause('p', filters.applied.dataScope);
    if (scopeClause) reviewClauses.push(scopeClause);
    reviewClauses.push(...buildDateClauses('pr', 'created_at', filters));
    reviewClauses.push(...buildBatteryClauses('bp', filters.applied));
    if (filters.applied.procedureId) {
      reviewClauses.push(Prisma.sql`p.id = ${filters.applied.procedureId}::uuid`);
    }
    const reviewWhere = andWhere(reviewClauses);

    const sesBucket = bucketExpression('ts', 'created_at', granularity);
    const incBucket = bucketExpression('inc', 'created_at', granularity);
    const revBucket = bucketExpression('pr', 'created_at', granularity);

    const [sessionPoints, incidentPoints, reviewPoints, operatorPoints] = await Promise.all([
      prisma.$queryRaw<
        Array<{ bucket: string; total: number; completed: number; cancelled: number }>
      >(
        Prisma.sql`
          SELECT
            ${sesBucket} AS bucket,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS completed,
            COUNT(*) FILTER (WHERE ts.status = 'CANCELLED')::int AS cancelled
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${sessionWhere}
          GROUP BY ${sesBucket}
          ORDER BY bucket ASC
        `,
      ),
      prisma.$queryRaw<
        Array<{ bucket: string; total: number; high_or_critical: number; resolved: number }>
      >(
        Prisma.sql`
          SELECT
            ${incBucket} AS bucket,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE inc.severity IN ('HIGH', 'CRITICAL'))::int AS high_or_critical,
            COUNT(*) FILTER (WHERE inc.status IN ('RESOLVED', 'CLOSED'))::int AS resolved
          FROM incidents inc
          LEFT JOIN battery_packs bp ON bp.id = inc.battery_pack_id
          LEFT JOIN teardown_sessions ts ON ts.id = inc.teardown_session_id
          LEFT JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${incidentWhere}
          GROUP BY ${incBucket}
          ORDER BY bucket ASC
        `,
      ),
      prisma.$queryRaw<Array<{ bucket: string; approved: number; rejected: number }>>(
        Prisma.sql`
          SELECT
            ${revBucket} AS bucket,
            COUNT(*) FILTER (WHERE pr.decision = 'APPROVED')::int AS approved,
            COUNT(*) FILTER (WHERE pr.decision = 'REJECTED')::int AS rejected
          FROM procedure_reviews pr
          INNER JOIN procedure_versions pv ON pv.id = pr.procedure_version_id
          INNER JOIN procedures p ON p.id = pv.procedure_id
          LEFT JOIN battery_packs bp ON bp.id = p.battery_pack_id
          WHERE ${reviewWhere}
          GROUP BY ${revBucket}
          ORDER BY bucket ASC
        `,
      ),
      prisma.$queryRaw<
        Array<{
          bucket: string;
          active_operators: number;
          sessions_created: number;
          sessions_completed: number;
        }>
      >(
        Prisma.sql`
          SELECT
            ${sesBucket} AS bucket,
            COUNT(DISTINCT ts.assigned_operator_id)::int AS active_operators,
            COUNT(*)::int AS sessions_created,
            COUNT(*) FILTER (WHERE ts.status = 'COMPLETED')::int AS sessions_completed
          FROM teardown_sessions ts
          INNER JOIN battery_packs bp ON bp.id = ts.battery_pack_id
          INNER JOIN procedure_versions pv ON pv.id = ts.procedure_version_id
          WHERE ${sessionWhere}
          GROUP BY ${sesBucket}
          ORDER BY bucket ASC
        `,
      ),
    ]);

    return {
      appliedFilters: filters.applied,
      granularity,
      sessionsOverTime: sessionPoints.map((p) => ({
        bucket: p.bucket,
        total: Number(p.total),
        completed: Number(p.completed),
        cancelled: Number(p.cancelled),
      })),
      incidentsOverTime: incidentPoints.map((p) => ({
        bucket: p.bucket,
        total: Number(p.total),
        highOrCritical: Number(p.high_or_critical),
        resolved: Number(p.resolved),
      })),
      procedureReviewsOverTime: reviewPoints.map((p) => ({
        bucket: p.bucket,
        approved: Number(p.approved),
        rejected: Number(p.rejected),
      })),
      operatorActivityOverTime: operatorPoints.map((p) => ({
        bucket: p.bucket,
        activeOperators: Number(p.active_operators),
        sessionsCreated: Number(p.sessions_created),
        sessionsCompleted: Number(p.sessions_completed),
      })),
    };
  }

  async getOverview(
    filters: NormalizedAnalyticsFilters,
    now: Date,
  ): Promise<AnalyticsOverviewResponse> {
    const [
      batteries,
      sessions,
      incidents,
      procedures,
      evidence,
      mfgOpts,
      chemOpts,
      modelOpts,
      procOpts,
    ] = await Promise.all([
      this.getBatteryAnalytics(filters),
      this.getSessionAnalytics(filters),
      this.getIncidentAnalytics(filters),
      this.getProcedureAnalytics(filters),
      this.getEvidenceAnalytics(filters),
      prisma.$queryRaw<Array<{ manufacturer: string }>>(
        Prisma.sql`SELECT DISTINCT manufacturer FROM battery_packs WHERE organization_id = ${filters.organizationId}::uuid ORDER BY manufacturer ASC`,
      ),
      prisma.$queryRaw<Array<{ chemistry: string }>>(
        Prisma.sql`SELECT DISTINCT COALESCE(NULLIF(TRIM(chemistry), ''), 'Unspecified') AS chemistry FROM battery_packs WHERE organization_id = ${filters.organizationId}::uuid ORDER BY chemistry ASC`,
      ),
      prisma.$queryRaw<Array<{ model_name: string }>>(
        Prisma.sql`SELECT DISTINCT model_name FROM battery_packs WHERE organization_id = ${filters.organizationId}::uuid ORDER BY model_name ASC`,
      ),
      prisma.procedure.findMany({
        where: { organizationId: filters.organizationId },
        select: { id: true, code: true, title: true, isDemo: true },
        orderBy: { code: 'asc' },
      }),
    ]);

    const activeSessionsCount = sessions.byStatus
      .filter((s) => s.status === 'IN_PROGRESS' || s.status === 'PAUSED')
      .reduce((sum, s) => sum + s.count, 0);

    const openIncidentsCount = incidents.byStatus
      .filter((s) => s.status !== 'RESOLVED' && s.status !== 'CLOSED')
      .reduce((sum, s) => sum + s.count, 0);

    const highOrCriticalCount = incidents.bySeverity
      .filter((s) => s.severity === 'HIGH' || s.severity === 'CRITICAL')
      .reduce((sum, s) => sum + s.count, 0);

    const approvedVersionsCount =
      procedures.byLifecycleStatus.find((s) => s.status === 'APPROVED')?.count ?? 0;
    const inReviewVersionsCount =
      procedures.byLifecycleStatus.find((s) => s.status === 'IN_REVIEW')?.count ?? 0;

    return {
      appliedFilters: filters.applied,
      generatedAt: now.toISOString(),
      batteries: {
        totalBatteryPacks: batteries.totalBatteryPacks,
        operationalCount: batteries.recordSplit.operationalCount,
        demoCount: batteries.recordSplit.demoCount,
        manufacturerCount: batteries.byManufacturer.length,
      },
      sessions: {
        totalSessions: sessions.totalSessions,
        completedCount: sessions.completedCount,
        cancelledCount: sessions.cancelledCount,
        activeCount: activeSessionsCount,
        completionRatePercent: sessions.completionRatePercent,
        averageDurationMinutes: sessions.durationStats.averageMinutes,
        durationSampleSize: sessions.durationStats.sampleSize,
      },
      incidents: {
        totalIncidents: incidents.totalIncidents,
        openCount: openIncidentsCount,
        highOrCriticalCount,
        linkedToSessionCount: incidents.linkedToSessionCount,
        averageResolutionHours: incidents.resolutionTimeStats.averageHours,
        resolutionSampleSize: incidents.resolutionTimeStats.sampleSize,
      },
      procedures: {
        totalProcedures: procedures.totalProcedures,
        approvedVersionsCount,
        inReviewVersionsCount,
        approvalRatePercent: procedures.reviewSummary.approvalRatePercent,
      },
      evidence: {
        totalEvidence: evidence.totalEvidence,
        activeCount: evidence.activeCount,
        archivedCount: evidence.archivedCount,
        totalActiveAssociations: evidence.totalActiveAssociations,
      },
      filterOptions: {
        manufacturers: mfgOpts.map((r) => r.manufacturer),
        chemistries: chemOpts.map((r) => r.chemistry),
        models: modelOpts.map((r) => r.model_name),
        procedures: procOpts,
      },
    };
  }
}

export const defaultAnalyticsRepository = new PrismaAnalyticsRepository();
