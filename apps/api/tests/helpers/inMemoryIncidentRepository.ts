import crypto from 'node:crypto';

import {
  hasPermission,
  type ActorSummary,
  type CreateIncidentNoteData,
  type IncidentClassification,
  type IncidentDetail,
  type IncidentEvent,
  type IncidentNote,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentSummary,
} from '@battery-teardown/shared';

import type {
  CreateIncidentRecordInput,
  IncidentRepository,
  ListIncidentsFilter,
  ObservationLookupTarget,
  SessionLookupTarget,
} from '../../src/repositories/incidentRepository.js';
import type { InMemorySessionRepository } from './inMemorySessionRepository.js';
import type { InMemoryAuthRepository, InMemoryBatteryRepository } from './inMemoryStores.js';

export interface StoredIncident {
  id: string;
  organizationId: string;
  incidentCode: string;
  title: string;
  description: string;
  classification: IncidentClassification;
  severity: IncidentSeverity;
  status: IncidentStatus;
  teardownSessionId: string | null;
  sessionObservationId: string | null;
  batteryPackId: string | null;
  reporterId: string;
  assignedInvestigatorId: string | null;
  acknowledgedById: string | null;
  resolvedById: string | null;
  closedById: string | null;
  reopenedById: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  reopenedAt: string | null;
  resolutionSummary: string | null;
  reopenReason: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  notes: IncidentNote[];
  events: IncidentEvent[];
}

export class InMemoryIncidentRepository implements IncidentRepository {
  public readonly incidents = new Map<string, StoredIncident>();
  private readonly authRepo: InMemoryAuthRepository;
  private readonly batteryRepo: InMemoryBatteryRepository;
  private readonly sessionRepo: InMemorySessionRepository;

  constructor(
    authRepo: InMemoryAuthRepository,
    batteryRepo: InMemoryBatteryRepository,
    sessionRepo: InMemorySessionRepository,
  ) {
    this.authRepo = authRepo;
    this.batteryRepo = batteryRepo;
    this.sessionRepo = sessionRepo;
  }

  private getActor(userId: string): ActorSummary {
    const u = this.authRepo.users.get(userId);
    if (!u) {
      throw new Error(`Test user ${userId} not found`);
    }
    return { id: u.id, displayName: u.displayName, email: u.email };
  }

  private hydrateDetail(stored: StoredIncident): IncidentDetail {
    const battery = stored.batteryPackId
      ? (this.batteryRepo.records.get(stored.batteryPackId) ?? null)
      : null;

    const session = stored.teardownSessionId
      ? (this.sessionRepo.sessions.get(stored.teardownSessionId) ?? null)
      : null;

    const observation =
      session && stored.sessionObservationId
        ? (session.observations.find((o) => o.id === stored.sessionObservationId) ?? null)
        : null;

    return {
      id: stored.id,
      incidentCode: stored.incidentCode,
      title: stored.title,
      description: stored.description,
      classification: stored.classification,
      severity: stored.severity,
      status: stored.status,
      teardownSessionId: stored.teardownSessionId,
      teardownSession: session
        ? {
            id: session.id,
            sessionCode: session.sessionCode,
            status: session.status,
            assignedOperatorId: session.assignedOperatorId,
            isDemo: session.isDemo,
          }
        : null,
      sessionObservationId: stored.sessionObservationId,
      sessionObservation: observation
        ? {
            id: observation.id,
            sessionId: observation.sessionId,
            observationType: observation.observationType,
            description: observation.description,
            referenceMetadata: observation.referenceMetadata
              ? structuredClone(observation.referenceMetadata)
              : null,
            recordedBy: structuredClone(observation.recordedBy),
            recordedAt: observation.recordedAt,
          }
        : null,
      batteryPackId: stored.batteryPackId,
      batteryPack: battery
        ? {
            id: battery.id,
            manufacturer: battery.manufacturer,
            modelName: battery.modelName,
            isDemo: battery.isDemo,
          }
        : null,
      reporter: this.getActor(stored.reporterId),
      assignedInvestigator: stored.assignedInvestigatorId
        ? this.getActor(stored.assignedInvestigatorId)
        : null,
      acknowledgedBy: stored.acknowledgedById ? this.getActor(stored.acknowledgedById) : null,
      resolvedBy: stored.resolvedById ? this.getActor(stored.resolvedById) : null,
      closedBy: stored.closedById ? this.getActor(stored.closedById) : null,
      reopenedBy: stored.reopenedById ? this.getActor(stored.reopenedById) : null,
      acknowledgedAt: stored.acknowledgedAt,
      resolvedAt: stored.resolvedAt,
      closedAt: stored.closedAt,
      reopenedAt: stored.reopenedAt,
      resolutionSummary: stored.resolutionSummary,
      reopenReason: stored.reopenReason,
      isDemo: stored.isDemo,
      noteCount: stored.notes.length,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
      notes: structuredClone(stored.notes),
    };
  }

