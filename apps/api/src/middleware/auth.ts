import {
  canReviewProcedure,
  hasPermission,
  type Permission,
  type PublicUser,
  type Role,
} from '@battery-teardown/shared';
import type { RequestHandler } from 'express';

import { clearSessionCookie, hashSessionToken, parseCookies } from '../auth/sessionTokens.js';
import { env } from '../config/env.js';
import type { AuthRepository } from '../repositories/authRepository.js';
import { AppError } from './errorHandler.js';

export interface AuthContext {
  user: PublicUser;
  sessionId: string;
  sessionExpiresAt: string;
  tokenHash: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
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

    req.auth = {
      user: record.user,
      sessionId: record.session.id,
      sessionExpiresAt: record.session.expiresAt.toISOString(),
      tokenHash,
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

export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(
        new AppError(401, 'UNAUTHENTICATED', 'Authentication is required to access this resource.'),
      );
      return;
    }

    if (!hasPermission(req.auth.user.roles, permission)) {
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
  };
}

export function requireAnyRole(allowedRoles: readonly Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(
        new AppError(401, 'UNAUTHENTICATED', 'Authentication is required to access this resource.'),
      );
      return;
    }

    const allowed = req.auth.user.roles.some((role) => allowedRoles.includes(role));
    if (!allowed) {
      next(new AppError(403, 'FORBIDDEN', 'Your assigned roles do not permit this action.'));
      return;
    }

    next();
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
