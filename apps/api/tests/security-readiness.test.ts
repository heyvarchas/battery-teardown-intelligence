import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type {
  AuthSessionResponse,
  CreateInvitationResponse,
  HealthResponse,
  ReadinessResponse,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { isStrongAuthSecret, validateEnvConfig } from '../src/config/env.js';
import { redactSensitive } from '../src/observability/logger.js';
import { bootstrapInitialAdmin } from '../src/scripts/bootstrapAdmin.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

describe('Milestone M10: Production Readiness, Security Hardening & Observability', () => {
  it('validates environment variables strictly for staging/production and rejects weak secrets', () => {
    // Weak or placeholder secrets rejected
    assert.equal(isStrongAuthSecret('short').ok, false);
    assert.equal(isStrongAuthSecret('replace_with_32_plus_char_random_secret').ok, false);
    assert.equal(isStrongAuthSecret('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa').ok, false);
    assert.equal(isStrongAuthSecret('7f9a4b2c8e1d6f0a3c5e9b2d4f6a8c0e1b3d5f7a').ok, true);

    // Production without AUTH_SECRET fails startup
    assert.throws(
      () =>
        validateEnvConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:realSecret99@db.internal:5432/bti',
          CORS_ORIGIN: 'https://bti.example.com',
        }),
      /AUTH_SECRET is required/,
    );

    // Production with placeholder secret fails startup
    assert.throws(
      () =>
        validateEnvConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:realSecret99@db.internal:5432/bti',
          CORS_ORIGIN: 'https://bti.example.com',
          AUTH_SECRET: 'replace_with_32_plus_char_random_secret',
        }),
      /placeholder/,
    );

    // Production without DATABASE_URL fails startup
    assert.throws(
      () =>
        validateEnvConfig({
          NODE_ENV: 'production',
          CORS_ORIGIN: 'https://bti.example.com',
          AUTH_SECRET: '7f9a4b2c8e1d6f0a3c5e9b2d4f6a8c0e1b3d5f7a',
        }),
      /DATABASE_URL/,
    );

    // Production with localhost or wildcard CORS fails startup
    assert.throws(
      () =>
        validateEnvConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:realSecret99@db.internal:5432/bti',
          CORS_ORIGIN: '*',
          AUTH_SECRET: '7f9a4b2c8e1d6f0a3c5e9b2d4f6a8c0e1b3d5f7a',
        }),
      /CORS_ORIGIN cannot be "\*"/,
    );
    assert.throws(
      () =>
        validateEnvConfig({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:realSecret99@db.internal:5432/bti',
          CORS_ORIGIN: 'http://localhost:5173',
          AUTH_SECRET: '7f9a4b2c8e1d6f0a3c5e9b2d4f6a8c0e1b3d5f7a',
        }),
      /localhost/,
    );

    // Staging forbids uncontrolled first-admin bootstrap override
    assert.throws(
      () =>
        validateEnvConfig({
          NODE_ENV: 'staging',
          DATABASE_URL: 'postgresql://user:realSecret99@db.internal:5432/bti',
          CORS_ORIGIN: 'https://staging.example.com',
          AUTH_SECRET: '7f9a4b2c8e1d6f0a3c5e9b2d4f6a8c0e1b3d5f7a',
          ALLOW_UNCONTROLLED_FIRST_ADMIN_BOOTSTRAP: 'true',
        }),
      /cannot be enabled in staging/,
    );

    // Valid production config passes with hardened defaults
    const prod = validateEnvConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:realSecret99@db.internal:5432/bti',
      CORS_ORIGIN: 'https://bti.example.com, https://ops.example.com',
      AUTH_SECRET: '7f9a4b2c8e1d6f0a3c5e9b2d4f6a8c0e1b3d5f7a',
      TRUST_PROXY: '1',
    });
    assert.equal(prod.isStrictEnv, true);
    assert.equal(prod.cookieSecure, true);
    assert.equal(prod.allowFirstUserBootstrap, false);
    assert.equal(prod.allowPublicRegistration, false);
    assert.equal(prod.trustProxy, 1);
    assert.deepEqual(prod.corsOrigins, ['https://bti.example.com', 'https://ops.example.com']);
  });

  it('redacts passwords, tokens, cookies, and database URLs in structured log metadata', () => {
    const redacted = redactSensitive({
      password: 'UltraSecretPassword!',
      authSecret: 'my-secret',
      invitationToken: 'raw-token-value',
      cookie: 'bti_session=abc',
      nested: {
        db: 'postgresql://user:pass@localhost:5432/bti',
        hash: '$argon2id$v=19$m=65536,t=3,p=1$abc$def',
        safeField: 'visible',
      },
    }) as Record<string, unknown>;

    assert.equal(redacted.password, '[REDACTED]');
    assert.equal(redacted.authSecret, '[REDACTED]');
    assert.equal(redacted.invitationToken, '[REDACTED]');
    assert.equal(redacted.cookie, '[REDACTED]');
    const nested = redacted.nested as Record<string, unknown>;
    assert.equal(nested.db, '[REDACTED_DATABASE_URL]');
    assert.equal(nested.hash, '[REDACTED_HASH]');
    assert.equal(nested.safeField, 'visible');
  });

  describe('Controlled admin bootstrap, rate limiting, CSRF protection, health/readiness, and metrics', () => {
    const authRepository = new InMemoryAuthRepository();
    const organizationRepository = new InMemoryOrganizationRepository(authRepository);
    const auditRepository = new InMemoryAuditRepository(authRepository);
    const batteryRepository = new InMemoryBatteryRepository();
    const notificationRepository = new InMemoryNotificationRepository(authRepository);

    let dbHealthy = true;
    let storageHealthy = true;
    let clockMs = Date.UTC(2026, 11, 29, 12, 0, 0);
    let baseUrl = '';
    let closeServer: () => Promise<void>;

    before(async () => {
      const app = createApp({
        batteryRepository,
        authRepository,
        organizationRepository,
        auditRepository,
        notificationRepository,
        allowFirstUserBootstrap: false,
        allowPublicRegistration: false,
        corsOrigins: ['https://pilot.example.com'],
        rateLimitAuthWindowMs: 60_000,
        rateLimitAuthMax: 4,
        now: () => new Date(clockMs),
        authSecret: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
        checkDatabase: async () => dbHealthy,
        checkStorage: async () => storageHealthy,
      });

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

    it('blocks uncontrolled first-user admin promotion and supports controlled admin bootstrap', async () => {
      // Uncontrolled first registration MUST fail with 403 BOOTSTRAP_REQUIRED
      const blockedReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'attacker@example.com',
          displayName: 'Uncontrolled First User',
          password: 'StrongPassword2026!',
        }),
      });
      assert.equal(blockedReg.status, 403);
      assert.equal(
        ((await blockedReg.json()) as { error: { code: string } }).error.code,
        'BOOTSTRAP_REQUIRED',
      );
      assert.equal(await authRepository.countUsers(), 0);

      // Controlled bootstrap creates initial Platform Admin & organization cleanly
      const boot = await bootstrapInitialAdmin(
        {
          email: 'pilot.admin@example.com',
          displayName: 'Pilot Platform Admin',
          password: 'PilotAdminStrongPassword2026!',
          organizationName: 'Pilot Operations',
          organizationSlug: 'pilot-operations',
        },
        { authRepository, organizationRepository, auditRepository },
      );
      assert.equal(boot.email, 'pilot.admin@example.com');
      assert.equal(boot.organizationSlug, 'pilot-operations');

      // Second bootstrap attempt MUST fail (idempotent refusal)
      await assert.rejects(
        () =>
          bootstrapInitialAdmin(
            {
              email: 'second.admin@example.com',
              displayName: 'Second Admin',
              password: 'PilotAdminStrongPassword2026!',
              organizationName: 'Second Org',
              organizationSlug: 'second-org',
            },
            { authRepository, organizationRepository, auditRepository },
          ),
        /already exist/,
      );

      // After bootstrap, uninvited public registration is rejected when allowPublicRegistration=false
      const uninvitedReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'random@example.com',
          displayName: 'Random User',
          password: 'StrongPassword2026!',
        }),
      });
      assert.equal(uninvitedReg.status, 403);
      assert.equal(
        ((await uninvitedReg.json()) as { error: { code: string } }).error.code,
        'INVITATION_REQUIRED',
      );
    });

    it('enforces CSRF Origin/Referer and Sec-Fetch-Site checks on cookie-authenticated mutations', async () => {
      // Login as bootstrapped Platform Admin
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'pilot.admin@example.com',
          password: 'PilotAdminStrongPassword2026!',
        }),
      });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.headers.get('cache-control'), 'no-store');
      assert.equal(loginRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(loginRes.headers.get('x-frame-options'), 'DENY');
      assert.ok(loginRes.headers.get('x-request-id'));

      const adminCookie = extractSessionCookie(loginRes.headers.get('set-cookie'));

      // Forged cross-origin Origin header rejected with 403 CSRF_ORIGIN_DENIED
      const badOrigin = await fetch(`${baseUrl}/api/batteries`, {
        method: 'POST',
        headers: {
          Cookie: adminCookie,
          Origin: 'https://evil.attacker.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ manufacturer: 'Evil', modelName: 'CSRF-1' }),
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(
        ((await badOrigin.json()) as { error: { code: string } }).error.code,
        'CSRF_ORIGIN_DENIED',
      );

      // Sec-Fetch-Site: cross-site rejected with 403 CSRF_CROSS_SITE_BLOCKED
      const badFetchSite = await fetch(`${baseUrl}/api/batteries`, {
        method: 'POST',
        headers: {
          Cookie: adminCookie,
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ manufacturer: 'Evil', modelName: 'CSRF-2' }),
      });
      assert.equal(badFetchSite.status, 403);
      assert.equal(
        ((await badFetchSite.json()) as { error: { code: string } }).error.code,
        'CSRF_CROSS_SITE_BLOCKED',
      );

      // Allowed configured Origin succeeds
      const goodOrigin = await fetch(`${baseUrl}/api/batteries`, {
        method: 'POST',
        headers: {
          Cookie: adminCookie,
          Origin: 'https://pilot.example.com',
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ manufacturer: 'PilotCell', modelName: 'PC-1' }),
      });
      assert.equal(goodOrigin.status, 201);

      // Invited user CAN register cleanly even when public registration is disabled
      const invRes = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
        method: 'POST',
        headers: {
          Cookie: adminCookie,
          Origin: 'https://pilot.example.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: 'invited.tech@example.com', roles: ['TECHNICIAN'] }),
      });
      assert.equal(invRes.status, 201);
      const invBody = (await invRes.json()) as CreateInvitationResponse;

      const invitedReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'invited.tech@example.com',
          displayName: 'Invited Tech',
          password: 'StrongPassword2026!',
          invitationToken: invBody.invitationToken,
        }),
      });
      assert.equal(invitedReg.status, 201);
      const techCookie = extractSessionCookie(invitedReg.headers.get('set-cookie'));
      const techSession = (await invitedReg.json()) as AuthSessionResponse;
      assert.equal(techSession.user.isPlatformAdmin, false);

      // Platform metrics exposed to Platform Admin only (never non-platform user)
      const techMetrics = await fetch(`${baseUrl}/api/platform/metrics`, {
        headers: { Cookie: techCookie },
      });
      assert.equal(techMetrics.status, 403);

      const adminMetrics = await fetch(`${baseUrl}/api/platform/metrics`, {
        headers: { Cookie: adminCookie },
      });
      assert.equal(adminMetrics.status, 200);
      const metricsJson = (await adminMetrics.json()) as {
        requestsTotal: number;
        csrfBlockedTotal: number;
      };
      assert.ok(metricsJson.requestsTotal > 0);
      assert.ok(metricsJson.csrfBlockedTotal >= 2);
    });

    it('enforces rate limiting on login attempts and resets after window expiry', async () => {
      // Advance clock to start a fresh window for login rate limit test
      clockMs += 120_000;

      for (let i = 0; i < 4; i += 1) {
        const attempt = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'pilot.admin@example.com',
            password: 'WrongPasswordAttempt!',
          }),
        });
        assert.equal(attempt.status, 401);
        assert.equal(attempt.headers.get('ratelimit-limit'), '4');
      }

      // 5th attempt inside window MUST return 429 RATE_LIMIT_EXCEEDED with Retry-After
      const throttled = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'pilot.admin@example.com',
          password: 'WrongPasswordAttempt!',
        }),
      });
      assert.equal(throttled.status, 429);
      assert.ok(throttled.headers.get('retry-after'));
      assert.equal(
        ((await throttled.json()) as { error: { code: string } }).error.code,
        'RATE_LIMIT_EXCEEDED',
      );

      // Advance past window -> requests accepted again
      clockMs += 65_000;
      const recovered = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'pilot.admin@example.com',
          password: 'PilotAdminStrongPassword2026!',
        }),
      });
      assert.equal(recovered.status, 200);
    });

    it('exposes liveness/readiness health checks and echoes correlation IDs without leaking secrets', async () => {
      const correlationId = 'corr-m10-health-check-001';
      const liveRes = await fetch(`${baseUrl}/api/health/live`, {
        headers: { 'X-Request-Id': correlationId },
      });
      assert.equal(liveRes.status, 200);
      assert.equal(liveRes.headers.get('x-request-id'), correlationId);
      const liveBody = (await liveRes.json()) as HealthResponse;
      assert.equal(liveBody.status, 'ok');

      const readyOk = await fetch(`${baseUrl}/api/health/ready`);
      assert.equal(readyOk.status, 200);
      const readyOkBody = (await readyOk.json()) as ReadinessResponse;
      assert.equal(readyOkBody.status, 'ok');
      assert.deepEqual(readyOkBody.checks, { database: 'ok', storage: 'ok' });

      // Degraded DB check -> 503 with no credentials/internal paths leaked
      dbHealthy = false;
      const readyDbDown = await fetch(`${baseUrl}/api/health/ready`);
      assert.equal(readyDbDown.status, 503);
      const rawDegraded = await readyDbDown.text();
      assert.ok(!rawDegraded.includes('postgresql://'));
      assert.ok(!rawDegraded.includes('AUTH_SECRET'));
      const degradedBody = JSON.parse(rawDegraded) as ReadinessResponse;
      assert.equal(degradedBody.status, 'degraded');
      assert.deepEqual(degradedBody.checks, { database: 'error', storage: 'ok' });

      // Degraded storage check -> 503
      dbHealthy = true;
      storageHealthy = false;
      const readyStorageDown = await fetch(`${baseUrl}/api/health/ready`);
      assert.equal(readyStorageDown.status, 503);
      const storageDownBody = (await readyStorageDown.json()) as ReadinessResponse;
      assert.deepEqual(storageDownBody.checks, { database: 'ok', storage: 'error' });
      storageHealthy = true;
    });
  });
});
