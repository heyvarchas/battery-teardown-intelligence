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
  organizationId: string;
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
  list(organizationId: string, filter: ListIncidentsFilter): Promise<IncidentSummary[]>;
  listAssignableInvestigators(organizationId: string): Promise<ActorSummary[]>;
  findById(organizationId: string, id: string): Promise<IncidentDetail | null>;
  findByCode(organizationId: string, code: string): Promise<{ id: string } | null>;
  countByObservationId(organizationId: string, observationId: string): Promise<number>;
  findSessionForLink(
    organizationId: string,
    sessionId: string,
  ): Promise<SessionLookupTarget | null>;
  findObservationForLink(
    organizationId: string,
    sessionId: string,
    observationId: string,
  ): Promise<ObservationLookupTarget | null>;
  batteryPackExists(organizationId: string, id: string): Promise<boolean>;
  isEligibleInvestigator(organizationId: string, userId: string): Promise<boolean>;
  create(input: CreateIncidentRecordInput): Promise<IncidentDetail>;
  assignInvestigator(params: {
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
  }): Promise<IncidentDetail | null>;
  transitionStatus(params: {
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
  }): Promise<IncidentDetail | null>;
  addNote(params: {
    organizationId: string;
    incidentId: string;
    data: CreateIncidentNoteData;
    authorId: string;
    createdAt: Date;
  }): Promise<IncidentNote | null>;
  getHistory(
    organizationId: string,
    incidentId: string,
  ): Promise<{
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
  async list(organizationId: string, filter: ListIncidentsFilter): Promise<IncidentSummary[]> {
    const andConditions: Prisma.IncidentWhereInput[] = [{ organizationId }];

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

  async listAssignableInvestigators(organizationId: string): Promise<ActorSummary[]> {
    const rows = await prisma.organizationMembership.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        user: { isActive: true },
      },
      include: {
        user: { select: actorSelect },
        roles: { select: { role: true } },
      },
      orderBy: { user: { displayName: 'asc' } },
    });

    return rows
      .filter((m) =>
        hasPermission(
          m.roles.map((r) => r.role as Role),
          'incidents:manage',
        ),
      )
      .map((m) => mapActor(m.user));
  }

  async findById(organizationId: string, id: string): Promise<IncidentDetail | null> {
    const row = await prisma.incident.findFirst({
      where: { id, organizationId },
      include: incidentDetailInclude,
    });
    return row ? mapIncidentDetail(row) : null;
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    return prisma.incident.findUnique({
      where: { organizationId_incidentCode: { organizationId, incidentCode: code } },
      select: { id: true },
    });
  }

  async countByObservationId(organizationId: string, observationId: string): Promise<number> {
    return prisma.incident.count({
      where: { organizationId, sessionObservationId: observationId },
    });
  }

  async findSessionForLink(
    organizationId: string,
    sessionId: string,
  ): Promise<SessionLookupTarget | null> {
    const row = await prisma.teardownSession.findFirst({
      where: { id: sessionId, organizationId },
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
    organizationId: string,
    sessionId: string,
    observationId: string,
  ): Promise<ObservationLookupTarget | null> {
    const row = await prisma.sessionObservation.findFirst({
      where: { id: observationId, sessionId, organizationId },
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

  async batteryPackExists(organizationId: string, id: string): Promise<boolean> {
    const row = await prisma.batteryPack.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    return Boolean(row);
  }

  async isEligibleInvestigator(organizationId: string, userId: string): Promise<boolean> {
    const membership = await prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      include: {
        user: { select: { isActive: true } },
        roles: { select: { role: true } },
      },
    });
    if (!membership || membership.status !== 'ACTIVE' || !membership.user.isActive) {
      return false;
    }
    return hasPermission(
      membership.roles.map((r) => r.role as Role),
      'incidents:manage',
    );
  }

  async create(input: CreateIncidentRecordInput): Promise<IncidentDetail> {
    const created = await prisma.$transaction(async (tx) => {
      return tx.incident.create({
        data: {
          organizationId: input.organizationId,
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
    return prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findFirst({
        where: { id: params.incidentId, organizationId: params.organizationId },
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
        where: {
          id_organizationId: { id: params.incidentId, organizationId: params.organizationId },
        },
        data: {
          assignedInvestigatorId: params.investigatorId,
          updatedAt: params.timestamp,
        },
      });

      const event = await tx.incidentEvent.create({
        data: {
          organizationId: params.organizationId,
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
        select: { id: true },
      });

      const row = await tx.incident.findUnique({
        where: {
          id_organizationId: { id: params.incidentId, organizationId: params.organizationId },
        },
        include: incidentDetailInclude,
      });
      if (!row) return null;
      const mapped = mapIncidentDetail(row);
      if (params.onBeforeCommit) {
        await params.onBeforeCommit(tx, {
          incident: mapped,
          previousInvestigatorId: existing.assignedInvestigatorId,
          eventId: event.id,
        });
      }
      return mapped;
    });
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
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findFirst({
        where: { id: params.incidentId, organizationId: params.organizationId },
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
        where: {
          id_organizationId: { id: params.incidentId, organizationId: params.organizationId },
        },
        data: updateData,
      });

      await tx.incidentEvent.create({
        data: {
          organizationId: params.organizationId,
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
        where: {
          id_organizationId: { id: params.incidentId, organizationId: params.organizationId },
        },
        include: incidentDetailInclude,
      });
    });

    return updated ? mapIncidentDetail(updated) : null;
  }

  async addNote(params: {
    organizationId: string;
    incidentId: string;
    data: CreateIncidentNoteData;
    authorId: string;
    createdAt: Date;
  }): Promise<IncidentNote | null> {
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findFirst({
        where: { id: params.incidentId, organizationId: params.organizationId },
        select: { id: true, status: true },
      });
      if (!existing || existing.status === 'CLOSED') {
        return null;
      }

      const note = await tx.incidentNote.create({
        data: {
          organizationId: params.organizationId,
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
          organizationId: params.organizationId,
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
        where: {
          id_organizationId: { id: params.incidentId, organizationId: params.organizationId },
        },
        data: { updatedAt: params.createdAt },
      });

      return note;
    });

    return created ? mapNote(created) : null;
  }

  async getHistory(
    organizationId: string,
    incidentId: string,
  ): Promise<{
    events: IncidentEvent[];
    notes: IncidentNote[];
  } | null> {
    const incident = await prisma.incident.findFirst({
      where: { id: incidentId, organizationId },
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
