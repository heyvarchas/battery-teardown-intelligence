import {
  authSessionResponseSchema,
  loginSchema,
  registerSchema,
  type Role,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { hashPassword, verifyDummyPassword, verifyPassword } from '../auth/password.js';
import {
  clearSessionCookie,
  generateSessionToken,
  hashSessionToken,
  setSessionCookie,
} from '../auth/sessionTokens.js';
import { env } from '../config/env.js';
import { requireAuth, resolveActiveMembership } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  buildPublicUser,
  type AuditRepository,
  type AuthRepository,
} from '../repositories/authRepository.js';
import type { OrganizationRepository } from '../repositories/organizationRepository.js';

export interface AuthRouterOptions {
  authRepository: AuthRepository;
  organizationRepository: OrganizationRepository;
  auditRepository: AuditRepository;
  now?: () => Date;
  sessionTtlMs?: number;
  authSecret?: string;
  allowFirstUserBootstrap?: boolean;
  allowPublicRegistration?: boolean;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const { authRepository, organizationRepository, auditRepository } = options;
  const getNow = options.now ?? (() => new Date());
  const sessionTtlMs = options.sessionTtlMs ?? env.sessionTtlMs;
  const authSecret = options.authSecret ?? env.authSecret;
  // Never allow uncontrolled first-user admin bootstrap in staging or production
  const allowFirstUserBootstrap = env.isStrictEnv
    ? false
    : (options.allowFirstUserBootstrap ?? env.allowFirstUserBootstrap);
  const allowPublicRegistration = options.allowPublicRegistration ?? env.allowPublicRegistration;

