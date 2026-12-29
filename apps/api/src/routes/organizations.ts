import {
  acceptOrganizationInvitationSchema,
  authSessionResponseSchema,
  createInvitationResponseSchema,
  createOrganizationInvitationSchema,
  createOrganizationSchema,
  invitationIdParamSchema,
  memberUserIdParamSchema,
  organizationInvitationsResponseSchema,
  organizationListResponseSchema,
  organizationMemberSchema,
  organizationMembersResponseSchema,
  organizationSummarySchema,
  switchOrganizationSchema,
  updateMemberStatusSchema,
  updateOrganizationSchema,
  updateUserRolesSchema,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { generateSessionToken, hashSessionToken } from '../auth/sessionTokens.js';
import { env } from '../config/env.js';
import { requireActiveOrganization, requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  buildPublicUser,
  type AuditRepository,
  type AuthRepository,
} from '../repositories/authRepository.js';
import type { OrganizationRepository } from '../repositories/organizationRepository.js';
import type { NotificationService } from '../services/notificationService.js';

export interface OrganizationsRouterOptions {
  authRepository: AuthRepository;
  organizationRepository: OrganizationRepository;
  auditRepository: AuditRepository;
  notificationService?: NotificationService;
  now?: () => Date;
  authSecret?: string;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
}

export function createOrganizationsRouter(options: OrganizationsRouterOptions): Router {
  const router = Router();
  const { authRepository, organizationRepository, auditRepository, notificationService } = options;
  const getNow = options.now ?? (() => new Date());
  const authSecret = options.authSecret ?? env.authSecret;

  const invitationAcceptLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? env.rateLimitAuthWindowMs,
    maxRequests: options.rateLimitMax ?? env.rateLimitAuthMax,
    keyPrefix: 'org:invite-accept',
    now: getNow,
  });

  // List organizations the authenticated user belongs to
  router.get('/', requireAuth, (req, res) => {
    const payload = organizationListResponseSchema.parse({
      items: req.auth!.memberships,
      total: req.auth!.memberships.length,
    });
    res.status(200).json(payload);
  });

  // Create a new organization; creator becomes active org ADMINISTRATOR and switches session to it
  router.post('/', requireAuth, async (req, res) => {
    const data = createOrganizationSchema.parse(req.body);
    const actor = req.auth!.user;
    const now = getNow();

    const existingSlug = await organizationRepository.findBySlug(data.slug);
    if (existingSlug) {
      throw new AppError(409, 'SLUG_TAKEN', `Organization slug "${data.slug}" is already in use.`);
    }

    const { organization, membership } = await organizationRepository.createOrganization({
      data,
      creatorUserId: actor.id,
      now,
    });

    await authRepository.updateSessionActiveOrganization(req.auth!.tokenHash, organization.id);

    await auditRepository.record({
      organizationId: organization.id,
      actorUserId: actor.id,
      action: 'organization.created',
      resourceType: 'organization',
      resourceId: organization.id,
      metadata: {
        name: organization.name,
        slug: organization.slug,
        isDemo: organization.isDemo,
      },
    });

    res.status(201).json({
      organization: organizationSummarySchema.parse(organization),
      membership,
    });
  });

  // Switch active organization on the current session (strict server-side membership validation)
  router.post('/switch', requireAuth, async (req, res) => {
    const { organizationId } = switchOrganizationSchema.parse(req.body);
    const membership = req.auth!.memberships.find((m) => m.organizationId === organizationId);

    if (!membership || membership.membershipStatus !== 'ACTIVE') {
      throw new AppError(
        403,
        'ORGANIZATION_ACCESS_DENIED',
        'You do not hold an active membership in the requested organization.',
      );
    }

    if (membership.organizationStatus !== 'ACTIVE') {
      throw new AppError(
        403,
        'ORGANIZATION_SUSPENDED',
        'Cannot switch to a suspended organization.',
      );
    }

    await authRepository.updateSessionActiveOrganization(req.auth!.tokenHash, organizationId);

    await auditRepository.record({
      organizationId,
      actorUserId: req.auth!.user.id,
      action: 'organization.switched',
      resourceType: 'organization',
      resourceId: organizationId,
    });

    const userRecord = await authRepository.findUserById(req.auth!.user.id);
    if (!userRecord) {
      throw new AppError(401, 'UNAUTHENTICATED', 'User session is no longer valid.');
    }
    const updatedUser = buildPublicUser(userRecord.user, membership);

    const payload = authSessionResponseSchema.parse({
      user: updatedUser,
      expiresAt: req.auth!.sessionExpiresAt,
      activeOrganization: membership,
      memberships: userRecord.memberships,
    });
    res.status(200).json(payload);
  });

  // Accept an organization invitation by raw token (authenticated user, rate-limited)
  router.post('/invitations/accept', invitationAcceptLimiter, requireAuth, async (req, res) => {
    const { token } = acceptOrganizationInvitationSchema.parse(req.body);
    const now = getNow();
    const actor = req.auth!.user;
    const tokenHash = hashSessionToken(token, authSecret);

    const invitation = await organizationRepository.findInvitationByTokenHash(tokenHash);
    if (!invitation) {
      throw new AppError(404, 'INVALID_INVITATION', 'Invitation token is invalid.');
    }
    if (invitation.revokedAt) {
      throw new AppError(410, 'INVITATION_REVOKED', 'This invitation has been revoked.');
    }
    if (invitation.acceptedAt) {
      throw new AppError(409, 'INVITATION_ALREADY_ACCEPTED', 'This invitation was already used.');
    }
    if (invitation.expiresAt.getTime() <= now.getTime()) {
      throw new AppError(410, 'INVITATION_EXPIRED', 'This invitation has expired.');
    }
    if (invitation.organizationStatus !== 'ACTIVE') {
      throw new AppError(
        403,
        'ORGANIZATION_SUSPENDED',
        'Cannot accept an invitation for a suspended organization.',
      );
    }
    if (invitation.email !== actor.email) {
      throw new AppError(
        403,
        'INVITATION_EMAIL_MISMATCH',
        'This invitation was issued for a different email address.',
      );
    }

    const membership = await organizationRepository.acceptInvitation({
      invitationId: invitation.id,
      userId: actor.id,
      now,
    });
    if (!membership) {
      throw new AppError(409, 'INVITATION_ALREADY_ACCEPTED', 'Unable to accept invitation.');
    }

    await authRepository.updateSessionActiveOrganization(
      req.auth!.tokenHash,
      membership.organizationId,
    );

    // Never log the raw invitation token!
    await auditRepository.record({
      organizationId: membership.organizationId,
      actorUserId: actor.id,
      action: 'organization.invitation_accepted',
      resourceType: 'organization_invitation',
      resourceId: invitation.id,
      metadata: {
        assignedRoles: membership.roles,
      },
    });

    const userRecord = await authRepository.findUserById(actor.id);
    if (!userRecord) {
      throw new AppError(401, 'UNAUTHENTICATED', 'User session is no longer valid.');
    }

    const payload = authSessionResponseSchema.parse({
      user: buildPublicUser(userRecord.user, membership),
      expiresAt: req.auth!.sessionExpiresAt,
      activeOrganization: membership,
      memberships: userRecord.memberships,
    });
    res.status(200).json(payload);
  });

  // View current active organization details
  router.get('/current', requireActiveOrganization, async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const org = await organizationRepository.findById(orgId);
    if (!org) {
      throw new AppError(404, 'NOT_FOUND', 'Active organization was not found.');
    }
    res.status(200).json(organizationSummarySchema.parse(org));
  });

  // Update active organization settings (org Administrator)
  router.patch('/current', requirePermission('users:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const data = updateOrganizationSchema.parse(req.body);
    const updated = await organizationRepository.updateOrganization(orgId, data);
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Active organization was not found.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: req.auth!.user.id,
      action: 'organization.updated',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: { updatedFields: Object.keys(data) },
    });

    res.status(200).json(organizationSummarySchema.parse(updated));
  });

  // List members of the active organization
  router.get('/current/members', requirePermission('users:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const items = await organizationRepository.listMembers(orgId);
    const payload = organizationMembersResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  // Update member organization-scoped roles (with last-active-admin protection)
  router.patch(
    '/current/members/:userId/roles',
    requirePermission('users:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { userId } = memberUserIdParamSchema.parse(req.params);
      const { roles } = updateUserRolesSchema.parse(req.body);
      const actorId = req.auth!.user.id;

      const member = await organizationRepository.findMember(orgId, userId);
      if (!member) {
        throw new AppError(404, 'NOT_FOUND', 'Member was not found in this organization.');
      }

      const wasAdmin =
        member.membershipStatus === 'ACTIVE' &&
        member.isActive &&
        member.roles.includes('ADMINISTRATOR');
      const willBeAdmin = roles.includes('ADMINISTRATOR');

      if (wasAdmin && !willBeAdmin) {
        const activeAdmins = await organizationRepository.countActiveOrgAdmins(orgId);
        if (activeAdmins <= 1) {
          throw new AppError(
            409,
            'LAST_ADMIN_REQUIRED',
            'Cannot demote the last active organization Administrator.',
          );
        }
      }

      const updated = await organizationRepository.updateMemberRoles({
        organizationId: orgId,
        userId,
        roles,
        assignedBy: actorId,
      });
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', 'Member was not found in this organization.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actorId,
        action: 'organization.member_roles_updated',
        resourceType: 'organization_membership',
        resourceId: updated.membershipId,
        metadata: {
          targetUserId: userId,
          previousRoles: member.roles,
          nextRoles: updated.roles,
        },
      });

      res.status(200).json(organizationMemberSchema.parse(updated));
    },
  );

  // Suspend or reactivate a member within the active organization
  router.patch(
    '/current/members/:userId/status',
    requirePermission('users:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { userId } = memberUserIdParamSchema.parse(req.params);
      const { status } = updateMemberStatusSchema.parse(req.body);
      const actorId = req.auth!.user.id;

      const member = await organizationRepository.findMember(orgId, userId);
      if (!member) {
        throw new AppError(404, 'NOT_FOUND', 'Member was not found in this organization.');
      }

      if (
        status === 'SUSPENDED' &&
        member.membershipStatus === 'ACTIVE' &&
        member.isActive &&
        member.roles.includes('ADMINISTRATOR')
      ) {
        const activeAdmins = await organizationRepository.countActiveOrgAdmins(orgId);
        if (activeAdmins <= 1) {
          throw new AppError(
            409,
            'LAST_ADMIN_REQUIRED',
            'Cannot suspend the last active organization Administrator.',
          );
        }
      }

      const updated = await organizationRepository.updateMemberStatus({
        organizationId: orgId,
        userId,
        status,
      });
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND', 'Member was not found in this organization.');
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: actorId,
        action: 'organization.member_status_updated',
        resourceType: 'organization_membership',
        resourceId: updated.membershipId,
        metadata: { targetUserId: userId, status },
      });

      res.status(200).json(organizationMemberSchema.parse(updated));
    },
  );

  // Remove a member from the active organization (last-admin protected)
  router.delete('/current/members/:userId', requirePermission('users:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { userId } = memberUserIdParamSchema.parse(req.params);
    const actorId = req.auth!.user.id;

    const member = await organizationRepository.findMember(orgId, userId);
    if (!member) {
      throw new AppError(404, 'NOT_FOUND', 'Member was not found in this organization.');
    }

    if (
      member.membershipStatus === 'ACTIVE' &&
      member.isActive &&
      member.roles.includes('ADMINISTRATOR')
    ) {
      const activeAdmins = await organizationRepository.countActiveOrgAdmins(orgId);
      if (activeAdmins <= 1) {
        throw new AppError(
          409,
          'LAST_ADMIN_REQUIRED',
          'Cannot remove the last active organization Administrator.',
        );
      }
    }

    const removed = await organizationRepository.removeMember(orgId, userId);
    if (!removed) {
      throw new AppError(404, 'NOT_FOUND', 'Member was not found in this organization.');
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actorId,
      action: 'organization.member_removed',
      resourceType: 'organization_membership',
      resourceId: member.membershipId,
      metadata: { removedUserId: userId },
    });

    res.status(204).send();
  });

  // List invitations for the active organization
  router.get('/current/invitations', requirePermission('users:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const items = await organizationRepository.listInvitations(orgId, getNow());
    const payload = organizationInvitationsResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  // Create expiring invitation (stores HMAC-SHA-256 hash only; never logs raw token!)
  router.post('/current/invitations', requirePermission('users:manage'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const data = createOrganizationInvitationSchema.parse(req.body);
    const actor = req.auth!.user;
    const now = getNow();

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken, authSecret);
    const expiresAt = new Date(now.getTime() + data.expiresInHours * 60 * 60 * 1000);

    const invitation = await organizationRepository.createInvitation({
      organizationId: orgId,
      email: data.email,
      roles: data.roles,
      tokenHash,
      expiresAt,
      invitedById: actor.id,
      now,
      onBeforeCommit: notificationService
        ? async (tx, createdInv) => {
            await notificationService.notifyOrganizationInvitationReceived({
              organizationId: orgId,
              organizationName: createdInv.organizationName,
              invitationId: createdInv.id,
              inviteeEmail: createdInv.email,
              actorUserId: actor.id,
              timestamp: now,
              tx,
            });
          }
        : undefined,
    });

    await auditRepository.record({
      organizationId: orgId,
      actorUserId: actor.id,
      action: 'organization.invitation_created',
      resourceType: 'organization_invitation',
      resourceId: invitation.id,
      metadata: {
        inviteeEmail: data.email,
        roles: data.roles,
        expiresAt: expiresAt.toISOString(),
      },
    });

    res.status(201).json(
      createInvitationResponseSchema.parse({
        invitation,
        invitationToken: rawToken,
      }),
    );
  });

  // Revoke a pending invitation
  router.delete(
    '/current/invitations/:invitationId',
    requirePermission('users:manage'),
    async (req, res) => {
      const orgId = req.auth!.activeOrganizationId!;
      const { invitationId } = invitationIdParamSchema.parse(req.params);
      const revoked = await organizationRepository.revokeInvitation({
        organizationId: orgId,
        invitationId,
        revokedById: req.auth!.user.id,
        now: getNow(),
      });
      if (!revoked) {
        throw new AppError(
          404,
          'INVITATION_NOT_FOUND',
          'Pending invitation was not found in this organization.',
        );
      }

      await auditRepository.record({
        organizationId: orgId,
        actorUserId: req.auth!.user.id,
        action: 'organization.invitation_revoked',
        resourceType: 'organization_invitation',
        resourceId: invitationId,
      });

      res.status(200).json(revoked);
    },
  );

  return router;
}