  private toSummary(detail: IncidentDetail): IncidentSummary {
    const { notes: _notes, ...summary } = detail;
    return summary;
  }

  async list(organizationId: string, filter: ListIncidentsFilter): Promise<IncidentSummary[]> {
    const results: IncidentSummary[] = [];

    for (const stored of this.incidents.values()) {
      if (stored.organizationId !== organizationId) continue;
      if (filter.status && stored.status !== filter.status) continue;
      if (filter.severity && stored.severity !== filter.severity) continue;
      if (filter.classification && stored.classification !== filter.classification) continue;
      if (filter.sessionId && stored.teardownSessionId !== filter.sessionId) continue;
      if (filter.batteryPackId && stored.batteryPackId !== filter.batteryPackId) continue;

      const detail = this.hydrateDetail(stored);

      if (filter.scopedUserId) {
        const permitted =
          detail.reporter.id === filter.scopedUserId ||
          detail.assignedInvestigator?.id === filter.scopedUserId ||
          detail.teardownSession?.assignedOperatorId === filter.scopedUserId;
        if (!permitted) continue;
      }

      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hit =
          detail.incidentCode.toLowerCase().includes(q) ||
          detail.title.toLowerCase().includes(q) ||
          detail.description.toLowerCase().includes(q) ||
          (detail.teardownSession?.sessionCode.toLowerCase().includes(q) ?? false) ||
          (detail.batteryPack?.manufacturer.toLowerCase().includes(q) ?? false) ||
          (detail.batteryPack?.modelName.toLowerCase().includes(q) ?? false);
        if (!hit) continue;
      }

      results.push(this.toSummary(detail));
    }

