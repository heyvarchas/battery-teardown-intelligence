import {
  acknowledgeIncidentSchema,
  assignIncidentSchema,
  closeIncidentSchema,
  createIncidentFromObservationSchema,
  createIncidentNoteSchema,
  createIncidentSchema,
  hasPermission,
  incidentDetailSchema,
  incidentHistoryResponseSchema,
  incidentIdParamSchema,
  incidentInvestigatorsResponseSchema,
  incidentListResponseSchema,
  incidentNoteSchema,
  isObservationEligibleForIncident,
  listIncidentsQuerySchema,
  reopenIncidentSchema,
  resolveIncidentSchema,
  updateIncidentStatusSchema,
  type IncidentDetail,
  type PublicUser,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireActiveOrganization, requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type { IncidentRepository } from '../repositories/incidentRepository.js';
import type { NotificationService } from '../services/notificationService.js';

export interface IncidentsRouterOptions {
  incidentRepository: IncidentRepository;
  auditRepository: AuditRepository;
  notificationService?: NotificationService;
  now?: () => Date;
}

function canViewIncident(user: PublicUser, incident: IncidentDetail): boolean {
  if (hasPermission(user.roles, 'incidents:manage')) {
    return true;
  }
  if (hasPermission(user.roles, 'incidents:report')) {
    return (
      incident.reporter.id === user.id ||
      incident.assignedInvestigator?.id === user.id ||
      incident.teardownSession?.assignedOperatorId === user.id
    );
  }
  return false;
}

function assertIncidentReadAccess(user: PublicUser, incident: IncidentDetail): void {
  if (!canViewIncident(user, incident)) {
    throw new AppError(403, 'FORBIDDEN', 'You are not authorized to access this incident record.');
  }
}

function assertCanLinkSession(user: PublicUser, assignedOperatorId: string): void {
  if (
    hasPermission(user.roles, 'incidents:manage') ||
    hasPermission(user.roles, 'sessions:manage')
  ) {
    return;
  }
  if (assignedOperatorId !== user.id) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You can only link incidents to teardown sessions assigned to you.',
    );
  }
}

function assertSafetyAuthorityForClosure(user: PublicUser, incident: IncidentDetail): void {
  if (incident.classification === 'SAFETY_CONCERN' && !hasPermission(user.roles, 'safety:manage')) {
    throw new AppError(
      403,
      'SAFETY_AUTHORIZATION_REQUIRED',
      'Safety concern incidents can only be resolved or closed by a Safety Officer or authorized safety role.',
    );
  }
}

