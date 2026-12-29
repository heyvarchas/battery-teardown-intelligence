import crypto from 'node:crypto';

import type {
  ActorSummary,
  CreateProcedureData,
  CreateProcedureVersionData,
  ProcedureDetail,
  ProcedureReview,
  ProcedureSummary,
  ProcedureVersion,
  ReviewDecision,
  UpdateProcedureDraftData,
} from '@battery-teardown/shared';

import { computeProcedureVersionHash } from '../../src/procedures/integrity.js';
import type {
  ListProceduresFilter,
  ProcedureRepository,
  ReviewQueueRecord,
} from '../../src/repositories/procedureRepository.js';
import type { InMemoryAuthRepository, InMemoryBatteryRepository } from './inMemoryStores.js';

export class InMemoryProcedureRepository implements ProcedureRepository {
  public readonly procedures = new Map<string, ProcedureDetail>();
  public readonly orgByProcedureId = new Map<string, string>();
  private readonly authRepo: InMemoryAuthRepository;
  private readonly batteryRepo: InMemoryBatteryRepository;

  constructor(authRepo: InMemoryAuthRepository, batteryRepo: InMemoryBatteryRepository) {
    this.authRepo = authRepo;
    this.batteryRepo = batteryRepo;
  }

  private getActor(userId: string): ActorSummary {
    const u = this.authRepo.users.get(userId);
    if (!u) {
      throw new Error(`Test user ${userId} not found`);
    }
    return { id: u.id, displayName: u.displayName, email: u.email };
  }

  private cloneDetail(detail: ProcedureDetail): ProcedureDetail {
    const cloned = structuredClone(detail);
    cloned.versions.sort((a, b) => b.versionNumber - a.versionNumber);
    cloned.latestVersion = cloned.versions[0] ?? null;
    cloned.activeApprovedVersion = cloned.versions.find((v) => v.status === 'APPROVED') ?? null;
    cloned.versionCount = cloned.versions.length;
    return cloned;
  }

  private toSummary(detail: ProcedureDetail): ProcedureSummary {
    const { versions: _v, ...summary } = this.cloneDetail(detail);
    return summary;
  }

  private isInOrg(procedureId: string, organizationId: string): boolean {
    return this.orgByProcedureId.get(procedureId) === organizationId;
  }

  async list(organizationId: string, filter: ListProceduresFilter): Promise<ProcedureSummary[]> {
    const all = Array.from(this.procedures.values()).filter((p) => {
      if (!this.isInOrg(p.id, organizationId)) return false;
      if (!filter.includeArchived && p.isArchived) return false;
      if (filter.status && !p.versions.some((v) => v.status === filter.status)) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hit =
          p.code.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          (p.batteryModelLabel?.toLowerCase().includes(q) ?? false);
        if (!hit) return false;
      }
      return true;
    });

