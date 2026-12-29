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
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditRepository, AuthRepository } from '../repositories/authRepository.js';

export interface AuthRouterOptions {
  authRepository: AuthRepository;
  auditRepository: AuditRepository;
  now?: () => Date;
  sessionTtlMs?: number;
  authSecret?: string;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const { authRepository, auditRepository } = options;
  const getNow = options.now ?? (() => new Date());
  const sessionTtlMs = options.sessionTtlMs ?? env.sessionTtlMs;
  const authSecret = options.authSecret ?? env.authSecret;

  router.post('/register', async (req, res) => {
    const input = registerSchema.parse(req.body);

    const existing = await authRepository.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }

    const userCount = await authRepository.countUsers();
    const assignedRoles: Role[] = userCount === 0 ? ['ADMINISTRATOR'] : ['TECHNICIAN'];

    const passwordHash = await hashPassword(input.password);
    const user = await authRepository.createUserWithRoles({
      email: input.email,
      displayName: input.displayName,
      passwordHash,
      roles: assignedRoles,
    });

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken, authSecret);
    const expiresAt = new Date(getNow().getTime() + sessionTtlMs);

    await authRepository.createSession({
      userId: user.id,
      tokenHash,
      expiresAt,
      userAgent: req.get('user-agent') ?? null,
      ipAddress: req.ip ?? null,
    });

    await auditRepository.record({
      actorUserId: user.id,
      action: 'auth.register',
      resourceType: 'user',
      resourceId: user.id,
      metadata: {
        assignedRoles,
        bootstrappedAdmin: userCount === 0,
      },
    });

    setSessionCookie(res, rawToken, expiresAt);

    const payload = authSessionResponseSchema.parse({
      user,
      expiresAt: expiresAt.toISOString(),
    });
    res.status(201).json(payload);
  });

  router.post('/login', async (req, res) => {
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

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken, authSecret);
    const expiresAt = new Date(getNow().getTime() + sessionTtlMs);

    await authRepository.createSession({
      userId: found.user.id,
      tokenHash,
      expiresAt,
      userAgent: req.get('user-agent') ?? null,
      ipAddress: req.ip ?? null,
    });

    await auditRepository.record({
      actorUserId: found.user.id,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: found.user.id,
    });

    setSessionCookie(res, rawToken, expiresAt);

    const payload = authSessionResponseSchema.parse({
      user: found.user,
      expiresAt: expiresAt.toISOString(),
    });
    res.status(200).json(payload);
  });

  router.post('/logout', async (req, res) => {
    if (req.auth) {
      await authRepository.revokeSessionByTokenHash(req.auth.tokenHash);
      await auditRepository.record({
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
    });
    res.status(200).json(payload);
  });

  return router;
}
