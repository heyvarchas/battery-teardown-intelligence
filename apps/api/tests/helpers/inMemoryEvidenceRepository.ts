import crypto from 'node:crypto';

import {
  isSafePreviewImageMime,
  type ActorSummary,
  type EvidenceAssociation,
  type EvidenceCategory,
  type EvidenceEvent,
  type EvidenceStorageStatus,
  type EvidenceTargetType,
} from '@battery-teardown/shared';

import type {
  CreateEvidenceRecordInput,
  EvidenceAssociationAuthMeta,
  EvidenceRecordWithMeta,
  EvidenceRepository,
  EvidenceTargetLookup,
  ListEvidenceFilter,
} from '../../src/repositories/evidenceRepository.js';
import type { InMemoryIncidentRepository } from './inMemoryIncidentRepository.js';
import type { InMemoryProcedureRepository } from './inMemoryProcedureRepository.js';
import type { InMemorySessionRepository } from './inMemorySessionRepository.js';
import type { InMemoryAuthRepository, InMemoryBatteryRepository } from './inMemoryStores.js';

interface StoredEvidence {
  id: string;
  organizationId: string;
  evidenceCode: string;
  originalFilename: string;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  category: EvidenceCategory;
  description: string | null;
  storageStatus: EvidenceStorageStatus;
  isDemo: boolean;
  uploadedById: string;
  uploadedAt: string;
  archivedById: string | null;
  archivedAt: string | null;
  archiveReason: string | null;
  createdAt: string;
  updatedAt: string;
  associations: EvidenceAssociation[];
  events: EvidenceEvent[];
}

export class InMemoryEvidenceRepository implements EvidenceRepository {
  public readonly records = new Map<string, StoredEvidence>();

  constructor(
    private readonly authRepo: InMemoryAuthRepository,
    private readonly batteryRepo: InMemoryBatteryRepository,
    private readonly procedureRepo: InMemoryProcedureRepository,
    private readonly sessionRepo: InMemorySessionRepository,
    private readonly incidentRepo: InMemoryIncidentRepository,
  ) {}

  private getActor(userId: string): ActorSummary {
    const u = this.authRepo.users.get(userId);
    if (!u) throw new Error(`Test user ${userId} not found`);
    return { id: u.id, displayName: u.displayName, email: u.email };
  }

  private buildAuthMeta(assoc: EvidenceAssociation): EvidenceAssociationAuthMeta {
    const meta: EvidenceAssociationAuthMeta = { association: structuredClone(assoc) };

    if (assoc.targetType === 'TEARDOWN_SESSION' && assoc.teardownSessionId) {
      const s = this.sessionRepo.sessions.get(assoc.teardownSessionId);
      meta.sessionAssignedOperatorId = s?.assignedOperatorId ?? null;
    } else if (assoc.targetType === 'SESSION_OBSERVATION' && assoc.sessionObservationId) {
      for (const s of this.sessionRepo.sessions.values()) {
        if (s.observations.some((o) => o.id === assoc.sessionObservationId)) {
          meta.sessionAssignedOperatorId = s.assignedOperatorId;
          break;
        }
      }
    } else if (assoc.targetType === 'INCIDENT' && assoc.incidentId) {
      const inc = this.incidentRepo.incidents.get(assoc.incidentId);
      if (inc) {
        meta.incidentReporterId = inc.reporterId;
        meta.incidentInvestigatorId = inc.assignedInvestigatorId;
        const ses = inc.teardownSessionId
          ? this.sessionRepo.sessions.get(inc.teardownSessionId)
          : null;
        meta.incidentSessionOperatorId = ses?.assignedOperatorId ?? null;
      }
    } else if (assoc.targetType === 'PROCEDURE' && assoc.procedureId) {
      const p = this.procedureRepo.procedures.get(assoc.procedureId);
      if (p) {
        meta.procedureIsArchived = p.isArchived;
        meta.procedureHasApprovedVersion = p.versions.some((v) => v.status === 'APPROVED');
      }
    } else if (assoc.targetType === 'PROCEDURE_VERSION' && assoc.procedureVersionId) {
      for (const p of this.procedureRepo.procedures.values()) {
        const v = p.versions.find((ver) => ver.id === assoc.procedureVersionId);
        if (v) {
          meta.procedureIsArchived = p.isArchived;
          meta.procedureVersionStatus = v.status;
          break;
        }
      }
    }

    return meta;
  }

