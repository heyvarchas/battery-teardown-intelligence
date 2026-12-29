import crypto from 'node:crypto';

import type {
  ActorSummary,
  BatteryLinkSummary,
  ContentOrigin,
  CreateProcedureData,
  CreateProcedureVersionData,
  ProcedureDetail,
  ProcedureReview,
  ProcedureSourceReference,
  ProcedureStatus,
  ProcedureStep,
  ProcedureSummary,
  ProcedureVersion,
  ReviewDecision,
  UpdateProcedureDraftData,
} from '@battery-teardown/shared';
import {
  Prisma,
  type ContentOrigin as PrismaContentOrigin,
  type ProcedureLifecycleStatus as PrismaProcedureStatus,
  type ReviewDecision as PrismaReviewDecision,
} from '@prisma/client';

import { prisma } from '../db/prisma.js';
import { computeProcedureVersionHash } from '../procedures/integrity.js';

export interface ListProceduresFilter {
  search?: string;
  status?: ProcedureStatus;
  includeArchived?: boolean;
}

export interface ReviewQueueRecord {
  procedure: {
    id: string;
    code: string;
    title: string;
    batteryPack: BatteryLinkSummary | null;
    batteryModelLabel: string | null;
    isDemo: boolean;
  };
  version: ProcedureVersion;
}

export interface ProcedureRepository {
  list(organizationId: string, filter: ListProceduresFilter): Promise<ProcedureSummary[]>;
  listApprovedCandidates(organizationId: string, search?: string): Promise<ProcedureDetail[]>;
  listReviewQueue(organizationId: string): Promise<ReviewQueueRecord[]>;
  findById(organizationId: string, id: string): Promise<ProcedureDetail | null>;
  findByCode(organizationId: string, code: string): Promise<{ id: string } | null>;
  batteryPackExists(organizationId: string, id: string): Promise<boolean>;
  createProcedure(
    organizationId: string,
    data: CreateProcedureData,
    authorId: string,
  ): Promise<ProcedureDetail>;
  updateDraftVersion(
    organizationId: string,
    procedureId: string,
    versionId: string,
    data: UpdateProcedureDraftData,
  ): Promise<ProcedureDetail | null>;
  createNewVersion(
    organizationId: string,
    procedureId: string,
    data: CreateProcedureVersionData,
    authorId: string,
  ): Promise<ProcedureDetail | null>;
  submitVersion(
    organizationId: string,
    procedureId: string,
    versionId: string,
    submittedById: string,
    submittedAt: Date,
    onBeforeCommit?: (tx: unknown, updated: ProcedureDetail) => Promise<void>,
  ): Promise<ProcedureDetail | null>;
  reviewVersion(params: {
    organizationId: string;
    procedureId: string;
    versionId: string;
    reviewerId: string;
    decision: ReviewDecision;
    comments: string;
    verifiedContentHash: string;
    reviewedAt: Date;
    onBeforeCommit?: (tx: unknown, updated: ProcedureDetail) => Promise<void>;
  }): Promise<ProcedureDetail | null>;
  archiveProcedure(
    organizationId: string,
    procedureId: string,
    archivedById: string,
    archivedAt: Date,
  ): Promise<ProcedureDetail | null>;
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

const versionInclude = {
  author: { select: actorSelect },
  submittedBy: { select: actorSelect },
  approvedBy: { select: actorSelect },
  rejectedBy: { select: actorSelect },
  reviews: {
    include: { reviewer: { select: actorSelect } },
    orderBy: { createdAt: 'desc' as const },
  },
} as const;

const procedureDetailInclude = {
  batteryPack: { select: batteryLinkSelect },
  createdBy: { select: actorSelect },
  archivedBy: { select: actorSelect },
  versions: {
    include: versionInclude,
    orderBy: { versionNumber: 'desc' as const },
  },
} as const;

type PrismaProcedureDetail = Prisma.ProcedureGetPayload<{
  include: typeof procedureDetailInclude;
}>;

type PrismaVersionWithRelations = Prisma.ProcedureVersionGetPayload<{
  include: typeof versionInclude;
}>;

function mapActor(u: { id: string; displayName: string; email: string }): ActorSummary {
  return { id: u.id, displayName: u.displayName, email: u.email };
}

function mapVersion(row: PrismaVersionWithRelations): ProcedureVersion {
  const reviews: ProcedureReview[] = row.reviews.map((rev) => ({
    id: rev.id,
    procedureVersionId: rev.procedureVersionId,
    reviewer: mapActor(rev.reviewer),
    decision: rev.decision as ReviewDecision,
    comments: rev.comments,
    verifiedContentHash: rev.verifiedContentHash,
    createdAt: rev.createdAt.toISOString(),
  }));

  return {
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
}

function mapProcedureDetail(row: PrismaProcedureDetail): ProcedureDetail {
  const versions = row.versions.map(mapVersion);
  const latestVersion = versions[0] ?? null;
  const activeApprovedVersion = versions.find((v) => v.status === 'APPROVED') ?? null;

  return {
    id: row.id,
    code: row.code,
    title: row.title,
    summary: row.summary,
    batteryPackId: row.batteryPackId,
    batteryPack: row.batteryPack,
    batteryModelLabel: row.batteryModelLabel,
    isDemo: row.isDemo,
    isArchived: row.isArchived,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    archivedBy: row.archivedBy ? mapActor(row.archivedBy) : null,
    createdBy: mapActor(row.createdBy),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    latestVersion,
    activeApprovedVersion,
    versionCount: versions.length,
    versions,
  };
}

function toSummary(detail: ProcedureDetail): ProcedureSummary {
  const { versions: _versions, ...summary } = detail;
  return summary;
}

export class PrismaProcedureRepository implements ProcedureRepository {
  async list(organizationId: string, filter: ListProceduresFilter): Promise<ProcedureSummary[]> {
    const where: Prisma.ProcedureWhereInput = {
      organizationId,
      ...(filter.includeArchived ? {} : { isArchived: false }),
      ...(filter.search
        ? {
            OR: [
              { code: { contains: filter.search, mode: 'insensitive' } },
              { title: { contains: filter.search, mode: 'insensitive' } },
              { batteryModelLabel: { contains: filter.search, mode: 'insensitive' } },
              {
                batteryPack: {
                  OR: [
                    { manufacturer: { contains: filter.search, mode: 'insensitive' } },
                    { modelName: { contains: filter.search, mode: 'insensitive' } },
                  ],
                },
              },
            ],
          }
        : {}),
      ...(filter.status
        ? {
            versions: {
              some: { status: filter.status as PrismaProcedureStatus },
            },
          }
        : {}),
    };

    const rows = await prisma.procedure.findMany({
      where,
      include: procedureDetailInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });

    return rows.map((row) => toSummary(mapProcedureDetail(row)));
  }

  async listApprovedCandidates(
    organizationId: string,
    search?: string,
  ): Promise<ProcedureDetail[]> {
    const where: Prisma.ProcedureWhereInput = {
      organizationId,
      isArchived: false,
      versions: {
        some: { status: 'APPROVED' },
      },
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' } },
              { title: { contains: search, mode: 'insensitive' } },
              { batteryModelLabel: { contains: search, mode: 'insensitive' } },
              {
                batteryPack: {
                  OR: [
                    { manufacturer: { contains: search, mode: 'insensitive' } },
                    { modelName: { contains: search, mode: 'insensitive' } },
                  ],
                },
              },
            ],
          }
        : {}),
    };

