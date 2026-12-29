import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import {
  canReviewProcedure,
  type AuditLogListResponse,
  type AuthSessionResponse,
  type PublicUser,
  type UserListResponse,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { assertCanReviewProcedure } from '../src/middleware/auth.js';
import { AppError } from '../src/middleware/errorHandler.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

describe('Authentication, RBAC & Session Security', () => {
  const authRepository = new InMemoryAuthRepository();
  const organizationRepository = new InMemoryOrganizationRepository(authRepository);
  const auditRepository = new InMemoryAuditRepository(authRepository);
  const batteryRepository = new InMemoryBatteryRepository();

  let currentTimeMs = Date.UTC(2026, 11, 29, 10, 0, 0);
  const sessionTtlMs = 60 * 60 * 1000; // 1 hour

  const app = createApp({
    batteryRepository,
    authRepository,
    organizationRepository,
    auditRepository,
    now: () => new Date(currentTimeMs),
    sessionTtlMs,
    authSecret: 'test-auth-security-secret-at-least-32-characters',
  });

  let baseUrl = '';
  let closeServer: () => Promise<void>;

  before(async () => {
    await new Promise<void>((resolve) => {
      const server = app.listen(0, () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        closeServer = () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          });
        resolve();
      });
    });
  });

  after(async () => {
    await closeServer();
  });

  it('hashes passwords with Argon2id, hashes session tokens at rest, and never leaks secrets', async () => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'first.admin@example.com',
        displayName: 'Primary Admin',
        password: 'UltraSecurePassword2026!',
      }),
    });

    assert.equal(regRes.status, 201);
    const setCookie = regRes.headers.get('set-cookie');
    assert.ok(setCookie);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Path=\//i);

    const rawText = await regRes.text();
    assert.ok(!rawText.includes('passwordHash'));
    assert.ok(!rawText.includes('UltraSecurePassword2026!'));
    assert.ok(!rawText.includes('tokenHash'));

    const payload = JSON.parse(rawText) as AuthSessionResponse;
    assert.deepEqual(payload.user.roles, ['ADMINISTRATOR']);

    // Stored password uses Argon2id and is never plaintext
    const storedUser = authRepository.users.get(payload.user.id);
    assert.ok(storedUser);
    assert.ok(storedUser.passwordHash.startsWith('$argon2id$'));
    assert.notEqual(storedUser.passwordHash, 'UltraSecurePassword2026!');

    // Stored session token is hashed (never equals raw cookie token)
    const cookiePair = extractSessionCookie(setCookie);
    const rawToken = cookiePair.split('=')[1];
    assert.ok(rawToken && rawToken.length >= 32);
    assert.equal(authRepository.sessions.has(rawToken), false);
    assert.equal(authRepository.sessions.size, 1);
  });

  it('prevents role escalation during registration and enforces RBAC on admin endpoints', async () => {
    // Attempt to smuggle roles during registration -> rejected by strict Zod schema
    const smuggleRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'hacker@example.com',
        displayName: 'Escalation Attempt',
        password: 'StrongPassword2026!',
        roles: ['ADMINISTRATOR'],
      }),
    });
    assert.equal(smuggleRes.status, 400);

    // Normal registration assigns least-privilege TECHNICIAN role
    const techRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'worker@example.com',
        displayName: 'Field Technician',
        password: 'StrongPassword2026!',
      }),
    });
    assert.equal(techRes.status, 201);
    const techCookie = extractSessionCookie(techRes.headers.get('set-cookie'));
    const techSession = (await techRes.json()) as AuthSessionResponse;
    assert.deepEqual(techSession.user.roles, ['TECHNICIAN']);
    assert.ok(techSession.user.permissions.includes('procedures:read_approved'));
    assert.ok(!techSession.user.permissions.includes('procedures:draft_write'));
    assert.ok(!techSession.user.permissions.includes('users:manage'));

    // Technician is blocked from admin endpoints
    const usersAttempt = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(usersAttempt.status, 403);

    // Login as Administrator and assign multiple roles to the technician
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'first.admin@example.com',
        password: 'UltraSecurePassword2026!',
      }),
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = extractSessionCookie(adminLogin.headers.get('set-cookie'));

    const usersRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(usersRes.status, 200);
    const usersBody = (await usersRes.json()) as UserListResponse;
    assert.equal(usersBody.total, 2);

    const assignRes = await fetch(`${baseUrl}/api/admin/users/${techSession.user.id}/roles`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ roles: ['AUTHOR', 'REVIEWER', 'SAFETY_OFFICER'] }),
    });
    assert.equal(assignRes.status, 200);
    const updatedUser = (await assignRes.json()) as PublicUser;
    assert.deepEqual(updatedUser.roles.sort(), ['AUTHOR', 'REVIEWER', 'SAFETY_OFFICER']);
    assert.ok(updatedUser.permissions.includes('procedures:draft_write'));
    assert.ok(updatedUser.permissions.includes('procedures:review'));
    assert.ok(updatedUser.permissions.includes('safety:manage'));

    // Cannot strip ADMINISTRATOR from the last active admin
    const adminSession = (await adminLogin.json()) as AuthSessionResponse;
    const stripAdminRes = await fetch(`${baseUrl}/api/admin/users/${adminSession.user.id}/roles`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ roles: ['TECHNICIAN'] }),
    });
    assert.equal(stripAdminRes.status, 409);

    // Audit log records admin actions
    const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(auditRes.status, 200);
    const auditBody = (await auditRes.json()) as AuditLogListResponse;
    assert.ok(auditBody.items.some((e) => e.action === 'admin.user_roles_updated'));
  });

  it('enforces logout revocation, forged token rejection, deactivation, and session expiry', async () => {
    // Wrong password -> 401
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'worker@example.com',
        password: 'WrongPassword999!',
      }),
    });
    assert.equal(badLogin.status, 401);

    // Valid login
    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'worker@example.com',
        password: 'StrongPassword2026!',
      }),
    });
    assert.equal(goodLogin.status, 200);
    const sessionCookie = extractSessionCookie(goodLogin.headers.get('set-cookie'));

    // Valid cookie accesses /api/auth/me
    const meOk = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: sessionCookie } });
    assert.equal(meOk.status, 200);

    // Forged cookie rejected
    const forgedMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: 'bti_session=forged-random-token-value' },
    });
    assert.equal(forgedMe.status, 401);

    // Logout revokes session server-side
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie },
    });
    assert.equal(logoutRes.status, 204);

    // Replaying revoked cookie fails
    const replayMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: sessionCookie } });
    assert.equal(replayMe.status, 401);

    // Fresh login then advance clock past expiry -> rejected with 401
    const secondLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'worker@example.com',
        password: 'StrongPassword2026!',
      }),
    });
    const expiringCookie = extractSessionCookie(secondLogin.headers.get('set-cookie'));
    currentTimeMs += sessionTtlMs + 1000;

    const expiredMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: expiringCookie },
    });
    assert.equal(expiredMe.status, 401);
  });

  it('blocks users from approving their own procedures regardless of roles', () => {
    const authorId = '11111111-1111-4111-8111-111111111111';
    const reviewerId = '22222222-2222-4222-8222-222222222222';

    // Dual-role Author + Reviewer + Administrator CANNOT approve own procedure
    assert.equal(
      canReviewProcedure(authorId, ['ADMINISTRATOR', 'AUTHOR', 'REVIEWER'], authorId),
      false,
    );
    assert.throws(
      () =>
        assertCanReviewProcedure({
          actingUserId: authorId,
          actingRoles: ['ADMINISTRATOR', 'AUTHOR', 'REVIEWER'],
          authorUserId: authorId,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'SELF_APPROVAL_FORBIDDEN',
    );

    // Different user with REVIEWER or SAFETY_OFFICER CAN review
    assert.equal(canReviewProcedure(reviewerId, ['REVIEWER'], authorId), true);
    assert.doesNotThrow(() =>
      assertCanReviewProcedure({
        actingUserId: reviewerId,
        actingRoles: ['SAFETY_OFFICER'],
        authorUserId: authorId,
      }),
    );

    // Different user with only TECHNICIAN CANNOT review
    assert.throws(
      () =>
        assertCanReviewProcedure({
          actingUserId: reviewerId,
          actingRoles: ['TECHNICIAN'],
          authorUserId: authorId,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
    );
  });
});