    results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return results;
  }

  async listAssignableInvestigators(organizationId: string): Promise<ActorSummary[]> {
    const list: ActorSummary[] = [];
    for (const u of this.authRepo.users.values()) {
      if (!u.isActive) continue;
      const roles = this.authRepo.getUserRolesInOrganization(organizationId, u.id);
      if (hasPermission(roles, 'incidents:manage')) {
        list.push({ id: u.id, displayName: u.displayName, email: u.email });
      }
    }
    list.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return list;
  }

  async findById(organizationId: string, id: string): Promise<IncidentDetail | null> {
    const stored = this.incidents.get(id);
    if (!stored || stored.organizationId !== organizationId) return null;
    return this.hydrateDetail(stored);
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    for (const inc of this.incidents.values()) {
      if (inc.organizationId === organizationId && inc.incidentCode === code) {
        return { id: inc.id };
      }
    }
    return null;
  }

  async countByObservationId(organizationId: string, observationId: string): Promise<number> {
    let count = 0;
    for (const inc of this.incidents.values()) {
      if (inc.organizationId === organizationId && inc.sessionObservationId === observationId) {
        count += 1;
      }
    }
    return count;
  }

  async findSessionForLink(
    organizationId: string,
    sessionId: string,
  ): Promise<SessionLookupTarget | null> {
    const s = this.sessionRepo.sessions.get(sessionId);
    if (!s || s.organizationId !== organizationId) return null;
    return {
      id: s.id,
      sessionCode: s.sessionCode,
      batteryPackId: s.batteryPackId,
      assignedOperatorId: s.assignedOperatorId,
      isDemo: s.isDemo,
    };
  }

  async findObservationForLink(
    organizationId: string,
    sessionId: string,
    observationId: string,
  ): Promise<ObservationLookupTarget | null> {
    const s = this.sessionRepo.sessions.get(sessionId);
    if (!s || s.organizationId !== organizationId) return null;
    const obs = s.observations.find((o) => o.id === observationId);
    if (!obs) return null;
    return {
      id: obs.id,
      sessionId: s.id,
      observationType: obs.observationType,
      description: obs.description,
      session: {
        id: s.id,
        sessionCode: s.sessionCode,
        batteryPackId: s.batteryPackId,
        assignedOperatorId: s.assignedOperatorId,
        isDemo: s.isDemo,
      },
    };
  }

  async batteryPackExists(organizationId: string, id: string): Promise<boolean> {
    return (
      this.batteryRepo.records.has(id) && this.batteryRepo.orgByBatteryId.get(id) === organizationId
    );
  }

  async isEligibleInvestigator(organizationId: string, userId: string): Promise<boolean> {
    const u = this.authRepo.users.get(userId);
    if (!u || !u.isActive) return false;
    const roles = this.authRepo.getUserRolesInOrganization(organizationId, userId);
    return hasPermission(roles, 'incidents:manage');
  }

  async create(input: CreateIncidentRecordInput): Promise<IncidentDetail> {
    const id = crypto.randomUUID();
    const ts = input.createdAt.toISOString();

    const stored: StoredIncident = {
      id,
      organizationId: input.organizationId,
      incidentCode: input.incidentCode,
      title: input.title,
      description: input.description,
      classification: input.classification,
      severity: input.severity,
      status: 'OPEN',
      teardownSessionId: input.teardownSessionId,
      sessionObservationId: input.sessionObservationId,
      batteryPackId: input.batteryPackId,
      reporterId: input.reporterId,
      assignedInvestigatorId: null,
      acknowledgedById: null,
      resolvedById: null,
      closedById: null,
      reopenedById: null,
      acknowledgedAt: null,
      resolvedAt: null,
      closedAt: null,
      reopenedAt: null,
      resolutionSummary: null,
      reopenReason: null,
      isDemo: input.isDemo,
      createdAt: ts,
      updatedAt: ts,
      notes: [],
      events: [
        {
          id: crypto.randomUUID(),
          incidentId: id,
          eventType: input.eventType,
          fromStatus: null,
          toStatus: 'OPEN',
          description: input.eventDescription,
          metadata: input.eventMetadata ? structuredClone(input.eventMetadata) : null,
          actor: this.getActor(input.reporterId),
          createdAt: ts,
        },
      ],
    };

    this.incidents.set(id, stored);
    return this.hydrateDetail(stored);
  }

  async assignInvestigator(params: {
    organizationId: string;
    incidentId: string;
    investigatorId: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
    onBeforeCommit?: (
      tx: unknown,
      payload: {
        incident: IncidentDetail;
        previousInvestigatorId: string | null;
        eventId: string;
      },
    ) => Promise<void>;
  }): Promise<IncidentDetail | null> {
    const stored = this.incidents.get(params.incidentId);
    if (
      !stored ||
      stored.organizationId !== params.organizationId ||
      stored.status === 'RESOLVED' ||
      stored.status === 'CLOSED'
    ) {
      return null;
    }

    const investigator = this.getActor(params.investigatorId);
    const previousId = stored.assignedInvestigatorId;
    const isReassign = Boolean(previousId);
    const ts = params.timestamp.toISOString();
    const eventId = crypto.randomUUID();

    stored.assignedInvestigatorId = params.investigatorId;
    stored.updatedAt = ts;
    stored.events.push({
      id: eventId,
      incidentId: stored.id,
      eventType: isReassign ? 'INVESTIGATOR_REASSIGNED' : 'INVESTIGATOR_ASSIGNED',
      fromStatus: stored.status,
      toStatus: stored.status,
      description: params.notes
        ? `${isReassign ? 'Reassigned' : 'Assigned'} investigator to ${investigator.displayName}: ${params.notes}`
        : `${isReassign ? 'Reassigned' : 'Assigned'} investigator to ${investigator.displayName}.`,
      metadata: {
        previousInvestigatorId: previousId,
        assignedInvestigatorId: params.investigatorId,
      },
      actor: this.getActor(params.actorUserId),
      createdAt: ts,
    });

    const detail = this.hydrateDetail(stored);
    if (params.onBeforeCommit) {
      await params.onBeforeCommit(undefined, {
        incident: detail,
        previousInvestigatorId: previousId,
        eventId,
      });
    }
    return detail;
  }

  async transitionStatus(params: {
    organizationId: string;
    incidentId: string;
    expectedFrom: IncidentStatus[];
    toStatus: IncidentStatus;
    eventType: string;
    description: string;
    actorUserId: string;
    timestamp: Date;
    metadata?: Record<string, unknown> | null;
    resolutionSummary?: string | null;
    reopenReason?: string | null;
  }): Promise<IncidentDetail | null> {
    const stored = this.incidents.get(params.incidentId);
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

    if (params.eventType === 'ACKNOWLEDGED') {
      stored.acknowledgedAt = ts;
      stored.acknowledgedById = params.actorUserId;
    } else if (params.eventType === 'RESOLVED') {
      stored.resolvedAt = ts;
      stored.resolvedById = params.actorUserId;
      stored.resolutionSummary = params.resolutionSummary ?? null;
    } else if (params.eventType === 'CLOSED') {
      stored.closedAt = ts;
      stored.closedById = params.actorUserId;
    } else if (params.eventType === 'REOPENED') {
      stored.reopenedAt = ts;
      stored.reopenedById = params.actorUserId;
      stored.reopenReason = params.reopenReason ?? null;
      stored.closedAt = null;
      stored.closedById = null;
    }

    stored.events.push({
      id: crypto.randomUUID(),
      incidentId: stored.id,
      eventType: params.eventType,
      fromStatus,
      toStatus: params.toStatus,
      description: params.description,
      metadata: params.metadata ? structuredClone(params.metadata) : null,
      actor: this.getActor(params.actorUserId),
      createdAt: ts,
    });

    return this.hydrateDetail(stored);
  }

  async addNote(params: {
    organizationId: string;
    incidentId: string;
    data: CreateIncidentNoteData;
    authorId: string;
    createdAt: Date;
  }): Promise<IncidentNote | null> {
    const stored = this.incidents.get(params.incidentId);
    if (!stored || stored.organizationId !== params.organizationId || stored.status === 'CLOSED') {
      return null;
    }

    const ts = params.createdAt.toISOString();
    const note: IncidentNote = {
      id: crypto.randomUUID(),
      incidentId: stored.id,
      noteType: params.data.noteType,
      description: params.data.description,
      metadata: params.data.metadata ? structuredClone(params.data.metadata) : null,
      author: this.getActor(params.authorId),
      createdAt: ts,
    };

    stored.notes.push(note);
    stored.events.push({
      id: crypto.randomUUID(),
      incidentId: stored.id,
      eventType: 'NOTE_ADDED',
      fromStatus: stored.status,
      toStatus: stored.status,
      description: `${params.data.noteType}: ${params.data.description.slice(0, 140)}`,
      metadata: { noteId: note.id, noteType: params.data.noteType },
      actor: this.getActor(params.authorId),
      createdAt: ts,
    });
    stored.updatedAt = ts;

    return structuredClone(note);
  }

  async getHistory(
    organizationId: string,
    incidentId: string,
  ): Promise<{
    events: IncidentEvent[];
    notes: IncidentNote[];
  } | null> {
    const stored = this.incidents.get(incidentId);
    if (!stored || stored.organizationId !== organizationId) return null;
    return {
      events: structuredClone(stored.events),
      notes: structuredClone(stored.notes),
    };
  }
}
