import {
  isSafePreviewImageMime,
  type ActorSummary,
  type AnalyticsDataScope,
  type EvidenceAssociation,
  type EvidenceCategory,
  type EvidenceDetail,
  type EvidenceEvent,
  type EvidenceStorageStatus,
  type EvidenceTargetType,
  type ProcedureStatus,
} from '@battery-teardown/shared';
import {
  Prisma,
  type EvidenceCategory as PrismaEvidenceCategory,
  type EvidenceStorageStatus as PrismaEvidenceStorageStatus,
  type EvidenceTargetType as PrismaEvidenceTargetType,
} from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface EvidenceAssociationAuthMeta {
  association: EvidenceAssociation;
  sessionAssignedOperatorId?: string | null;
  incidentReporterId?: string | null;
  incidentInvestigatorId?: string | null;
  incidentSessionOperatorId?: string | null;
  procedureIsArchived?: boolean;
  procedureHasApprovedVersion?: boolean;
  procedureVersionStatus?: ProcedureStatus | null;
}

export interface EvidenceRecordWithMeta {
  detail: EvidenceDetail;
  storageKey: string;
  associationAuth: EvidenceAssociationAuthMeta[];
}

export interface EvidenceTargetLookup {
  targetType: EvidenceTargetType;
  targetId: string;
  targetLabel: string;
  isDemo: boolean;
  sessionAssignedOperatorId?: string | null;
  incidentReporterId?: string | null;
  incidentInvestigatorId?: string | null;
  incidentSessionOperatorId?: string | null;
  procedureIsArchived?: boolean;
  procedureVersionStatus?: ProcedureStatus | null;
}

export interface ListEvidenceFilter {
  search?: string;
  category?: EvidenceCategory;
  storageStatus?: EvidenceStorageStatus;
  dataScope?: AnalyticsDataScope;
  batteryPackId?: string;
  teardownSessionId?: string;
  sessionObservationId?: string;
  incidentId?: string;
  procedureId?: string;
  procedureVersionId?: string;
}

export interface CreateEvidenceRecordInput {
  organizationId: string;
  evidenceCode: string;
  originalFilename: string;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  category: EvidenceCategory;
  description: string | null;
  isDemo: boolean;
  uploadedById: string;
  uploadedAt: Date;
  initialAssociation?: {
    targetType: EvidenceTargetType;
    targetId: string;
    targetLabel: string;
  };
}

export interface EvidenceRepository {
  list(organizationId: string, filter: ListEvidenceFilter): Promise<EvidenceRecordWithMeta[]>;
  findById(organizationId: string, id: string): Promise<EvidenceRecordWithMeta | null>;
  findByCode(organizationId: string, code: string): Promise<{ id: string } | null>;
  lookupTarget(
    organizationId: string,
    targetType: EvidenceTargetType,
    targetId: string,
  ): Promise<EvidenceTargetLookup | null>;
  create(input: CreateEvidenceRecordInput): Promise<EvidenceRecordWithMeta>;
  addAssociation(params: {
    organizationId: string;
    evidenceId: string;
    targetType: EvidenceTargetType;
    targetId: string;
    targetLabel: string;
    actorUserId: string;
    timestamp: Date;
  }): Promise<EvidenceRecordWithMeta | null>;
  removeAssociation(params: {
    organizationId: string;
    evidenceId: string;
    associationId: string;
    actorUserId: string;
    timestamp: Date;
    reason?: string | null;
  }): Promise<{ record: EvidenceRecordWithMeta; removedAssociation: EvidenceAssociation } | null>;
  archive(params: {
    organizationId: string;
    evidenceId: string;
    actorUserId: string;
    timestamp: Date;
    reason: string;
  }): Promise<EvidenceRecordWithMeta | null>;
  recordEvent(params: {
    organizationId: string;
    evidenceId: string;
    eventType: string;
    description: string;
    actorUserId: string;
    timestamp: Date;
    metadata?: Record<string, unknown> | null;
  }): Promise<void>;
  getHistory(
    organizationId: string,
    evidenceId: string,
  ): Promise<{
    events: EvidenceEvent[];
    associations: EvidenceAssociation[];
  } | null>;
}

const actorSelect = {
  id: true,
  displayName: true,
  email: true,
} as const;

