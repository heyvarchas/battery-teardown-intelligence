import {
  auditLogListResponseSchema,
  updateUserRolesSchema,
  updateUserStatusSchema,
  userIdParamSchema,
  userListResponseSchema,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditRepository, AuthRepository } from '../repositories/authRepository.js';

export interface AdminRouterOptions {
  authRepository: AuthRepository;
  auditRepository: AuditRepository;
}

export function createAdminRouter({ authRepository, auditRepository }: AdminRouterOptions): Router {
  const router = Router();

  router.get('/users', requireAuth, requirePermission('users:manage'), async (_req, res) => {
    const items = await authRepository.listUsers();
    const payload = userListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  router.patch(
    '/users/:id/roles',
    requireAuth,
    requirePermission('users:manage'),
    async (req, res) => {
      const { id } = userIdParamSchema.parse(req.params);
      const { roles } = updateUserRolesSchema.parse(req.body);
      const actorId = req.auth!.user.id;

      const targetUser = await authRepository.findUserById(id);
      if (!targetUser) {
        throw new AppError(404, 'NOT_FOUND', `User "${id}" was not found.`);
      }

      const wasAdmin = targetUser.roles.includes('ADMINISTRATOR');
      const willBeAdmin = roles.includes('ADMINISTRATOR');

      if (wasAdmin && !willBeAdmin && targetUser.isActive) {
        const activeAdmins = await authRepository.countActiveAdmins();
        if (activeAdmins <= 1) {
          throw new AppError(
            409,
            'LAST_ADMIN_REQUIRED',
            'Cannot remove the Administrator role from the last active Administrator.',
          );
        }
      }

      const updated = await authRepository.replaceUserRoles(id, roles, actorId);
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `User "${id}" was not found.`);
      }

      await auditRepository.record({
        actorUserId: actorId,
        action: 'admin.user_roles_updated',
        resourceType: 'user',
        resourceId: id,
        metadata: {
          previousRoles: targetUser.roles,
          nextRoles: updated.roles,
        },
      });

      res.status(200).json(updated);
    },
  );

  router.patch(
    '/users/:id/status',
    requireAuth,
    requirePermission('users:manage'),
    async (req, res) => {
      const { id } = userIdParamSchema.parse(req.params);
      const { isActive } = updateUserStatusSchema.parse(req.body);
      const actorId = req.auth!.user.id;

      const targetUser = await authRepository.findUserById(id);
      if (!targetUser) {
        throw new AppError(404, 'NOT_FOUND', `User "${id}" was not found.`);
      }

      if (!isActive && targetUser.isActive && targetUser.roles.includes('ADMINISTRATOR')) {
        const activeAdmins = await authRepository.countActiveAdmins();
        if (activeAdmins <= 1) {
          throw new AppError(
            409,
            'LAST_ADMIN_REQUIRED',
            'Cannot deactivate the last active Administrator account.',
          );
        }
      }

      const updated = await authRepository.setUserActiveStatus(id, isActive);
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', `User "${id}" was not found.`);
      }

      if (!isActive) {
        await authRepository.revokeAllSessionsForUser(id);
      }

      await auditRepository.record({
        actorUserId: actorId,
        action: 'admin.user_status_updated',
        resourceType: 'user',
        resourceId: id,
        metadata: { isActive },
      });

      res.status(200).json(updated);
    },
  );

  router.get('/audit-logs', requireAuth, requirePermission('audit:read'), async (req, res) => {
    const rawLimit =
      typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
    const items = await auditRepository.listRecent(limit);
    const payload = auditLogListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  return router;
}
