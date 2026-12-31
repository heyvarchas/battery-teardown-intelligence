import {
  EVIDENCE_CATEGORIES,
  EVIDENCE_TARGET_TYPES,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  PROCEDURE_STATUSES,
  TEARDOWN_SESSION_STATUSES,
  type AnalyticsDataScope,
  type AnalyticsGranularity,
  type AnalyticsOverviewResponse,
  type BatteryAnalyticsResponse,
  type BatteryPack,
  type EvidenceAnalyticsResponse,
  type IncidentAnalyticsResponse,
  type OperatorAnalyticsResponse,
  type ProcedureAnalyticsResponse,
  type SessionAnalyticsResponse,
  type TimeSeriesAnalyticsResponse,
} from '@battery-teardown/shared';

import {
  round2,
  safePercent,
  type AnalyticsRepository,
  type NormalizedAnalyticsFilters,
} from '../../src/repositories/analyticsRepository.js';
import type { InMemoryEvidenceRepository } from './inMemoryEvidenceRepository.js';
import type { InMemoryIncidentRepository } from './inMemoryIncidentRepository.js';
import type { InMemoryProcedureRepository } from './inMemoryProcedureRepository.js';
import type { InMemorySessionRepository } from './inMemorySessionRepository.js';
import type { InMemoryAuthRepository, InMemoryBatteryRepository } from './inMemoryStores.js';

function matchesScope(isDemo: boolean, scope: AnalyticsDataScope): boolean {
  if (scope === 'OPERATIONAL') return !isDemo;
  if (scope === 'DEMO') return isDemo;
  return true;
}

function matchesDate(iso: string, filters: NormalizedAnalyticsFilters): boolean {
  const ms = Date.parse(iso);
  if (filters.fromDate && ms < filters.fromDate.getTime()) return false;
  if (filters.toDate && ms > filters.toDate.getTime()) return false;
  return true;
}

function matchesBattery(
  bat: BatteryPack | null | undefined,
  filters: NormalizedAnalyticsFilters,
): boolean {
  const { manufacturer, modelName, chemistry } = filters.applied;
  if (!manufacturer && !modelName && !chemistry) return true;
  if (!bat) return false;
  if (manufacturer && bat.manufacturer.trim().toLowerCase() !== manufacturer.toLowerCase()) {
    return false;
  }
  if (modelName && bat.modelName.trim().toLowerCase() !== modelName.toLowerCase()) {
    return false;
  }
  if (chemistry) {
    const normChem = bat.chemistry?.trim() || 'Unspecified';
    if (normChem.toLowerCase() !== chemistry.toLowerCase()) return false;
  }
  return true;
}