  const loginRateLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? env.rateLimitAuthWindowMs,
    maxRequests: options.rateLimitMax ?? env.rateLimitAuthMax,
    keyPrefix: 'auth:login',
    now: getNow,
  });

  const registerRateLimiter = createRateLimiter({
    windowMs: options.rateLimitWindowMs ?? env.rateLimitAuthWindowMs,
    maxRequests: options.rateLimitMax ?? env.rateLimitAuthMax,
    keyPrefix: 'auth:register',
    now: getNow,
  });

  router.post('/register', registerRateLimiter, async (req, res) => {
    const input = registerSchema.parse(req.body);
    const now = getNow();

    const existing = await authRepository.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }

    let targetOrgId: string;
    let assignedRoles: Role[];
    let isPlatformAdmin = false;
    let invitedById: string | null = null;
    let acceptedInvitationId: string | null = null;

    if (input.invitationToken) {
      const invHash = hashSessionToken(input.invitationToken, authSecret);
      const invitation = await organizationRepository.findInvitationByTokenHash(invHash);
      if (
        !invitation ||
        invitation.acceptedAt !== null ||
        invitation.revokedAt !== null ||
        invitation.expiresAt.getTime() <= now.getTime()
      ) {
        throw new AppError(
          400,
          'INVALID_INVITATION',
          'Invitation token is invalid, revoked, or expired.',
        );
      }
      if (invitation.organizationStatus !== 'ACTIVE') {
        throw new AppError(403, 'ORGANIZATION_SUSPENDED', 'Cannot join a suspended organization.');
      }
      if (invitation.email !== input.email) {
        throw new AppError(
          403,
          'INVITATION_EMAIL_MISMATCH',
          'This invitation was issued for a different email address.',
        );
      }

      targetOrgId = invitation.organizationId;
      assignedRoles = invitation.roles;
      invitedById = invitation.invitedById;
      acceptedInvitationId = invitation.id;
    } else {
      const userCount = await authRepository.countUsers();
      if (userCount === 0 && !allowFirstUserBootstrap) {
        throw new AppError(
          403,
          'BOOTSTRAP_REQUIRED',
          'Platform administrator bootstrap is required before accounts can be registered. Run the controlled CLI bootstrap.',
        );
      }
      if (!allowPublicRegistration) {
        throw new AppError(
          403,
          'INVITATION_REQUIRED',
          'Registration requires a valid organization invitation token.',
        );
      }
      const defaultOrg = await authRepository.ensureDefaultOrganization();
      targetOrgId = defaultOrg.id;
      isPlatformAdmin = userCount === 0 && allowFirstUserBootstrap;
      assignedRoles = isPlatformAdmin ? ['ADMINISTRATOR'] : ['TECHNICIAN'];
    }

    const passwordHash = await hashPassword(input.password);
    const created = await authRepository.createUserWithOrganizationMembership({
      email: input.email,
      displayName: input.displayName,
      passwordHash,
      isPlatformAdmin,
      organizationId: targetOrgId,
      roles: assignedRoles,
      assignedBy: invitedById,
    });

    if (acceptedInvitationId) {
      await organizationRepository.acceptInvitation({
        invitationId: acceptedInvitationId,
        userId: created.user.id,
        now,
      });
    }

    const activeMembership = resolveActiveMembership(created.memberships, targetOrgId);
    const publicUser = buildPublicUser(created.user, activeMembership);

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken, authSecret);
    const expiresAt = new Date(now.getTime() + sessionTtlMs);

    await authRepository.createSession({
      userId: created.user.id,
      activeOrganizationId: activeMembership?.organizationId ?? null,
      tokenHash,
      expiresAt,
      userAgent: req.get('user-agent') ?? null,
      ipAddress: req.ip ?? null,
    });

    await auditRepository.record({
      organizationId: targetOrgId,
      actorUserId: created.user.id,
      action: 'auth.register',
      resourceType: 'user',
      resourceId: created.user.id,
      metadata: {
        assignedRoles,
        bootstrappedAdmin: isPlatformAdmin,
        joinedViaInvitation: Boolean(acceptedInvitationId),
      },
    });

    setSessionCookie(res, rawToken, expiresAt);

    const payload = authSessionResponseSchema.parse({
      user: publicUser,
      expiresAt: expiresAt.toISOString(),
      activeOrganization: activeMembership,
      memberships: created.memberships,
    });
    res.status(201).json(payload);
  });

  router.post('/login', loginRateLimiter, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const found = await authRepository.findUserByEmail(input.email);

    if (!found) {
      await verifyDummyPassword(input.password);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const isPasswordValid = await verifyPassword(found.passwordHash, input.password);
    if (!isPasswordValid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (!found.user.isActive) {
      throw new AppError(
        403,
        'ACCOUNT_DISABLED',
        'This account has been deactivated. Contact an Administrator.',
      );
    }

    // Revoke any stale prior session attached to the incoming cookie (prevents session fixation)
    if (req.auth?.tokenHash) {
      await authRepository.revokeSessionByTokenHash(req.auth.tokenHash);
    }

    const activeMembership = resolveActiveMembership(found.memberships, null);
    const publicUser = buildPublicUser(found.user, activeMembership);

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken, authSecret);
    const expiresAt = new Date(getNow().getTime() + sessionTtlMs);

    await authRepository.createSession({
      userId: found.user.id,
      activeOrganizationId: activeMembership?.organizationId ?? null,
      tokenHash,
      expiresAt,
      userAgent: req.get('user-agent') ?? null,
      ipAddress: req.ip ?? null,
    });

    await auditRepository.record({
      organizationId: activeMembership?.organizationId ?? null,
      actorUserId: found.user.id,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: found.user.id,
    });

    setSessionCookie(res, rawToken, expiresAt);

    const payload = authSessionResponseSchema.parse({
      user: publicUser,
      expiresAt: expiresAt.toISOString(),
      activeOrganization: activeMembership,
      memberships: found.memberships,
    });
    res.status(200).json(payload);
  });

  router.post('/logout', async (req, res) => {
    if (req.auth) {
      await authRepository.revokeSessionByTokenHash(req.auth.tokenHash);
      await auditRepository.record({
        organizationId: req.auth.activeOrganizationId,
        actorUserId: req.auth.user.id,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: req.auth.sessionId,
      });
    }

    clearSessionCookie(res);
    res.status(204).send();
  });

  router.get('/me', requireAuth, (req, res) => {
    const payload = authSessionResponseSchema.parse({
      user: req.auth!.user,
      expiresAt: req.auth!.sessionExpiresAt,
      activeOrganization: req.auth!.activeOrganization,
      memberships: req.auth!.memberships,
    });
    res.status(200).json(payload);
  });

  return router;
}