  private hydrate(stored: StoredEvidence): EvidenceRecordWithMeta {
    const active = stored.associations.filter((a) => a.removedAt === null);
    const activeAuth = active.map((a) => this.buildAuthMeta(a));

    return {
      storageKey: stored.storageKey,
      associationAuth: activeAuth,
      detail: {
        id: stored.id,
        evidenceCode: stored.evidenceCode,
        originalFilename: stored.originalFilename,
        mimeType: stored.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        sha256Hash: stored.sha256Hash,
        category: stored.category,
        description: stored.description,
        storageStatus: stored.storageStatus,
        isDemo: stored.isDemo,
        isPreviewableImage: isSafePreviewImageMime(stored.mimeType),
        uploadedBy: this.getActor(stored.uploadedById),
        uploadedAt: stored.uploadedAt,
        archivedBy: stored.archivedById ? this.getActor(stored.archivedById) : null,
        archivedAt: stored.archivedAt,
        archiveReason: stored.archiveReason,
        associationCount: active.length,
        createdAt: stored.createdAt,
        updatedAt: stored.updatedAt,
        associations: structuredClone(active),
      },
    };
  }

  async list(
    organizationId: string,
    filter: ListEvidenceFilter,
  ): Promise<EvidenceRecordWithMeta[]> {
    const results: EvidenceRecordWithMeta[] = [];

    for (const stored of this.records.values()) {
      if (stored.organizationId !== organizationId) continue;
      if (filter.category && stored.category !== filter.category) continue;
      if (filter.storageStatus && stored.storageStatus !== filter.storageStatus) continue;
      if (filter.dataScope === 'OPERATIONAL' && stored.isDemo) continue;
      if (filter.dataScope === 'DEMO' && !stored.isDemo) continue;

      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hit =
          stored.evidenceCode.toLowerCase().includes(q) ||
          stored.originalFilename.toLowerCase().includes(q) ||
          (stored.description?.toLowerCase().includes(q) ?? false);
        if (!hit) continue;
      }

      const active = stored.associations.filter((a) => a.removedAt === null);
      if (filter.batteryPackId && !active.some((a) => a.batteryPackId === filter.batteryPackId)) {
        continue;
      }
      if (
        filter.teardownSessionId &&
        !active.some((a) => a.teardownSessionId === filter.teardownSessionId)
      ) {
        continue;
      }
      if (
        filter.sessionObservationId &&
        !active.some((a) => a.sessionObservationId === filter.sessionObservationId)
      ) {
        continue;
      }
      if (filter.incidentId && !active.some((a) => a.incidentId === filter.incidentId)) {
        continue;
      }
      if (filter.procedureId && !active.some((a) => a.procedureId === filter.procedureId)) {
        continue;
      }
      if (
        filter.procedureVersionId &&
        !active.some((a) => a.procedureVersionId === filter.procedureVersionId)
      ) {
        continue;
      }

      results.push(this.hydrate(stored));
    }

