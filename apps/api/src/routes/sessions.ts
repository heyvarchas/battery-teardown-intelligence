import {
  cancelSessionSchema,
  completeSessionSchema,
  createSessionObservationSchema,
  createTeardownSessionSchema,
  hasPermission,
  listSessionsQuerySchema,
  reassignSessionOperatorSchema,
  sessionHistoryResponseSchema,
  sessionIdParamSchema,
  sessionObservationSchema,
  sessionOperatorsResponseSchema,
  sessionTransitionNotesSchema,
  teardownSessionDetailSchema,
  teardownSessionListResponseSchema,
  type PublicUser,
  type TeardownSessionDetail,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireActiveOrganization, requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { verifyApprovedVersionIntegrity } from '../procedures/integrity.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type { SessionRepository } from '../repositories/sessionRepository.js';
import type { NotificationService } from '../services/notificationService.js';

export interface SessionsRouterOptions {
  sessionRepository: SessionRepository;
  auditRepository: AuditRepository;
  notificationService?: NotificationService;
  now?: () => Date;
}

function canAccessSession(user: PublicUser, session: TeardownSessionDetail): boolean {
  if (hasPermission(user.roles, 'sessions:manage')) {
    return true;
  }
  if (hasPermission(user.roles, 'sessions:execute')) {
    return session.assignedOperator.id === user.id;
  }
  return false;
}

function assertSessionAccess(user: PublicUser, session: TeardownSessionDetail): void {
  if (!canAccessSession(user, session)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You are not authorized to access or modify this teardown session.',
    );
  }
}

