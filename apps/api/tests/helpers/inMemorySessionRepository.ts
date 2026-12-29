import crypto from 'node:crypto';

import {
  hasPermission,
  type ActorSummary,
  type CreateSessionObservationData,
  type CreateTeardownSessionData,
  type SessionEvent,
  type SessionObservation,
  type TeardownSessionDetail,
  type TeardownSessionStatus,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';

import type {
  ListSessionsFilter,
  ProcedureVersionEligibilityTarget,
  SessionRepository,
} from '../../src/repositories/sessionRepository.js';
import type { InMemoryProcedureRepository } from './inMemoryProcedureRepository.js';
import type { InMemoryAuthRepository, InMemoryBatteryRepository } from './inMemoryStores.js';

export interface StoredSession {
  id: string;
  organizationId: string;
  sessionCode: string;
  batteryPackId: string;
  procedureVersionId: string;
  status: TeardownSessionStatus;
  assignedOperatorId: string;
  createdById: string;
  startedById: string | null;
  completedById: string | null;
  cancelledById: string | null;
  startedAt: string | null;
  pausedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  summary: string | null;
  cancellationReason: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  observations: SessionObservation[];
  events: SessionEvent[];
}

export class InMemorySessionRepository implements SessionRepository {
  public readonly sessions = new Map<string, StoredSession>();
  private readonly authRepo: InMemoryAuthRepository;
  private readonly batteryRepo: InMemoryBatteryRepository;
  private readonly procedureRepo: InMemoryProcedureRepository;

  constructor(
    authRepo: InMemoryAuthRepository,
    batteryRepo: InMemoryBatteryRepository,
    procedureRepo: InMemoryProcedureRepository,
  ) {
    this.authRepo = authRepo;
    this.batteryRepo = batteryRepo;
    this.procedureRepo = procedureRepo;
  }

  private getActor(userId: string): ActorSummary {
    const u = this.authRepo.users.get(userId);
    if (!u) {
      throw new Error(`Test user ${userId} not found`);
    }
    return { id: u.id, displayName: u.displayName, email: u.email };
  }

  private hydrateDetail(stored: StoredSession): TeardownSessionDetail {
    const battery = this.batteryRepo.records.get(stored.batteryPackId);
    if (!battery) {
      throw new Error(`Test battery ${stored.batteryPackId} not found`);
    }

    let foundProc: {
      id: string;
      code: string;
      title: string;
      isArchived: boolean;
      isDemo: boolean;
    } | null = null;
    let foundVer:
      | NonNullable<
          ReturnType<InMemoryProcedureRepository['procedures']['get']>
        >['versions'][number]
      | null = null;

    for (const proc of this.procedureRepo.procedures.values()) {
      const v = proc.versions.find((ver) => ver.id === stored.procedureVersionId);
      if (v) {
        foundProc = {
          id: proc.id,
          code: proc.code,
          title: proc.title,
          isArchived: proc.isArchived,
          isDemo: proc.isDemo,
        };
        foundVer = v;
        break;
      }
    }

    if (!foundProc || !foundVer) {
      throw new Error(`Test procedure version ${stored.procedureVersionId} not found`);
    }

    return {
      id: stored.id,
      sessionCode: stored.sessionCode,
      batteryPackId: stored.batteryPackId,
      batteryPack: {
        id: battery.id,
        manufacturer: battery.manufacturer,
        modelName: battery.modelName,
        isDemo: battery.isDemo,
      },
      procedureVersionId: stored.procedureVersionId,
      procedureVersion: {
        id: foundVer.id,
        procedureId: foundVer.procedureId,
        procedureCode: foundProc.code,
        procedureTitle: foundProc.title,
        procedureIsArchived: foundProc.isArchived,
        procedureIsDemo: foundProc.isDemo,
        versionNumber: foundVer.versionNumber,
        status: foundVer.status,
        scope: foundVer.scope,
        steps: structuredClone(foundVer.steps),
        sourceReferences: structuredClone(foundVer.sourceReferences),
        contentHash: foundVer.contentHash,
        approvedAt: foundVer.approvedAt,
        approvedBy: foundVer.approvedBy ? structuredClone(foundVer.approvedBy) : null,
      },
      status: stored.status,
      assignedOperator: this.getActor(stored.assignedOperatorId),
      createdBy: this.getActor(stored.createdById),
      startedBy: stored.startedById ? this.getActor(stored.startedById) : null,
      completedBy: stored.completedById ? this.getActor(stored.completedById) : null,
      cancelledBy: stored.cancelledById ? this.getActor(stored.cancelledById) : null,
      startedAt: stored.startedAt,
      pausedAt: stored.pausedAt,
      completedAt: stored.completedAt,
      cancelledAt: stored.cancelledAt,
      summary: stored.summary,
      cancellationReason: stored.cancellationReason,
      isDemo: stored.isDemo,
      observationCount: stored.observations.length,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
      observations: structuredClone(stored.observations),
    };
  }

  private toSummary(detail: TeardownSessionDetail): TeardownSessionSummary {
    const { observations: _obs, ...summary } = detail;
    return summary;
  }

  async list(
    organizationId: string,
    filter: ListSessionsFilter,
  ): Promise<TeardownSessionSummary[]> {
    const results: TeardownSessionSummary[] = [];

    for (const stored of this.sessions.values()) {
      if (stored.organizationId !== organizationId) continue;
      if (filter.status && stored.status !== filter.status) continue;
      if (filter.assignedOperatorId && stored.assignedOperatorId !== filter.assignedOperatorId) {
        continue;
      }

      const detail = this.hydrateDetail(stored);

      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hit =
          detail.sessionCode.toLowerCase().includes(q) ||
          detail.batteryPack.manufacturer.toLowerCase().includes(q) ||
          detail.batteryPack.modelName.toLowerCase().includes(q) ||
          detail.procedureVersion.procedureCode.toLowerCase().includes(q) ||
          detail.procedureVersion.procedureTitle.toLowerCase().includes(q);
        if (!hit) continue;
      }

      results.push(this.toSummary(detail));
    }

    results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return results;
  }

  async listAssignableOperators(organizationId: string): Promise<ActorSummary[]> {
    const operators: ActorSummary[] = [];
    for (const u of this.authRepo.users.values()) {
      if (!u.isActive) continue;
      const roles = this.authRepo.getUserRolesInOrganization(organizationId, u.id);
      if (hasPermission(roles, 'sessions:execute')) {
        operators.push({ id: u.id, displayName: u.displayName, email: u.email });
      }
    }
    operators.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return operators;
  }

  async findById(organizationId: string, id: string): Promise<TeardownSessionDetail | null> {
    const stored = this.sessions.get(id);
    if (!stored || stored.organizationId !== organizationId) return null;
    return this.hydrateDetail(stored);
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    for (const s of this.sessions.values()) {
      if (s.organizationId === organizationId && s.sessionCode === code) return { id: s.id };
    }
    return null;
  }

  async findProcedureVersionForEligibility(
    organizationId: string,
    procedureVersionId: string,
  ): Promise<ProcedureVersionEligibilityTarget | null> {
    for (const proc of this.procedureRepo.procedures.values()) {
      if (this.procedureRepo.orgByProcedureId.get(proc.id) !== organizationId) continue;
      const ver = proc.versions.find((v) => v.id === procedureVersionId);
      if (ver) {
        return {
          procedure: { id: proc.id, isArchived: proc.isArchived },
          version: structuredClone(ver),
        };
      }
    }
    return null;
  }

  async batteryPackExists(organizationId: string, id: string): Promise<boolean> {
    return (
      this.batteryRepo.records.has(id) && this.batteryRepo.orgByBatteryId.get(id) === organizationId
    );
  }

  async isEligibleOperator(organizationId: string, userId: string): Promise<boolean> {
    const u = this.authRepo.users.get(userId);
    if (!u || !u.isActive) return false;
    const roles = this.authRepo.getUserRolesInOrganization(organizationId, userId);
    return hasPermission(roles, 'sessions:execute');
  }

  async create(
    organizationId: string,
    data: CreateTeardownSessionData,
    createdById: string,
    createdAt: Date,
    onBeforeCommit?: (tx: unknown, created: TeardownSessionDetail) => Promise<void>,
  ): Promise<TeardownSessionDetail> {
    const id = crypto.randomUUID();
    const ts = createdAt.toISOString();
    const stored: StoredSession = {
      id,
      organizationId,
      sessionCode: data.sessionCode,
      batteryPackId: data.batteryPackId,
      procedureVersionId: data.procedureVersionId,
      status: 'PLANNED',
      assignedOperatorId: data.assignedOperatorId,
      createdById,
      startedById: null,
      completedById: null,
      cancelledById: null,
      startedAt: null,
      pausedAt: null,
      completedAt: null,
      cancelledAt: null,
      summary: data.summary ?? null,
      cancellationReason: null,
      isDemo: data.isDemo,
      createdAt: ts,
      updatedAt: ts,
      observations: [],
      events: [
        {
          id: crypto.randomUUID(),
          sessionId: id,
          eventType: 'CREATED',
          fromStatus: null,
          toStatus: 'PLANNED',
          actor: this.getActor(createdById),
          notes: data.summary ?? null,
          createdAt: ts,
        },
      ],
    };

    this.sessions.set(id, stored);
    const detail = this.hydrateDetail(stored);
    if (onBeforeCommit) {
      await onBeforeCommit(undefined, detail);
    }
    return detail;
  }

  async reassignOperator(params: {
    organizationId: string;
    sessionId: string;
    operatorId: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
    onBeforeCommit?: (
      tx: unknown,
      payload: {
        session: TeardownSessionDetail;
        previousOperatorId: string;
        eventId: string;
      },
    ) => Promise<void>;
  }): Promise<TeardownSessionDetail | null> {
    const stored = this.sessions.get(params.sessionId);
    if (
      !stored ||
      stored.organizationId !== params.organizationId ||
      stored.status === 'COMPLETED' ||
      stored.status === 'CANCELLED'
    ) {
      return null;
    }

    const previousOperatorId = stored.assignedOperatorId;
    const operator = this.getActor(params.operatorId);
    const ts = params.timestamp.toISOString();
    const eventId = crypto.randomUUID();

    stored.assignedOperatorId = params.operatorId;
    stored.updatedAt = ts;
    stored.events.push({
      id: eventId,
      sessionId: stored.id,
      eventType: 'OPERATOR_REASSIGNED',
      fromStatus: stored.status,
      toStatus: stored.status,
      actor: this.getActor(params.actorUserId),
      notes: params.notes
        ? `Reassigned operator to ${operator.displayName}: ${params.notes}`
        : `Reassigned operator to ${operator.displayName}.`,
      createdAt: ts,
    });

    const detail = this.hydrateDetail(stored);
    if (params.onBeforeCommit) {
      await params.onBeforeCommit(undefined, {
        session: detail,
        previousOperatorId,
        eventId,
      });
    }
    return detail;
  }

  async transitionStatus(params: {
    organizationId: string;
    sessionId: string;
    expectedFrom: TeardownSessionStatus[];
    toStatus: TeardownSessionStatus;
    eventType: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
    summary?: string | null;
    cancellationReason?: string | null;
    onBeforeCommit?: (
      tx: unknown,
      payload: {
        session: TeardownSessionDetail;
        fromStatus: TeardownSessionStatus;
        eventId: string;
      },
    ) => Promise<void>;
  }): Promise<TeardownSessionDetail | null> {
    const stored = this.sessions.get(params.sessionId);
    if (
      !stored ||
      stored.organizationId !== params.organizationId ||
      !params.expectedFrom.includes(stored.status)
    ) {
      return null;
    }

    const fromStatus = stored.status;
    const ts = params.timestamp.toISOString();
    stored.status = params.toStatus;
    stored.updatedAt = ts;

    if (params.eventType === 'STARTED') {
      stored.startedAt = ts;
      stored.startedById = params.actorUserId;
      stored.pausedAt = null;
    } else if (params.eventType === 'PAUSED') {
      stored.pausedAt = ts;
    } else if (params.eventType === 'RESUMED') {
      stored.pausedAt = null;
    } else if (params.eventType === 'COMPLETED') {
      stored.completedAt = ts;
      stored.completedById = params.actorUserId;
      stored.pausedAt = null;
      if (params.summary !== undefined) {
        stored.summary = params.summary;
      }
    } else if (params.eventType === 'CANCELLED') {
      stored.cancelledAt = ts;
      stored.cancelledById = params.actorUserId;
      stored.cancellationReason = params.cancellationReason ?? null;
    }

    const eventId = crypto.randomUUID();
    stored.events.push({
      id: eventId,
      sessionId: stored.id,
      eventType: params.eventType,
      fromStatus,
      toStatus: params.toStatus,
      actor: this.getActor(params.actorUserId),
      notes: params.notes ?? params.cancellationReason ?? params.summary ?? null,
      createdAt: ts,
    });

    const detail = this.hydrateDetail(stored);
    if (params.onBeforeCommit) {
      await params.onBeforeCommit(undefined, {
        session: detail,
        fromStatus,
        eventId,
      });
    }
    return detail;
  }

  async addObservation(params: {
    organizationId: string;
    sessionId: string;
    data: CreateSessionObservationData;
    recordedById: string;
    recordedAt: Date;
  }): Promise<SessionObservation | null> {
    const stored = this.sessions.get(params.sessionId);
    if (!stored || stored.organizationId !== params.organizationId) return null;

    const ts = params.recordedAt.toISOString();
    const obs: SessionObservation = {
      id: crypto.randomUUID(),
      sessionId: stored.id,
      observationType: params.data.observationType,
      description: params.data.description,
      referenceMetadata: params.data.referenceMetadata
        ? structuredClone(params.data.referenceMetadata)
        : null,
      recordedBy: this.getActor(params.recordedById),
      recordedAt: ts,
    };

    stored.observations.push(obs);
    stored.events.push({
      id: crypto.randomUUID(),
      sessionId: stored.id,
      eventType: 'OBSERVATION_RECORDED',
      fromStatus: null,
      toStatus: null,
      actor: this.getActor(params.recordedById),
      notes: `${params.data.observationType}: ${params.data.description.slice(0, 120)}`,
      createdAt: ts,
    });
    stored.updatedAt = ts;

    return structuredClone(obs);
  }

  async getHistory(
    organizationId: string,
    sessionId: string,
  ): Promise<{
    events: SessionEvent[];
    observations: SessionObservation[];
  } | null> {
    const stored = this.sessions.get(sessionId);
    if (!stored || stored.organizationId !== organizationId) return null;
    return {
      events: structuredClone(stored.events),
      observations: structuredClone(stored.observations),
    };
  }
}