export function createIncidentsRouter(options: IncidentsRouterOptions): Router {
  const router = Router();
  const { incidentRepository, auditRepository, notificationService } = options;
  const getNow = options.now ?? (() => new Date());

  router.get(
    '/investigators',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const items = await incidentRepository.listAssignableInvestigators(orgId);
      const payload = incidentInvestigatorsResponseSchema.parse({
        items,
        total: items.length,
      });
      res.status(200).json(payload);
    },
  );

  router.get('/', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const user = req.auth!.user;
    const isManager = hasPermission(user.roles, 'incidents:manage');
    const isReporter = hasPermission(user.roles, 'incidents:report');

    if (!isManager && !isReporter) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to access incident records.',
      );
    }

    const query = listIncidentsQuerySchema.parse({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
      classification:
        typeof req.query.classification === 'string' ? req.query.classification : undefined,
      sessionId: typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined,
      batteryPackId:
        typeof req.query.batteryPackId === 'string' ? req.query.batteryPackId : undefined,
    });

    const items = await incidentRepository.list(orgId, {
      ...query,
      ...(isManager ? {} : { scopedUserId: user.id }),
    });

    const payload = incidentListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  router.post('/', requireAuth, requirePermission('incidents:report'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const data = createIncidentSchema.parse(req.body);
    const actor = req.auth!.user;

    const existingCode = await incidentRepository.findByCode(orgId, data.incidentCode);
    if (existingCode) {
      throw new AppError(409, 'CONFLICT', `Incident code "${data.incidentCode}" already exists.`);
    }

    let resolvedBatteryPackId = data.batteryPackId ?? null;
    let resolvedIsDemo = data.isDemo;

    if (data.teardownSessionId) {
      const session = await incidentRepository.findSessionForLink(orgId, data.teardownSessionId);
      if (!session) {
        throw new AppError(
          400,
          'INVALID_SESSION',
          `Teardown session "${data.teardownSessionId}" does not exist in this organization.`,
        );
      }
      assertCanLinkSession(actor, session.assignedOperatorId);

      if (resolvedBatteryPackId && resolvedBatteryPackId !== session.batteryPackId) {
        throw new AppError(
          400,
          'BATTERY_SESSION_MISMATCH',
          'Linked battery pack does not match the linked teardown session.',
        );
      }
      resolvedBatteryPackId = session.batteryPackId;
      if (session.isDemo) {
        resolvedIsDemo = true;
      }
    } else if (resolvedBatteryPackId) {
      const exists = await incidentRepository.batteryPackExists(orgId, resolvedBatteryPackId);
      if (!exists) {
        throw new AppError(
          400,
          'INVALID_BATTERY_PACK',
          `Battery pack "${resolvedBatteryPackId}" does not exist in this organization.`,
        );
      }
    }

    const created = await incidentRepository.create({
      organizationId: orgId,
      incidentCode: data.incidentCode,
      title: data.title,
      description: data.description,
      classification: data.classification,
      severity: data.severity,
      teardownSessionId: data.teardownSessionId ?? null,
      sessionObservationId: null,
      batteryPackId: resolvedBatteryPackId,
      reporterId: actor.id,
      isDemo: resolvedIsDemo,
      createdAt: getNow(),
      eventType: 'CREATED',
      eventDescription: `Incident reported manually (${data.classification}, severity ${data.severity}).`,
      eventMetadata: {
        classification: data.classification,
        severity: data.severity,
        isDemo: resolvedIsDemo,
      },
    });

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'incident.created',
      resourceType: 'incident',
      resourceId: created.id,
      metadata: {
        incidentCode: created.incidentCode,
        classification: created.classification,
        severity: created.severity,
        teardownSessionId: created.teardownSessionId,
        batteryPackId: created.batteryPackId,
        isDemo: created.isDemo,
      },
    });

    res.status(201).json(incidentDetailSchema.parse(created));
  });

  router.post(
    '/from-observation',
    requireAuth,
    requirePermission('incidents:report'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const data = createIncidentFromObservationSchema.parse(req.body);
      const actor = req.auth!.user;

      const existingCode = await incidentRepository.findByCode(orgId, data.incidentCode);
      if (existingCode) {
        throw new AppError(409, 'CONFLICT', `Incident code "${data.incidentCode}" already exists.`);
      }

      const observation = await incidentRepository.findObservationForLink(
        orgId,
        data.sessionId,
        data.observationId,
      );
      if (!observation) {
        throw new AppError(
          404,
          'OBSERVATION_NOT_FOUND',
          'Session observation was not found for the specified teardown session in this organization.',
        );
      }

      assertCanLinkSession(actor, observation.session.assignedOperatorId);

      if (!isObservationEligibleForIncident(observation.observationType)) {
        throw new AppError(
          422,
          'OBSERVATION_NOT_ELIGIBLE',
          `Observations of type "${observation.observationType}" cannot be escalated directly into an incident. Eligible types: ANOMALY, EQUIPMENT_ISSUE, PROCESS_DEVIATION.`,
        );
      }

      const existingCount = await incidentRepository.countByObservationId(orgId, observation.id);
      if (existingCount > 0) {
        if (!data.allowDuplicate) {
          throw new AppError(
            409,
            'DUPLICATE_OBSERVATION_INCIDENT',
            'An incident already exists for this session observation. Only an authorized manager with an explicit justification may create a follow-up incident.',
          );
        }

        if (!hasPermission(actor.roles, 'incidents:manage')) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Only Supervisors, Safety Officers, or Administrators may authorize a duplicate incident for the same observation.',
          );
        }

        if (!data.duplicateJustification || data.duplicateJustification.length < 10) {
          throw new AppError(
            400,
            'DUPLICATE_JUSTIFICATION_REQUIRED',
            'An explicit justification (at least 10 characters) is required when authorizing an additional incident for the same observation.',
          );
        }
      }

      const description =
        data.description && data.description.length >= 5
          ? data.description
          : `Escalated from session ${observation.session.sessionCode} observation (${observation.observationType}): ${observation.description}`;

      const isDemo = data.isDemo || observation.session.isDemo;

      const created = await incidentRepository.create({
        organizationId: orgId,
        incidentCode: data.incidentCode,
        title: data.title,
        description,
        classification: data.classification,
        severity: data.severity,
        teardownSessionId: observation.sessionId,
        sessionObservationId: observation.id,
        batteryPackId: observation.session.batteryPackId,
        reporterId: actor.id,
        isDemo,
        createdAt: getNow(),
        eventType: 'CREATED_FROM_OBSERVATION',
        eventDescription: `Incident escalated from ${observation.observationType} observation on session ${observation.session.sessionCode}.`,
        eventMetadata: {
          sessionId: observation.sessionId,
          observationId: observation.id,
          observationType: observation.observationType,
          classification: data.classification,
          severity: data.severity,
          ...(existingCount > 0
            ? {
                duplicateOverride: true,
                duplicateJustification: data.duplicateJustification,
              }
            : {}),
        },
      });

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.created_from_observation',
        resourceType: 'incident',
        resourceId: created.id,
        metadata: {
          incidentCode: created.incidentCode,
          teardownSessionId: created.teardownSessionId,
          sessionObservationId: created.sessionObservationId,
          classification: created.classification,
          severity: created.severity,
          duplicateOverride: existingCount > 0,
          ...(existingCount > 0 ? { duplicateJustification: data.duplicateJustification } : {}),
        },
      });

      res.status(201).json(incidentDetailSchema.parse(created));
    },
  );

  router.get('/:id', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = incidentIdParamSchema.parse(req.params);
    const incident = await incidentRepository.findById(orgId, id);

    if (!incident) {
      throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
    }

    assertIncidentReadAccess(req.auth!.user, incident);
    res.status(200).json(incidentDetailSchema.parse(incident));
  });

  router.get('/:id/history', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = incidentIdParamSchema.parse(req.params);
    const incident = await incidentRepository.findById(orgId, id);

    if (!incident) {
      throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
    }

    assertIncidentReadAccess(req.auth!.user, incident);

    const history = await incidentRepository.getHistory(orgId, id);
    if (!history) {
      throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
    }

    const payload = incidentHistoryResponseSchema.parse({
      incidentId: id,
      events: history.events,
      notes: history.notes,
    });
    res.status(200).json(payload);
  });

  router.post(
    '/:id/acknowledge',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const body = acknowledgeIncidentSchema.parse(req.body ?? {});
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      if (incident.status !== 'OPEN') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Only OPEN incidents can be acknowledged (current status: ${incident.status}).`,
        );
      }

      const updated = await incidentRepository.transitionStatus({
        organizationId: orgId,
        incidentId: id,
        expectedFrom: ['OPEN'],
        toStatus: 'ACKNOWLEDGED',
        eventType: 'ACKNOWLEDGED',
        description: body.notes
          ? `Incident acknowledged: ${body.notes}`
          : 'Incident acknowledged for triage and investigation.',
        actorUserId: actor.id,
        timestamp: getNow(),
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to acknowledge incident.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.acknowledged',
        resourceType: 'incident',
        resourceId: id,
      });

      res.status(200).json(incidentDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/assign',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const body = assignIncidentSchema.parse(req.body);
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      if (incident.status === 'RESOLVED' || incident.status === 'CLOSED') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot assign an investigator while incident is ${incident.status}.`,
        );
      }

      const eligible = await incidentRepository.isEligibleInvestigator(orgId, body.investigatorId);
      if (!eligible) {
        throw new AppError(
          400,
          'INVALID_INVESTIGATOR',
          'Assigned investigator must be an active member of this organization authorized to manage or investigate incidents.',
        );
      }

      const timestamp = getNow();
      const updated = await incidentRepository.assignInvestigator({
        organizationId: orgId,
        incidentId: id,
        investigatorId: body.investigatorId,
        actorUserId: actor.id,
        timestamp,
        notes: body.notes ?? null,
        onBeforeCommit: notificationService
          ? async (tx, payload) => {
              await notificationService.notifyIncidentAssigned({
                organizationId: orgId,
                incident: payload.incident,
                previousInvestigatorId: payload.previousInvestigatorId,
                actorUserId: actor.id,
                eventId: payload.eventId,
                timestamp,
                tx,
              });
            }
          : undefined,
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to assign investigator.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.assigned',
        resourceType: 'incident',
        resourceId: id,
        metadata: {
          assignedInvestigatorId: body.investigatorId,
        },
      });

      res.status(200).json(incidentDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/status',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const body = updateIncidentStatusSchema.parse(req.body);
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      const allowedFrom: Record<
        'ACKNOWLEDGED' | 'UNDER_INVESTIGATION',
        ('OPEN' | 'ACKNOWLEDGED')[]
      > = {
        ACKNOWLEDGED: ['OPEN'],
        UNDER_INVESTIGATION: ['OPEN', 'ACKNOWLEDGED'],
      };

      const expectedFrom = allowedFrom[body.status];
      if (!expectedFrom.includes(incident.status as 'OPEN' | 'ACKNOWLEDGED')) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot transition incident from ${incident.status} to ${body.status}.`,
        );
      }

      const eventType = body.status === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'INVESTIGATION_STARTED';
      const updated = await incidentRepository.transitionStatus({
        organizationId: orgId,
        incidentId: id,
        expectedFrom,
        toStatus: body.status,
        eventType,
        description: body.notes
          ? `Status updated to ${body.status}: ${body.notes}`
          : `Status updated from ${incident.status} to ${body.status}.`,
        actorUserId: actor.id,
        timestamp: getNow(),
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to update incident status.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.status_updated',
        resourceType: 'incident',
        resourceId: id,
        metadata: { fromStatus: incident.status, toStatus: body.status },
      });

      res.status(200).json(incidentDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/notes',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const data = createIncidentNoteSchema.parse(req.body);
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      if (incident.status === 'CLOSED') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'Cannot append investigation notes to a CLOSED incident. Reopen the incident first.',
        );
      }

      const note = await incidentRepository.addNote({
        organizationId: orgId,
        incidentId: id,
        data,
        authorId: actor.id,
        createdAt: getNow(),
      });

      if (!note) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to record investigation note.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.note_added',
        resourceType: 'incident_note',
        resourceId: note.id,
        metadata: { incidentId: id, noteType: note.noteType },
      });

      res.status(201).json(incidentNoteSchema.parse(note));
    },
  );

  router.post(
    '/:id/resolve',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const body = resolveIncidentSchema.parse(req.body);
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      assertSafetyAuthorityForClosure(actor, incident);

      if (incident.status !== 'ACKNOWLEDGED' && incident.status !== 'UNDER_INVESTIGATION') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Only ACKNOWLEDGED or UNDER_INVESTIGATION incidents can be resolved (current status: ${incident.status}).`,
        );
      }

      const updated = await incidentRepository.transitionStatus({
        organizationId: orgId,
        incidentId: id,
        expectedFrom: ['ACKNOWLEDGED', 'UNDER_INVESTIGATION'],
        toStatus: 'RESOLVED',
        eventType: 'RESOLVED',
        description: `Incident resolved: ${body.resolutionSummary}`,
        actorUserId: actor.id,
        timestamp: getNow(),
        resolutionSummary: body.resolutionSummary,
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to resolve incident.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.resolved',
        resourceType: 'incident',
        resourceId: id,
        metadata: { classification: updated.classification, severity: updated.severity },
      });

      res.status(200).json(incidentDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/close',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const body = closeIncidentSchema.parse(req.body ?? {});
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      assertSafetyAuthorityForClosure(actor, incident);

      if (incident.status !== 'RESOLVED') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Only RESOLVED incidents can be closed (current status: ${incident.status}).`,
        );
      }

      const updated = await incidentRepository.transitionStatus({
        organizationId: orgId,
        incidentId: id,
        expectedFrom: ['RESOLVED'],
        toStatus: 'CLOSED',
        eventType: 'CLOSED',
        description: body.notes
          ? `Incident closed: ${body.notes}`
          : 'Resolved incident verified and closed.',
        actorUserId: actor.id,
        timestamp: getNow(),
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to close incident.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.closed',
        resourceType: 'incident',
        resourceId: id,
      });

      res.status(200).json(incidentDetailSchema.parse(updated));
    },
  );

  router.post(
    '/:id/reopen',
    requireAuth,
    requirePermission('incidents:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { id } = incidentIdParamSchema.parse(req.params);
      const body = reopenIncidentSchema.parse(req.body);
      const actor = req.auth!.user;

      const incident = await incidentRepository.findById(orgId, id);
      if (!incident) {
        throw new AppError(404, 'NOT_FOUND', `Incident "${id}" was not found.`);
      }

      if (incident.status !== 'RESOLVED' && incident.status !== 'CLOSED') {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Only RESOLVED or CLOSED incidents can be reopened (current status: ${incident.status}).`,
        );
      }

      const updated = await incidentRepository.transitionStatus({
        organizationId: orgId,
        incidentId: id,
        expectedFrom: ['RESOLVED', 'CLOSED'],
        toStatus: 'OPEN',
        eventType: 'REOPENED',
        description: `Incident reopened: ${body.reason}`,
        actorUserId: actor.id,
        timestamp: getNow(),
        reopenReason: body.reason,
        metadata: { previousStatus: incident.status },
      });

      if (!updated) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Unable to reopen incident.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actor.id,
        action: 'incident.reopened',
        resourceType: 'incident',
        resourceId: id,
        metadata: { previousStatus: incident.status, reason: body.reason },
      });

      res.status(200).json(incidentDetailSchema.parse(updated));
    },
  );

  return router;
}