    return all.map((p) => this.toSummary(p));
  }

  async listApprovedCandidates(
    organizationId: string,
    search?: string,
  ): Promise<ProcedureDetail[]> {
    return Array.from(this.procedures.values())
      .filter((p) => {
        if (!this.isInOrg(p.id, organizationId)) return false;
        if (p.isArchived) return false;
        if (!p.versions.some((v) => v.status === 'APPROVED')) return false;
        if (search) {
          const q = search.toLowerCase();
          return p.code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q);
        }
        return true;
      })
      .map((p) => this.cloneDetail(p));
  }

  async listReviewQueue(organizationId: string): Promise<ReviewQueueRecord[]> {
    const queue: ReviewQueueRecord[] = [];
    for (const p of this.procedures.values()) {
      if (!this.isInOrg(p.id, organizationId)) continue;
      if (p.isArchived) continue;
      for (const v of p.versions) {
        if (v.status === 'IN_REVIEW') {
          queue.push({
            procedure: {
              id: p.id,
              code: p.code,
              title: p.title,
              batteryPack: p.batteryPack,
              batteryModelLabel: p.batteryModelLabel,
              isDemo: p.isDemo,
            },
            version: structuredClone(v),
          });
        }
      }
    }
    return queue;
  }

  async findById(organizationId: string, id: string): Promise<ProcedureDetail | null> {
    if (!this.isInOrg(id, organizationId)) return null;
    const p = this.procedures.get(id);
    return p ? this.cloneDetail(p) : null;
  }

  async findByCode(organizationId: string, code: string): Promise<{ id: string } | null> {
    for (const p of this.procedures.values()) {
      if (this.isInOrg(p.id, organizationId) && p.code === code) return { id: p.id };
    }
    return null;
  }

  async batteryPackExists(organizationId: string, id: string): Promise<boolean> {
    return (
      this.batteryRepo.records.has(id) && this.batteryRepo.orgByBatteryId.get(id) === organizationId
    );
  }

  async createProcedure(
    organizationId: string,
    data: CreateProcedureData,
    authorId: string,
  ): Promise<ProcedureDetail> {
    const now = new Date().toISOString();
    const procedureId = crypto.randomUUID();
    const author = this.getActor(authorId);
    const battery =
      data.batteryPackId &&
      this.batteryRepo.orgByBatteryId.get(data.batteryPackId) === organizationId
        ? (this.batteryRepo.records.get(data.batteryPackId) ?? null)
        : null;

    const version: ProcedureVersion = {
      id: crypto.randomUUID(),
      procedureId,
      versionNumber: 1,
      status: 'DRAFT',
      scope: data.scope,
      steps: structuredClone(data.steps),
      sourceReferences: structuredClone(data.sourceReferences),
      changeSummary: data.changeSummary ?? 'Initial draft',
      contentOrigin: data.contentOrigin,
      isAiGenerated: data.isAiGenerated,
      contentHash: computeProcedureVersionHash({
        procedureId,
        versionNumber: 1,
        scope: data.scope,
        steps: data.steps,
        sourceReferences: data.sourceReferences,
        contentOrigin: data.contentOrigin,
        isAiGenerated: data.isAiGenerated,
      }),
      author,
      submittedBy: null,
      approvedBy: null,
      rejectedBy: null,
      submittedAt: null,
      approvedAt: null,
      rejectedAt: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      reviews: [],
    };

    const detail: ProcedureDetail = {
      id: procedureId,
      code: data.code,
      title: data.title,
      summary: data.summary ?? null,
      batteryPackId: data.batteryPackId ?? null,
      batteryPack: battery
        ? {
            id: battery.id,
            manufacturer: battery.manufacturer,
            modelName: battery.modelName,
            isDemo: battery.isDemo,
          }
        : null,
      batteryModelLabel: data.batteryModelLabel ?? null,
      isDemo: data.isDemo,
      isArchived: false,
      archivedAt: null,
      archivedBy: null,
      createdBy: author,
      createdAt: now,
      updatedAt: now,
      latestVersion: version,
      activeApprovedVersion: null,
      versionCount: 1,
      versions: [version],
    };

    this.procedures.set(procedureId, detail);
    this.orgByProcedureId.set(procedureId, organizationId);
    return this.cloneDetail(detail);
  }

  async updateDraftVersion(
    organizationId: string,
    procedureId: string,
    versionId: string,
    data: UpdateProcedureDraftData,
  ): Promise<ProcedureDetail | null> {
    if (!this.isInOrg(procedureId, organizationId)) return null;
    const proc = this.procedures.get(procedureId);
    if (!proc) return null;
    const version = proc.versions.find((v) => v.id === versionId);
    if (!version) return null;

    if (data.title !== undefined) proc.title = data.title;
    if (data.summary !== undefined) proc.summary = data.summary;
    if (data.batteryModelLabel !== undefined) proc.batteryModelLabel = data.batteryModelLabel;
    if (data.batteryPackId !== undefined) {
      proc.batteryPackId = data.batteryPackId;
      const b =
        data.batteryPackId &&
        this.batteryRepo.orgByBatteryId.get(data.batteryPackId) === organizationId
          ? (this.batteryRepo.records.get(data.batteryPackId) ?? null)
          : null;
      proc.batteryPack = b
        ? { id: b.id, manufacturer: b.manufacturer, modelName: b.modelName, isDemo: b.isDemo }
        : null;
    }

    if (data.scope !== undefined) version.scope = data.scope;
    if (data.steps !== undefined) version.steps = structuredClone(data.steps);
    if (data.sourceReferences !== undefined) {
      version.sourceReferences = structuredClone(data.sourceReferences);
    }
    if (data.changeSummary !== undefined) version.changeSummary = data.changeSummary;
    if (data.contentOrigin !== undefined) version.contentOrigin = data.contentOrigin;
    if (data.isAiGenerated !== undefined) version.isAiGenerated = data.isAiGenerated;

    version.contentHash = computeProcedureVersionHash({
      procedureId,
      versionNumber: version.versionNumber,
      scope: version.scope,
      steps: version.steps,
      sourceReferences: version.sourceReferences,
      contentOrigin: version.contentOrigin,
      isAiGenerated: version.isAiGenerated,
    });
    const now = new Date().toISOString();
    version.updatedAt = now;
    proc.updatedAt = now;

    return this.cloneDetail(proc);
  }

  async createNewVersion(
    organizationId: string,
    procedureId: string,
    data: CreateProcedureVersionData,
    authorId: string,
  ): Promise<ProcedureDetail | null> {
    if (!this.isInOrg(procedureId, organizationId)) return null;
    const proc = this.procedures.get(procedureId);
    if (!proc) return null;
    const nextNum = Math.max(0, ...proc.versions.map((v) => v.versionNumber)) + 1;
    const now = new Date().toISOString();
    const version: ProcedureVersion = {
      id: crypto.randomUUID(),
      procedureId,
      versionNumber: nextNum,
      status: 'DRAFT',
      scope: data.scope,
      steps: structuredClone(data.steps),
      sourceReferences: structuredClone(data.sourceReferences),
      changeSummary: data.changeSummary ?? null,
      contentOrigin: data.contentOrigin,
      isAiGenerated: data.isAiGenerated,
      contentHash: computeProcedureVersionHash({
        procedureId,
        versionNumber: nextNum,
        scope: data.scope,
        steps: data.steps,
        sourceReferences: data.sourceReferences,
        contentOrigin: data.contentOrigin,
        isAiGenerated: data.isAiGenerated,
      }),
      author: this.getActor(authorId),
      submittedBy: null,
      approvedBy: null,
      rejectedBy: null,
      submittedAt: null,
      approvedAt: null,
      rejectedAt: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      reviews: [],
    };
    proc.versions.unshift(version);
    proc.updatedAt = now;
    return this.cloneDetail(proc);
  }

  async submitVersion(
    organizationId: string,
    procedureId: string,
    versionId: string,
    submittedById: string,
    submittedAt: Date,
    onBeforeCommit?: (tx: unknown, updated: ProcedureDetail) => Promise<void>,
  ): Promise<ProcedureDetail | null> {
    if (!this.isInOrg(procedureId, organizationId)) return null;
    const proc = this.procedures.get(procedureId);
    if (!proc) return null;
    const version = proc.versions.find((v) => v.id === versionId);
    if (!version) return null;

    version.status = 'IN_REVIEW';
    version.submittedAt = submittedAt.toISOString();
    version.submittedBy = this.getActor(submittedById);
    version.updatedAt = submittedAt.toISOString();
    proc.updatedAt = submittedAt.toISOString();
    const cloned = this.cloneDetail(proc);
    if (onBeforeCommit) {
      await onBeforeCommit(undefined, cloned);
    }
    return cloned;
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
    if (!this.isInOrg(params.procedureId, params.organizationId)) return null;
    const proc = this.procedures.get(params.procedureId);
    if (!proc) return null;
    const version = proc.versions.find((v) => v.id === params.versionId);
    if (!version) return null;

    const ts = params.reviewedAt.toISOString();
    const review: ProcedureReview = {
      id: crypto.randomUUID(),
      procedureVersionId: version.id,
      reviewer: this.getActor(params.reviewerId),
      decision: params.decision,
      comments: params.comments,
      verifiedContentHash: params.verifiedContentHash,
      createdAt: ts,
    };
    version.reviews.unshift(review);

    if (params.decision === 'APPROVED') {
      for (const other of proc.versions) {
        if (other.id !== version.id && other.status === 'APPROVED') {
          other.status = 'ARCHIVED';
          other.archivedAt = ts;
        }
      }
      version.status = 'APPROVED';
      version.approvedAt = ts;
      version.approvedBy = this.getActor(params.reviewerId);
    } else {
      version.status = 'REJECTED';
      version.rejectedAt = ts;
      version.rejectedBy = this.getActor(params.reviewerId);
    }

    version.updatedAt = ts;
    proc.updatedAt = ts;
    const cloned = this.cloneDetail(proc);
    if (params.onBeforeCommit) {
      await params.onBeforeCommit(undefined, cloned);
    }
    return cloned;
  }

  async archiveProcedure(
    organizationId: string,
    procedureId: string,
    archivedById: string,
    archivedAt: Date,
  ): Promise<ProcedureDetail | null> {
    if (!this.isInOrg(procedureId, organizationId)) return null;
    const proc = this.procedures.get(procedureId);
    if (!proc) return null;
    const ts = archivedAt.toISOString();
    for (const v of proc.versions) {
      if (v.status === 'DRAFT' || v.status === 'IN_REVIEW' || v.status === 'APPROVED') {
        v.status = 'ARCHIVED';
        v.archivedAt = ts;
      }
    }
    proc.isArchived = true;
    proc.archivedAt = ts;
    proc.archivedBy = this.getActor(archivedById);
    proc.updatedAt = ts;
    return this.cloneDetail(proc);
  }
}