export function createSessionsRouter(options: SessionsRouterOptions): Router {
  const router = Router();
  const { sessionRepository, auditRepository, notificationService } = options;
  const getNow = options.now ?? (() => new Date());

  router.get('/operators', requireAuth, requirePermission('sessions:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const items = await sessionRepository.listAssignableOperators(orgId);
    const payload = sessionOperatorsResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  router.get('/', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const user = req.auth!.user;
    const isManager = hasPermission(user.roles, 'sessions:manage');
    const isExecutor = hasPermission(user.roles, 'sessions:execute');

    if (!isManager && !isExecutor) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view teardown sessions.');
    }

    const query = listSessionsQuerySchema.parse({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });

    const items = await sessionRepository.list(orgId, {
      search: query.search,
      status: query.status,
      ...(isManager ? {} : { assignedOperatorId: user.id }),
    });

    const payload = teardownSessionListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  router.post('/', requireAuth, requirePermission('sessions:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const data = createTeardownSessionSchema.parse(req.body);
    const actor = req.auth!.user;

    const existingCode = await sessionRepository.findByCode(orgId, data.sessionCode);
    if (existingCode) {
      throw new AppError(409, 'CONFLICT', `Session code "${data.sessionCode}" already exists.`);
    }

    const batteryExists = await sessionRepository.batteryPackExists(orgId, data.batteryPackId);
    if (!batteryExists) {
      throw new AppError(
        400,
        'INVALID_BATTERY_PACK',
        `Battery pack "${data.batteryPackId}" does not exist in this organization.`,
      );
    }

    const operatorEligible = await sessionRepository.isEligibleOperator(
      orgId,
      data.assignedOperatorId,
    );
    if (!operatorEligible) {
      throw new AppError(
        400,
        'INVALID_OPERATOR',
        'Assigned operator must be an active member of this organization authorized to execute teardown sessions.',
      );
    }

    const target = await sessionRepository.findProcedureVersionForEligibility(
      orgId,
      data.procedureVersionId,
    );
    if (!target) {
      throw new AppError(
        400,
        'INVALID_PROCEDURE_VERSION',
        `Procedure version "${data.procedureVersionId}" was not found in this organization.`,
      );
    }

    const integrity = verifyApprovedVersionIntegrity(target.procedure, target.version);
    if (!integrity.ok) {
      if (integrity.reason.includes('hash') || integrity.reason.includes('digest')) {
        await auditRepository.record({
          organizationId: orgId,
          actorUserId: actor.id,
          action: 'procedure.integrity_failure',
          resourceType: 'procedure_version',
          resourceId: target.version.id,
          metadata: { stage: 'session_create', reason: integrity.reason },
        });
        throw new AppError(
          500,
          'INTEGRITY_CHECK_FAILED',
          'Procedure version failed integrity verification and cannot be used in a session.',
        );
      }

      throw new AppError(
        422,
        'PROCEDURE_VERSION_NOT_ELIGIBLE',
        `Only active, approved, non-AI procedure versions can be assigned to a session (${integrity.reason}).`,
      );
    }

    const createdAt = getNow();
    const created = await sessionRepository.create(
      orgId,
      data,
      actor.id,
      createdAt,
      notificationService
        ? async (tx, session) => {
            await notificationService.notifySessionAssigned({
              organizationId: orgId,
              session,
              actorUserId: actor.id,
              isReassignment: false,
              eventId: session.id,
              timestamp: createdAt,
              tx,
            });
          }
        : undefined,
    );

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'session.created',
      resourceType: 'teardown_session',
      resourceId: created.id,
      metadata: {
        sessionCode: created.sessionCode,
        batteryPackId: created.batteryPackId,
        procedureVersionId: created.procedureVersionId,
        assignedOperatorId: created.assignedOperator.id,
        isDemo: created.isDemo,
      },
    });

    res.status(201).json(teardownSessionDetailSchema.parse(created));
  });

  router.get('/:id', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const session = await sessionRepository.findById(orgId, id);

    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(req.auth!.user, session);
    res.status(200).json(teardownSessionDetailSchema.parse(session));
  });

  router.get('/:id/history', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const session = await sessionRepository.findById(orgId, id);

    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(req.auth!.user, session);

    const history = await sessionRepository.getHistory(orgId, id);
    if (!history) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    const payload = sessionHistoryResponseSchema.parse({
      sessionId: id,
      events: history.events,
      observations: history.observations,
    });
    res.status(200).json(payload);
  });

  router.post(
    '/:id/reassign',
    requireAuth,
    requirePermission('sessions:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = sessionIdParamSchema.parse(req.params);
      const body = reassignSessionOperatorSchema.parse(req.body);
      const actor = req.auth!.user;

      const session = await sessionRepository.findById(orgId, id);
      if (!session) {
        throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
      }

      if (session.status === 'COMPLETED' || session.status === 'CANCELLED') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot reassign operator while session is ${session.status}.`,
        );
      }

      const operatorEligible = await sessionRepository.isEligibleOperator(orgId, body.operatorId);
      if (!operatorEligible) {
        throw new AppError(
          400,
          'INVALID_OPERATOR',
          'Assigned operator must be an active member of this organization authorized to execute teardown sessions.',
        );
      }

      const timestamp = getNow();
      const updated = await sessionRepository.reassignOperator({
        organizationId: orgId,
        sessionId: id,
        operatorId: body.operatorId,
        actorUserId: actor.id,
        timestamp,
        notes: body.notes ?? null,
        onBeforeCommit: notificationService
          ? async (tx, payload) => {
              await notificationService.notifySessionAssigned({
                organizationId: orgId,
                session: payload.session,
                actorUserId: actor.id,
                isReassignment: true,
                eventId: payload.eventId,
                timestamp,
                tx,
              });
            }
          : undefined,
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to reassign operator.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'session.reassigned',
        resourceType: 'teardown_session',
        resourceId: id,
        metadata: {
          previousOperatorId: session.assignedOperator.id,
          assignedOperatorId: body.operatorId,
        },
      });

      res.status(200).json(teardownSessionDetailSchema.parse(updated));
    },
  );

  router.post('/:id/start', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const body = sessionTransitionNotesSchema.parse(req.body ?? {});
    const actor = req.auth!.user;

    const session = await sessionRepository.findById(orgId, id);
    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(actor, session);

    if (session.status !== 'PLANNED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Only PLANNED sessions can be started (current status: ${session.status}).`,
      );
    }

    const target = await sessionRepository.findProcedureVersionForEligibility(
      orgId,
      session.procedureVersionId,
    );
    if (!target) {
      throw new AppError(
        409,
        'PROCEDURE_VERSION_NOT_ELIGIBLE',
        'Associated procedure version is unavailable.',
      );
    }

    const integrity = verifyApprovedVersionIntegrity(target.procedure, target.version);
    if (!integrity.ok) {
      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'session.start_blocked_procedure_ineligible',
        resourceType: 'teardown_session',
        resourceId: session.id,
        metadata: {
          procedureVersionId: session.procedureVersionId,
          reason: integrity.reason,
        },
      });

      if (integrity.reason.includes('hash') || integrity.reason.includes('digest')) {
        throw new AppError(
          500,
          'INTEGRITY_CHECK_FAILED',
          'Session cannot start because its procedure version failed integrity verification.',
        );
      }

      throw new AppError(
        409,
        'PROCEDURE_VERSION_NOT_ELIGIBLE',
        `Session cannot start because its procedure version is no longer eligible (${integrity.reason}).`,
      );
    }

    const startedAt = getNow();
    const updated = await sessionRepository.transitionStatus({
      organizationId: orgId,
      sessionId: id,
      expectedFrom: ['PLANNED'],
      toStatus: 'IN_PROGRESS',
      eventType: 'STARTED',
      actorUserId: actor.id,
      timestamp: startedAt,
      notes: body.notes ?? null,
      onBeforeCommit: notificationService
        ? async (tx, payload) => {
            await notificationService.notifySessionStatusChanged({
              organizationId: orgId,
              session: payload.session,
              fromStatus: payload.fromStatus,
              toStatus: 'IN_PROGRESS',
              actorUserId: actor.id,
              eventId: payload.eventId,
              timestamp: startedAt,
              tx,
            });
          }
        : undefined,
    });

    if (!updated) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to start session.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'session.started',
      resourceType: 'teardown_session',
      resourceId: id,
      metadata: { procedureVersionId: updated.procedureVersionId },
    });

    res.status(200).json(teardownSessionDetailSchema.parse(updated));
  });

  router.post('/:id/pause', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const body = sessionTransitionNotesSchema.parse(req.body ?? {});
    const actor = req.auth!.user;

    const session = await sessionRepository.findById(orgId, id);
    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(actor, session);

    if (session.status !== 'IN_PROGRESS') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Only IN_PROGRESS sessions can be paused (current status: ${session.status}).`,
      );
    }

    const pausedAt = getNow();
    const updated = await sessionRepository.transitionStatus({
      organizationId: orgId,
      sessionId: id,
      expectedFrom: ['IN_PROGRESS'],
      toStatus: 'PAUSED',
      eventType: 'PAUSED',
      actorUserId: actor.id,
      timestamp: pausedAt,
      notes: body.notes ?? null,
      onBeforeCommit: notificationService
        ? async (tx, payload) => {
            await notificationService.notifySessionStatusChanged({
              organizationId: orgId,
              session: payload.session,
              fromStatus: payload.fromStatus,
              toStatus: 'PAUSED',
              actorUserId: actor.id,
              eventId: payload.eventId,
              timestamp: pausedAt,
              tx,
            });
          }
        : undefined,
    });

    if (!updated) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to pause session.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'session.paused',
      resourceType: 'teardown_session',
      resourceId: id,
    });

    res.status(200).json(teardownSessionDetailSchema.parse(updated));
  });

  router.post('/:id/resume', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const body = sessionTransitionNotesSchema.parse(req.body ?? {});
    const actor = req.auth!.user;

    const session = await sessionRepository.findById(orgId, id);
    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(actor, session);

    if (session.status !== 'PAUSED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Only PAUSED sessions can be resumed (current status: ${session.status}).`,
      );
    }

    const resumedAt = getNow();
    const updated = await sessionRepository.transitionStatus({
      organizationId: orgId,
      sessionId: id,
      expectedFrom: ['PAUSED'],
      toStatus: 'IN_PROGRESS',
      eventType: 'RESUMED',
      actorUserId: actor.id,
      timestamp: resumedAt,
      notes: body.notes ?? null,
      onBeforeCommit: notificationService
        ? async (tx, payload) => {
            await notificationService.notifySessionStatusChanged({
              organizationId: orgId,
              session: payload.session,
              fromStatus: payload.fromStatus,
              toStatus: 'IN_PROGRESS',
              actorUserId: actor.id,
              eventId: payload.eventId,
              timestamp: resumedAt,
              tx,
            });
          }
        : undefined,
    });

    if (!updated) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to resume session.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'session.resumed',
      resourceType: 'teardown_session',
      resourceId: id,
    });

    res.status(200).json(teardownSessionDetailSchema.parse(updated));
  });

  router.post('/:id/complete', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const body = completeSessionSchema.parse(req.body ?? {});
    const actor = req.auth!.user;

    const session = await sessionRepository.findById(orgId, id);
    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(actor, session);

    if (session.status !== 'IN_PROGRESS') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Only IN_PROGRESS sessions can be completed (current status: ${session.status}).`,
      );
    }

    const completedAt = getNow();
    const updated = await sessionRepository.transitionStatus({
      organizationId: orgId,
      sessionId: id,
      expectedFrom: ['IN_PROGRESS'],
      toStatus: 'COMPLETED',
      eventType: 'COMPLETED',
      actorUserId: actor.id,
      timestamp: completedAt,
      summary: body.summary,
      onBeforeCommit: notificationService
        ? async (tx, payload) => {
            await notificationService.notifySessionStatusChanged({
              organizationId: orgId,
              session: payload.session,
              fromStatus: payload.fromStatus,
              toStatus: 'COMPLETED',
              actorUserId: actor.id,
              eventId: payload.eventId,
              timestamp: completedAt,
              tx,
            });
          }
        : undefined,
    });

    if (!updated) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to complete session.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'session.completed',
      resourceType: 'teardown_session',
      resourceId: id,
      metadata: {
        procedureVersionId: updated.procedureVersionId,
        observationCount: updated.observationCount,
      },
    });

    res.status(200).json(teardownSessionDetailSchema.parse(updated));
  });

  router.post(
    '/:id/cancel',
    requireAuth,
    requirePermission('sessions:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = sessionIdParamSchema.parse(req.params);
      const body = cancelSessionSchema.parse(req.body);
      const actor = req.auth!.user;

      const session = await sessionRepository.findById(orgId, id);
      if (!session) {
        throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
      }

      if (session.status === 'COMPLETED' || session.status === 'CANCELLED') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot cancel a session that is already ${session.status}.`,
        );
      }

      const cancelledAt = getNow();
      const updated = await sessionRepository.transitionStatus({
        organizationId: orgId,
        sessionId: id,
        expectedFrom: ['PLANNED', 'IN_PROGRESS', 'PAUSED'],
        toStatus: 'CANCELLED',
        eventType: 'CANCELLED',
        actorUserId: actor.id,
        timestamp: cancelledAt,
        cancellationReason: body.reason,
        onBeforeCommit: notificationService
          ? async (tx, payload) => {
              await notificationService.notifySessionStatusChanged({
                organizationId: orgId,
                session: payload.session,
                fromStatus: payload.fromStatus,
                toStatus: 'CANCELLED',
                actorUserId: actor.id,
                eventId: payload.eventId,
                timestamp: cancelledAt,
                tx,
              });
            }
          : undefined,
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to cancel session.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'session.cancelled',
        resourceType: 'teardown_session',
        resourceId: id,
        metadata: { reason: body.reason },
      });

      res.status(200).json(teardownSessionDetailSchema.parse(updated));
    },
  );

  router.post('/:id/observations', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = sessionIdParamSchema.parse(req.params);
    const data = createSessionObservationSchema.parse(req.body);
    const actor = req.auth!.user;

    const session = await sessionRepository.findById(orgId, id);
    if (!session) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    assertSessionAccess(actor, session);

    if (session.status !== 'IN_PROGRESS' && session.status !== 'PAUSED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Observations can only be recorded while a session is IN_PROGRESS or PAUSED (current status: ${session.status}).`,
      );
    }

    const observation = await sessionRepository.addObservation({
      organizationId: orgId,
      sessionId: id,
      data,
      recordedById: actor.id,
      recordedAt: getNow(),
    });

    if (!observation) {
      throw new AppError(404, 'NOT_FOUND', `Teardown session "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'session.observation_recorded',
      resourceType: 'session_observation',
      resourceId: observation.id,
      metadata: {
        sessionId: id,
        observationType: observation.observationType,
      },
    });

    res.status(201).json(sessionObservationSchema.parse(observation));
  });

  return router;
}