const associationInclude = {
  associatedBy: { select: actorSelect },
  removedBy: { select: actorSelect },
  batteryPack: { select: { id: true, manufacturer: true, modelName: true } },
  teardownSession: {
    select: { id: true, sessionCode: true, assignedOperatorId: true },
  },
  sessionObservation: {
    select: {
      id: true,
      observationType: true,
      session: { select: { id: true, sessionCode: true, assignedOperatorId: true } },
    },
  },
  incident: {
    select: {
      id: true,
      incidentCode: true,
      title: true,
      reporterId: true,
      assignedInvestigatorId: true,
      teardownSession: { select: { assignedOperatorId: true } },
    },
  },
  procedure: {
    select: {
      id: true,
      code: true,
      title: true,
      isArchived: true,
      versions: { where: { status: 'APPROVED' as const }, select: { id: true } },
    },
  },
  procedureVersion: {
    select: {
      id: true,
      versionNumber: true,
      status: true,
      procedure: { select: { id: true, code: true, title: true, isArchived: true } },
    },
  },
} as const;

const evidenceInclude = {
  uploadedBy: { select: actorSelect },
  archivedBy: { select: actorSelect },
  associations: {
    include: associationInclude,
    orderBy: { associatedAt: 'asc' as const },
  },
} as const;

