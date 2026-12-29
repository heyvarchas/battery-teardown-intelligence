import {
  approvedProcedureListResponseSchema,
  approvedProcedureViewSchema,
  createProcedureSchema,
  createProcedureVersionSchema,
  listProceduresQuerySchema,
  procedureDetailSchema,
  procedureIdParamSchema,
  procedureListResponseSchema,
  procedureVersionListResponseSchema,
  procedureVersionParamsSchema,
  reviewProcedureVersionSchema,
  reviewQueueResponseSchema,
  updateProcedureDraftSchema,
  type ApprovedProcedureView,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { assertCanReviewProcedure, requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  verifyApprovedVersionIntegrity,
  verifyVersionHashIntegrity,
} from '../procedures/integrity.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type { ProcedureRepository } from '../repositories/procedureRepository.js';
import type { NotificationService } from '../services/notificationService.js';

export interface ProceduresRouterOptions {
  procedureRepository: ProcedureRepository;
  auditRepository: AuditRepository;
  notificationService?: NotificationService;
  now?: () => Date;
}

export function createProceduresRouter(options: ProceduresRouterOptions): Router {
  const router = Router();
  const { procedureRepository, auditRepository, notificationService } = options;
  const getNow = options.now ?? (() => new Date());

  // =========================================================================
  // Technician-Facing Approved Endpoints (Fail-Closed Integrity Verification)
  // =========================================================================

  router.get(
    '/approved',
    requireAuth,
    requirePermission('procedures:read_approved'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const search =
        typeof req.query.search === 'string' && req.query.search.trim().length > 0
          ? req.query.search.trim().slice(0, 120)
          : undefined;

      const candidates = await procedureRepository.listApprovedCandidates(orgId, search);
      const verifiedItems: ApprovedProcedureView[] = [];

      for (const proc of candidates) {
        const active = proc.activeApprovedVersion;
        if (!active) {
          continue;
        }

        const integrity = verifyApprovedVersionIntegrity(proc, active);
        if (!integrity.ok) {
          await auditRepository.record({
            organizationId: orgId,
            actorUserId: req.auth!.user.id,
            action: 'procedure.integrity_failure',
            resourceType: 'procedure_version',
            resourceId: active.id,
            metadata: {
              procedureId: proc.id,
              reason: integrity.reason,
              endpoint: 'GET /api/procedures/approved',
            },
          });
          continue;
        }

        verifiedItems.push(
          approvedProcedureViewSchema.parse({
            id: proc.id,
            code: proc.code,
            title: proc.title,
            summary: proc.summary,
            batteryPackId: proc.batteryPackId,
            batteryPack: proc.batteryPack,
            batteryModelLabel: proc.batteryModelLabel,
            isDemo: proc.isDemo,
            integrityVerified: true,
            approvedVersion: active,
          }),
        );
      }

      const payload = approvedProcedureListResponseSchema.parse({
        items: verifiedItems,
        total: verifiedItems.length,
      });
      res.status(200).json(payload);
    },
  );

  router.get(
    '/approved/:id',
    requireAuth,
    requirePermission('procedures:read_approved'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = procedureIdParamSchema.parse(req.params);
      const procedure = await procedureRepository.findById(orgId, id);

      if (!procedure || procedure.isArchived || !procedure.activeApprovedVersion) {
        throw new AppError(
          404,
          'NO_APPROVED_VERSION',
          'No active approved procedure version is available.',
        );
      }

      const active = procedure.activeApprovedVersion;
      const integrity = verifyApprovedVersionIntegrity(procedure, active);
      if (!integrity.ok) {
        await auditRepository.record({
          organizationId: orgId,
          actorUserId: req.auth!.user.id,
          action: 'procedure.integrity_failure',
          resourceType: 'procedure_version',
          resourceId: active.id,
          metadata: {
            procedureId: procedure.id,
            reason: integrity.reason,
            endpoint: 'GET /api/procedures/approved/:id',
          },
        });

        throw new AppError(
          500,
          'INTEGRITY_CHECK_FAILED',
          'Procedure failed integrity verification and cannot be served.',
        );
      }

      const payload = approvedProcedureViewSchema.parse({
        id: procedure.id,
        code: procedure.code,
        title: procedure.title,
        summary: procedure.summary,
        batteryPackId: procedure.batteryPackId,
        batteryPack: procedure.batteryPack,
        batteryModelLabel: procedure.batteryModelLabel,
        isDemo: procedure.isDemo,
        integrityVerified: true,
        approvedVersion: active,
      });

      res.status(200).json(payload);
    },
  );

  // =========================================================================
  // Review Queue (Reviewers & Safety Officers)
  // =========================================================================

  router.get(
    '/review-queue',
    requireAuth,
    requirePermission('procedures:review'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const actorId = req.auth!.user.id;
      const records = await procedureRepository.listReviewQueue(orgId);

      const items = records.map((record) => ({
        procedure: record.procedure,
        version: record.version,
        canCurrentUserReview:
          record.version.author.id !== actorId && record.version.submittedBy?.id !== actorId,
      }));

      const payload = reviewQueueResponseSchema.parse({
        items,
        total: items.length,
      });

      res.status(200).json(payload);
    },
  );

  // =========================================================================
  // Management Endpoints (Blocked for Technician-only users)
  // =========================================================================

  router.get('/', requireAuth, requirePermission('procedures:read_all'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const query = listProceduresQuerySchema.parse({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      includeArchived:
        typeof req.query.includeArchived === 'string' ? req.query.includeArchived : undefined,
    });

    const items = await procedureRepository.list(orgId, query);
    const payload = procedureListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  router.post('/', requireAuth, requirePermission('procedures:draft_write'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const data = createProcedureSchema.parse(req.body);
    const actorId = req.auth!.user.id;

    const existingCode = await procedureRepository.findByCode(orgId, data.code);
    if (existingCode) {
      throw new AppError(409, 'CONFLICT', `Procedure code "${data.code}" already exists.`);
    }

    if (data.batteryPackId) {
      const exists = await procedureRepository.batteryPackExists(orgId, data.batteryPackId);
      if (!exists) {
        throw new AppError(
          400,
          'INVALID_BATTERY_PACK',
          `Referenced battery pack "${data.batteryPackId}" does not exist.`,
        );
      }
    }

    const created = await procedureRepository.createProcedure(orgId, data, actorId);

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actorId,
      action: 'procedure.created',
      resourceType: 'procedure',
      resourceId: created.id,
      metadata: {
        code: created.code,
        versionNumber: 1,
        isDemo: created.isDemo,
        contentOrigin: data.contentOrigin,
        isAiGenerated: data.isAiGenerated,
      },
    });

    res.status(201).json(procedureDetailSchema.parse(created));
  });

  router.get('/:id', requireAuth, requirePermission('procedures:read_all'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = procedureIdParamSchema.parse(req.params);
    const procedure = await procedureRepository.findById(orgId, id);

    if (!procedure) {
      throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
    }

    res.status(200).json(procedureDetailSchema.parse(procedure));
  });

  router.get(
    '/:id/versions',
    requireAuth,
    requirePermission('procedures:read_all'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = procedureIdParamSchema.parse(req.params);
      const procedure = await procedureRepository.findById(orgId, id);

      if (!procedure) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }

      const payload = procedureVersionListResponseSchema.parse({
        procedureId: procedure.id,
        items: procedure.versions,
        total: procedure.versions.length,
      });
      res.status(200).json(payload);
    },
  );

  router.post(
    '/:id/versions',
    requireAuth,
    requirePermission('procedures:draft_write'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = procedureIdParamSchema.parse(req.params);
      const data = createProcedureVersionSchema.parse(req.body);
      const actorId = req.auth!.user.id;

      const procedure = await procedureRepository.findById(orgId, id);
      if (!procedure) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }
      if (procedure.isArchived) {
        throw new AppError(
          409,
          'PROCEDURE_ARCHIVED',
          'Archived procedures cannot receive new versions.',
        );
      }

      const updated = await procedureRepository.createNewVersion(orgId, id, data, actorId);
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actorId,
        action: 'procedure.version_created',
        resourceType: 'procedure_version',
        resourceId: updated.latestVersion?.id ?? null,
        metadata: {
          procedureId: id,
          versionNumber: updated.latestVersion?.versionNumber ?? null,
          contentOrigin: data.contentOrigin,
          isAiGenerated: data.isAiGenerated,
        },
      });

      res.status(201).json(procedureDetailSchema.parse(updated));
    },
  );

  router.patch(
    '/:id/versions/:versionId',
    requireAuth,
    requirePermission('procedures:draft_write'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id, versionId } = procedureVersionParamsSchema.parse(req.params);
      const data = updateProcedureDraftSchema.parse(req.body);
      const actorId = req.auth!.user.id;

      const procedure = await procedureRepository.findById(orgId, id);
      if (!procedure) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }
      if (procedure.isArchived) {
        throw new AppError(409, 'PROCEDURE_ARCHIVED', 'Archived procedures cannot be modified.');
      }

      const version = procedure.versions.find((v) => v.id === versionId);
      if (!version) {
        throw new AppError(404, 'NOT_FOUND', `Procedure version "${versionId}" was not found.`);
      }
      if (version.status !== 'DRAFT') {
        throw new AppError(
          409,
          'VERSION_IMMUTABLE',
          `Version v${version.versionNumber} is ${version.status} and immutable. Create a new version to make changes.`,
        );
      }

      if (data.batteryPackId) {
        const exists = await procedureRepository.batteryPackExists(orgId, data.batteryPackId);
        if (!exists) {
          throw new AppError(
            400,
            'INVALID_BATTERY_PACK',
            `Referenced battery pack "${data.batteryPackId}" does not exist.`,
          );
        }
      }

      const nextBatteryPackId =
        data.batteryPackId !== undefined ? data.batteryPackId : procedure.batteryPackId;
      const nextBatteryModelLabel =
        data.batteryModelLabel !== undefined ? data.batteryModelLabel : procedure.batteryModelLabel;
      if (!nextBatteryPackId && !nextBatteryModelLabel) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'A procedure must remain associated with a battery pack or battery model.',
        );
      }

      const updated = await procedureRepository.updateDraftVersion(orgId, id, versionId, data);
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `Procedure version "${versionId}" was not found.`);
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actorId,
        action: 'procedure.version_updated',
        resourceType: 'procedure_version',
        resourceId: versionId,
        metadata: {
          procedureId: id,
          versionNumber: version.versionNumber,
          updatedFields: Object.keys(data),
        },
      });

      res.status(200).json(procedureDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/versions/:versionId/submit',
    requireAuth,
    requirePermission('procedures:draft_write'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id, versionId } = procedureVersionParamsSchema.parse(req.params);
      const actorId = req.auth!.user.id;

      const procedure = await procedureRepository.findById(orgId, id);
      if (!procedure) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }
      if (procedure.isArchived) {
        throw new AppError(409, 'PROCEDURE_ARCHIVED', 'Archived procedures cannot be submitted.');
      }

      const version = procedure.versions.find((v) => v.id === versionId);
      if (!version) {
        throw new AppError(404, 'NOT_FOUND', `Procedure version "${versionId}" was not found.`);
      }
      if (version.status !== 'DRAFT') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Only DRAFT versions can be submitted for review (current status: ${version.status}).`,
        );
      }

      if (version.isAiGenerated || version.contentOrigin === 'AI_ASSISTED') {
        throw new AppError(
          422,
          'AI_CONTENT_APPROVAL_FORBIDDEN',
          'AI-generated content cannot be submitted for procedure approval.',
        );
      }

      if (version.steps.length === 0 || version.sourceReferences.length === 0) {
        throw new AppError(
          422,
          'INCOMPLETE_PROCEDURE',
          'A procedure version must include at least one step and one source reference before submission.',
        );
      }

      if (!verifyVersionHashIntegrity(version)) {
        await auditRepository.record({
          organizationId: orgId,
          actorUserId: actorId,
          action: 'procedure.integrity_failure',
          resourceType: 'procedure_version',
          resourceId: versionId,
          metadata: { procedureId: id, stage: 'submit' },
        });
        throw new AppError(
          500,
          'INTEGRITY_CHECK_FAILED',
          'Procedure draft failed integrity verification.',
        );
      }

      const submittedAt = getNow();
      const updated = await procedureRepository.submitVersion(
        orgId,
        id,
        versionId,
        actorId,
        submittedAt,
        notificationService
          ? async (tx, updatedProc) => {
              const submittedVersion = updatedProc.versions.find((v) => v.id === versionId);
              if (submittedVersion) {
                await notificationService.notifyProcedureSubmitted({
                  organizationId: orgId,
                  procedure: updatedProc,
                  version: submittedVersion,
                  actorUserId: actorId,
                  timestamp: submittedAt,
                  tx,
                });
              }
            }
          : undefined,
      );
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `Procedure version "${versionId}" was not found.`);
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actorId,
        action: 'procedure.version_submitted',
        resourceType: 'procedure_version',
        resourceId: versionId,
        metadata: {
          procedureId: id,
          versionNumber: version.versionNumber,
        },
      });

      res.status(200).json(procedureDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/versions/:versionId/review',
    requireAuth,
    requirePermission('procedures:review'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id, versionId } = procedureVersionParamsSchema.parse(req.params);
      const reviewInput = reviewProcedureVersionSchema.parse(req.body);
      const actor = req.auth!.user;

      const procedure = await procedureRepository.findById(orgId, id);
      if (!procedure) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }
      if (procedure.isArchived) {
        throw new AppError(409, 'PROCEDURE_ARCHIVED', 'Archived procedures cannot be reviewed.');
      }

      const version = procedure.versions.find((v) => v.id === versionId);
      if (!version) {
        throw new AppError(404, 'NOT_FOUND', `Procedure version "${versionId}" was not found.`);
      }
      if (version.status !== 'IN_REVIEW') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Only IN_REVIEW versions can be reviewed (current status: ${version.status}).`,
        );
      }

      assertCanReviewProcedure({
        actingUserId: actor.id,
        actingRoles: actor.roles,
        authorUserId: version.author.id,
      });

      if (version.submittedBy && version.submittedBy.id === actor.id) {
        throw new AppError(
          403,
          'SELF_APPROVAL_FORBIDDEN',
          'Users cannot approve or reject a procedure version they submitted.',
        );
      }

      if (
        reviewInput.decision === 'APPROVED' &&
        (version.isAiGenerated || version.contentOrigin === 'AI_ASSISTED')
      ) {
        throw new AppError(
          422,
          'AI_CONTENT_APPROVAL_FORBIDDEN',
          'AI-generated content cannot become an approved procedure.',
        );
      }

      if (!verifyVersionHashIntegrity(version)) {
        await auditRepository.record({
          organizationId: orgId,
          actorUserId: actor.id,
          action: 'procedure.integrity_failure',
          resourceType: 'procedure_version',
          resourceId: versionId,
          metadata: { procedureId: id, stage: 'review' },
        });
        throw new AppError(
          500,
          'INTEGRITY_CHECK_FAILED',
          'Procedure version failed integrity verification and cannot be reviewed.',
        );
      }

      const reviewedAt = getNow();
      const updated = await procedureRepository.reviewVersion({
        organizationId: orgId,
        procedureId: id,
        versionId,
        reviewerId: actor.id,
        decision: reviewInput.decision,
        comments: reviewInput.comments,
        verifiedContentHash: version.contentHash,
        reviewedAt,
        onBeforeCommit: notificationService
          ? async (tx, updatedProc) => {
              const reviewedVersion = updatedProc.versions.find((v) => v.id === versionId);
              if (reviewedVersion) {
                await notificationService.notifyProcedureReviewed({
                  organizationId: orgId,
                  procedure: updatedProc,
                  version: reviewedVersion,
                  decision: reviewInput.decision,
                  actorUserId: actor.id,
                  timestamp: reviewedAt,
                  tx,
                });
              }
            }
          : undefined,
      });
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `Procedure version "${versionId}" was not found.`);
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action:
          reviewInput.decision === 'APPROVED'
            ? 'procedure.version_approved'
            : 'procedure.version_rejected',
        resourceType: 'procedure_version',
        resourceId: versionId,
        metadata: {
          procedureId: id,
          versionNumber: version.versionNumber,
          decision: reviewInput.decision,
          verifiedContentHash: version.contentHash,
        },
      });

      res.status(200).json(procedureDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/archive',
    requireAuth,
    requirePermission('procedures:archive'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = procedureIdParamSchema.parse(req.params);
      const actorId = req.auth!.user.id;

      const procedure = await procedureRepository.findById(orgId, id);
      if (!procedure) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }
      if (procedure.isArchived) {
        throw new AppError(409, 'PROCEDURE_ARCHIVED', 'Procedure is already archived.');
      }

      const updated = await procedureRepository.archiveProcedure(orgId, id, actorId, getNow());
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `Procedure "${id}" was not found.`);
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actorId,
        action: 'procedure.archived',
        resourceType: 'procedure',
        resourceId: id,
        metadata: {
          code: procedure.code,
        },
      });

      res.status(200).json(procedureDetailSchema.parse(updated));
    },
  );

  return router;
}
