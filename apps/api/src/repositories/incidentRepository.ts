import {
  hasPermission,
  type ActorSummary,
  type CreateIncidentNoteData,
  type IncidentClassification,
  type IncidentDetail,
  type IncidentEvent,
  type IncidentNote,
  type IncidentNoteType,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentSummary,
  type ObservationReferenceMetadata,
  type Role,
  type SessionObservationType,
  type TeardownSessionStatus,
} from '@battery-teardown/shared';
import {
  Prisma,
  type IncidentClassification as PrismaIncidentClassification,
  type IncidentNoteType as PrismaIncidentNoteType,
  type IncidentSeverity as PrismaIncidentSeverity,
  type IncidentStatus as PrismaIncidentStatus,
} from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface ListIncidentsFilter {
  search?: string;
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  classification?: IncidentClassification;
  sessionId?: string;
  batteryPackId?: string;
  scopedUserId?: string;
}

export interface SessionLookupTarget {
  id: string;
  sessionCode: string;
  batteryPackId: string;
  assignedOperatorId: string;
  isDemo: boolean;
}

export interface ObservationLookupTarget {
  id: string;
  sessionId: string;
  observationType: SessionObservationType;
  description: string;
  session: SessionLookupTarget;
}

export interface CreateIncidentRecordInput {
  incidentCode: string;
  title: string;
  description: string;
  classification: IncidentClassification;
  severity: IncidentSeverity;
  teardownSessionId: string | null;
  sessionObservationId: string | null;
  batteryPackId: string | null;
  reporterId: string;
  isDemo: boolean;
  createdAt: Date;
  eventType: 'CREATED' | 'CREATED_FROM_OBSERVATION';
  eventDescription: string;
  eventMetadata?: Record<string, unknown> | null;
}

export interface IncidentRepository {
  list(filter: ListIncidentsFilter): Promise<IncidentSummary[]>;
  listAssignableInvestigators(): Promise<ActorSummary[]>;
  findById(id: string): Promise<IncidentDetail | null>;
  findByCode(code: string): Promise<{ id: string } | null>;
  countByObservationId(observationId: string): Promise<number>;
  findSessionForLink(sessionId: string): Promise<SessionLookupTarget | null>;
  findObservationForLink(
    sessionId: string,
    observationId: string,
  ): Promise<ObservationLookupTarget | null>;
  batteryPackExists(id: string): Promise<boolean>;
  isEligibleInvestigator(userId: string): Promise<boolean>;
  create(input: CreateIncidentRecordInput): Promise<IncidentDetail>;
  assignInvestigator(params: {
    incidentId: string;
    investigatorId: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
  }): Promise<IncidentDetail | null>;
  transitionStatus(params: {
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
  }): Promise<IncidentDetail | null>;
  addNote(params: {
    incidentId: string;
    data: CreateIncidentNoteData;
    authorId: string;
    createdAt: Date;
  }): Promise<IncidentNote | null>;
  getHistory(incidentId: string): Promise<{
    events: IncidentEvent[];
    notes: IncidentNote[];
  } | null>;
}

const actorSelect = {
  id: true,
  displayName: true,
  email: true,
} as const;

const batteryLinkSelect = {
  id: true,
  manufacturer: true,
  modelName: true,
  isDemo: true,
} as const;

const incidentDetailInclude = {
  teardownSession: {
    select: {
      id: true,
      sessionCode: true,
      status: true,
      assignedOperatorId: true,
      isDemo: true,
    },
  },
  sessionObservation: {
    include: {
      recordedBy: { select: actorSelect },
    },
  },
  batteryPack: { select: batteryLinkSelect },
  reporter: { select: actorSelect },
  assignedInvestigator: { select: actorSelect },
  acknowledgedBy: { select: actorSelect },
  resolvedBy: { select: actorSelect },
  closedBy: { select: actorSelect },
  reopenedBy: { select: actorSelect },
  notes: {
    include: { author: { select: actorSelect } },
    orderBy: { createdAt: 'asc' as const },
  },
} as const;

type PrismaIncidentDetail = Prisma.IncidentGetPayload<{
  include: typeof incidentDetailInclude;
}>;

function mapActor(u: { id: string; displayName: string; email: string }): ActorSummary {
  return { id: u.id, displayName: u.displayName, email: u.email };
}