function toBucket(iso: string, granularity: AnalyticsGranularity): string {
  const d = new Date(iso);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  if (granularity === 'month') return `${y}-${m}`;
  if (granularity === 'week') {
    const dow = d.getUTCDay();
    const diff = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(Date.UTC(y, d.getUTCMonth(), d.getUTCDate() + diff));
    return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, '0')}-${String(monday.getUTCDate()).padStart(2, '0')}`;
  }
  return `${y}-${m}-${day}`;
}

export class InMemoryAnalyticsRepository implements AnalyticsRepository {
  constructor(
    private readonly authRepo: InMemoryAuthRepository,
    private readonly batteryRepo: InMemoryBatteryRepository,
    private readonly procedureRepo: InMemoryProcedureRepository,
    private readonly sessionRepo: InMemorySessionRepository,
    private readonly incidentRepo: InMemoryIncidentRepository,
    private readonly evidenceRepo?: InMemoryEvidenceRepository,
  ) {}

  private findProcedureByVersionId(organizationId: string, versionId: string) {
    for (const p of this.procedureRepo.procedures.values()) {
      if (this.procedureRepo.orgByProcedureId.get(p.id) !== organizationId) continue;
      const v = p.versions.find((ver) => ver.id === versionId);
      if (v) return { proc: p, version: v };
    }
    return null;
  }

  private filterSessions(filters: NormalizedAnalyticsFilters) {
    return Array.from(this.sessionRepo.sessions.values()).filter((s) => {
      if (s.organizationId !== filters.organizationId) return false;
      if (!matchesScope(s.isDemo, filters.applied.dataScope)) return false;
      if (!matchesDate(s.createdAt, filters)) return false;
      const bat = this.batteryRepo.records.get(s.batteryPackId);
      if (!matchesBattery(bat, filters)) return false;
      if (filters.applied.sessionStatus && s.status !== filters.applied.sessionStatus) return false;
      if (filters.applied.procedureId) {
        const pv = this.findProcedureByVersionId(filters.organizationId, s.procedureVersionId);
        if (!pv || pv.proc.id !== filters.applied.procedureId) return false;
      }
      return true;
    });
  }

  private filterIncidents(filters: NormalizedAnalyticsFilters) {
    return Array.from(this.incidentRepo.incidents.values()).filter((inc) => {
      if (inc.organizationId !== filters.organizationId) return false;
      if (!matchesScope(inc.isDemo, filters.applied.dataScope)) return false;
      if (!matchesDate(inc.createdAt, filters)) return false;
      const bat = inc.batteryPackId
        ? (this.batteryRepo.records.get(inc.batteryPackId) ?? null)
        : null;
      if (!matchesBattery(bat, filters)) return false;
      if (filters.applied.incidentSeverity && inc.severity !== filters.applied.incidentSeverity) {
        return false;
      }
      if (
        filters.applied.incidentClassification &&
        inc.classification !== filters.applied.incidentClassification
      ) {
        return false;
      }
      if (filters.applied.sessionStatus || filters.applied.procedureId) {
        const ses = inc.teardownSessionId
          ? (this.sessionRepo.sessions.get(inc.teardownSessionId) ?? null)
          : null;
        if (!ses || ses.organizationId !== filters.organizationId) return false;
        if (filters.applied.sessionStatus && ses.status !== filters.applied.sessionStatus) {
          return false;
        }
        if (filters.applied.procedureId) {
          const pv = this.findProcedureByVersionId(filters.organizationId, ses.procedureVersionId);
          if (!pv || pv.proc.id !== filters.applied.procedureId) return false;
        }
      }
      return true;
    });
  }

  private filterProcedures(filters: NormalizedAnalyticsFilters) {
    return Array.from(this.procedureRepo.procedures.values()).filter((p) => {
      if (this.procedureRepo.orgByProcedureId.get(p.id) !== filters.organizationId) return false;
      if (!matchesScope(p.isDemo, filters.applied.dataScope)) return false;
      if (!matchesDate(p.createdAt, filters)) return false;
      const bat = p.batteryPackId ? (this.batteryRepo.records.get(p.batteryPackId) ?? null) : null;
      if (!matchesBattery(bat, filters)) return false;
      if (filters.applied.procedureId && p.id !== filters.applied.procedureId) return false;
      return true;
    });
  }

  async getBatteryAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<BatteryAnalyticsResponse> {
    const base = Array.from(this.batteryRepo.records.values()).filter(
      (b) =>
        this.batteryRepo.orgByBatteryId.get(b.id) === filters.organizationId &&
        matchesDate(b.createdAt, filters) &&
        matchesBattery(b, filters),
    );
    const operationalCount = base.filter((b) => !b.isDemo).length;
    const demoCount = base.filter((b) => b.isDemo).length;

    const scoped = base.filter((b) => matchesScope(b.isDemo, filters.applied.dataScope));
    const mfgCounts = new Map<string, number>();
    const chemCounts = new Map<string, number>();
    const configCounts = new Map<string, number>();
    const modelCounts = new Map<
      string,
      { id: string; manufacturer: string; modelName: string; count: number }
    >();

    for (const b of scoped) {
      mfgCounts.set(b.manufacturer, (mfgCounts.get(b.manufacturer) ?? 0) + 1);
      const chem = b.chemistry?.trim() || 'Unspecified';
      chemCounts.set(chem, (chemCounts.get(chem) ?? 0) + 1);
      const cfg = b.packConfiguration?.trim() || 'Unspecified';
      configCounts.set(cfg, (configCounts.get(cfg) ?? 0) + 1);
      const mk = `${b.manufacturer}|||${b.modelName}`;
      const existing = modelCounts.get(mk);
      if (existing) existing.count += 1;
      else
        modelCounts.set(mk, {
          id: b.id,
          manufacturer: b.manufacturer,
          modelName: b.modelName,
          count: 1,
        });
    }

    return {
      appliedFilters: filters.applied,
      totalBatteryPacks: scoped.length,
      recordSplit: {
        operationalCount,
        demoCount,
        totalAllCount: base.length,
      },
      byManufacturer: Array.from(mfgCounts.entries())
        .map(([k, count]) => ({ key: k, label: k, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      byChemistry: Array.from(chemCounts.entries())
        .map(([k, count]) => ({ key: k, label: k, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      byPackConfiguration: Array.from(configCounts.entries())
        .map(([k, count]) => ({ key: k, label: k, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      byModel: Array.from(modelCounts.values())
        .map((m) => ({
          batteryPackId: m.id,
          manufacturer: m.manufacturer,
          modelName: m.modelName,
          count: m.count,
        }))
        .sort((a, b) => b.count - a.count || a.manufacturer.localeCompare(b.manufacturer)),
    };
  }

  async getSessionAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<SessionAnalyticsResponse> {
    const list = this.filterSessions(filters);
    const statusMap = new Map<string, number>();
    const durations: number[] = [];
    let completedCount = 0;
    let cancelledCount = 0;
    let eligibleStartedCount = 0;

    const batMap = new Map<
      string,
      {
        batteryPackId: string;
        manufacturer: string;
        modelName: string;
        totalSessions: number;
        completedSessions: number;
        cancelledSessions: number;
      }
    >();
    const pvMap = new Map<
      string,
      {
        procedureVersionId: string;
        procedureId: string;
        procedureCode: string;
        procedureTitle: string;
        versionNumber: number;
        status: (typeof PROCEDURE_STATUSES)[number];
        sessionCount: number;
        completedCount: number;
      }
    >();

    for (const s of list) {
      statusMap.set(s.status, (statusMap.get(s.status) ?? 0) + 1);
      if (s.status === 'COMPLETED') completedCount += 1;
      if (s.status === 'CANCELLED') cancelledCount += 1;
      if (s.startedAt) eligibleStartedCount += 1;
      if (s.status === 'COMPLETED' && s.startedAt && s.completedAt) {
        const mins = (Date.parse(s.completedAt) - Date.parse(s.startedAt)) / 60000;
        if (mins >= 0) durations.push(mins);
      }

      const bat = this.batteryRepo.records.get(s.batteryPackId)!;
      const bEntry = batMap.get(bat.id) ?? {
        batteryPackId: bat.id,
        manufacturer: bat.manufacturer,
        modelName: bat.modelName,
        totalSessions: 0,
        completedSessions: 0,
        cancelledSessions: 0,
      };
      bEntry.totalSessions += 1;
      if (s.status === 'COMPLETED') bEntry.completedSessions += 1;
      if (s.status === 'CANCELLED') bEntry.cancelledSessions += 1;
      batMap.set(bat.id, bEntry);

      const pv = this.findProcedureByVersionId(filters.organizationId, s.procedureVersionId);
      if (pv) {
        const pEntry = pvMap.get(pv.version.id) ?? {
          procedureVersionId: pv.version.id,
          procedureId: pv.proc.id,
          procedureCode: pv.proc.code,
          procedureTitle: pv.proc.title,
          versionNumber: pv.version.versionNumber,
          status: pv.version.status,
          sessionCount: 0,
          completedCount: 0,
        };
        pEntry.sessionCount += 1;
        if (s.status === 'COMPLETED') pEntry.completedCount += 1;
        pvMap.set(pv.version.id, pEntry);
      }
    }

    const avgMin =
      durations.length > 0 ? round2(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

    return {
      appliedFilters: filters.applied,
      totalSessions: list.length,
      byStatus: TEARDOWN_SESSION_STATUSES.map((status) => ({
        status,
        count: statusMap.get(status) ?? 0,
      })),
      completedCount,
      cancelledCount,
      eligibleStartedCount,
      completionRatePercent: safePercent(completedCount, eligibleStartedCount),
      cancellationRatePercent: safePercent(cancelledCount, list.length),
      durationStats: {
        averageMinutes: avgMin,
        minMinutes: durations.length > 0 ? round2(Math.min(...durations)) : null,
        maxMinutes: durations.length > 0 ? round2(Math.max(...durations)) : null,
        sampleSize: durations.length,
      },
      byBatteryModel: Array.from(batMap.values()).sort((a, b) => b.totalSessions - a.totalSessions),
      byProcedureVersion: Array.from(pvMap.values()).sort(
        (a, b) => b.sessionCount - a.sessionCount,
      ),
    };
  }

  async getIncidentAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<IncidentAnalyticsResponse> {
    const list = this.filterIncidents(filters);
    const sevMap = new Map<string, number>();
    const classMap = new Map<string, number>();
    const statusMap = new Map<string, number>();
    const batMap = new Map<
      string,
      { batteryPackId: string | null; manufacturer: string; modelName: string; count: number }
    >();
    const resHours: number[] = [];
    let linkedSes = 0;
    let linkedObs = 0;

    for (const inc of list) {
      sevMap.set(inc.severity, (sevMap.get(inc.severity) ?? 0) + 1);
      classMap.set(inc.classification, (classMap.get(inc.classification) ?? 0) + 1);
      statusMap.set(inc.status, (statusMap.get(inc.status) ?? 0) + 1);
      if (inc.teardownSessionId) linkedSes += 1;
      if (inc.sessionObservationId) linkedObs += 1;
      if ((inc.status === 'RESOLVED' || inc.status === 'CLOSED') && inc.resolvedAt) {
        const hrs = (Date.parse(inc.resolvedAt) - Date.parse(inc.createdAt)) / 3600000;
        if (hrs >= 0) resHours.push(hrs);
      }
      const bat = inc.batteryPackId
        ? (this.batteryRepo.records.get(inc.batteryPackId) ?? null)
        : null;
      const key = bat ? bat.id : 'UNLINKED';
      const entry = batMap.get(key) ?? {
        batteryPackId: bat ? bat.id : null,
        manufacturer: bat ? bat.manufacturer : 'Unlinked',
        modelName: bat ? bat.modelName : 'No battery linked',
        count: 0,
      };
      entry.count += 1;
      batMap.set(key, entry);
    }

    const scopedSessions = this.filterSessions(filters);
    const linkedObsIds = new Set<string>();
    for (const inc of this.incidentRepo.incidents.values()) {
      if (inc.organizationId !== filters.organizationId) continue;
      if (!matchesScope(inc.isDemo, filters.applied.dataScope)) continue;
      if (inc.sessionObservationId) linkedObsIds.add(inc.sessionObservationId);
    }
    let totalObservations = 0;
    let linkedObservations = 0;
    for (const s of scopedSessions) {
      for (const obs of s.observations) {
        totalObservations += 1;
        if (linkedObsIds.has(obs.id)) linkedObservations += 1;
      }
    }

    return {
      appliedFilters: filters.applied,
      totalIncidents: list.length,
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
      linkedToSessionCount: linkedSes,
      linkedToSessionPercent: safePercent(linkedSes, list.length),
      linkedToObservationCount: linkedObs,
      unlinkedFromObservationCount: Math.max(0, list.length - linkedObs),
      observationCoverage: {
        totalObservations,
        linkedObservationCount: linkedObservations,
        unlinkedObservationCount: Math.max(0, totalObservations - linkedObservations),
      },
      byBatteryModel: Array.from(batMap.values()).sort((a, b) => b.count - a.count),
      resolutionTimeStats: {
        averageHours:
          resHours.length > 0
            ? round2(resHours.reduce((a, b) => a + b, 0) / resHours.length)
            : null,
        minHours: resHours.length > 0 ? round2(Math.min(...resHours)) : null,
        maxHours: resHours.length > 0 ? round2(Math.max(...resHours)) : null,
        sampleSize: resHours.length,
      },
    };
  }

  async getProcedureAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<ProcedureAnalyticsResponse> {
    const procs = this.filterProcedures(filters);
    const statusMap = new Map<string, number>();
    const latestStatusMap = new Map<string, number>();
    const distMap = new Map<number, number>();
    let totalVersions = 0;

    for (const p of procs) {
      totalVersions += p.versions.length;
      if (p.versions.length > 0) {
        distMap.set(p.versions.length, (distMap.get(p.versions.length) ?? 0) + 1);
        const latestVer = [...p.versions].sort((a, b) => b.versionNumber - a.versionNumber)[0]!;
        latestStatusMap.set(latestVer.status, (latestStatusMap.get(latestVer.status) ?? 0) + 1);
      }
      for (const v of p.versions) {
        statusMap.set(v.status, (statusMap.get(v.status) ?? 0) + 1);
      }
    }

    const sesAnalytics = await this.getSessionAnalytics(filters);
    const mostRef = sesAnalytics.byProcedureVersion
      .filter((row) => {
        const pv = this.findProcedureByVersionId(filters.organizationId, row.procedureVersionId);
        return Boolean(pv?.version.approvedAt);
      })
      .slice(0, 10);

    let approvedReviews = 0;
    let rejectedReviews = 0;
    for (const p of this.procedureRepo.procedures.values()) {
      if (this.procedureRepo.orgByProcedureId.get(p.id) !== filters.organizationId) continue;
      if (!matchesScope(p.isDemo, filters.applied.dataScope)) continue;
      if (filters.applied.procedureId && p.id !== filters.applied.procedureId) continue;
      const bat = p.batteryPackId ? (this.batteryRepo.records.get(p.batteryPackId) ?? null) : null;
      if (!matchesBattery(bat, filters)) continue;
      for (const v of p.versions) {
        for (const rev of v.reviews) {
          if (!matchesDate(rev.createdAt, filters)) continue;
          if (rev.decision === 'APPROVED') approvedReviews += 1;
          else rejectedReviews += 1;
        }
      }
    }
    const totalReviews = approvedReviews + rejectedReviews;

    return {
      appliedFilters: filters.applied,
      totalProcedures: procs.length,
      activeProceduresCount: procs.filter((p) => !p.isArchived).length,
      archivedProceduresCount: procs.filter((p) => p.isArchived).length,
      totalVersions,
      averageVersionsPerProcedure: procs.length > 0 ? round2(totalVersions / procs.length) : null,
      byLifecycleStatus: PROCEDURE_STATUSES.map((status) => ({
        status,
        count: statusMap.get(status) ?? 0,
      })),
      proceduresByLatestStatus: PROCEDURE_STATUSES.map((status) => ({
        status,
        count: latestStatusMap.get(status) ?? 0,
      })),
      versionDistribution: Array.from(distMap.entries())
        .map(([versionCount, procedureCount]) => ({ versionCount, procedureCount }))
        .sort((a, b) => a.versionCount - b.versionCount),
      mostReferencedApprovedVersions: mostRef,
      reviewSummary: {
        totalReviews,
        approvedCount: approvedReviews,
        rejectedCount: rejectedReviews,
        approvalRatePercent: safePercent(approvedReviews, totalReviews),
      },
    };
  }

  async getEvidenceAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<EvidenceAnalyticsResponse> {
    const allEvd = this.evidenceRepo ? Array.from(this.evidenceRepo.records.values()) : [];
    const scopedEvd = allEvd.filter(
      (e) =>
        e.organizationId === filters.organizationId &&
        matchesScope(e.isDemo, filters.applied.dataScope) &&
        matchesDate(e.uploadedAt, filters),
    );

    const catMap = new Map<string, number>();
    const mimeMap = new Map<string, number>();
    const assocMap = new Map<string, number>();
    let activeCount = 0;
    let archivedCount = 0;
    let totalFileSizeBytes = 0;
    let totalActiveAssociations = 0;

    for (const e of scopedEvd) {
      if (e.storageStatus === 'ACTIVE') activeCount += 1;
      else archivedCount += 1;
      totalFileSizeBytes += e.fileSizeBytes;
      catMap.set(e.category, (catMap.get(e.category) ?? 0) + 1);
      mimeMap.set(e.mimeType, (mimeMap.get(e.mimeType) ?? 0) + 1);

      for (const a of e.associations) {
        if (a.removedAt === null) {
          totalActiveAssociations += 1;
          assocMap.set(a.targetType, (assocMap.get(a.targetType) ?? 0) + 1);
        }
      }
    }

    // Active associations from any evidence in the same org & dataScope (matches SQL LEFT JOIN)
    const linkedPackIds = new Set<string>();
    const linkedSessionIds = new Set<string>();
    const linkedIncidentIds = new Set<string>();
    const linkedProcIds = new Set<string>();
    for (const e of allEvd) {
      if (e.organizationId !== filters.organizationId) continue;
      if (!matchesScope(e.isDemo, filters.applied.dataScope)) continue;
      for (const a of e.associations) {
        if (a.removedAt !== null) continue;
        if (a.targetType === 'BATTERY_PACK') linkedPackIds.add(a.targetId);
        else if (a.targetType === 'TEARDOWN_SESSION') linkedSessionIds.add(a.targetId);
        else if (a.targetType === 'INCIDENT') linkedIncidentIds.add(a.targetId);
        else if (a.targetType === 'PROCEDURE') linkedProcIds.add(a.targetId);
      }
    }

    const scopedPacks = Array.from(this.batteryRepo.records.values()).filter(
      (b) =>
        this.batteryRepo.orgByBatteryId.get(b.id) === filters.organizationId &&
        matchesScope(b.isDemo, filters.applied.dataScope) &&
        matchesDate(b.createdAt, filters) &&
        matchesBattery(b, filters),
    );
    const scopedSessions = this.filterSessions(filters);
    const scopedIncidents = this.filterIncidents(filters);
    const scopedProcedures = this.filterProcedures(filters);

    const cov = <T extends { id: string }>(items: T[], linked: Set<string>) => {
      const total = items.length;
      const withEvidence = items.filter((item) => linked.has(item.id)).length;
      return { total, withEvidence, withoutEvidence: Math.max(0, total - withEvidence) };
    };

    return {
      appliedFilters: filters.applied,
      totalEvidence: scopedEvd.length,
      activeCount,
      archivedCount,
      totalFileSizeBytes,
      byCategory: EVIDENCE_CATEGORIES.map((category) => ({
        category,
        count: catMap.get(category) ?? 0,
      })),
      byMimeType: Array.from(mimeMap.entries())
        .map(([k, count]) => ({ key: k, label: k, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      totalActiveAssociations,
      associationsByEntityType: EVIDENCE_TARGET_TYPES.map((targetType) => ({
        targetType,
        count: assocMap.get(targetType) ?? 0,
      })),
      recordCoverage: {
        batteryPacks: cov(scopedPacks, linkedPackIds),
        teardownSessions: cov(scopedSessions, linkedSessionIds),
        incidents: cov(scopedIncidents, linkedIncidentIds),
        procedures: cov(scopedProcedures, linkedProcIds),
      },
    };
  }

  async getOperatorAnalytics(
    filters: NormalizedAnalyticsFilters,
  ): Promise<OperatorAnalyticsResponse> {
    const sessions = this.filterSessions(filters);
    const incidents = this.filterIncidents(filters);

    const map = new Map<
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

    const ensure = (userId: string) => {
      let row = map.get(userId);
      if (!row) {
        const u = this.authRepo.users.get(userId);
        row = {
          operatorId: userId,
          displayName: u?.displayName ?? 'Unknown',
          assignedSessions: 0,
          startedSessions: 0,
          completedSessions: 0,
          cancelledSessions: 0,
          activeSessions: 0,
          reportedIncidents: 0,
        };
        map.set(userId, row);
      }
      return row;
    };

    for (const s of sessions) {
      const row = ensure(s.assignedOperatorId);
      row.assignedSessions += 1;
      if (s.startedAt) row.startedSessions += 1;
      if (s.status === 'COMPLETED') row.completedSessions += 1;
      if (s.status === 'CANCELLED') row.cancelledSessions += 1;
      if (s.status === 'IN_PROGRESS' || s.status === 'PAUSED') row.activeSessions += 1;
    }

    for (const inc of incidents) {
      const row = ensure(inc.reporterId);
      row.reportedIncidents += 1;
    }

    const operators = Array.from(map.values())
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
    const g = filters.applied.granularity;
    const sessions = this.filterSessions(filters);
    const incidents = this.filterIncidents(filters);

    const sesMap = new Map<
      string,
      { total: number; completed: number; cancelled: number; ops: Set<string> }
    >();
    for (const s of sessions) {
      const b = toBucket(s.createdAt, g);
      const entry = sesMap.get(b) ?? {
        total: 0,
        completed: 0,
        cancelled: 0,
        ops: new Set<string>(),
      };
      entry.total += 1;
      if (s.status === 'COMPLETED') entry.completed += 1;
      if (s.status === 'CANCELLED') entry.cancelled += 1;
      entry.ops.add(s.assignedOperatorId);
      sesMap.set(b, entry);
    }

    const incMap = new Map<string, { total: number; highOrCritical: number; resolved: number }>();
    for (const inc of incidents) {
      const b = toBucket(inc.createdAt, g);
      const entry = incMap.get(b) ?? { total: 0, highOrCritical: 0, resolved: 0 };
      entry.total += 1;
      if (inc.severity === 'HIGH' || inc.severity === 'CRITICAL') entry.highOrCritical += 1;
      if (inc.status === 'RESOLVED' || inc.status === 'CLOSED') entry.resolved += 1;
      incMap.set(b, entry);
    }

    const revMap = new Map<string, { approved: number; rejected: number }>();
    for (const p of this.procedureRepo.procedures.values()) {
      if (this.procedureRepo.orgByProcedureId.get(p.id) !== filters.organizationId) continue;
      if (!matchesScope(p.isDemo, filters.applied.dataScope)) continue;
      if (filters.applied.procedureId && p.id !== filters.applied.procedureId) continue;
      const bat = p.batteryPackId ? (this.batteryRepo.records.get(p.batteryPackId) ?? null) : null;
      if (!matchesBattery(bat, filters)) continue;
      for (const v of p.versions) {
        for (const rev of v.reviews) {
          if (!matchesDate(rev.createdAt, filters)) continue;
          const b = toBucket(rev.createdAt, g);
          const entry = revMap.get(b) ?? { approved: 0, rejected: 0 };
          if (rev.decision === 'APPROVED') entry.approved += 1;
          else entry.rejected += 1;
          revMap.set(b, entry);
        }
      }
    }

    const sortedSes = Array.from(sesMap.entries()).sort(([a], [b]) => a.localeCompare(b));
    return {
      appliedFilters: filters.applied,
      granularity: g,
      sessionsOverTime: sortedSes.map(([bucket, v]) => ({
        bucket,
        total: v.total,
        completed: v.completed,
        cancelled: v.cancelled,
      })),
      incidentsOverTime: Array.from(incMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([bucket, v]) => ({ bucket, ...v })),
      procedureReviewsOverTime: Array.from(revMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([bucket, v]) => ({ bucket, ...v })),
      operatorActivityOverTime: sortedSes.map(([bucket, v]) => ({
        bucket,
        activeOperators: v.ops.size,
        sessionsCreated: v.total,
        sessionsCompleted: v.completed,
      })),
    };
  }

  async getOverview(
    filters: NormalizedAnalyticsFilters,
    now: Date,
  ): Promise<AnalyticsOverviewResponse> {
    const [batteries, sessions, incidents, procedures, evidence] = await Promise.all([
      this.getBatteryAnalytics(filters),
      this.getSessionAnalytics(filters),
      this.getIncidentAnalytics(filters),
      this.getProcedureAnalytics(filters),
      this.getEvidenceAnalytics(filters),
    ]);

    const allBats = Array.from(this.batteryRepo.records.values()).filter(
      (b) => this.batteryRepo.orgByBatteryId.get(b.id) === filters.organizationId,
    );
    const manufacturers = Array.from(new Set(allBats.map((b) => b.manufacturer))).sort();
    const chemistries = Array.from(
      new Set(allBats.map((b) => b.chemistry?.trim() || 'Unspecified')),
    ).sort();
    const models = Array.from(new Set(allBats.map((b) => b.modelName))).sort();
    const procOpts = Array.from(this.procedureRepo.procedures.values())
      .filter((p) => this.procedureRepo.orgByProcedureId.get(p.id) === filters.organizationId)
      .map((p) => ({ id: p.id, code: p.code, title: p.title, isDemo: p.isDemo }))
      .sort((a, b) => a.code.localeCompare(b.code));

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
        activeCount: sessions.byStatus
          .filter((s) => s.status === 'IN_PROGRESS' || s.status === 'PAUSED')
          .reduce((sum, s) => sum + s.count, 0),
        completionRatePercent: sessions.completionRatePercent,
        averageDurationMinutes: sessions.durationStats.averageMinutes,
        durationSampleSize: sessions.durationStats.sampleSize,
      },
      incidents: {
        totalIncidents: incidents.totalIncidents,
        openCount: incidents.byStatus
          .filter((s) => s.status !== 'RESOLVED' && s.status !== 'CLOSED')
          .reduce((sum, s) => sum + s.count, 0),
        highOrCriticalCount: incidents.bySeverity
          .filter((s) => s.severity === 'HIGH' || s.severity === 'CRITICAL')
          .reduce((sum, s) => sum + s.count, 0),
        linkedToSessionCount: incidents.linkedToSessionCount,
        averageResolutionHours: incidents.resolutionTimeStats.averageHours,
        resolutionSampleSize: incidents.resolutionTimeStats.sampleSize,
      },
      procedures: {
        totalProcedures: procedures.totalProcedures,
        approvedVersionsCount:
          procedures.byLifecycleStatus.find((s) => s.status === 'APPROVED')?.count ?? 0,
        inReviewVersionsCount:
          procedures.byLifecycleStatus.find((s) => s.status === 'IN_REVIEW')?.count ?? 0,
        approvalRatePercent: procedures.reviewSummary.approvalRatePercent,
      },
      evidence: {
        totalEvidence: evidence.totalEvidence,
        activeCount: evidence.activeCount,
        archivedCount: evidence.archivedCount,
        totalActiveAssociations: evidence.totalActiveAssociations,
      },
      filterOptions: {
        manufacturers,
        chemistries,
        models,
        procedures: procOpts,
      },
    };
  }
}
