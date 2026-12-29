import {
  canReviewProcedure,
  hasPermission,
  type Permission,
  type PublicUser,
  type Role,
  type UserOrganizationMembership,
} from '@battery-teardown/shared';
import type { RequestHandler } from 'express';

import { clearSessionCookie, hashSessionToken, parseCookies } from '../auth/sessionTokens.js';
import { env } from '../config/env.js';
import { buildPublicUser, type AuthRepository } from '../repositories/authRepository.js';
import { AppError } from './errorHandler.js';

export interface AuthContext {
  user: PublicUser;
  sessionId: string;
  sessionExpiresAt: string;
  tokenHash: string;
  activeOrganizationId: string | null;
  activeOrganization: UserOrganizationMembership | null;
  memberships: UserOrganizationMembership[];
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export function resolveActiveMembership(
  memberships: readonly UserOrganizationMembership[],
  sessionOrgId: string | null,
): UserOrganizationMembership | null {
  if (sessionOrgId) {
    const matched = memberships.find((m) => m.organizationId === sessionOrgId);
    if (matched && matched.membershipStatus === 'ACTIVE') {
      return matched;
    }
  }
  return (
    memberships.find((m) => m.membershipStatus === 'ACTIVE' && m.organizationStatus === 'ACTIVE') ??
    memberships.find((m) => m.membershipStatus === 'ACTIVE') ??
    null
  );
}

export function createAttachAuthMiddleware(
  authRepository: AuthRepository,
  options: { now?: () => Date; authSecret?: string } = {},
): RequestHandler {
  const getNow = options.now ?? (() => new Date());
  const secret = options.authSecret ?? env.authSecret;

  return async (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[env.sessionCookieName];

    if (!rawToken) {
      next();
      return;
    }

    const tokenHash = hashSessionToken(rawToken, secret);
    const record = await authRepository.findSessionByTokenHash(tokenHash);
    const now = getNow();

    if (
      !record ||
      record.session.revokedAt !== null ||
      record.session.expiresAt.getTime() <= now.getTime() ||
      !record.user.isActive
    ) {
      clearSessionCookie(res);
      next();
      return;
    }

    // Never trust a client-supplied organization header without validating active membership!
    const requestedOrgHeader = req.get('x-organization-id')?.trim();
    let activeOrganization: UserOrganizationMembership | null = null;

    if (requestedOrgHeader) {
      const matched = record.memberships.find((m) => m.organizationId === requestedOrgHeader);
      if (!matched || matched.membershipStatus !== 'ACTIVE') {
        next(
          new AppError(
            403,
            'ORGANIZATION_ACCESS_DENIED',
            'You do not hold an active membership in the requested organization.',
          ),
        );
        return;
      }
      if (matched.organizationStatus !== 'ACTIVE') {
        next(
          new AppError(
            403,
            'ORGANIZATION_SUSPENDED',
            'The requested organization is currently suspended.',
          ),
        );
        return;
      }
      activeOrganization = matched;
    } else {
      activeOrganization = resolveActiveMembership(
        record.memberships,
        record.session.activeOrganizationId,
      );
    }

    const publicUser = buildPublicUser(record.user, activeOrganization);

    req.auth = {
      user: publicUser,
      sessionId: record.session.id,
      sessionExpiresAt: record.session.expiresAt.toISOString(),
      tokenHash,
      activeOrganizationId: activeOrganization?.organizationId ?? null,
      activeOrganization,
      memberships: record.memberships,
    };

    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(
      new AppError(401, 'UNAUTHENTICATED', 'Authentication is required to access this resource.'),
    );
    return;
  }
  next();
};

export const requireActiveOrganization: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(
      new AppError(401, 'UNAUTHENTICATED', 'Authentication is required to access this resource.'),
    );
    return;
  }
  if (!req.auth.activeOrganization || !req.auth.activeOrganizationId) {
    next(
      new AppError(
        403,
        'NO_ACTIVE_ORGANIZATION',
        'An active organization membership is required to access this resource.',
      ),
    );
    return;
  }
  if (req.auth.activeOrganization.membershipStatus !== 'ACTIVE') {
    next(
      new AppError(
        403,
        'MEMBERSHIP_INACTIVE',
        'Your membership in this organization is not active.',
      ),
    );
    return;
  }
  if (req.auth.activeOrganization.organizationStatus !== 'ACTIVE') {
    next(
      new AppError(
        403,
        'ORGANIZATION_SUSPENDED',
        'This organization is currently suspended. Contact a Platform Administrator.',
      ),
    );
    return;
  }
  next();
};

export function requirePermission(permission: Permission): RequestHandler {
  return (req, res, next) => {
    requireActiveOrganization(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      if (!hasPermission(req.auth!.user.roles, permission)) {
        next(
          new AppError(
            403,
            'FORBIDDEN',
            `You do not have permission to perform this action (${permission}).`,
          ),
        );
        return;
      }
      next();
    });
  };
}

export const requirePlatformAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth) {
    next(
      new AppError(401, 'UNAUTHENTICATED', 'Authentication is required to access this resource.'),
    );
    return;
  }
  if (!req.auth.user.isPlatformAdmin) {
    next(
      new AppError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Platform Administrator privileges are required for this action.',
      ),
    );
    return;
  }
  next();
};

export function requireAnyRole(allowedRoles: readonly Role[]): RequestHandler {
  return (req, res, next) => {
    requireActiveOrganization(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      const allowed = req.auth!.user.roles.some((role) => allowedRoles.includes(role));
      if (!allowed) {
        next(new AppError(403, 'FORBIDDEN', 'Your assigned roles do not permit this action.'));
        return;
      }
      next();
    });
  };
}

/**
 * Reusable backend authorization guard ensuring separation of duties:
 * a user can never approve or reject a procedure they authored, even if they hold
 * Reviewer, Safety Officer, or Administrator roles alongside Author.
 */
export function assertCanReviewProcedure(params: {
  actingUserId: string;
  actingRoles: readonly Role[];
  authorUserId: string;
}): void {
  if (params.actingUserId === params.authorUserId) {
    throw new AppError(
      403,
      'SELF_APPROVAL_FORBIDDEN',
      'Users cannot approve or reject their own procedures.',
    );
  }

  if (!canReviewProcedure(params.actingUserId, params.actingRoles, params.authorUserId)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to review or approve procedures.',
    );
  }
}