type PrismaEvidenceRow = Prisma.EvidenceGetPayload<{ include: typeof evidenceInclude }>;
type PrismaAssociationRow = Prisma.EvidenceAssociationGetPayload<{
  include: typeof associationInclude;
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

function mapAssociationRow(row: PrismaAssociationRow): EvidenceAssociationAuthMeta {
  const targetType = row.targetType as EvidenceTargetType;
  let targetId = '';
  let targetLabel = '';

  if (targetType === 'BATTERY_PACK' && row.batteryPack) {
    targetId = row.batteryPack.id;
    targetLabel = `${row.batteryPack.manufacturer} -- ${row.batteryPack.modelName}`;
  } else if (targetType === 'TEARDOWN_SESSION' && row.teardownSession) {
    targetId = row.teardownSession.id;
    targetLabel = row.teardownSession.sessionCode;
  } else if (targetType === 'SESSION_OBSERVATION' && row.sessionObservation) {
    targetId = row.sessionObservation.id;
    targetLabel = `${row.sessionObservation.session.sessionCode} (${row.sessionObservation.observationType})`;
  } else if (targetType === 'INCIDENT' && row.incident) {
    targetId = row.incident.id;
    targetLabel = `${row.incident.incidentCode} -- ${row.incident.title}`;
  } else if (targetType === 'PROCEDURE' && row.procedure) {
    targetId = row.procedure.id;
    targetLabel = `${row.procedure.code} -- ${row.procedure.title}`;
  } else if (targetType === 'PROCEDURE_VERSION' && row.procedureVersion) {
    targetId = row.procedureVersion.id;
    targetLabel = `${row.procedureVersion.procedure.code} v${row.procedureVersion.versionNumber}`;
  } else {
    targetId =
      row.batteryPackId ??
      row.teardownSessionId ??
      row.sessionObservationId ??
      row.incidentId ??
      row.procedureId ??
      row.procedureVersionId ??
      row.id;
    targetLabel = targetType;
  }

  return {
    association: {
      id: row.id,
      evidenceId: row.evidenceId,
      targetType,
      targetId,
      targetLabel,
      batteryPackId: row.batteryPackId,
      teardownSessionId: row.teardownSessionId,
      sessionObservationId: row.sessionObservationId,
      incidentId: row.incidentId,
      procedureId: row.procedureId,
      procedureVersionId: row.procedureVersionId,
      associatedBy: mapActor(row.associatedBy),
      associatedAt: row.associatedAt.toISOString(),
      removedAt: row.removedAt ? row.removedAt.toISOString() : null,
      removedBy: row.removedBy ? mapActor(row.removedBy) : null,
      removalReason: row.removalReason,
    },
    sessionAssignedOperatorId:
      row.teardownSession?.assignedOperatorId ??
      row.sessionObservation?.session.assignedOperatorId ??
      null,
    incidentReporterId: row.incident?.reporterId ?? null,
    incidentInvestigatorId: row.incident?.assignedInvestigatorId ?? null,
    incidentSessionOperatorId: row.incident?.teardownSession?.assignedOperatorId ?? null,
    procedureIsArchived:
      row.procedure?.isArchived ?? row.procedureVersion?.procedure.isArchived ?? false,
    procedureHasApprovedVersion: (row.procedure?.versions.length ?? 0) > 0,
    procedureVersionStatus: (row.procedureVersion?.status as ProcedureStatus | undefined) ?? null,
  };
}

function mapEvidenceRow(row: PrismaEvidenceRow): EvidenceRecordWithMeta {
  const allMapped = row.associations.map(mapAssociationRow);
  const activeAuth = allMapped.filter((m) => m.association.removedAt === null);
  const activeAssociations = activeAuth.map((m) => m.association);

  return {
    storageKey: row.storageKey,
    associationAuth: activeAuth,
    detail: {
      id: row.id,
      evidenceCode: row.evidenceCode,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      fileSizeBytes: row.fileSizeBytes,
      sha256Hash: row.sha256Hash,
      category: row.category as EvidenceCategory,
      description: row.description,
      storageStatus: row.storageStatus as EvidenceStorageStatus,
      isDemo: row.isDemo,
      isPreviewableImage: isSafePreviewImageMime(row.mimeType),
      uploadedBy: mapActor(row.uploadedBy),
      uploadedAt: row.uploadedAt.toISOString(),
      archivedBy: row.archivedBy ? mapActor(row.archivedBy) : null,
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      archiveReason: row.archiveReason,
      associationCount: activeAssociations.length,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      associations: activeAssociations,
    },
  };
}

function buildTargetFkData(targetType: EvidenceTargetType, targetId: string) {
  switch (targetType) {
    case 'BATTERY_PACK':
      return { batteryPackId: targetId };
    case 'TEARDOWN_SESSION':
      return { teardownSessionId: targetId };
    case 'SESSION_OBSERVATION':
      return { sessionObservationId: targetId };
    case 'INCIDENT':
      return { incidentId: targetId };
    case 'PROCEDURE':
      return { procedureId: targetId };
    case 'PROCEDURE_VERSION':
      return { procedureVersionId: targetId };
  }
}

export class PrismaEvidenceRepository implements EvidenceRepository {
  async list(
    organizationId: string,
    filter: ListEvidenceFilter,
  ): Promise<EvidenceRecordWithMeta[]> {
    const andConditions: Prisma.EvidenceWhereInput[] = [{ organizationId }];

    if (filter.category) {
      andConditions.push({ category: filter.category as PrismaEvidenceCategory });
    }
    if (filter.storageStatus) {
      andConditions.push({ storageStatus: filter.storageStatus as PrismaEvidenceStorageStatus });
    }
    if (filter.dataScope === 'OPERATIONAL') {
      andConditions.push({ isDemo: false });
    } else if (filter.dataScope === 'DEMO') {
      andConditions.push({ isDemo: true });
    }
    if (filter.search) {
      andConditions.push({
        OR: [
          { evidenceCode: { contains: filter.search, mode: 'insensitive' } },
          { originalFilename: { contains: filter.search, mode: 'insensitive' } },
          { description: { contains: filter.search, mode: 'insensitive' } },
        ],
      });
    }

    const assocFilter: Prisma.EvidenceAssociationWhereInput = { removedAt: null };
    let hasAssocFilter = false;
    if (filter.batteryPackId) {
      assocFilter.batteryPackId = filter.batteryPackId;
      hasAssocFilter = true;
    }
    if (filter.teardownSessionId) {
      assocFilter.teardownSessionId = filter.teardownSessionId;
      hasAssocFilter = true;
    }
    if (filter.sessionObservationId) {
      assocFilter.sessionObservationId = filter.sessionObservationId;
      hasAssocFilter = true;
    }
    if (filter.incidentId) {
      assocFilter.incidentId = filter.incidentId;
      hasAssocFilter = true;
    }
    if (filter.procedureId) {
      assocFilter.procedureId = filter.procedureId;
      hasAssocFilter = true;
    }
    if (filter.procedureVersionId) {
      assocFilter.procedureVersionId = filter.procedureVersionId;
      hasAssocFilter = true;
    }
    if (hasAssocFilter) {
      andConditions.push({ associations: { some: assocFilter } });
    }

    const rows = await prisma.evidence.findMany({
      where: andConditions.length > 0 ? { AND: andConditions } : {},
      include: evidenceInclude,
      orderBy: [{ uploadedAt: 'desc' }],
    });

    return rows.map(mapEvidenceRow);
  }

  async findById(organizationId: string, id: string): Promise<EvidenceRecordWithMeta | null> {
    const row = await prisma.evidence.findFirst({
      where: { id, organizationId },
      include: evidenceInclude,
    });
    return row ? mapEvidenceRow(row) : null;
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    return prisma.evidence.findUnique({
      where: { organizationId_evidenceCode: { organizationId, evidenceCode: code } },
      select: { id: true },
    });
  }

  async lookupTarget(
    organizationId: string,
    targetType: EvidenceTargetType,
    targetId: string,
  ): Promise<EvidenceTargetLookup | null> {
    if (targetType === 'BATTERY_PACK') {
      const b = await prisma.batteryPack.findFirst({
        where: { id: targetId, organizationId },
        select: { id: true, manufacturer: true, modelName: true, isDemo: true },
      });
      return b
        ? {
            targetType,
            targetId: b.id,
            targetLabel: `${b.manufacturer} -- ${b.modelName}`,
            isDemo: b.isDemo,
          }
        : null;
    }

    if (targetType === 'TEARDOWN_SESSION') {
      const s = await prisma.teardownSession.findFirst({
        where: { id: targetId, organizationId },
        select: { id: true, sessionCode: true, assignedOperatorId: true, isDemo: true },
      });
      return s
        ? {
            targetType,
            targetId: s.id,
            targetLabel: s.sessionCode,
            isDemo: s.isDemo,
            sessionAssignedOperatorId: s.assignedOperatorId,
          }
        : null;
    }

    if (targetType === 'SESSION_OBSERVATION') {
      const o = await prisma.sessionObservation.findFirst({
        where: { id: targetId, organizationId },
        select: {
          id: true,
          observationType: true,
          session: { select: { sessionCode: true, assignedOperatorId: true, isDemo: true } },
        },
      });
      return o
        ? {
            targetType,
            targetId: o.id,
            targetLabel: `${o.session.sessionCode} (${o.observationType})`,
            isDemo: o.session.isDemo,
            sessionAssignedOperatorId: o.session.assignedOperatorId,
          }
        : null;
    }

    if (targetType === 'INCIDENT') {
      const inc = await prisma.incident.findFirst({
        where: { id: targetId, organizationId },
        select: {
          id: true,
          incidentCode: true,
          title: true,
          isDemo: true,
          reporterId: true,
          assignedInvestigatorId: true,
          teardownSession: { select: { assignedOperatorId: true } },
        },
      });
      return inc
        ? {
            targetType,
            targetId: inc.id,
            targetLabel: `${inc.incidentCode} -- ${inc.title}`,
            isDemo: inc.isDemo,
            incidentReporterId: inc.reporterId,
            incidentInvestigatorId: inc.assignedInvestigatorId,
            incidentSessionOperatorId: inc.teardownSession?.assignedOperatorId ?? null,
          }
        : null;
    }

    if (targetType === 'PROCEDURE') {
      const p = await prisma.procedure.findFirst({
        where: { id: targetId, organizationId },
        select: { id: true, code: true, title: true, isDemo: true, isArchived: true },
      });
      return p
        ? {
            targetType,
            targetId: p.id,
            targetLabel: `${p.code} -- ${p.title}`,
            isDemo: p.isDemo,
            procedureIsArchived: p.isArchived,
          }
        : null;
    }

    const pv = await prisma.procedureVersion.findFirst({
      where: { id: targetId, organizationId },
      select: {
        id: true,
        versionNumber: true,
        status: true,
        procedure: { select: { code: true, isDemo: true, isArchived: true } },
      },
    });
    return pv
      ? {
          targetType,
          targetId: pv.id,
          targetLabel: `${pv.procedure.code} v${pv.versionNumber}`,
          isDemo: pv.procedure.isDemo,
          procedureIsArchived: pv.procedure.isArchived,
          procedureVersionStatus: pv.status as ProcedureStatus,
        }
      : null;
  }

  async create(input: CreateEvidenceRecordInput): Promise<EvidenceRecordWithMeta> {
    const created = await prisma.$transaction(async (tx) => {
      const ev = await tx.evidence.create({
        data: {
          organizationId: input.organizationId,
          evidenceCode: input.evidenceCode,
          originalFilename: input.originalFilename,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Hash: input.sha256Hash,
          category: input.category as PrismaEvidenceCategory,
          description: input.description,
          storageStatus: 'ACTIVE',
          isDemo: input.isDemo,
          uploadedById: input.uploadedById,
          uploadedAt: input.uploadedAt,
          createdAt: input.uploadedAt,
          ...(input.initialAssociation
            ? {
                associations: {
                  create: {
                    targetType: input.initialAssociation.targetType as PrismaEvidenceTargetType,
                    ...buildTargetFkData(
                      input.initialAssociation.targetType,
                      input.initialAssociation.targetId,
                    ),
                    associatedById: input.uploadedById,
                    associatedAt: input.uploadedAt,
                  },
                },
              }
            : {}),
          events: {
            create: [
              {
                eventType: 'UPLOADED',
                description: `Uploaded ${input.originalFilename} (${input.mimeType}, ${input.fileSizeBytes} bytes, SHA-256 ${input.sha256Hash.slice(0, 12)}...).`,
                metadata: {
                  mimeType: input.mimeType,
                  fileSizeBytes: input.fileSizeBytes,
                  sha256Hash: input.sha256Hash,
                  category: input.category,
                  isDemo: input.isDemo,
                },
                actorUserId: input.uploadedById,
                createdAt: input.uploadedAt,
              },
              ...(input.initialAssociation
                ? [
                    {
                      eventType: 'ASSOCIATED',
                      description: `Associated with ${input.initialAssociation.targetType}: ${input.initialAssociation.targetLabel}.`,
                      metadata: {
                        targetType: input.initialAssociation.targetType,
                        targetId: input.initialAssociation.targetId,
                      },
                      actorUserId: input.uploadedById,
                      createdAt: input.uploadedAt,
                    },
                  ]
                : []),
            ],
          },
        },
        include: evidenceInclude,
      });

      return ev;
    });

    return mapEvidenceRow(created);
  }

  async addAssociation(params: {
    organizationId: string;
    evidenceId: string;
    targetType: EvidenceTargetType;
    targetId: string;
    targetLabel: string;
    actorUserId: string;
    timestamp: Date;
  }): Promise<EvidenceRecordWithMeta | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.evidence.findFirst({
        where: { id: params.evidenceId, organizationId: params.organizationId },
        select: { id: true, storageStatus: true },
      });
      if (!existing || existing.storageStatus !== 'ACTIVE') {
        return null;
      }

      const fkData = buildTargetFkData(params.targetType, params.targetId);
      const duplicate = await tx.evidenceAssociation.findFirst({
        where: {
          organizationId: params.organizationId,
          evidenceId: params.evidenceId,
          targetType: params.targetType as PrismaEvidenceTargetType,
          removedAt: null,
          ...fkData,
        },
        select: { id: true },
      });
      if (duplicate) {
        return tx.evidence.findUnique({
          where: {
            id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
          },
          include: evidenceInclude,
        });
      }

      await tx.evidenceAssociation.create({
        data: {
          organizationId: params.organizationId,
          evidenceId: params.evidenceId,
          targetType: params.targetType as PrismaEvidenceTargetType,
          ...fkData,
          associatedById: params.actorUserId,
          associatedAt: params.timestamp,
        },
      });

      await tx.evidenceEvent.create({
        data: {
          organizationId: params.organizationId,
          evidenceId: params.evidenceId,
          eventType: 'ASSOCIATED',
          description: `Associated with ${params.targetType}: ${params.targetLabel}.`,
          metadata: {
            targetType: params.targetType,
            targetId: params.targetId,
          },
          actorUserId: params.actorUserId,
          createdAt: params.timestamp,
        },
      });

      await tx.evidence.update({
        where: {
          id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
        },
        data: { updatedAt: params.timestamp },
      });

      return tx.evidence.findUnique({
        where: {
          id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
        },
        include: evidenceInclude,
      });
    });

    return updated ? mapEvidenceRow(updated) : null;
  }

  async removeAssociation(params: {
    organizationId: string;
    evidenceId: string;
    associationId: string;
    actorUserId: string;
    timestamp: Date;
    reason?: string | null;
  }): Promise<{ record: EvidenceRecordWithMeta; removedAssociation: EvidenceAssociation } | null> {
    const result = await prisma.$transaction(async (tx) => {
      const assoc = await tx.evidenceAssociation.findFirst({
        where: {
          id: params.associationId,
          evidenceId: params.evidenceId,
          organizationId: params.organizationId,
          removedAt: null,
        },
        include: associationInclude,
      });
      if (!assoc) {
        return null;
      }

      const updatedAssoc = await tx.evidenceAssociation.update({
        where: { id: assoc.id },
        data: {
          removedAt: params.timestamp,
          removedById: params.actorUserId,
          removalReason: params.reason ?? null,
        },
        include: associationInclude,
      });

      const mapped = mapAssociationRow(updatedAssoc).association;

      await tx.evidenceEvent.create({
        data: {
          organizationId: params.organizationId,
          evidenceId: params.evidenceId,
          eventType: 'ASSOCIATION_REMOVED',
          description: params.reason
            ? `Removed association with ${mapped.targetType} (${mapped.targetLabel}): ${params.reason}`
            : `Removed association with ${mapped.targetType} (${mapped.targetLabel}).`,
          metadata: {
            associationId: mapped.id,
            targetType: mapped.targetType,
            targetId: mapped.targetId,
            reason: params.reason ?? null,
          },
          actorUserId: params.actorUserId,
          createdAt: params.timestamp,
        },
      });

      await tx.evidence.update({
        where: {
          id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
        },
        data: { updatedAt: params.timestamp },
      });

      const fresh = await tx.evidence.findUnique({
        where: {
          id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
        },
        include: evidenceInclude,
      });

      return fresh ? { record: mapEvidenceRow(fresh), removedAssociation: mapped } : null;
    });

    return result;
  }

  async archive(params: {
    organizationId: string;
    evidenceId: string;
    actorUserId: string;
    timestamp: Date;
    reason: string;
  }): Promise<EvidenceRecordWithMeta | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.evidence.findFirst({
        where: { id: params.evidenceId, organizationId: params.organizationId },
        select: { id: true, storageStatus: true },
      });
      if (!existing || existing.storageStatus === 'ARCHIVED') {
        return null;
      }

      await tx.evidence.update({
        where: {
          id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
        },
        data: {
          storageStatus: 'ARCHIVED',
          archivedAt: params.timestamp,
          archivedById: params.actorUserId,
          archiveReason: params.reason,
          updatedAt: params.timestamp,
        },
      });

      await tx.evidenceEvent.create({
        data: {
          organizationId: params.organizationId,
          evidenceId: params.evidenceId,
          eventType: 'ARCHIVED',
          description: `Evidence archived: ${params.reason}`,
          metadata: { reason: params.reason },
          actorUserId: params.actorUserId,
          createdAt: params.timestamp,
        },
      });

      return tx.evidence.findUnique({
        where: {
          id_organizationId: { id: params.evidenceId, organizationId: params.organizationId },
        },
        include: evidenceInclude,
      });
    });

    return updated ? mapEvidenceRow(updated) : null;
  }

  async recordEvent(params: {
    organizationId: string;
    evidenceId: string;
    eventType: string;
    description: string;
    actorUserId: string;
    timestamp: Date;
    metadata?: Record<string, unknown> | null;
  }): Promise<void> {
    await prisma.evidenceEvent.create({
      data: {
        organizationId: params.organizationId,
        evidenceId: params.evidenceId,
        eventType: params.eventType,
        description: params.description,
        metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        actorUserId: params.actorUserId,
        createdAt: params.timestamp,
      },
    });
  }

  async getHistory(
    organizationId: string,
    evidenceId: string,
  ): Promise<{
    events: EvidenceEvent[];
    associations: EvidenceAssociation[];
  } | null> {
    const row = await prisma.evidence.findFirst({
      where: { id: evidenceId, organizationId },
      select: {
        id: true,
        events: {
          include: { actor: { select: actorSelect } },
          orderBy: { createdAt: 'asc' },
        },
        associations: {
          include: associationInclude,
          orderBy: { associatedAt: 'asc' },
        },
      },
    });

    if (!row) return null;

    return {
      events: row.events.map((e) => ({
        id: e.id,
        evidenceId: e.evidenceId,
        eventType: e.eventType,
        description: e.description,
        metadata: mapJsonRecord(e.metadata),
        actor: mapActor(e.actor),
        createdAt: e.createdAt.toISOString(),
      })),
      associations: row.associations.map((a) => mapAssociationRow(a).association),
    };
  }
}

export const defaultEvidenceRepository = new PrismaEvidenceRepository();
