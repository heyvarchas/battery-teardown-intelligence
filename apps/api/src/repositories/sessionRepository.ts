import {
  hasPermission,
  type ActorSummary,
  type ContentOrigin,
  type CreateSessionObservationData,
  type CreateTeardownSessionData,
  type ObservationReferenceMetadata,
  type ProcedureReview,
  type ProcedureSourceReference,
  type ProcedureStatus,
  type ProcedureStep,
  type ProcedureVersion,
  type ReviewDecision,
  type Role,
  type SessionEvent,
  type SessionObservation,
  type SessionObservationType,
  type TeardownSessionDetail,
  type TeardownSessionStatus,
  type TeardownSessionSummary,
} from '@battery-teardown/shared';
import {
  Prisma,
  type SessionObservationType as PrismaObservationType,
  type TeardownSessionStatus as PrismaSessionStatus,
} from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface ListSessionsFilter {
  search?: string;
  status?: TeardownSessionStatus;
  assignedOperatorId?: string;
}

export interface ProcedureVersionEligibilityTarget {
  procedure: { id: string; isArchived: boolean };
  version: ProcedureVersion;
}

export interface SessionRepository {
  list(organizationId: string, filter: ListSessionsFilter): Promise<TeardownSessionSummary[]>;
  listAssignableOperators(organizationId: string): Promise<ActorSummary[]>;
  findById(organizationId: string, id: string): Promise<TeardownSessionDetail | null>;
  findByCode(organizationId: string, code: string): Promise<{ id: string } | null>;
  findProcedureVersionForEligibility(
    organizationId: string,
    procedureVersionId: string,
  ): Promise<ProcedureVersionEligibilityTarget | null>;
  batteryPackExists(organizationId: string, id: string): Promise<boolean>;
  isEligibleOperator(organizationId: string, userId: string): Promise<boolean>;
  create(
    organizationId: string,
    data: CreateTeardownSessionData,
    createdById: string,
    createdAt: Date,
    onBeforeCommit?: (tx: unknown, created: TeardownSessionDetail) => Promise<void>,
  ): Promise<TeardownSessionDetail>;
  reassignOperator(params: {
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
  }): Promise<TeardownSessionDetail | null>;
  transitionStatus(params: {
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
  }): Promise<TeardownSessionDetail | null>;
  addObservation(params: {
    organizationId: string;
    sessionId: string;
    data: CreateSessionObservationData;
    recordedById: string;
    recordedAt: Date;
  }): Promise<SessionObservation | null>;
  getHistory(
    organizationId: string,
    sessionId: string,
  ): Promise<{
    events: SessionEvent[];
    observations: SessionObservation[];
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

const sessionDetailInclude = {
  batteryPack: { select: batteryLinkSelect },
  procedureVersion: {
    include: {
      procedure: {
        select: { id: true, code: true, title: true, isArchived: true, isDemo: true },
      },
      approvedBy: { select: actorSelect },
    },
  },
  assignedOperator: { select: actorSelect },
  createdBy: { select: actorSelect },
  startedBy: { select: actorSelect },
  completedBy: { select: actorSelect },
  cancelledBy: { select: actorSelect },
  observations: {
    include: { recordedBy: { select: actorSelect } },
    orderBy: { recordedAt: 'asc' as const },
  },
} as const;

type PrismaSessionDetail = Prisma.TeardownSessionGetPayload<{
  include: typeof sessionDetailInclude;
}>;

function mapActor(u: { id: string; displayName: string; email: string }): ActorSummary {
  return { id: u.id, displayName: u.displayName, email: u.email };
}

function mapObservation(row: {
  id: string;
  sessionId: string;
  observationType: PrismaObservationType;
  description: string;
  referenceMetadata: Prisma.JsonValue | null;
  recordedAt: Date;
  recordedBy: { id: string; displayName: string; email: string };
}): SessionObservation {
  return {
    id: row.id,
    sessionId: row.sessionId,
    observationType: row.observationType as SessionObservationType,
    description: row.description,
    referenceMetadata:
      row.referenceMetadata &&
      typeof row.referenceMetadata === 'object' &&
      !Array.isArray(row.referenceMetadata)
        ? (row.referenceMetadata as unknown as ObservationReferenceMetadata)
        : null,
    recordedBy: mapActor(row.recordedBy),
    recordedAt: row.recordedAt.toISOString(),
  };
}

function mapSessionDetail(row: PrismaSessionDetail): TeardownSessionDetail {
  const observations = row.observations.map(mapObservation);
  return {
    id: row.id,
    sessionCode: row.sessionCode,
    batteryPackId: row.batteryPackId,
    batteryPack: row.batteryPack,
    procedureVersionId: row.procedureVersionId,
    procedureVersion: {
      id: row.procedureVersion.id,
      procedureId: row.procedureVersion.procedureId,
      procedureCode: row.procedureVersion.procedure.code,
      procedureTitle: row.procedureVersion.procedure.title,
      procedureIsArchived: row.procedureVersion.procedure.isArchived,
      procedureIsDemo: row.procedureVersion.procedure.isDemo,
      versionNumber: row.procedureVersion.versionNumber,
      status: row.procedureVersion.status as ProcedureStatus,
      scope: row.procedureVersion.scope,
      steps: row.procedureVersion.steps as unknown as ProcedureStep[],
      sourceReferences: row.procedureVersion
        .sourceReferences as unknown as ProcedureSourceReference[],
      contentHash: row.procedureVersion.contentHash,
      approvedAt: row.procedureVersion.approvedAt
        ? row.procedureVersion.approvedAt.toISOString()
        : null,
      approvedBy: row.procedureVersion.approvedBy
        ? mapActor(row.procedureVersion.approvedBy)
        : null,
    },
    status: row.status as TeardownSessionStatus,
    assignedOperator: mapActor(row.assignedOperator),
    createdBy: mapActor(row.createdBy),
    startedBy: row.startedBy ? mapActor(row.startedBy) : null,
    completedBy: row.completedBy ? mapActor(row.completedBy) : null,
    cancelledBy: row.cancelledBy ? mapActor(row.cancelledBy) : null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    summary: row.summary,
    cancellationReason: row.cancellationReason,
    isDemo: row.isDemo,
    observationCount: observations.length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    observations,
  };
}

function toSummary(detail: TeardownSessionDetail): TeardownSessionSummary {
  const { observations: _obs, ...summary } = detail;
  return summary;
}

export class PrismaSessionRepository implements SessionRepository {
  async list(
    organizationId: string,
    filter: ListSessionsFilter,
  ): Promise<TeardownSessionSummary[]> {
    const where: Prisma.TeardownSessionWhereInput = {
      organizationId,
      ...(filter.status ? { status: filter.status as PrismaSessionStatus } : {}),
      ...(filter.assignedOperatorId ? { assignedOperatorId: filter.assignedOperatorId } : {}),
      ...(filter.search
        ? {
            OR: [
              { sessionCode: { contains: filter.search, mode: 'insensitive' } },
              {
                batteryPack: {
                  OR: [
                    { manufacturer: { contains: filter.search, mode: 'insensitive' } },
                    { modelName: { contains: filter.search, mode: 'insensitive' } },
                  ],
                },
              },
              {
                procedureVersion: {
                  procedure: {
                    OR: [
                      { code: { contains: filter.search, mode: 'insensitive' } },
                      { title: { contains: filter.search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };

    const rows = await prisma.teardownSession.findMany({
      where,
      include: sessionDetailInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });

    return rows.map((row) => toSummary(mapSessionDetail(row)));
  }

  async listAssignableOperators(organizationId: string): Promise<ActorSummary[]> {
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
          'sessions:execute',
        ),
      )
      .map((m) => mapActor(m.user));
  }

  async findById(organizationId: string, id: string): Promise<TeardownSessionDetail | null> {
    const row = await prisma.teardownSession.findFirst({
      where: { id, organizationId },
      include: sessionDetailInclude,
    });
    return row ? mapSessionDetail(row) : null;
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    return prisma.teardownSession.findUnique({
      where: { organizationId_sessionCode: { organizationId, sessionCode: code } },
      select: { id: true },
    });
  }

  async findProcedureVersionForEligibility(
    organizationId: string,
    procedureVersionId: string,
  ): Promise<ProcedureVersionEligibilityTarget | null> {
    const row = await prisma.procedureVersion.findFirst({
      where: { id: procedureVersionId, organizationId },
      include: {
        procedure: { select: { id: true, isArchived: true } },
        author: { select: actorSelect },
        submittedBy: { select: actorSelect },
        approvedBy: { select: actorSelect },
        rejectedBy: { select: actorSelect },
        reviews: {
          include: { reviewer: { select: actorSelect } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!row) {
      return null;
    }

    const reviews: ProcedureReview[] = row.reviews.map((rev) => ({
      id: rev.id,
      procedureVersionId: rev.procedureVersionId,
      reviewer: mapActor(rev.reviewer),
      decision: rev.decision as ReviewDecision,
      comments: rev.comments,
      verifiedContentHash: rev.verifiedContentHash,
      createdAt: rev.createdAt.toISOString(),
    }));

    const version: ProcedureVersion = {
      id: row.id,
      procedureId: row.procedureId,
      versionNumber: row.versionNumber,
      status: row.status as ProcedureStatus,
      scope: row.scope,
      steps: row.steps as unknown as ProcedureStep[],
      sourceReferences: row.sourceReferences as unknown as ProcedureSourceReference[],
      changeSummary: row.changeSummary,
      contentOrigin: row.contentOrigin as ContentOrigin,
      isAiGenerated: row.isAiGenerated,
      contentHash: row.contentHash,
      author: mapActor(row.author),
      submittedBy: row.submittedBy ? mapActor(row.submittedBy) : null,
      approvedBy: row.approvedBy ? mapActor(row.approvedBy) : null,
      rejectedBy: row.rejectedBy ? mapActor(row.rejectedBy) : null,
      submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
      rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      reviews,
    };

    return {
      procedure: row.procedure,
      version,
    };
  }

  async batteryPackExists(organizationId: string, id: string): Promise<boolean> {
    const row = await prisma.batteryPack.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    return Boolean(row);
  }

  async isEligibleOperator(organizationId: string, userId: string): Promise<boolean> {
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
      'sessions:execute',
    );
  }

  async create(
    organizationId: string,
    data: CreateTeardownSessionData,
    createdById: string,
    createdAt: Date,
    onBeforeCommit?: (tx: unknown, created: TeardownSessionDetail) => Promise<void>,
  ): Promise<TeardownSessionDetail> {
    return prisma.$transaction(async (tx) => {
      const session = await tx.teardownSession.create({
        data: {
          organizationId,
          sessionCode: data.sessionCode,
          batteryPackId: data.batteryPackId,
          procedureVersionId: data.procedureVersionId,
          assignedOperatorId: data.assignedOperatorId,
          createdById,
          status: 'PLANNED',
          summary: data.summary ?? null,
          isDemo: data.isDemo,
          createdAt,
          events: {
            create: {
              eventType: 'CREATED',
              fromStatus: null,
              toStatus: 'PLANNED',
              actorUserId: createdById,
              notes: data.summary ?? null,
              createdAt,
            },
          },
        },
        include: sessionDetailInclude,
      });
      const mapped = mapSessionDetail(session);
      if (onBeforeCommit) {
        await onBeforeCommit(tx, mapped);
      }
      return mapped;
    });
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
    return prisma.$transaction(async (tx) => {
      const existing = await tx.teardownSession.findFirst({
        where: { id: params.sessionId, organizationId: params.organizationId },
        select: { id: true, status: true, assignedOperatorId: true },
      });
      if (!existing || existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
        return null;
      }

      const operator = await tx.user.findUnique({
        where: { id: params.operatorId },
        select: actorSelect,
      });
      if (!operator) {
        return null;
      }

      await tx.teardownSession.update({
        where: {
          id_organizationId: { id: params.sessionId, organizationId: params.organizationId },
        },
        data: {
          assignedOperatorId: params.operatorId,
          updatedAt: params.timestamp,
        },
      });

      const event = await tx.sessionEvent.create({
        data: {
          organizationId: params.organizationId,
          sessionId: params.sessionId,
          eventType: 'OPERATOR_REASSIGNED',
          fromStatus: existing.status,
          toStatus: existing.status,
          actorUserId: params.actorUserId,
          notes: params.notes
            ? `Reassigned operator to ${operator.displayName}: ${params.notes}`
            : `Reassigned operator to ${operator.displayName}.`,
          createdAt: params.timestamp,
        },
        select: { id: true },
      });

      const row = await tx.teardownSession.findUnique({
        where: {
          id_organizationId: { id: params.sessionId, organizationId: params.organizationId },
        },
        include: sessionDetailInclude,
      });
      if (!row) return null;
      const mapped = mapSessionDetail(row);
      if (params.onBeforeCommit) {
        await params.onBeforeCommit(tx, {
          session: mapped,
          previousOperatorId: existing.assignedOperatorId,
          eventId: event.id,
        });
      }
      return mapped;
    });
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
    return prisma.$transaction(async (tx) => {
      const existing = await tx.teardownSession.findFirst({
        where: { id: params.sessionId, organizationId: params.organizationId },
        select: { id: true, status: true },
      });
      if (!existing) {
        return null;
      }

      if (!params.expectedFrom.includes(existing.status as TeardownSessionStatus)) {
        return null;
      }

      const updateData: Prisma.TeardownSessionUpdateInput = {
        status: params.toStatus as PrismaSessionStatus,
        updatedAt: params.timestamp,
      };

      if (params.eventType === 'STARTED') {
        updateData.startedAt = params.timestamp;
        updateData.startedBy = { connect: { id: params.actorUserId } };
        updateData.pausedAt = null;
      } else if (params.eventType === 'PAUSED') {
        updateData.pausedAt = params.timestamp;
      } else if (params.eventType === 'RESUMED') {
        updateData.pausedAt = null;
      } else if (params.eventType === 'COMPLETED') {
        updateData.completedAt = params.timestamp;
        updateData.completedBy = { connect: { id: params.actorUserId } };
        updateData.pausedAt = null;
        if (params.summary !== undefined) {
          updateData.summary = params.summary;
        }
      } else if (params.eventType === 'CANCELLED') {
        updateData.cancelledAt = params.timestamp;
        updateData.cancelledBy = { connect: { id: params.actorUserId } };
        updateData.cancellationReason = params.cancellationReason ?? null;
      }

      await tx.teardownSession.update({
        where: {
          id_organizationId: { id: params.sessionId, organizationId: params.organizationId },
        },
        data: updateData,
      });

      const event = await tx.sessionEvent.create({
        data: {
          organizationId: params.organizationId,
          sessionId: params.sessionId,
          eventType: params.eventType,
          fromStatus: existing.status,
          toStatus: params.toStatus as PrismaSessionStatus,
          actorUserId: params.actorUserId,
          notes: params.notes ?? params.cancellationReason ?? params.summary ?? null,
          createdAt: params.timestamp,
        },
        select: { id: true },
      });

      const row = await tx.teardownSession.findUnique({
        where: {
          id_organizationId: { id: params.sessionId, organizationId: params.organizationId },
        },
        include: sessionDetailInclude,
      });
      if (!row) return null;
      const mapped = mapSessionDetail(row);
      if (params.onBeforeCommit) {
        await params.onBeforeCommit(tx, {
          session: mapped,
          fromStatus: existing.status as TeardownSessionStatus,
          eventId: event.id,
        });
      }
      return mapped;
    });
  }

  async addObservation(params: {
    organizationId: string;
    sessionId: string;
    data: CreateSessionObservationData;
    recordedById: string;
    recordedAt: Date;
  }): Promise<SessionObservation | null> {
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.teardownSession.findFirst({
        where: { id: params.sessionId, organizationId: params.organizationId },
        select: { id: true },
      });
      if (!existing) return null;

      const obs = await tx.sessionObservation.create({
        data: {
          organizationId: params.organizationId,
          sessionId: params.sessionId,
          observationType: params.data.observationType as PrismaObservationType,
          description: params.data.description,
          referenceMetadata: (params.data.referenceMetadata ?? undefined) as
            Prisma.InputJsonValue | undefined,
          recordedById: params.recordedById,
          recordedAt: params.recordedAt,
        },
        include: { recordedBy: { select: actorSelect } },
      });

      await tx.sessionEvent.create({
        data: {
          organizationId: params.organizationId,
          sessionId: params.sessionId,
          eventType: 'OBSERVATION_RECORDED',
          fromStatus: null,
          toStatus: null,
          actorUserId: params.recordedById,
          notes: `${params.data.observationType}: ${params.data.description.slice(0, 120)}`,
          createdAt: params.recordedAt,
        },
      });

      await tx.teardownSession.update({
        where: {
          id_organizationId: { id: params.sessionId, organizationId: params.organizationId },
        },
        data: { updatedAt: params.recordedAt },
      });

      return obs;
    });

    return created ? mapObservation(created) : null;
  }

  async getHistory(
    organizationId: string,
    sessionId: string,
  ): Promise<{
    events: SessionEvent[];
    observations: SessionObservation[];
  } | null> {
    const session = await prisma.teardownSession.findFirst({
      where: { id: sessionId, organizationId },
      select: {
        id: true,
        events: {
          include: { actor: { select: actorSelect } },
          orderBy: { createdAt: 'asc' },
        },
        observations: {
          include: { recordedBy: { select: actorSelect } },
          orderBy: { recordedAt: 'asc' },
        },
      },
    });

    if (!session) {
      return null;
    }

    return {
      events: session.events.map((e) => ({
        id: e.id,
        sessionId: e.sessionId,
        eventType: e.eventType,
        fromStatus: e.fromStatus as TeardownSessionStatus | null,
        toStatus: e.toStatus as TeardownSessionStatus | null,
        actor: mapActor(e.actor),
        notes: e.notes,
        createdAt: e.createdAt.toISOString(),
      })),
      observations: session.observations.map(mapObservation),
    };
  }
}

export const defaultSessionRepository = new PrismaSessionRepository();
