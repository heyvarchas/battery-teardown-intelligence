import {
  auditLogListResponseSchema,
  organizationIdParamSchema,
  organizationSummarySchema,
  platformAddOrganizationMemberResponseSchema,
  platformAddOrganizationMemberSchema,
  platformOrganizationListResponseSchema,
  suspendOrganizationSchema,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { MetricsRegistry } from '../observability/metrics.js';
import type { AuditRepository, AuthRepository } from '../repositories/authRepository.js';
import type { OrganizationRepository } from '../repositories/organizationRepository.js';

export interface PlatformRouterOptions {
  authRepository: AuthRepository;
  organizationRepository: OrganizationRepository;
  auditRepository: AuditRepository;
  metrics?: MetricsRegistry;
  now?: () => Date;
}

export function createPlatformRouter(options: PlatformRouterOptions): Router {
  const router = Router();
  const { authRepository, organizationRepository, auditRepository, metrics } = options;
  const getNow = options.now ?? (() => new Date());

  // Platform administration is strictly separated from organization-level operational permissions
  router.use(requireAuth, requirePlatformAdmin);

  // View high-level organization metadata (no tenant operational data exposed)
  router.get('/organizations', async (_req, res) => {
    const items = await organizationRepository.listAllForPlatform();
    const payload = platformOrganizationListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  // Add an existing active user to an active organization with explicit org-scoped role(s).
  // Never grants platform-admin privileges and never exposes tenant operational records.
  router.post('/organizations/:id/members', async (req, res) => {
    const { id } = organizationIdParamSchema.parse(req.params);
    const input = platformAddOrganizationMemberSchema.parse(req.body);
    const actor = req.auth!.user;
    const now = getNow();

    const organization = await organizationRepository.findById(id);
    if (!organization) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }
    if (organization.status !== 'ACTIVE') {
      throw new AppError(
        403,
        'ORGANIZATION_SUSPENDED',
        'Cannot add members to a suspended organization. Reactivate the organization first.',
      );
    }

    // Resolve existing target user strictly by userId or email (no auto-creation)
    let targetUser: { id: string; email: string; displayName: string; isActive: boolean } | null =
      null;

    if (input.userId) {
      const found = await authRepository.findUserById(input.userId);
      if (found) {
        if (input.email && found.user.email !== input.email) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Provided userId and email do not refer to the same user account.',
          );
        }
        targetUser = found.user;
      }
    } else if (input.email) {
      const found = await authRepository.findUserByEmail(input.email);
      if (found) {
        targetUser = found.user;
      }
    }

    if (!targetUser) {
      throw new AppError(404, 'USER_NOT_FOUND', 'No existing user account matched the identifier.');
    }
    if (!targetUser.isActive) {
      throw new AppError(
        409,
        'USER_INACTIVE',
        'Cannot add a deactivated user account to an organization.',
      );
    }

    const existingMembership = await organizationRepository.findMember(id, targetUser.id);
    if (existingMembership) {
      throw new AppError(
        409,
        'MEMBER_ALREADY_EXISTS',
        'This user is already a member of the selected organization.',
      );
    }

    const added = await organizationRepository.addExistingUserMember({
      organizationId: id,
      userId: targetUser.id,
      roles: input.roles,
      addedByUserId: actor.id,
      now,
    });

    if (!added) {
      throw new AppError(
        409,
        'MEMBER_ALREADY_EXISTS',
        'This user is already a member of the selected organization.',
      );
    }

    await auditRepository.record({
      organizationId: null,
      actorUserId: actor.id,
      action: 'platform.organization_member_added',
      resourceType: 'organization_membership',
      resourceId: added.membership.membershipId,
      metadata: {
        organizationId: id,
        organizationSlug: organization.slug,
        targetUserId: targetUser.id,
        targetUserEmail: targetUser.email,
        assignedRoles: added.membership.roles,
      },
    });

    res.status(201).json(
      platformAddOrganizationMemberResponseSchema.parse({
        membership: added.membership,
        organization: added.organization,
        user: {
          id: targetUser.id,
          email: targetUser.email,
          displayName: targetUser.displayName,
        },
      }),
    );
  });

  // Suspend an organization (blocks operational access across sessions immediately)
  router.post('/organizations/:id/suspend', async (req, res) => {
    const { id } = organizationIdParamSchema.parse(req.params);
    const { reason } = suspendOrganizationSchema.parse(req.body);
    const actor = req.auth!.user;

    const existing = await organizationRepository.findById(id);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }
    if (existing.status === 'SUSPENDED') {
      throw new AppError(409, 'ALREADY_SUSPENDED', 'Organization is already suspended.');
    }

    const updated = await organizationRepository.setOrganizationStatus({
      organizationId: id,
      status: 'SUSPENDED',
      actorUserId: actor.id,
      timestamp: getNow(),
      reason,
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: null,
      actorUserId: actor.id,
      action: 'platform.organization_suspended',
      resourceType: 'organization',
      resourceId: id,
      metadata: { reason },
    });

    res.status(200).json(organizationSummarySchema.parse(updated));
  });

  // Reactivate a suspended organization
  router.post('/organizations/:id/reactivate', async (req, res) => {
    const { id } = organizationIdParamSchema.parse(req.params);
    const actor = req.auth!.user;

    const existing = await organizationRepository.findById(id);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }
    if (existing.status === 'ACTIVE') {
      throw new AppError(409, 'ALREADY_ACTIVE', 'Organization is already active.');
    }

    const updated = await organizationRepository.setOrganizationStatus({
      organizationId: id,
      status: 'ACTIVE',
      actorUserId: actor.id,
      timestamp: getNow(),
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: null,
      actorUserId: actor.id,
      action: 'platform.organization_reactivated',
      resourceType: 'organization',
      resourceId: id,
    });

    res.status(200).json(organizationSummarySchema.parse(updated));
  });

  // Operational request/error/security metrics (Platform Admin only, no tenant data or secrets)
  router.get('/metrics', (_req, res) => {
    res.status(200).json(
      metrics?.snapshot() ?? {
        startedAt: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        requestsTotal: 0,
        status2xx: 0,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        authFailuresTotal: 0,
        rateLimitedTotal: 0,
        csrfBlockedTotal: 0,
        averageDurationMs: 0,
      },
    );
  });

  // Platform-level audit logs only (never leaks tenant-private operational audit logs)
  router.get('/audit-logs', async (req, res) => {
    const rawLimit =
      typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
    const items = await auditRepository.listRecent({ platformOnly: true, limit });
    const payload = auditLogListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  return router;
}