function mapJsonRecord(val: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function mapNote(row: {
  id: string;
  incidentId: string;
  noteType: PrismaIncidentNoteType;
  description: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  author: { id: string; displayName: string; email: string };
}): IncidentNote {
  return {
    id: row.id,
    incidentId: row.incidentId,
    noteType: row.noteType as IncidentNoteType,
    description: row.description,
    metadata: mapJsonRecord(row.metadata),
    author: mapActor(row.author),
    createdAt: row.createdAt.toISOString(),
  };
}

function mapIncidentDetail(row: PrismaIncidentDetail): IncidentDetail {
  const notes = row.notes.map(mapNote);
  return {
    id: row.id,
    incidentCode: row.incidentCode,
    title: row.title,
    description: row.description,
    classification: row.classification as IncidentClassification,
    severity: row.severity as IncidentSeverity,
    status: row.status as IncidentStatus,
    teardownSessionId: row.teardownSessionId,
    teardownSession: row.teardownSession
      ? {
          id: row.teardownSession.id,
          sessionCode: row.teardownSession.sessionCode,
          status: row.teardownSession.status as TeardownSessionStatus,
          assignedOperatorId: row.teardownSession.assignedOperatorId,
          isDemo: row.teardownSession.isDemo,
        }
      : null,
    sessionObservationId: row.sessionObservationId,
    sessionObservation: row.sessionObservation
      ? {
          id: row.sessionObservation.id,
          sessionId: row.sessionObservation.sessionId,
          observationType: row.sessionObservation.observationType as SessionObservationType,
          description: row.sessionObservation.description,
          referenceMetadata:
            row.sessionObservation.referenceMetadata &&
            typeof row.sessionObservation.referenceMetadata === 'object' &&
            !Array.isArray(row.sessionObservation.referenceMetadata)
              ? (row.sessionObservation
                  .referenceMetadata as unknown as ObservationReferenceMetadata)
              : null,
          recordedBy: mapActor(row.sessionObservation.recordedBy),
          recordedAt: row.sessionObservation.recordedAt.toISOString(),
        }
      : null,
    batteryPackId: row.batteryPackId,
    batteryPack: row.batteryPack,
    reporter: mapActor(row.reporter),
    assignedInvestigator: row.assignedInvestigator ? mapActor(row.assignedInvestigator) : null,
    acknowledgedBy: row.acknowledgedBy ? mapActor(row.acknowledgedBy) : null,
    resolvedBy: row.resolvedBy ? mapActor(row.resolvedBy) : null,
    closedBy: row.closedBy ? mapActor(row.closedBy) : null,
    reopenedBy: row.reopenedBy ? mapActor(row.reopenedBy) : null,
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    reopenedAt: row.reopenedAt ? row.reopenedAt.toISOString() : null,
    resolutionSummary: row.resolutionSummary,
    reopenReason: row.reopenReason,
    isDemo: row.isDemo,
    noteCount: notes.length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    notes,
  };
}

function toSummary(detail: IncidentDetail): IncidentSummary {
  const { notes: _notes, ...summary } = detail;
  return summary;
}

export class PrismaIncidentRepository implements IncidentRepository {
  async list(filter: ListIncidentsFilter): Promise<IncidentSummary[]> {
    const andConditions: Prisma.IncidentWhereInput[] = [];

    if (filter.status) {
      andConditions.push({ status: filter.status as PrismaIncidentStatus });
    }
    if (filter.severity) {
      andConditions.push({ severity: filter.severity as PrismaIncidentSeverity });
    }
    if (filter.classification) {
      andConditions.push({
        classification: filter.classification as PrismaIncidentClassification,
      });
    }
    if (filter.sessionId) {
      andConditions.push({ teardownSessionId: filter.sessionId });
    }
    if (filter.batteryPackId) {
      andConditions.push({ batteryPackId: filter.batteryPackId });
    }
    if (filter.scopedUserId) {
      andConditions.push({
        OR: [
          { reporterId: filter.scopedUserId },
          { assignedInvestigatorId: filter.scopedUserId },
          { teardownSession: { assignedOperatorId: filter.scopedUserId } },
        ],
      });
    }
    if (filter.search) {
      andConditions.push({
        OR: [
          { incidentCode: { contains: filter.search, mode: 'insensitive' } },
          { title: { contains: filter.search, mode: 'insensitive' } },
          { description: { contains: filter.search, mode: 'insensitive' } },
          { teardownSession: { sessionCode: { contains: filter.search, mode: 'insensitive' } } },
          {
            batteryPack: {
              OR: [
                { manufacturer: { contains: filter.search, mode: 'insensitive' } },
                { modelName: { contains: filter.search, mode: 'insensitive' } },
              ],
            },
          },
        ],
      });
    }

    const rows = await prisma.incident.findMany({
      where: andConditions.length > 0 ? { AND: andConditions } : {},
      include: incidentDetailInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });

    return rows.map((row) => toSummary(mapIncidentDetail(row)));
  }

  async listAssignableInvestigators(): Promise<ActorSummary[]> {
    const rows = await prisma.user.findMany({
      where: { isActive: true },
      include: { roles: { select: { role: true } } },
      orderBy: { displayName: 'asc' },
    });

    return rows
      .filter((u) =>
        hasPermission(
          u.roles.map((r) => r.role as Role),
          'incidents:manage',
        ),
      )
      .map(mapActor);
  }

  async findById(id: string): Promise<IncidentDetail | null> {
    const row = await prisma.incident.findUnique({
      where: { id },
      include: incidentDetailInclude,
    });
    return row ? mapIncidentDetail(row) : null;
  }

  async findByCode(code: string): Promise<{ id: string } | null> {
    return prisma.incident.findUnique({
      where: { incidentCode: code },
      select: { id: true },
    });
  }

  async countByObservationId(observationId: string): Promise<number> {
    return prisma.incident.count({
      where: { sessionObservationId: observationId },
    });
  }

  async findSessionForLink(sessionId: string): Promise<SessionLookupTarget | null> {
    const row = await prisma.teardownSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sessionCode: true,
        batteryPackId: true,
        assignedOperatorId: true,
        isDemo: true,
      },
    });
    return row ?? null;
  }

  async findObservationForLink(
    sessionId: string,
    observationId: string,
  ): Promise<ObservationLookupTarget | null> {
    const row = await prisma.sessionObservation.findFirst({
      where: { id: observationId, sessionId },
      select: {
        id: true,
        sessionId: true,
        observationType: true,
        description: true,
        session: {
          select: {
            id: true,
            sessionCode: true,
            batteryPackId: true,
            assignedOperatorId: true,
            isDemo: true,
          },
        },
      },
    });

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      sessionId: row.sessionId,
      observationType: row.observationType as SessionObservationType,
      description: row.description,
      session: row.session,
    };
  }

  async batteryPackExists(id: string): Promise<boolean> {
    const row = await prisma.batteryPack.findUnique({ where: { id }, select: { id: true } });
    return Boolean(row);
  }

  async isEligibleInvestigator(userId: string): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { roles: { select: { role: true } } },
    });
    if (!user || !user.isActive) {
      return false;
    }
    return hasPermission(
      user.roles.map((r) => r.role as Role),
      'incidents:manage',
    );
  }

  async create(input: CreateIncidentRecordInput): Promise<IncidentDetail> {
    const created = await prisma.$transaction(async (tx) => {
      return tx.incident.create({
        data: {
          incidentCode: input.incidentCode,
          title: input.title,
          description: input.description,
          classification: input.classification as PrismaIncidentClassification,
          severity: input.severity as PrismaIncidentSeverity,
          status: 'OPEN',
          teardownSessionId: input.teardownSessionId,
          sessionObservationId: input.sessionObservationId,
          batteryPackId: input.batteryPackId,
          reporterId: input.reporterId,
          isDemo: input.isDemo,
          createdAt: input.createdAt,
          events: {
            create: {
              eventType: input.eventType,
              fromStatus: null,
              toStatus: 'OPEN',
              description: input.eventDescription,
              metadata: (input.eventMetadata ?? undefined) as Prisma.InputJsonValue | undefined,
              actorUserId: input.reporterId,
              createdAt: input.createdAt,
            },
          },
        },
        include: incidentDetailInclude,
      });
    });

    return mapIncidentDetail(created);
  }

  async assignInvestigator(params: {
    incidentId: string;
    investigatorId: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
  }): Promise<IncidentDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findUnique({
        where: { id: params.incidentId },
        select: {
          id: true,
          status: true,
          assignedInvestigatorId: true,
        },
      });
      if (!existing || existing.status === 'RESOLVED' || existing.status === 'CLOSED') {
        return null;
      }

      const investigator = await tx.user.findUnique({
        where: { id: params.investigatorId },
        select: actorSelect,
      });
      if (!investigator) {
        return null;
      }

      const isReassign = Boolean(existing.assignedInvestigatorId);

      await tx.incident.update({
        where: { id: params.incidentId },
        data: {
          assignedInvestigatorId: params.investigatorId,
          updatedAt: params.timestamp,
        },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: params.incidentId,
          eventType: isReassign ? 'INVESTIGATOR_REASSIGNED' : 'INVESTIGATOR_ASSIGNED',
          fromStatus: existing.status,
          toStatus: existing.status,
          description: params.notes
            ? `${isReassign ? 'Reassigned' : 'Assigned'} investigator to ${investigator.displayName}: ${params.notes}`
            : `${isReassign ? 'Reassigned' : 'Assigned'} investigator to ${investigator.displayName}.`,
          metadata: {
            previousInvestigatorId: existing.assignedInvestigatorId,
            assignedInvestigatorId: params.investigatorId,
          },
          actorUserId: params.actorUserId,
          createdAt: params.timestamp,
        },
      });

      return tx.incident.findUnique({
        where: { id: params.incidentId },
        include: incidentDetailInclude,
      });
    });

    return updated ? mapIncidentDetail(updated) : null;
  }

  async transitionStatus(params: {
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
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findUnique({
        where: { id: params.incidentId },
        select: { id: true, status: true },
      });
      if (!existing || !params.expectedFrom.includes(existing.status as IncidentStatus)) {
        return null;
      }

      const updateData: Prisma.IncidentUpdateInput = {
        status: params.toStatus as PrismaIncidentStatus,
        updatedAt: params.timestamp,
      };

      if (params.eventType === 'ACKNOWLEDGED') {
        updateData.acknowledgedAt = params.timestamp;
        updateData.acknowledgedBy = { connect: { id: params.actorUserId } };
      } else if (params.eventType === 'RESOLVED') {
        updateData.resolvedAt = params.timestamp;
        updateData.resolvedBy = { connect: { id: params.actorUserId } };
        updateData.resolutionSummary = params.resolutionSummary ?? null;
      } else if (params.eventType === 'CLOSED') {
        updateData.closedAt = params.timestamp;
        updateData.closedBy = { connect: { id: params.actorUserId } };
      } else if (params.eventType === 'REOPENED') {
        updateData.reopenedAt = params.timestamp;
        updateData.reopenedBy = { connect: { id: params.actorUserId } };
        updateData.reopenReason = params.reopenReason ?? null;
        updateData.closedAt = null;
        updateData.closedBy = { disconnect: true };
      }

      await tx.incident.update({
        where: { id: params.incidentId },
        data: updateData,
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: params.incidentId,
          eventType: params.eventType,
          fromStatus: existing.status,
          toStatus: params.toStatus as PrismaIncidentStatus,
          description: params.description,
          metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          actorUserId: params.actorUserId,
          createdAt: params.timestamp,
        },
      });

      return tx.incident.findUnique({
        where: { id: params.incidentId },
        include: incidentDetailInclude,
      });
    });

    return updated ? mapIncidentDetail(updated) : null;
  }

  async addNote(params: {
    incidentId: string;
    data: CreateIncidentNoteData;
    authorId: string;
    createdAt: Date;
  }): Promise<IncidentNote | null> {
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findUnique({
        where: { id: params.incidentId },
        select: { id: true, status: true },
      });
      if (!existing || existing.status === 'CLOSED') {
        return null;
      }

      const note = await tx.incidentNote.create({
        data: {
          incidentId: params.incidentId,
          noteType: params.data.noteType as PrismaIncidentNoteType,
          description: params.data.description,
          metadata: (params.data.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          authorId: params.authorId,
          createdAt: params.createdAt,
        },
        include: { author: { select: actorSelect } },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: params.incidentId,
          eventType: 'NOTE_ADDED',
          fromStatus: existing.status,
          toStatus: existing.status,
          description: `${params.data.noteType}: ${params.data.description.slice(0, 140)}`,
          metadata: {
            noteId: note.id,
            noteType: params.data.noteType,
          },
          actorUserId: params.authorId,
          createdAt: params.createdAt,
        },
      });

      await tx.incident.update({
        where: { id: params.incidentId },
        data: { updatedAt: params.createdAt },
      });

      return note;
    });

    return created ? mapNote(created) : null;
  }

  async getHistory(incidentId: string): Promise<{
    events: IncidentEvent[];
    notes: IncidentNote[];
  } | null> {
    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: {
        id: true,
        events: {
          include: { actor: { select: actorSelect } },
          orderBy: { createdAt: 'asc' },
        },
        notes: {
          include: { author: { select: actorSelect } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!incident) {
      return null;
    }

    return {
      events: incident.events.map((e) => ({
        id: e.id,
        incidentId: e.incidentId,
        eventType: e.eventType,
        fromStatus: e.fromStatus as IncidentStatus | null,
        toStatus: e.toStatus as IncidentStatus | null,
        description: e.description,
        metadata: mapJsonRecord(e.metadata),
        actor: mapActor(e.actor),
        createdAt: e.createdAt.toISOString(),
      })),
      notes: incident.notes.map(mapNote),
    };
  }
}

export const defaultIncidentRepository = new PrismaIncidentRepository();
