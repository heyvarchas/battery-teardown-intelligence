import crypto from 'node:crypto';

import {
  archiveEvidenceSchema,
  createEvidenceAssociationSchema,
  evidenceAssociationParamsSchema,
  evidenceDetailSchema,
  evidenceHistoryResponseSchema,
  evidenceIdParamSchema,
  evidenceListResponseSchema,
  hasPermission,
  isSafePreviewImageMime,
  listEvidenceQuerySchema,
  removeEvidenceAssociationSchema,
  uploadEvidenceMetadataSchema,
  type PublicUser,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { env } from '../config/env.js';
import { requireActiveOrganization } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type {
  EvidenceRecordWithMeta,
  EvidenceRepository,
  EvidenceTargetLookup,
} from '../repositories/evidenceRepository.js';
import {
  sanitizeOriginalFilename,
  validateFileSignature,
  type EvidenceStorage,
} from '../storage/evidenceStorage.js';
import { MultipartParseError, parseMultipartEvidenceUpload } from '../storage/multipartStream.js';

export interface EvidenceRouterOptions {
  evidenceRepository: EvidenceRepository;
  evidenceStorage: EvidenceStorage;
  auditRepository: AuditRepository;
  maxUploadBytes?: number;
  now?: () => Date;
}

function canUploadEvidence(user: PublicUser): boolean {
  return (
    hasPermission(user.roles, 'batteries:write') ||
    hasPermission(user.roles, 'procedures:draft_write') ||
    hasPermission(user.roles, 'sessions:execute') ||
    hasPermission(user.roles, 'sessions:manage') ||
    hasPermission(user.roles, 'incidents:report') ||
    hasPermission(user.roles, 'incidents:manage')
  );
}

function isEvidenceManager(user: PublicUser): boolean {
  return (
    hasPermission(user.roles, 'sessions:manage') || hasPermission(user.roles, 'incidents:manage')
  );
}

function canAccessEvidence(user: PublicUser, record: EvidenceRecordWithMeta): boolean {
  if (isEvidenceManager(user)) {
    return true;
  }

  if (record.detail.uploadedBy.id === user.id) {
    return true;
  }

  for (const meta of record.associationAuth) {
    const type = meta.association.targetType;
    if (type === 'BATTERY_PACK' && hasPermission(user.roles, 'batteries:read')) {
      return true;
    }
    if (
      (type === 'TEARDOWN_SESSION' || type === 'SESSION_OBSERVATION') &&
      meta.sessionAssignedOperatorId === user.id
    ) {
      return true;
    }
    if (
      type === 'INCIDENT' &&
      (meta.incidentReporterId === user.id ||
        meta.incidentInvestigatorId === user.id ||
        meta.incidentSessionOperatorId === user.id)
    ) {
      return true;
    }
    if (type === 'PROCEDURE') {
      if (hasPermission(user.roles, 'procedures:read_all')) return true;
      if (
        hasPermission(user.roles, 'procedures:read_approved') &&
        !meta.procedureIsArchived &&
        meta.procedureHasApprovedVersion
      ) {
        return true;
      }
    }
    if (type === 'PROCEDURE_VERSION') {
      if (hasPermission(user.roles, 'procedures:read_all')) return true;
      if (
        hasPermission(user.roles, 'procedures:read_approved') &&
        !meta.procedureIsArchived &&
        meta.procedureVersionStatus === 'APPROVED'
      ) {
        return true;
      }
    }
  }

  return false;
}

function assertEvidenceReadAccess(user: PublicUser, record: EvidenceRecordWithMeta): void {
  if (!canAccessEvidence(user, record)) {
    throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this evidence record.');
  }
}

function assertCanModifyTargetAssociation(user: PublicUser, target: EvidenceTargetLookup): void {
  if (target.targetType === 'BATTERY_PACK') {
    if (!hasPermission(user.roles, 'batteries:write')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Modifying battery pack evidence associations requires catalogue write permission.',
      );
    }
    return;
  }

  if (target.targetType === 'PROCEDURE') {
    if (!hasPermission(user.roles, 'procedures:draft_write')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Modifying procedure reference evidence requires Author (procedures:draft_write) permission.',
      );
    }
    if (target.procedureIsArchived) {
      throw new AppError(
        409,
        'PROCEDURE_ARCHIVED',
        'Cannot modify evidence associations on an archived procedure.',
      );
    }
    return;
  }

  if (target.targetType === 'PROCEDURE_VERSION') {
    if (!hasPermission(user.roles, 'procedures:draft_write')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Modifying procedure version reference evidence requires Author (procedures:draft_write) permission.',
      );
    }
    if (target.procedureIsArchived || target.procedureVersionStatus !== 'DRAFT') {
      throw new AppError(
        409,
        'IMMUTABLE_VERSION',
        'Evidence associations may only be modified on DRAFT procedure versions.',
      );
    }
    return;
  }

  if (target.targetType === 'TEARDOWN_SESSION' || target.targetType === 'SESSION_OBSERVATION') {
    if (
      hasPermission(user.roles, 'sessions:manage') ||
      (hasPermission(user.roles, 'sessions:execute') &&
        target.sessionAssignedOperatorId === user.id)
    ) {
      return;
    }
    throw new AppError(
      403,
      'FORBIDDEN',
      'You can only associate evidence with teardown sessions assigned to you.',
    );
  }

  if (target.targetType === 'INCIDENT') {
    if (
      hasPermission(user.roles, 'incidents:manage') ||
      (hasPermission(user.roles, 'incidents:report') &&
        (target.incidentReporterId === user.id ||
          target.incidentInvestigatorId === user.id ||
          target.incidentSessionOperatorId === user.id))
    ) {
      return;
    }
    throw new AppError(
      403,
      'FORBIDDEN',
      'You can only associate evidence with incidents you are authorized to access.',
    );
  }
}