    const rows = await prisma.procedure.findMany({
      where,
      include: procedureDetailInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });

    return rows.map(mapProcedureDetail);
  }

  async listReviewQueue(organizationId: string): Promise<ReviewQueueRecord[]> {
    const rows = await prisma.procedureVersion.findMany({
      where: {
        organizationId,
        status: 'IN_REVIEW',
        procedure: { isArchived: false },
      },
      include: {
        ...versionInclude,
        procedure: {
          include: {
            batteryPack: { select: batteryLinkSelect },
          },
        },
      },
      orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }],
    });

    return rows.map((row) => ({
      procedure: {
        id: row.procedure.id,
        code: row.procedure.code,
        title: row.procedure.title,
        batteryPack: row.procedure.batteryPack,
        batteryModelLabel: row.procedure.batteryModelLabel,
        isDemo: row.procedure.isDemo,
      },
      version: mapVersion(row),
    }));
  }

  async findById(organizationId: string, id: string): Promise<ProcedureDetail | null> {
    const row = await prisma.procedure.findFirst({
      where: { id, organizationId },
      include: procedureDetailInclude,
    });
    return row ? mapProcedureDetail(row) : null;
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    return prisma.procedure.findUnique({
      where: { organizationId_code: { organizationId, code } },
      select: { id: true },
    });
  }

  async batteryPackExists(organizationId: string, id: string): Promise<boolean> {
    const row = await prisma.batteryPack.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    return Boolean(row);
  }

  async createProcedure(
    organizationId: string,
    data: CreateProcedureData,
    authorId: string,
  ): Promise<ProcedureDetail> {
    const procedureId = crypto.randomUUID();
    const contentHash = computeProcedureVersionHash({
      procedureId,
      versionNumber: 1,
      scope: data.scope,
      steps: data.steps,
      sourceReferences: data.sourceReferences,
      contentOrigin: data.contentOrigin,
      isAiGenerated: data.isAiGenerated,
    });

    const row = await prisma.procedure.create({
      data: {
        id: procedureId,
        organizationId,
        code: data.code,
        title: data.title,
        summary: data.summary ?? null,
        batteryPackId: data.batteryPackId ?? null,
        batteryModelLabel: data.batteryModelLabel ?? null,
        isDemo: data.isDemo,
        createdById: authorId,
        versions: {
          create: {
            versionNumber: 1,
            status: 'DRAFT',
            scope: data.scope,
            steps: data.steps as unknown as Prisma.InputJsonValue,
            sourceReferences: data.sourceReferences as unknown as Prisma.InputJsonValue,
            changeSummary: data.changeSummary ?? 'Initial draft',
            contentOrigin: data.contentOrigin as PrismaContentOrigin,
            isAiGenerated: data.isAiGenerated,
            contentHash,
            authorId,
          },
        },
      },
      include: procedureDetailInclude,
    });

    return mapProcedureDetail(row);
  }

  async updateDraftVersion(
    organizationId: string,
    procedureId: string,
    versionId: string,
    data: UpdateProcedureDraftData,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existingVersion = await tx.procedureVersion.findFirst({
        where: { id: versionId, procedureId, organizationId },
      });
      if (!existingVersion) {
        return null;
      }

      const nextScope = data.scope ?? existingVersion.scope;
      const nextSteps = data.steps ?? (existingVersion.steps as unknown as ProcedureStep[]);
      const nextSourceReferences =
        data.sourceReferences ??
        (existingVersion.sourceReferences as unknown as ProcedureSourceReference[]);
      const nextOrigin = data.contentOrigin ?? (existingVersion.contentOrigin as ContentOrigin);
      const nextIsAi = data.isAiGenerated ?? existingVersion.isAiGenerated;

      const contentHash = computeProcedureVersionHash({
        procedureId,
        versionNumber: existingVersion.versionNumber,
        scope: nextScope,
        steps: nextSteps,
        sourceReferences: nextSourceReferences,
        contentOrigin: nextOrigin,
        isAiGenerated: nextIsAi,
      });

      const procedureUpdate: Prisma.ProcedureUpdateInput = {};
      if (data.title !== undefined) procedureUpdate.title = data.title;
      if (data.summary !== undefined) procedureUpdate.summary = data.summary;
      if (data.batteryModelLabel !== undefined) {
        procedureUpdate.batteryModelLabel = data.batteryModelLabel;
      }
      if (data.batteryPackId !== undefined) {
        procedureUpdate.batteryPack = data.batteryPackId
          ? { connect: { id_organizationId: { id: data.batteryPackId, organizationId } } }
          : { disconnect: true };
      }

      if (Object.keys(procedureUpdate).length > 0) {
        await tx.procedure.update({
          where: { id_organizationId: { id: procedureId, organizationId } },
          data: procedureUpdate,
        });
      }

      await tx.procedureVersion.update({
        where: { id_organizationId: { id: versionId, organizationId } },
        data: {
          scope: nextScope,
          steps: nextSteps as unknown as Prisma.InputJsonValue,
          sourceReferences: nextSourceReferences as unknown as Prisma.InputJsonValue,
          ...(data.changeSummary !== undefined ? { changeSummary: data.changeSummary } : {}),
          contentOrigin: nextOrigin as PrismaContentOrigin,
          isAiGenerated: nextIsAi,
          contentHash,
        },
      });

      return tx.procedure.findUnique({
        where: { id_organizationId: { id: procedureId, organizationId } },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }

  async createNewVersion(
    organizationId: string,
    procedureId: string,
    data: CreateProcedureVersionData,
    authorId: string,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const proc = await tx.procedure.findFirst({
        where: { id: procedureId, organizationId },
        select: {
          id: true,
          versions: {
            select: { versionNumber: true },
            orderBy: { versionNumber: 'desc' },
            take: 1,
          },
        },
      });
      if (!proc) {
        return null;
      }

      const nextVersionNumber = (proc.versions[0]?.versionNumber ?? 0) + 1;
      const contentHash = computeProcedureVersionHash({
        procedureId,
        versionNumber: nextVersionNumber,
        scope: data.scope,
        steps: data.steps,
        sourceReferences: data.sourceReferences,
        contentOrigin: data.contentOrigin,
        isAiGenerated: data.isAiGenerated,
      });

      await tx.procedureVersion.create({
        data: {
          organizationId,
          procedureId,
          versionNumber: nextVersionNumber,
          status: 'DRAFT',
          scope: data.scope,
          steps: data.steps as unknown as Prisma.InputJsonValue,
          sourceReferences: data.sourceReferences as unknown as Prisma.InputJsonValue,
          changeSummary: data.changeSummary ?? null,
          contentOrigin: data.contentOrigin as PrismaContentOrigin,
          isAiGenerated: data.isAiGenerated,
          contentHash,
          authorId,
        },
      });

      await tx.procedure.update({
        where: { id_organizationId: { id: procedureId, organizationId } },
        data: { updatedAt: new Date() },
      });

      return tx.procedure.findUnique({
        where: { id_organizationId: { id: procedureId, organizationId } },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }

  async submitVersion(
    organizationId: string,
    procedureId: string,
    versionId: string,
    submittedById: string,
    submittedAt: Date,
    onBeforeCommit?: (tx: unknown, updated: ProcedureDetail) => Promise<void>,
  ): Promise<ProcedureDetail | null> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.procedureVersion.findFirst({
        where: { id: versionId, procedureId, organizationId },
        select: { id: true },
      });
      if (!existing) return null;

      await tx.procedureVersion.update({
        where: { id_organizationId: { id: versionId, organizationId } },
        data: {
          status: 'IN_REVIEW',
          submittedAt,
          submittedById,
        },
      });

      await tx.procedure.update({
        where: { id_organizationId: { id: procedureId, organizationId } },
        data: { updatedAt: submittedAt },
      });

      const row = await tx.procedure.findUnique({
        where: { id_organizationId: { id: procedureId, organizationId } },
        include: procedureDetailInclude,
      });
      if (!row) return null;
      const mapped = mapProcedureDetail(row);
      if (onBeforeCommit) {
        await onBeforeCommit(tx, mapped);
      }
      return mapped;
    });
  }

  async reviewVersion(params: {
    organizationId: string;
    procedureId: string;
    versionId: string;
    reviewerId: string;
    decision: ReviewDecision;
    comments: string;
    verifiedContentHash: string;
    reviewedAt: Date;
    onBeforeCommit?: (tx: unknown, updated: ProcedureDetail) => Promise<void>;
  }): Promise<ProcedureDetail | null> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.procedureVersion.findFirst({
        where: {
          id: params.versionId,
          procedureId: params.procedureId,
          organizationId: params.organizationId,
        },
        select: { id: true },
      });
      if (!existing) return null;

      await tx.procedureReview.create({
        data: {
          organizationId: params.organizationId,
          procedureVersionId: params.versionId,
          reviewerId: params.reviewerId,
          decision: params.decision as PrismaReviewDecision,
          comments: params.comments,
          verifiedContentHash: params.verifiedContentHash,
        },
      });

      if (params.decision === 'APPROVED') {
        await tx.procedureVersion.updateMany({
          where: {
            organizationId: params.organizationId,
            procedureId: params.procedureId,
            status: 'APPROVED',
            id: { not: params.versionId },
          },
          data: {
            status: 'ARCHIVED',
            archivedAt: params.reviewedAt,
          },
        });

        await tx.procedureVersion.update({
          where: {
            id_organizationId: { id: params.versionId, organizationId: params.organizationId },
          },
          data: {
            status: 'APPROVED',
            approvedAt: params.reviewedAt,
            approvedById: params.reviewerId,
          },
        });
      } else {
        await tx.procedureVersion.update({
          where: {
            id_organizationId: { id: params.versionId, organizationId: params.organizationId },
          },
          data: {
            status: 'REJECTED',
            rejectedAt: params.reviewedAt,
            rejectedById: params.reviewerId,
          },
        });
      }

      await tx.procedure.update({
        where: {
          id_organizationId: { id: params.procedureId, organizationId: params.organizationId },
        },
        data: { updatedAt: params.reviewedAt },
      });

      const row = await tx.procedure.findUnique({
        where: {
          id_organizationId: { id: params.procedureId, organizationId: params.organizationId },
        },
        include: procedureDetailInclude,
      });
      if (!row) return null;
      const mapped = mapProcedureDetail(row);
      if (params.onBeforeCommit) {
        await params.onBeforeCommit(tx, mapped);
      }
      return mapped;
    });
  }

  async archiveProcedure(
    organizationId: string,
    procedureId: string,
    archivedById: string,
    archivedAt: Date,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.procedure.findFirst({
        where: { id: procedureId, organizationId },
        select: { id: true },
      });
      if (!existing) return null;

      await tx.procedureVersion.updateMany({
        where: {
          organizationId,
          procedureId,
          status: { in: ['DRAFT', 'IN_REVIEW', 'APPROVED'] },
        },
        data: {
          status: 'ARCHIVED',
          archivedAt,
        },
      });

      await tx.procedure.update({
        where: { id_organizationId: { id: procedureId, organizationId } },
        data: {
          isArchived: true,
          archivedAt,
          archivedById,
        },
      });

      return tx.procedure.findUnique({
        where: { id_organizationId: { id: procedureId, organizationId } },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }
}

export const defaultProcedureRepository = new PrismaProcedureRepository();
