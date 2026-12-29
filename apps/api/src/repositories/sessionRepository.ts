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
  list(filter: ListSessionsFilter): Promise<TeardownSessionSummary[]>;
  listAssignableOperators(): Promise<ActorSummary[]>;
  findById(id: string): Promise<TeardownSessionDetail | null>;
  findByCode(code: string): Promise<{ id: string } | null>;
  findProcedureVersionForEligibility(
    procedureVersionId: string,
  ): Promise<ProcedureVersionEligibilityTarget | null>;
  batteryPackExists(id: string): Promise<boolean>;
  isEligibleOperator(userId: string): Promise<boolean>;
  create(
    data: CreateTeardownSessionData,
    createdById: string,
    createdAt: Date,
  ): Promise<TeardownSessionDetail>;
  transitionStatus(params: {
    sessionId: string;
    expectedFrom: TeardownSessionStatus[];
    toStatus: TeardownSessionStatus;
    eventType: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
    summary?: string | null;
    cancellationReason?: string | null;
  }): Promise<TeardownSessionDetail | null>;
  addObservation(params: {
    sessionId: string;
    data: CreateSessionObservationData;
    recordedById: string;
    recordedAt: Date;
  }): Promise<SessionObservation | null>;
  getHistory(sessionId: string): Promise<{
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
  async list(filter: ListSessionsFilter): Promise<TeardownSessionSummary[]> {
    const where: Prisma.TeardownSessionWhereInput = {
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

  async listAssignableOperators(): Promise<ActorSummary[]> {
    const rows = await prisma.user.findMany({
      where: { isActive: true },
      include: { roles: { select: { role: true } } },
      orderBy: { displayName: 'asc' },
    });

    return rows
      .filter((u) =>
        hasPermission(
          u.roles.map((r) => r.role as Role),
          'sessions:execute',
        ),
      )
      .map(mapActor);
  }

  async findById(id: string): Promise<TeardownSessionDetail | null> {
    const row = await prisma.teardownSession.findUnique({
      where: { id },
      include: sessionDetailInclude,
    });
    return row ? mapSessionDetail(row) : null;
  }

  async findByCode(code: string): Promise<{ id: string } | null> {
    return prisma.teardownSession.findUnique({
      where: { sessionCode: code },
      select: { id: true },
    });
  }

  async findProcedureVersionForEligibility(
    procedureVersionId: string,
  ): Promise<ProcedureVersionEligibilityTarget | null> {
    const row = await prisma.procedureVersion.findUnique({
      where: { id: procedureVersionId },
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

  async batteryPackExists(id: string): Promise<boolean> {
    const row = await prisma.batteryPack.findUnique({ where: { id }, select: { id: true } });
    return Boolean(row);
  }

  async isEligibleOperator(userId: string): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { roles: { select: { role: true } } },
    });
    if (!user || !user.isActive) {
      return false;
    }
    return hasPermission(
      user.roles.map((r) => r.role as Role),
      'sessions:execute',
    );
  }

  async create(
    data: CreateTeardownSessionData,
    createdById: string,
    createdAt: Date,
  ): Promise<TeardownSessionDetail> {
    const created = await prisma.$transaction(async (tx) => {
      const session = await tx.teardownSession.create({
        data: {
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
      return session;
    });

    return mapSessionDetail(created);
  }

  async transitionStatus(params: {
    sessionId: string;
    expectedFrom: TeardownSessionStatus[];
    toStatus: TeardownSessionStatus;
    eventType: string;
    actorUserId: string;
    timestamp: Date;
    notes?: string | null;
    summary?: string | null;
    cancellationReason?: string | null;
  }): Promise<TeardownSessionDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.teardownSession.findUnique({
        where: { id: params.sessionId },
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
        where: { id: params.sessionId },
        data: updateData,
      });

      await tx.sessionEvent.create({
        data: {
          sessionId: params.sessionId,
          eventType: params.eventType,
          fromStatus: existing.status,
          toStatus: params.toStatus as PrismaSessionStatus,
          actorUserId: params.actorUserId,
          notes: params.notes ?? params.cancellationReason ?? params.summary ?? null,
          createdAt: params.timestamp,
        },
      });

      return tx.teardownSession.findUnique({
        where: { id: params.sessionId },
        include: sessionDetailInclude,
      });
    });

    return updated ? mapSessionDetail(updated) : null;
  }

  async addObservation(params: {
    sessionId: string;
    data: CreateSessionObservationData;
    recordedById: string;
    recordedAt: Date;
  }): Promise<SessionObservation | null> {
    const created = await prisma.$transaction(async (tx) => {
      const obs = await tx.sessionObservation.create({
        data: {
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
        where: { id: params.sessionId },
        data: { updatedAt: params.recordedAt },
      });

      return obs;
    });

    return mapObservation(created);
  }

  async getHistory(sessionId: string): Promise<{
    events: SessionEvent[];
    observations: SessionObservation[];
  } | null> {
    const session = await prisma.teardownSession.findUnique({
      where: { id: sessionId },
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