function generateEvidenceCode(now: Date): string {
  const yr = now.getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `EVD-${yr}-${suffix}`;
}

export function createEvidenceRouter(options: EvidenceRouterOptions): Router {
  const router = Router();
  const { evidenceRepository, evidenceStorage, auditRepository } = options;
  const maxUploadBytes = options.maxUploadBytes ?? env.evidenceMaxFileSizeBytes;
  const getNow = options.now ?? (() => new Date());

  // Enforce active organization across all evidence routes
  router.use(requireActiveOrganization);

  router.post('/', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const actor = req.auth!.user;
    if (!canUploadEvidence(actor)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Your role does not have permission to upload evidence files.',
      );
    }

    let parsed;
    try {
      parsed = await parseMultipartEvidenceUpload(req, evidenceStorage, {
        maxFileBytes: maxUploadBytes,
        now: getNow(),
      });
    } catch (error) {
      if (error instanceof MultipartParseError) {
        throw new AppError(error.statusCode, error.code, error.message);
      }
      throw error;
    }

    if (!parsed.file) {
      throw new AppError(400, 'MISSING_FILE', 'An evidence file part is required.');
    }

    const uploadedStorageKey = parsed.file.saved.storageKey;

    try {
      const sig = validateFileSignature(
        parsed.file.declaredMimeType,
        parsed.file.saved.headerSample,
        parsed.file.saved.sizeBytes,
      );
      if (!sig.ok) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', sig.reason);
      }

      const metadata = uploadEvidenceMetadataSchema.parse({
        evidenceCode: parsed.fields.evidenceCode,
        category: parsed.fields.category,
        description: parsed.fields.description,
        isDemo: parsed.fields.isDemo,
        targetType: parsed.fields.targetType,
        targetId: parsed.fields.targetId,
      });

      const now = getNow();
      const evidenceCode = metadata.evidenceCode ?? generateEvidenceCode(now);

      const existingCode = await evidenceRepository.findByCode(orgId, evidenceCode);
      if (existingCode) {
        throw new AppError(409, 'CONFLICT', `Evidence code "${evidenceCode}" already exists.`);
      }

      let initialAssociation:
        | { targetType: typeof metadata.targetType & string; targetId: string; targetLabel: string }
        | undefined;
      let resolvedIsDemo = metadata.isDemo;

      if (metadata.targetType && metadata.targetId) {
        const target = await evidenceRepository.lookupTarget(
          orgId,
          metadata.targetType,
          metadata.targetId,
        );
        if (!target) {
          throw new AppError(
            404,
            'TARGET_NOT_FOUND',
            `Associated ${metadata.targetType} "${metadata.targetId}" was not found in this organization.`,
          );
        }
        assertCanModifyTargetAssociation(actor, target);
        initialAssociation = {
          targetType: target.targetType,
          targetId: target.targetId,
          targetLabel: target.targetLabel,
        };
        if (target.isDemo) {
          resolvedIsDemo = true;
        }
      }

      const safeOriginalFilename = sanitizeOriginalFilename(
        parsed.file.originalFilename,
        sig.extension,
      );

      const created = await evidenceRepository.create({
        organizationId: orgId,
        evidenceCode,
        originalFilename: safeOriginalFilename,
        storageKey: uploadedStorageKey,
        mimeType: sig.canonicalMime,
        fileSizeBytes: parsed.file.saved.sizeBytes,
        sha256Hash: parsed.file.saved.sha256Hash,
        category: metadata.category,
        description: metadata.description ?? null,
        isDemo: resolvedIsDemo,
        uploadedById: actor.id,
        uploadedAt: now,
        initialAssociation,
      });

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'evidence.uploaded',
        resourceType: 'evidence',
        resourceId: created.detail.id,
        metadata: {
          evidenceCode: created.detail.evidenceCode,
          mimeType: created.detail.mimeType,
          fileSizeBytes: created.detail.fileSizeBytes,
          sha256Hash: created.detail.sha256Hash,
          category: created.detail.category,
          isDemo: created.detail.isDemo,
          ...(initialAssociation
            ? {
                initialTargetType: initialAssociation.targetType,
                initialTargetId: initialAssociation.targetId,
              }
            : {}),
        },
      });

      res.status(201).json(evidenceDetailSchema.parse(created.detail));
    } catch (error) {
      await evidenceStorage.deleteTemporaryObject(uploadedStorageKey);
      throw error;
    }
  });

  router.get('/', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const actor = req.auth!.user;
    const q = req.query;
    const filter = listEvidenceQuerySchema.parse({
      search: typeof q.search === 'string' ? q.search : undefined,
      category: typeof q.category === 'string' ? q.category : undefined,
      storageStatus: typeof q.storageStatus === 'string' ? q.storageStatus : undefined,
      dataScope: typeof q.dataScope === 'string' ? q.dataScope : undefined,
      batteryPackId: typeof q.batteryPackId === 'string' ? q.batteryPackId : undefined,
      teardownSessionId: typeof q.teardownSessionId === 'string' ? q.teardownSessionId : undefined,
      sessionObservationId:
        typeof q.sessionObservationId === 'string' ? q.sessionObservationId : undefined,
      incidentId: typeof q.incidentId === 'string' ? q.incidentId : undefined,
      procedureId: typeof q.procedureId === 'string' ? q.procedureId : undefined,
      procedureVersionId:
        typeof q.procedureVersionId === 'string' ? q.procedureVersionId : undefined,
    });

    const records = await evidenceRepository.list(orgId, filter);
    const authorized = records.filter((r) => canAccessEvidence(actor, r)).map((r) => r.detail);

    const payload = evidenceListResponseSchema.parse({
      items: authorized,
      total: authorized.length,
    });
    res.status(200).json(payload);
  });

  router.get('/:id', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = evidenceIdParamSchema.parse(req.params);
    const record = await evidenceRepository.findById(orgId, id);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    assertEvidenceReadAccess(req.auth!.user, record);
    res.status(200).json(evidenceDetailSchema.parse(record.detail));
  });

  router.get('/:id/download', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = evidenceIdParamSchema.parse(req.params);
    const actor = req.auth!.user;
    const record = await evidenceRepository.findById(orgId, id);

    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    assertEvidenceReadAccess(actor, record);

    const verified = await evidenceStorage.verifyAndOpenReadStream(
      record.storageKey,
      record.detail.sha256Hash,
    );

    if (!verified.ok) {
      const now = getNow();
      await evidenceRepository.recordEvent({
        organizationId: orgId,
        evidenceId: id,
        eventType: 'INTEGRITY_FAILURE',
        description: `Integrity check failed during retrieval (${verified.reason}).`,
        actorUserId: actor.id,
        timestamp: now,
        metadata: { reason: verified.reason },
      });
      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'evidence.integrity_failure',
        resourceType: 'evidence',
        resourceId: id,
        metadata: { reason: verified.reason },
      });

      throw new AppError(
        500,
        'INTEGRITY_CHECK_FAILED',
        'Evidence file failed integrity verification or is unavailable in storage.',
      );
    }

    const requestedInline = req.query.disposition === 'inline';
    const allowInline = requestedInline && isSafePreviewImageMime(record.detail.mimeType);
    const disposition = allowInline ? 'inline' : 'attachment';
    const safeFilename = record.detail.originalFilename.replace(/["\\\r\n]/g, '_');

    const now = getNow();
    await evidenceRepository.recordEvent({
      organizationId: orgId,
      evidenceId: id,
      eventType: 'DOWNLOADED',
      description: `Evidence retrieved (${disposition}).`,
      actorUserId: actor.id,
      timestamp: now,
      metadata: { disposition },
    });
    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'evidence.downloaded',
      resourceType: 'evidence',
      resourceId: id,
      metadata: { disposition },
    });

    res.status(200);
    res.setHeader('Content-Type', record.detail.mimeType);
    res.setHeader('Content-Length', String(verified.sizeBytes));
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('ETag', `"sha256-${record.detail.sha256Hash}"`);

    verified.stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });
    verified.stream.pipe(res);
  });

  router.post('/:id/associations', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = evidenceIdParamSchema.parse(req.params);
    const body = createEvidenceAssociationSchema.parse(req.body);
    const actor = req.auth!.user;

    const record = await evidenceRepository.findById(orgId, id);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    assertEvidenceReadAccess(actor, record);

    if (record.detail.storageStatus !== 'ACTIVE') {
      throw new AppError(
        409,
        'EVIDENCE_ARCHIVED',
        'Archived evidence cannot be linked to new records.',
      );
    }

    const target = await evidenceRepository.lookupTarget(orgId, body.targetType, body.targetId);
    if (!target) {
      throw new AppError(
        404,
        'TARGET_NOT_FOUND',
        `${body.targetType} "${body.targetId}" was not found in this organization.`,
      );
    }

    assertCanModifyTargetAssociation(actor, target);

    const updated = await evidenceRepository.addAssociation({
      organizationId: orgId,
      evidenceId: id,
      targetType: target.targetType,
      targetId: target.targetId,
      targetLabel: target.targetLabel,
      actorUserId: actor.id,
      timestamp: getNow(),
    });

    if (!updated) {
      throw new AppError(409, 'EVIDENCE_ARCHIVED', 'Unable to associate evidence.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'evidence.associated',
      resourceType: 'evidence',
      resourceId: id,
      metadata: {
        targetType: target.targetType,
        targetId: target.targetId,
      },
    });

    res.status(201).json(evidenceDetailSchema.parse(updated.detail));
  });

  router.delete('/:id/associations/:associationId', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id, associationId } = evidenceAssociationParamsSchema.parse(req.params);
    const body = removeEvidenceAssociationSchema.parse(req.body ?? {});
    const actor = req.auth!.user;

    const record = await evidenceRepository.findById(orgId, id);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    assertEvidenceReadAccess(actor, record);

    const assocMeta = record.associationAuth.find((m) => m.association.id === associationId);
    if (!assocMeta) {
      throw new AppError(
        404,
        'ASSOCIATION_NOT_FOUND',
        `Active association "${associationId}" was not found on evidence "${id}".`,
      );
    }

    const target = await evidenceRepository.lookupTarget(
      orgId,
      assocMeta.association.targetType,
      assocMeta.association.targetId,
    );
    if (target) {
      assertCanModifyTargetAssociation(actor, target);
    }

    const removed = await evidenceRepository.removeAssociation({
      organizationId: orgId,
      evidenceId: id,
      associationId,
      actorUserId: actor.id,
      timestamp: getNow(),
      reason: body.reason ?? null,
    });

    if (!removed) {
      throw new AppError(404, 'ASSOCIATION_NOT_FOUND', 'Association was not found.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'evidence.association_removed',
      resourceType: 'evidence',
      resourceId: id,
      metadata: {
        associationId,
        targetType: removed.removedAssociation.targetType,
        targetId: removed.removedAssociation.targetId,
        reason: body.reason ?? null,
      },
    });

    res.status(200).json(evidenceDetailSchema.parse(removed.record.detail));
  });

  router.post('/:id/archive', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = evidenceIdParamSchema.parse(req.params);
    const body = archiveEvidenceSchema.parse(req.body);
    const actor = req.auth!.user;

    const record = await evidenceRepository.findById(orgId, id);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    assertEvidenceReadAccess(actor, record);

    const canArchive =
      isEvidenceManager(actor) ||
      (hasPermission(actor.roles, 'procedures:archive') &&
        record.detail.uploadedBy.id === actor.id);

    if (!canArchive) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Archiving evidence requires Supervisor, Safety Officer, Administrator, or Procedure Archive authority.',
      );
    }

    if (record.detail.storageStatus === 'ARCHIVED') {
      throw new AppError(409, 'ALREADY_ARCHIVED', 'Evidence record is already archived.');
    }

    const archived = await evidenceRepository.archive({
      organizationId: orgId,
      evidenceId: id,
      actorUserId: actor.id,
      timestamp: getNow(),
      reason: body.reason,
    });

    if (!archived) {
      throw new AppError(409, 'ALREADY_ARCHIVED', 'Unable to archive evidence.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'evidence.archived',
      resourceType: 'evidence',
      resourceId: id,
      metadata: { reason: body.reason },
    });

    res.status(200).json(evidenceDetailSchema.parse(archived.detail));
  });

  router.get('/:id/history', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = evidenceIdParamSchema.parse(req.params);
    const record = await evidenceRepository.findById(orgId, id);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    assertEvidenceReadAccess(req.auth!.user, record);

    const history = await evidenceRepository.getHistory(orgId, id);
    if (!history) {
      throw new AppError(404, 'NOT_FOUND', `Evidence "${id}" was not found.`);
    }

    const payload = evidenceHistoryResponseSchema.parse({
      evidenceId: id,
      events: history.events,
      associations: history.associations,
    });
    res.status(200).json(payload);
  });

  return router;
}
