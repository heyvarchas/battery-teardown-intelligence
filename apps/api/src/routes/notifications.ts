import {
  hasPermission,
  listNotificationsQuerySchema,
  markAllReadResponseSchema,
  markAllReadSchema,
  notificationIdParamSchema,
  notificationItemSchema,
  notificationListResponseSchema,
  notificationPreferencesSchema,
  notificationTargetAccessSchema,
  unreadCountResponseSchema,
  updateNotificationPreferencesSchema,
  type NotificationTargetAccessResponse,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireActiveOrganization } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type { IncidentRepository } from '../repositories/incidentRepository.js';
import type {
  NotificationRepository,
  NotificationVisibilityScope,
} from '../repositories/notificationRepository.js';
import type { ProcedureRepository } from '../repositories/procedureRepository.js';
import type { SessionRepository } from '../repositories/sessionRepository.js';

export interface NotificationsRouterOptions {
  notificationRepository: NotificationRepository;
  incidentRepository: IncidentRepository;
  procedureRepository: ProcedureRepository;
  sessionRepository: SessionRepository;
  auditRepository: AuditRepository;
  now?: () => Date;
}

export function createNotificationsRouter(options: NotificationsRouterOptions): Router {
  const router = Router();
  const {
    notificationRepository,
    incidentRepository,
    procedureRepository,
    sessionRepository,
    auditRepository,
  } = options;
  const getNow = options.now ?? (() => new Date());

  // Every notification endpoint requires an authenticated session with an active organization
  router.use(requireActiveOrganization);

  function buildScope(
    req: Parameters<Parameters<Router['get']>[1]>[0],
  ): NotificationVisibilityScope {
    const auth = req.auth!;
    const activeMemberOrgIds = auth.memberships
      .filter((m) => m.membershipStatus === 'ACTIVE' && m.organizationStatus === 'ACTIVE')
      .map((m) => m.organizationId);
    return {
      userId: auth.user.id,
      activeOrganizationId: auth.activeOrganizationId!,
      activeMemberOrgIds,
      now: getNow(),
    };
  }

  // Paginated notification list with read/unread and category filters
  router.get('/', async (req, res) => {
    const query = listNotificationsQuerySchema.parse({
      page: req.query.page,
      pageSize: req.query.pageSize,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      includeDismissed:
        typeof req.query.includeDismissed === 'string' ? req.query.includeDismissed : undefined,
    });

    const scope = buildScope(req);
    const result = await notificationRepository.list({
      ...scope,
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      category: query.category,
      includeDismissed: query.includeDismissed,
    });

    const payload = notificationListResponseSchema.parse({
      items: result.items,
      total: result.total,
      unreadCount: result.unreadCount,
      page: query.page,
      pageSize: query.pageSize,
      hasMore: query.page * query.pageSize < result.total,
    });
    res.status(200).json(payload);
  });

  // Unread count for top-bar badge
  router.get('/unread-count', async (req, res) => {
    const unreadCount = await notificationRepository.countUnread(buildScope(req));
    res.status(200).json(unreadCountResponseSchema.parse({ unreadCount }));
  });

  // Mark all notifications as read (optionally filtered by category)
  router.post('/read-all', async (req, res) => {
    const body = markAllReadSchema.parse(req.body ?? {});
    const scope = buildScope(req);
    const updatedCount = await notificationRepository.markAllRead({
      ...scope,
      category: body.category,
      readAt: getNow(),
    });
    const unreadCount = await notificationRepository.countUnread(scope);
    res.status(200).json(
      markAllReadResponseSchema.parse({
        updatedCount,
        unreadCount,
      }),
    );
  });

  // Retrieve current user's organization-scoped notification preferences
  router.get('/preferences', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const userId = req.auth!.user.id;
    const prefs = await notificationRepository.getPreferences(orgId, userId);
    res.status(200).json(notificationPreferencesSchema.parse(prefs));
  });

  // Update current user's organization-scoped notification preferences
  router.patch('/preferences', async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const userId = req.auth!.user.id;
    const data = updateNotificationPreferencesSchema.parse(req.body);
    const updated = await notificationRepository.upsertPreferences(orgId, userId, data);

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: userId,
      action: 'notification.preferences_updated',
      resourceType: 'notification_preference',
      resourceId: userId,
      metadata: { updatedFields: Object.keys(data) },
    });

    res.status(200).json(notificationPreferencesSchema.parse(updated));
  });

  // Recheck live authorization & resource existence before navigating from a notification
  router.get('/:id/target', async (req, res) => {
    const { id } = notificationIdParamSchema.parse(req.params);
    const scope = buildScope(req);
    const user = req.auth!.user;
    const orgId = req.auth!.activeOrganizationId!;

    const notification = await notificationRepository.findByIdForRecipient(id, scope);
    if (!notification) {
      throw new AppError(404, 'NOT_FOUND', `Notification "${id}" was not found.`);
    }

    if (!notification.resourceType || !notification.resourceId) {
      const response: NotificationTargetAccessResponse = {
        accessible: false,
        reason: 'NO_TARGET',
        message: 'This notification does not link to a specific workspace record.',
        route: null,
        resourceType: null,
        resourceId: null,
      };
      res.status(200).json(notificationTargetAccessSchema.parse(response));
      return;
    }

    const { resourceType, resourceId } = notification;

    if (resourceType === 'INCIDENT') {
      const incident = await incidentRepository.findById(orgId, resourceId);
      if (!incident) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'NOT_FOUND',
            message: 'The linked incident is no longer available in this organization.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      const canView =
        hasPermission(user.roles, 'incidents:manage') ||
        (hasPermission(user.roles, 'incidents:report') &&
          (incident.reporter.id === user.id ||
            incident.assignedInvestigator?.id === user.id ||
            incident.teardownSession?.assignedOperatorId === user.id));

      if (!canView) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'FORBIDDEN',
            message: 'You no longer have permission to view this incident.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      res.status(200).json(
        notificationTargetAccessSchema.parse({
          accessible: true,
          reason: 'OK',
          message: 'Authorized to view linked incident.',
          route: 'incidents',
          resourceType,
          resourceId,
        }),
      );
      return;
    }

    if (resourceType === 'PROCEDURE' || resourceType === 'PROCEDURE_VERSION') {
      const proc = await procedureRepository.findById(orgId, resourceId);
      if (!proc) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'NOT_FOUND',
            message: 'The linked procedure is no longer available in this organization.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      const canReadAll = hasPermission(user.roles, 'procedures:read_all');
      const canReadApproved = hasPermission(user.roles, 'procedures:read_approved');

      if (!canReadAll && !canReadApproved) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'FORBIDDEN',
            message: 'You do not have permission to view procedures in this organization.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      if (!canReadAll && (proc.isArchived || !proc.activeApprovedVersion)) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: proc.isArchived ? 'ARCHIVED' : 'FORBIDDEN',
            message: proc.isArchived
              ? 'This procedure has been archived and is no longer active.'
              : 'No active approved version is available for your role.',
            route: null,
            resourceType,
            resourceId,
            isArchived: proc.isArchived,
          }),
        );
        return;
      }

      res.status(200).json(
        notificationTargetAccessSchema.parse({
          accessible: true,
          reason: proc.isArchived ? 'ARCHIVED' : 'OK',
          message: proc.isArchived
            ? 'Linked procedure is archived; opening read-only history.'
            : 'Authorized to view linked procedure.',
          route: 'procedures',
          resourceType,
          resourceId,
          isArchived: proc.isArchived,
        }),
      );
      return;
    }

    if (resourceType === 'TEARDOWN_SESSION') {
      const session = await sessionRepository.findById(orgId, resourceId);
      if (!session) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'NOT_FOUND',
            message: 'The linked teardown session is no longer available in this organization.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      const canView =
        hasPermission(user.roles, 'sessions:manage') ||
        (hasPermission(user.roles, 'sessions:execute') && session.assignedOperator.id === user.id);

      if (!canView) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'FORBIDDEN',
            message: 'You no longer have permission to view this teardown session.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      res.status(200).json(
        notificationTargetAccessSchema.parse({
          accessible: true,
          reason: 'OK',
          message: 'Authorized to view linked teardown session.',
          route: 'teardown-sessions',
          resourceType,
          resourceId,
        }),
      );
      return;
    }

    if (resourceType === 'ORGANIZATION_INVITATION') {
      const inv = await notificationRepository.findInvitationStatus(resourceId, getNow());
      if (!inv || !inv.exists || inv.email !== user.email) {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'NOT_FOUND',
            message: 'This invitation is no longer available.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      if (inv.status === 'REVOKED') {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'REVOKED',
            message: 'This organization invitation has been revoked.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      if (inv.status === 'EXPIRED') {
        res.status(200).json(
          notificationTargetAccessSchema.parse({
            accessible: false,
            reason: 'EXPIRED',
            message: 'This organization invitation has expired.',
            route: null,
            resourceType,
            resourceId,
          }),
        );
        return;
      }

      res.status(200).json(
        notificationTargetAccessSchema.parse({
          accessible: true,
          reason: 'OK',
          message:
            inv.status === 'ACCEPTED'
              ? 'Invitation already accepted; opening workspace settings.'
              : 'Open Settings → Invitations to accept your invitation.',
          route: 'settings',
          resourceType,
          resourceId,
        }),
      );
      return;
    }

    res.status(200).json(
      notificationTargetAccessSchema.parse({
        accessible: false,
        reason: 'NO_TARGET',
        message: 'Unsupported notification target.',
        route: null,
        resourceType,
        resourceId,
      }),
    );
  });

  // Mark an individual notification as read (idempotent)
  router.patch('/:id/read', async (req, res) => {
    const { id } = notificationIdParamSchema.parse(req.params);
    const updated = await notificationRepository.markRead(id, buildScope(req), getNow());
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Notification "${id}" was not found.`);
    }
    res.status(200).json(notificationItemSchema.parse(updated));
  });

  // Soft-dismiss an individual notification (preserves record & audit trail)
  router.patch('/:id/dismiss', async (req, res) => {
    const { id } = notificationIdParamSchema.parse(req.params);
    const updated = await notificationRepository.dismiss(id, buildScope(req), getNow());
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Notification "${id}" was not found.`);
    }
    res.status(200).json(notificationItemSchema.parse(updated));
  });

  return router;
}