    results.sort((a, b) => b.detail.uploadedAt.localeCompare(a.detail.uploadedAt));
    return results;
  }

  async findById(organizationId: string, id: string): Promise<EvidenceRecordWithMeta | null> {
    const stored = this.records.get(id);
    if (!stored || stored.organizationId !== organizationId) return null;
    return this.hydrate(stored);
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    for (const s of this.records.values()) {
      if (s.organizationId === organizationId && s.evidenceCode === code) return { id: s.id };
    }
    return null;
  }

  async lookupTarget(
    organizationId: string,
    targetType: EvidenceTargetType,
    targetId: string,
  ): Promise<EvidenceTargetLookup | null> {
    if (targetType === 'BATTERY_PACK') {
      if (this.batteryRepo.orgByBatteryId.get(targetId) !== organizationId) return null;
      const b = this.batteryRepo.records.get(targetId);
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
      const s = this.sessionRepo.sessions.get(targetId);
      if (!s || s.organizationId !== organizationId) return null;
      return {
        targetType,
        targetId: s.id,
        targetLabel: s.sessionCode,
        isDemo: s.isDemo,
        sessionAssignedOperatorId: s.assignedOperatorId,
      };
    }

    if (targetType === 'SESSION_OBSERVATION') {
      for (const s of this.sessionRepo.sessions.values()) {
        if (s.organizationId !== organizationId) continue;
        const o = s.observations.find((obs) => obs.id === targetId);
        if (o) {
          return {
            targetType,
            targetId: o.id,
            targetLabel: `${s.sessionCode} (${o.observationType})`,
            isDemo: s.isDemo,
            sessionAssignedOperatorId: s.assignedOperatorId,
          };
        }
      }
      return null;
    }

    if (targetType === 'INCIDENT') {
      const inc = this.incidentRepo.incidents.get(targetId);
      if (!inc || inc.organizationId !== organizationId) return null;
      const ses = inc.teardownSessionId
        ? this.sessionRepo.sessions.get(inc.teardownSessionId)
        : null;
      return {
        targetType,
        targetId: inc.id,
        targetLabel: `${inc.incidentCode} -- ${inc.title}`,
        isDemo: inc.isDemo,
        incidentReporterId: inc.reporterId,
        incidentInvestigatorId: inc.assignedInvestigatorId,
        incidentSessionOperatorId: ses?.assignedOperatorId ?? null,
      };
    }

    if (targetType === 'PROCEDURE') {
      if (this.procedureRepo.orgByProcedureId.get(targetId) !== organizationId) return null;
      const p = this.procedureRepo.procedures.get(targetId);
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

    for (const p of this.procedureRepo.procedures.values()) {
      if (this.procedureRepo.orgByProcedureId.get(p.id) !== organizationId) continue;
      const v = p.versions.find((ver) => ver.id === targetId);
      if (v) {
        return {
          targetType,
          targetId: v.id,
          targetLabel: `${p.code} v${v.versionNumber}`,
          isDemo: p.isDemo,
          procedureIsArchived: p.isArchived,
          procedureVersionStatus: v.status,
        };
      }
    }

    return null;
  }

  private createAssociationObj(
    evidenceId: string,
    targetType: EvidenceTargetType,
    targetId: string,
    targetLabel: string,
    actorId: string,
    ts: string,
  ): EvidenceAssociation {
    return {
      id: crypto.randomUUID(),
      evidenceId,
      targetType,
      targetId,
      targetLabel,
      batteryPackId: targetType === 'BATTERY_PACK' ? targetId : null,
      teardownSessionId: targetType === 'TEARDOWN_SESSION' ? targetId : null,
      sessionObservationId: targetType === 'SESSION_OBSERVATION' ? targetId : null,
      incidentId: targetType === 'INCIDENT' ? targetId : null,
      procedureId: targetType === 'PROCEDURE' ? targetId : null,
      procedureVersionId: targetType === 'PROCEDURE_VERSION' ? targetId : null,
      associatedBy: this.getActor(actorId),
      associatedAt: ts,
      removedAt: null,
      removedBy: null,
      removalReason: null,
    };
  }

  async create(input: CreateEvidenceRecordInput): Promise<EvidenceRecordWithMeta> {
    const id = crypto.randomUUID();
    const ts = input.uploadedAt.toISOString();
    const associations: EvidenceAssociation[] = [];
    const events: EvidenceEvent[] = [
      {
        id: crypto.randomUUID(),
        evidenceId: id,
        eventType: 'UPLOADED',
        description: `Uploaded ${input.originalFilename} (${input.mimeType}, ${input.fileSizeBytes} bytes).`,
        metadata: { sha256Hash: input.sha256Hash, category: input.category },
        actor: this.getActor(input.uploadedById),
        createdAt: ts,
      },
    ];

    if (input.initialAssociation) {
      associations.push(
        this.createAssociationObj(
          id,
          input.initialAssociation.targetType,
          input.initialAssociation.targetId,
          input.initialAssociation.targetLabel,
          input.uploadedById,
          ts,
        ),
      );
      events.push({
        id: crypto.randomUUID(),
        evidenceId: id,
        eventType: 'ASSOCIATED',
        description: `Associated with ${input.initialAssociation.targetType}: ${input.initialAssociation.targetLabel}.`,
        metadata: {
          targetType: input.initialAssociation.targetType,
          targetId: input.initialAssociation.targetId,
        },
        actor: this.getActor(input.uploadedById),
        createdAt: ts,
      });
    }

    const stored: StoredEvidence = {
      id,
      organizationId: input.organizationId,
      evidenceCode: input.evidenceCode,
      originalFilename: input.originalFilename,
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      fileSizeBytes: input.fileSizeBytes,
      sha256Hash: input.sha256Hash,
      category: input.category,
      description: input.description,
      storageStatus: 'ACTIVE',
      isDemo: input.isDemo,
      uploadedById: input.uploadedById,
      uploadedAt: ts,
      archivedById: null,
      archivedAt: null,
      archiveReason: null,
      createdAt: ts,
      updatedAt: ts,
      associations,
      events,
    };

    this.records.set(id, stored);
    return this.hydrate(stored);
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
    const stored = this.records.get(params.evidenceId);
    if (
      !stored ||
      stored.organizationId !== params.organizationId ||
      stored.storageStatus !== 'ACTIVE'
    ) {
      return null;
    }

    const dup = stored.associations.find(
      (a) =>
        a.removedAt === null &&
        a.targetType === params.targetType &&
        a.targetId === params.targetId,
    );
    if (dup) return this.hydrate(stored);

    const ts = params.timestamp.toISOString();
    stored.associations.push(
      this.createAssociationObj(
        stored.id,
        params.targetType,
        params.targetId,
        params.targetLabel,
        params.actorUserId,
        ts,
      ),
    );
    stored.events.push({
      id: crypto.randomUUID(),
      evidenceId: stored.id,
      eventType: 'ASSOCIATED',
      description: `Associated with ${params.targetType}: ${params.targetLabel}.`,
      metadata: { targetType: params.targetType, targetId: params.targetId },
      actor: this.getActor(params.actorUserId),
      createdAt: ts,
    });
    stored.updatedAt = ts;
    return this.hydrate(stored);
  }

  async removeAssociation(params: {
    organizationId: string;
    evidenceId: string;
    associationId: string;
    actorUserId: string;
    timestamp: Date;
    reason?: string | null;
  }): Promise<{ record: EvidenceRecordWithMeta; removedAssociation: EvidenceAssociation } | null> {
    const stored = this.records.get(params.evidenceId);
    if (!stored || stored.organizationId !== params.organizationId) return null;

    const assoc = stored.associations.find(
      (a) => a.id === params.associationId && a.removedAt === null,
    );
    if (!assoc) return null;

    const ts = params.timestamp.toISOString();
    assoc.removedAt = ts;
    assoc.removedBy = this.getActor(params.actorUserId);
    assoc.removalReason = params.reason ?? null;

    stored.events.push({
      id: crypto.randomUUID(),
      evidenceId: stored.id,
      eventType: 'ASSOCIATION_REMOVED',
      description: `Removed association with ${assoc.targetType} (${assoc.targetLabel}).`,
      metadata: { associationId: assoc.id, reason: params.reason ?? null },
      actor: this.getActor(params.actorUserId),
      createdAt: ts,
    });
    stored.updatedAt = ts;

    return { record: this.hydrate(stored), removedAssociation: structuredClone(assoc) };
  }

  async archive(params: {
    organizationId: string;
    evidenceId: string;
    actorUserId: string;
    timestamp: Date;
    reason: string;
  }): Promise<EvidenceRecordWithMeta | null> {
    const stored = this.records.get(params.evidenceId);
    if (
      !stored ||
      stored.organizationId !== params.organizationId ||
      stored.storageStatus === 'ARCHIVED'
    ) {
      return null;
    }

    const ts = params.timestamp.toISOString();
    stored.storageStatus = 'ARCHIVED';
    stored.archivedAt = ts;
    stored.archivedById = params.actorUserId;
    stored.archiveReason = params.reason;
    stored.updatedAt = ts;

    stored.events.push({
      id: crypto.randomUUID(),
      evidenceId: stored.id,
      eventType: 'ARCHIVED',
      description: `Evidence archived: ${params.reason}`,
      metadata: { reason: params.reason },
      actor: this.getActor(params.actorUserId),
      createdAt: ts,
    });

    return this.hydrate(stored);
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
    const stored = this.records.get(params.evidenceId);
    if (!stored || stored.organizationId !== params.organizationId) return;
    stored.events.push({
      id: crypto.randomUUID(),
      evidenceId: stored.id,
      eventType: params.eventType,
      description: params.description,
      metadata: params.metadata ? structuredClone(params.metadata) : null,
      actor: this.getActor(params.actorUserId),
      createdAt: params.timestamp.toISOString(),
    });
  }

  async getHistory(
    organizationId: string,
    evidenceId: string,
  ): Promise<{
    events: EvidenceEvent[];
    associations: EvidenceAssociation[];
  } | null> {
    const stored = this.records.get(evidenceId);
    if (!stored || stored.organizationId !== organizationId) return null;
    return {
      events: structuredClone(stored.events),
      associations: structuredClone(stored.associations),
    };
  }
}
