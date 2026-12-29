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
  list(filter: ListProceduresFilter): Promise<ProcedureSummary[]>;
  listApprovedCandidates(search?: string): Promise<ProcedureDetail[]>;
  listReviewQueue(): Promise<ReviewQueueRecord[]>;
  findById(id: string): Promise<ProcedureDetail | null>;
  findByCode(code: string): Promise<{ id: string } | null>;
  batteryPackExists(id: string): Promise<boolean>;
  createProcedure(data: CreateProcedureData, authorId: string): Promise<ProcedureDetail>;
  updateDraftVersion(
    procedureId: string,
    versionId: string,
    data: UpdateProcedureDraftData,
  ): Promise<ProcedureDetail | null>;
  createNewVersion(
    procedureId: string,
    data: CreateProcedureVersionData,
    authorId: string,
  ): Promise<ProcedureDetail | null>;
  submitVersion(
    procedureId: string,
    versionId: string,
    submittedById: string,
    submittedAt: Date,
  ): Promise<ProcedureDetail | null>;
  reviewVersion(params: {
    procedureId: string;
    versionId: string;
    reviewerId: string;
    decision: ReviewDecision;
    comments: string;
    verifiedContentHash: string;
    reviewedAt: Date;
  }): Promise<ProcedureDetail | null>;
  archiveProcedure(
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
  async list(filter: ListProceduresFilter): Promise<ProcedureSummary[]> {
    const where: Prisma.ProcedureWhereInput = {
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

  async listApprovedCandidates(search?: string): Promise<ProcedureDetail[]> {
    const where: Prisma.ProcedureWhereInput = {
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

  async listReviewQueue(): Promise<ReviewQueueRecord[]> {
    const rows = await prisma.procedureVersion.findMany({
      where: {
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

  async findById(id: string): Promise<ProcedureDetail | null> {
    const row = await prisma.procedure.findUnique({
      where: { id },
      include: procedureDetailInclude,
    });
    return row ? mapProcedureDetail(row) : null;
  }

  async findByCode(code: string): Promise<{ id: string } | null> {
    return prisma.procedure.findUnique({
      where: { code },
      select: { id: true },
    });
  }

  async batteryPackExists(id: string): Promise<boolean> {
    const row = await prisma.batteryPack.findUnique({
      where: { id },
      select: { id: true },
    });
    return Boolean(row);
  }

  async createProcedure(data: CreateProcedureData, authorId: string): Promise<ProcedureDetail> {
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
    procedureId: string,
    versionId: string,
    data: UpdateProcedureDraftData,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existingVersion = await tx.procedureVersion.findFirst({
        where: { id: versionId, procedureId },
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
          ? { connect: { id: data.batteryPackId } }
          : { disconnect: true };
      }

      if (Object.keys(procedureUpdate).length > 0) {
        await tx.procedure.update({
          where: { id: procedureId },
          data: procedureUpdate,
        });
      }

      await tx.procedureVersion.update({
        where: { id: versionId },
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
        where: { id: procedureId },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }

  async createNewVersion(
    procedureId: string,
    data: CreateProcedureVersionData,
    authorId: string,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const proc = await tx.procedure.findUnique({
        where: { id: procedureId },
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
        where: { id: procedureId },
        data: { updatedAt: new Date() },
      });

      return tx.procedure.findUnique({
        where: { id: procedureId },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }

  async submitVersion(
    procedureId: string,
    versionId: string,
    submittedById: string,
    submittedAt: Date,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.procedureVersion.update({
        where: { id: versionId },
        data: {
          status: 'IN_REVIEW',
          submittedAt,
          submittedById,
        },
      });

      await tx.procedure.update({
        where: { id: procedureId },
        data: { updatedAt: submittedAt },
      });

      return tx.procedure.findUnique({
        where: { id: procedureId },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }

  async reviewVersion(params: {
    procedureId: string;
    versionId: string;
    reviewerId: string;
    decision: ReviewDecision;
    comments: string;
    verifiedContentHash: string;
    reviewedAt: Date;
  }): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.procedureReview.create({
        data: {
          procedureVersionId: params.versionId,
          reviewerId: params.reviewerId,
          decision: params.decision as PrismaReviewDecision,
          comments: params.comments,
          verifiedContentHash: params.verifiedContentHash,
        },
      });

      if (params.decision === 'APPROVED') {
        // Supersede any previously active APPROVED version while preserving its complete history
        await tx.procedureVersion.updateMany({
          where: {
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
          where: { id: params.versionId },
          data: {
            status: 'APPROVED',
            approvedAt: params.reviewedAt,
            approvedById: params.reviewerId,
          },
        });
      } else {
        await tx.procedureVersion.update({
          where: { id: params.versionId },
          data: {
            status: 'REJECTED',
            rejectedAt: params.reviewedAt,
            rejectedById: params.reviewerId,
          },
        });
      }

      await tx.procedure.update({
        where: { id: params.procedureId },
        data: { updatedAt: params.reviewedAt },
      });

      return tx.procedure.findUnique({
        where: { id: params.procedureId },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }

  async archiveProcedure(
    procedureId: string,
    archivedById: string,
    archivedAt: Date,
  ): Promise<ProcedureDetail | null> {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.procedureVersion.updateMany({
        where: {
          procedureId,
          status: { in: ['DRAFT', 'IN_REVIEW', 'APPROVED'] },
        },
        data: {
          status: 'ARCHIVED',
          archivedAt,
        },
      });

      await tx.procedure.update({
        where: { id: procedureId },
        data: {
          isArchived: true,
          archivedAt,
          archivedById,
        },
      });

      return tx.procedure.findUnique({
        where: { id: procedureId },
        include: procedureDetailInclude,
      });
    });

    return updated ? mapProcedureDetail(updated) : null;
  }
}

export const defaultProcedureRepository = new PrismaProcedureRepository();
