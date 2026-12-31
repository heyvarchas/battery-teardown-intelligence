import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  type AnalyticsOverviewResponse,
  type ApprovedProcedureListResponse,
  type BatteryListResponse,
  type EvidenceListResponse,
  type IncidentDetail,
  type IncidentHistoryResponse,
  type IncidentListResponse,
  type NotificationListResponse,
  type ProcedureDetail,
  type ReviewQueueResponse,
  type Role,
  type SessionHistoryResponse,
  type TeardownSessionDetail,
  type TeardownSessionListResponse,
} from '@battery-teardown/shared';

import {
  DEMO_NON_LOGIN_PASSWORD_HASH,
  seedDemoEnvironment,
  type BatteryPackSeedRecord,
  type OrganizationSeedRecord,
  type SeedPrismaClient,
  type UserSeedRecord,
} from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { verifyPassword } from '../src/auth/password.js';
import {
  bootstrapInteractiveDemoUsers,
  INTERACTIVE_DEMO_USERS,
  type DemoBootstrapPrismaClient,
} from '../src/scripts/bootstrapDemoUsers.js';
import { NotificationService } from '../src/services/notificationService.js';
import { LocalEvidenceStorage } from '../src/storage/evidenceStorage.js';
import { InMemoryAnalyticsRepository } from './helpers/inMemoryAnalyticsRepository.js';
import { InMemoryEvidenceRepository } from './helpers/inMemoryEvidenceRepository.js';
import { InMemoryIncidentRepository } from './helpers/inMemoryIncidentRepository.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import { InMemorySessionRepository } from './helpers/inMemorySessionRepository.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

const STRONG_ROLE_PASSWORDS: Record<string, string> = {
  DEMO_ADMIN_PASSWORD: 'Adm!n-92Kx#Volt41',
  DEMO_SUPERVISOR_PASSWORD: 'Sup3rv!s0r-74Qz#29',
  DEMO_AUTHOR_PASSWORD: 'Auth0r-58Lm#Wk83!',
  DEMO_REVIEWER_PASSWORD: 'R3v!ewer-63Np#Tx14',
  DEMO_TECHNICIAN_PASSWORD: 'T3chn!cian-81Bv#47',
  DEMO_SAFETY_OFFICER_PASSWORD: 'Saf3ty-39Jr#Mn62!',
};

async function createFullDemoHarness() {
  const tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bti-d7-demo-'));
  const evidenceStorage = new LocalEvidenceStorage(tempStorageDir);

  const authRepository = new InMemoryAuthRepository();
  const organizationRepository = new InMemoryOrganizationRepository(authRepository);
  const auditRepository = new InMemoryAuditRepository(authRepository);
  const batteryRepository = new InMemoryBatteryRepository();
  const procedureRepository = new InMemoryProcedureRepository(authRepository, batteryRepository);
  const sessionRepository = new InMemorySessionRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
  );
  const incidentRepository = new InMemoryIncidentRepository(
    authRepository,
    batteryRepository,
    sessionRepository,
  );
  const evidenceRepository = new InMemoryEvidenceRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
  );
  const analyticsRepository = new InMemoryAnalyticsRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
    evidenceRepository,
  );
  const notificationRepository = new InMemoryNotificationRepository(authRepository);
  const notificationService = new NotificationService(notificationRepository);

  authRepository.organizations.clear();

  const operationalOrgId = '6b225365-bcd5-4d33-bb97-8606e2a1e43d';
  const organizations = new Map<string, OrganizationSeedRecord>([
    [
      DEFAULT_DEMO_ORGANIZATION_ID,
      {
        id: DEFAULT_DEMO_ORGANIZATION_ID,
        name: DEFAULT_DEMO_ORGANIZATION_NAME,
        slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
        description:
          'Synthetic DEMO workspace for VoltWorks Battery Operations (battery refurbishment and recycling, Bengaluru, India). Contains synthetic demonstration records only.',
        status: 'ACTIVE',
        isDemo: true,
      },
    ],
    [
      operationalOrgId,
      {
        id: operationalOrgId,
        name: 'My Workspace',
        slug: 'my-workspace',
        description: 'Operational workspace',
        status: 'ACTIVE',
        isDemo: false,
      },
    ],
  ]);

  const nowIso = new Date().toISOString();
  for (const org of organizations.values()) {
    authRepository.organizations.set(org.id, {
      ...org,
      createdById: null,
      suspendedAt: null,
      suspendedById: null,
      suspensionReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const batteryPacks = new Map<string, BatteryPackSeedRecord>();
  const users = new Map<string, UserSeedRecord & { passwordHash: string }>();

  const syncUserToAuth = (u: UserSeedRecord & { passwordHash: string }) => {
    const ts = new Date().toISOString();
    authRepository.users.set(u.id, {
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      passwordHash: u.passwordHash,
      isActive: u.isActive,
      isPlatformAdmin: u.isPlatformAdmin,
      createdAt: ts,
      updatedAt: ts,
    });
    for (const m of u.memberships ?? []) {
      authRepository.memberships.set(m.id, {
        id: m.id,
        organizationId: m.organizationId,
        userId: u.id,
        status: m.status,
        joinedAt: ts,
        invitedById: null,
        roles: m.roles.map((r) => r.role),
        createdAt: ts,
        updatedAt: ts,
      });
    }
  };

  const seedClient: SeedPrismaClient = {
    organization: {
      async findUnique({ where }) {
        if ('id' in where) return organizations.get(where.id) ?? null;
        for (const o of organizations.values()) {
          if (o.slug === where.slug) return o;
        }
        return null;
      },
      async create({ data }) {
        organizations.set(data.id, { ...data });
        return { ...data };
      },
      async update({ where, data }) {
        const cur = organizations.get(where.id)!;
        const next = { ...cur, ...data };
        organizations.set(where.id, next);
        return next;
      },
      async count({ where }) {
        return [...organizations.values()].filter((o) => o.isDemo === where.isDemo).length;
      },
    },
    user: {
      async findUnique({ where }) {
        if ('id' in where) return users.get(where.id) ?? null;
        for (const u of users.values()) {
          if (u.email === where.email) return u;
        }
        return null;
      },
      async create({ data }) {
        const org = organizations.get(data.memberships.create.organizationId)!;
        const record: UserSeedRecord & { passwordHash: string } = {
          id: data.id,
          email: data.email,
          displayName: data.displayName,
          passwordHash: data.passwordHash,
          isActive: data.isActive,
          isPlatformAdmin: data.isPlatformAdmin,
          memberships: [
            {
              id: crypto.randomUUID(),
              organizationId: org.id,
              status: data.memberships.create.status,
              organization: { isDemo: org.isDemo },
              roles: [{ role: data.memberships.create.roles.create.role }],
            },
          ],
        };
        users.set(record.id, record);
        syncUserToAuth(record);
        return { id: record.id, email: record.email, displayName: record.displayName };
      },
    },
    organizationMembership: {
      async create({ data }) {
        const id = crypto.randomUUID();
        const u = users.get(data.userId)!;
        const org = organizations.get(data.organizationId)!;
        u.memberships = u.memberships ?? [];
        u.memberships.push({
          id,
          organizationId: org.id,
          status: data.status,
          organization: { isDemo: org.isDemo },
          roles: [{ role: data.roles.create.role }],
        });
        syncUserToAuth(u);
        return { id };
      },
    },
    organizationMembershipRole: {
      async create({ data }) {
        for (const u of users.values()) {
          const m = (u.memberships ?? []).find((x) => x.id === data.membershipId);
          if (m) {
            m.roles.push({ role: data.role as Role });
            syncUserToAuth(u);
          }
        }
        return { id: crypto.randomUUID() };
      },
    },
    batteryPack: {
      async findUnique({ where }) {
        return batteryPacks.get(where.id) ?? null;
      },
      async findFirst({ where }) {
        for (const p of batteryPacks.values()) {
          if (
            p.organizationId === where.organizationId &&
            p.manufacturer === where.manufacturer &&
            p.modelName === where.modelName
          ) {
            return p;
          }
        }
        return null;
      },
      async create({ data }) {
        const record: BatteryPackSeedRecord = { ...data };
        batteryPacks.set(record.id, record);
        const ts = new Date().toISOString();
        batteryRepository.records.set(record.id, {
          ...record,
          createdById: null,
          updatedById: null,
          createdAt: ts,
          updatedAt: ts,
        });
        batteryRepository.orgByBatteryId.set(record.id, record.organizationId);
        return record;
      },
      async update({ where, data }) {
        const cur = batteryPacks.get(where.id_organizationId.id)!;
        const next = { ...cur, ...data };
        batteryPacks.set(next.id, next);
        return next;
      },
      async count() {
        return 0;
      },
    },
    procedure: {
      async count() {
        return 0;
      },
    },
    teardownSession: {
      async count() {
        return 0;
      },
    },
    evidence: {
      async count() {
        return 0;
      },
    },
    incident: {
      async count() {
        return 0;
      },
    },
  };

  const bootstrapClient: DemoBootstrapPrismaClient = {
    organization: {
      async findUnique({ where }) {
        for (const o of organizations.values()) {
          if (o.slug === where.slug) {
            return { id: o.id, name: o.name, slug: o.slug, status: o.status, isDemo: o.isDemo };
          }
        }
        return null;
      },
    },
    user: {
      async findUnique({ where }) {
        const found =
          'id' in where
            ? (users.get(where.id) ?? null)
            : ([...users.values()].find((u) => u.email === where.email) ?? null);
        if (!found) return null;
        return {
          id: found.id,
          email: found.email,
          displayName: found.displayName,
          isActive: found.isActive,
          isPlatformAdmin: found.isPlatformAdmin,
          memberships: found.memberships ?? [],
        };
      },
      async create({ data }) {
        return seedClient.user.create({ data });
      },
      async update({ where, data }) {
        const u = users.get(where.id)!;
        if (data.isActive !== undefined) u.isActive = data.isActive;
        if (data.passwordHash !== undefined) u.passwordHash = data.passwordHash;
        syncUserToAuth(u);
        return { id: u.id };
      },
    },
    session: {
      async updateMany({ where, data }) {
        let count = 0;
        for (const s of authRepository.sessions.values()) {
          if (s.userId === where.userId && s.revokedAt === null) {
            s.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      async create({ data }) {
        await auditRepository.record({
          organizationId: data.organizationId,
          actorUserId: data.actorUserId,
          action: data.action,
          resourceType: data.resourceType,
          resourceId: data.resourceId,
          metadata: data.metadata,
        });
      },
    },
  };

  await seedDemoEnvironment(seedClient, {
    procedureRepository,
    sessionRepository,
    evidenceRepository,
    incidentRepository,
    evidenceStorage,
    auditRepository,
    notificationService,
  });

  return {
    operationalOrgId,
    organizations,
    users,
    authRepository,
    organizationRepository,
    auditRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
    evidenceRepository,
    evidenceStorage,
    analyticsRepository,
    notificationRepository,
    notificationService,
    bootstrapClient,
    cleanup: () => fsp.rm(tempStorageDir, { recursive: true, force: true }),
  };
}

describe('Phase D7: Interactive Demo Identities, 6-Role Verification & End-to-End Walkthrough', () => {
  it('enforces opt-in, non-production, strong-password, non-reuse, tenant-scoping, and disable guards on demo bootstrap', async () => {
    const harness = await createFullDemoHarness();
    try {
      // 1. Disabled by default
      await assert.rejects(
        () =>
          bootstrapInteractiveDemoUsers(
            {
              enabled: false,
              nodeEnv: 'development',
              passwordsByEnvVar: STRONG_ROLE_PASSWORDS,
            },
            harness.bootstrapClient,
          ),
        /disabled by default/i,
      );

      // 2. Blocked in production unless DEMO_ENVIRONMENT_MODE=true
      await assert.rejects(
        () =>
          bootstrapInteractiveDemoUsers(
            {
              enabled: true,
              nodeEnv: 'production',
              passwordsByEnvVar: STRONG_ROLE_PASSWORDS,
            },
            harness.bootstrapClient,
          ),
        /blocked in production/i,
      );

      // 3. Blocked for operational workspace slug
      await assert.rejects(
        () =>
          bootstrapInteractiveDemoUsers(
            {
              enabled: true,
              nodeEnv: 'development',
              organizationSlug: 'my-workspace',
              passwordsByEnvVar: STRONG_ROLE_PASSWORDS,
            },
            harness.bootstrapClient,
          ),
        /restricted exclusively/i,
      );

      // 4. Rejects weak/predictable password
      await assert.rejects(
        () =>
          bootstrapInteractiveDemoUsers(
            {
              enabled: true,
              nodeEnv: 'development',
              passwordsByEnvVar: {
                ...STRONG_ROLE_PASSWORDS,
                DEMO_ADMIN_PASSWORD: 'Password1234!',
              },
            },
            harness.bootstrapClient,
          ),
        /disallowed weak/i,
      );

      // 5. Rejects password reuse across roles
      await assert.rejects(
        () =>
          bootstrapInteractiveDemoUsers(
            {
              enabled: true,
              nodeEnv: 'development',
              passwordsByEnvVar: {
                ...STRONG_ROLE_PASSWORDS,
                DEMO_SUPERVISOR_PASSWORD: STRONG_ROLE_PASSWORDS.DEMO_ADMIN_PASSWORD,
              },
            },
            harness.bootstrapClient,
          ),
        /Password reuse detected/i,
      );

      // 6. Valid provision creates all 6 single-role non-admin accounts strictly in voltworks-demo
      const res1 = await bootstrapInteractiveDemoUsers(
        {
          enabled: true,
          nodeEnv: 'development',
          passwordsByEnvVar: STRONG_ROLE_PASSWORDS,
        },
        harness.bootstrapClient,
      );
      assert.equal(res1.mode, 'PROVISION');
      assert.equal(res1.users.length, 6);
      assert.ok(res1.users.every((u) => u.action === 'CREATED'));

      // Verify zero password leakage in audit logs & verify Argon2id hash works
      const auditJson = JSON.stringify(harness.auditRepository.entries);
      for (const secret of Object.values(STRONG_ROLE_PASSWORDS)) {
        assert.equal(auditJson.includes(secret), false, 'Audit logs must never contain passwords');
      }
      for (const spec of INTERACTIVE_DEMO_USERS) {
        const stored = harness.users.get(spec.id)!;
        assert.equal(stored.isPlatformAdmin, false);
        assert.equal(stored.memberships?.length, 1);
        assert.equal(stored.memberships?.[0]?.organizationId, DEFAULT_DEMO_ORGANIZATION_ID);
        assert.deepEqual(
          stored.memberships?.[0]?.roles.map((r) => r.role),
          [spec.role],
        );
        assert.equal(
          await verifyPassword(stored.passwordHash, STRONG_ROLE_PASSWORDS[spec.passwordEnvVar]!),
          true,
        );
      }

      // Original 7 login-disabled synthetic identities remain untouched and non-loginable
      for (let i = 1; i <= 7; i += 1) {
        const orig = harness.users.get(`22222222-2222-4222-8222-22222222220${i}`)!;
        assert.equal(orig.passwordHash, DEMO_NON_LOGIN_PASSWORD_HASH);
      }

      // 7. Re-run is idempotent (PRESERVED)
      const res2 = await bootstrapInteractiveDemoUsers(
        {
          enabled: true,
          nodeEnv: 'development',
          passwordsByEnvVar: STRONG_ROLE_PASSWORDS,
        },
        harness.bootstrapClient,
      );
      assert.ok(res2.users.every((u) => u.action === 'PRESERVED'));

      // 8. Safe revocation disables accounts cleanly
      const dis = await bootstrapInteractiveDemoUsers(
        {
          enabled: true,
          nodeEnv: 'development',
          disableAccounts: true,
        },
        harness.bootstrapClient,
      );
      assert.equal(dis.mode, 'DISABLE');
      assert.ok(dis.users.every((u) => u.action === 'DISABLED'));
      for (const spec of INTERACTIVE_DEMO_USERS) {
        assert.equal(harness.users.get(spec.id)!.isActive, false);
      }
    } finally {
      await harness.cleanup();
    }
  });

  it('executes full 6-role workflow verification and 12-step VoltWorks end-to-end walkthrough with zero cross-tenant leakage', async () => {
    const harness = await createFullDemoHarness();
    try {
      await bootstrapInteractiveDemoUsers(
        {
          enabled: true,
          nodeEnv: 'development',
          passwordsByEnvVar: STRONG_ROLE_PASSWORDS,
        },
        harness.bootstrapClient,
      );

      // Add an operational user in my-workspace to verify strict tenant isolation
      const opAdminPassword = 'OpAdm!n-88Xy#91Qz';
      await harness.authRepository.createUserWithOrganizationMembership({
        email: 'op.admin@my-workspace.example',
        displayName: 'Operational Workspace Admin',
        passwordHash: await (await import('../src/auth/password.js')).hashPassword(opAdminPassword),
        isPlatformAdmin: false,
        organizationId: harness.operationalOrgId,
        roles: ['ADMINISTRATOR'],
      });

      const app = createApp({
        authRepository: harness.authRepository,
        organizationRepository: harness.organizationRepository,
        auditRepository: harness.auditRepository,
        batteryRepository: harness.batteryRepository,
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        incidentRepository: harness.incidentRepository,
        evidenceRepository: harness.evidenceRepository,
        evidenceStorage: harness.evidenceStorage,
        analyticsRepository: harness.analyticsRepository,
        notificationRepository: harness.notificationRepository,
        authSecret: 'test-d7-walkthrough-secret-at-least-32-characters',
      });

      const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const login = async (email: string, password: string): Promise<string> => {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        assert.equal(res.status, 200, `Login failed for ${email}`);
        return extractSessionCookie(res.headers.get('set-cookie'));
      };

      try {
        // Authenticate all 6 interactive VoltWorks roles + operational workspace admin
        const adminCookie = await login(
          'interactive.admin@voltworks-demo.example',
          STRONG_ROLE_PASSWORDS.DEMO_ADMIN_PASSWORD!,
        );
        const supCookie = await login(
          'interactive.supervisor@voltworks-demo.example',
          STRONG_ROLE_PASSWORDS.DEMO_SUPERVISOR_PASSWORD!,
        );
        const authorCookie = await login(
          'interactive.author@voltworks-demo.example',
          STRONG_ROLE_PASSWORDS.DEMO_AUTHOR_PASSWORD!,
        );
        const reviewerCookie = await login(
          'interactive.reviewer@voltworks-demo.example',
          STRONG_ROLE_PASSWORDS.DEMO_REVIEWER_PASSWORD!,
        );
        const techCookie = await login(
          'interactive.technician@voltworks-demo.example',
          STRONG_ROLE_PASSWORDS.DEMO_TECHNICIAN_PASSWORD!,
        );
        const safetyCookie = await login(
          'interactive.safety@voltworks-demo.example',
          STRONG_ROLE_PASSWORDS.DEMO_SAFETY_OFFICER_PASSWORD!,
        );
        const opAdminCookie = await login('op.admin@my-workspace.example', opAdminPassword);

        // === 12-STEP WALKTHROUGH (ADMINISTRATOR) ===
        // Step 1 & 2: Inspect battery catalogue (8 DEMO packs)
        const bats = (await (
          await fetch(`${baseUrl}/api/batteries`, { headers: { Cookie: adminCookie } })
        ).json()) as BatteryListResponse;
        assert.equal(bats.total, 8);
        const packC = bats.items.find((b) => b.id === '11111111-1111-4111-8111-111111111103')!;
        assert.equal(packC.isDemo, true);

        // Step 3: Inspect associated evidence on Pack-C
        const packCEvd = (await (
          await fetch(`${baseUrl}/api/evidence?batteryPackId=${packC.id}`, {
            headers: { Cookie: adminCookie },
          })
        ).json()) as EvidenceListResponse;
        assert.ok(packCEvd.total >= 2);
        const evd015 = packCEvd.items.find((e) => e.evidenceCode === 'EVD-VW-015')!;
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${evd015.id}/download`, {
              headers: { Cookie: adminCookie },
            })
          ).status,
          200,
        );

        // Step 4–6: Open associated teardown session SES-VW-008, verify pinned approved procedure & history
        const sessions = (await (
          await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: adminCookie } })
        ).json()) as TeardownSessionListResponse;
        assert.equal(sessions.total, 12);
        const ses008 = sessions.items.find((s) => s.sessionCode === 'SES-VW-008')!;
        const ses008Detail = (await (
          await fetch(`${baseUrl}/api/sessions/${ses008.id}`, { headers: { Cookie: adminCookie } })
        ).json()) as TeardownSessionDetail;
        assert.equal(ses008Detail.procedureVersion.procedureCode, 'PROC-VW-001');
        assert.equal(ses008Detail.procedureVersion.versionNumber, 2);
        assert.equal(ses008Detail.procedureVersion.status, 'APPROVED');
        assert.equal(ses008Detail.observations.length, 2);

        const ses008Hist = (await (
          await fetch(`${baseUrl}/api/sessions/${ses008.id}/history`, {
            headers: { Cookie: adminCookie },
          })
        ).json()) as SessionHistoryResponse;
        assert.ok(ses008Hist.events.length >= 4);

        // Step 7–9: Open related incident INC-VW-005, inspect notes, evidence & immutable history
        const incidents = (await (
          await fetch(`${baseUrl}/api/incidents`, { headers: { Cookie: adminCookie } })
        ).json()) as IncidentListResponse;
        assert.equal(incidents.total, 9);
        const inc005 = incidents.items.find((i) => i.incidentCode === 'INC-VW-005')!;
        const inc005Detail = (await (
          await fetch(`${baseUrl}/api/incidents/${inc005.id}`, { headers: { Cookie: adminCookie } })
        ).json()) as IncidentDetail;
        assert.equal(inc005Detail.classification, 'SAFETY_CONCERN');
        assert.equal(inc005Detail.notes.length, 1);

        const inc005Evd = (await (
          await fetch(`${baseUrl}/api/evidence?incidentId=${inc005.id}`, {
            headers: { Cookie: adminCookie },
          })
        ).json()) as EvidenceListResponse;
        assert.equal(inc005Evd.total, 2);

        const inc005Hist = (await (
          await fetch(`${baseUrl}/api/incidents/${inc005.id}/history`, {
            headers: { Cookie: adminCookie },
          })
        ).json()) as IncidentHistoryResponse;
        assert.equal(inc005Hist.events.length, 6);

        // Step 10–11: Analytics DEMO vs OPERATIONAL scope switching
        const ovOp = (await (
          await fetch(`${baseUrl}/api/analytics/overview?dataScope=OPERATIONAL`, {
            headers: { Cookie: adminCookie },
          })
        ).json()) as AnalyticsOverviewResponse;
        assert.equal(ovOp.sessions.totalSessions, 0);
        assert.equal(ovOp.incidents.totalIncidents, 0);
        assert.equal(ovOp.evidence.totalEvidence, 0);

        const ovDemo = (await (
          await fetch(`${baseUrl}/api/analytics/overview?dataScope=DEMO`, {
            headers: { Cookie: adminCookie },
          })
        ).json()) as AnalyticsOverviewResponse;
        assert.equal(ovDemo.batteries.totalBatteryPacks, 8);
        assert.equal(ovDemo.procedures.totalProcedures, 5);
        assert.equal(ovDemo.sessions.totalSessions, 12);
        assert.equal(ovDemo.evidence.totalEvidence, 25);
        assert.equal(ovDemo.incidents.totalIncidents, 9);

        // === ROLE-BASED WORKFLOW VERIFICATION ===
        // SUPERVISOR: reassign PLANNED SES-VW-010 to interactive technician -> generates notification for interactive technician!
        const ses010 = sessions.items.find((s) => s.sessionCode === 'SES-VW-010')!;
        const techSpec = INTERACTIVE_DEMO_USERS.find((u) => u.role === 'TECHNICIAN')!;
        const reassignRes = await fetch(`${baseUrl}/api/sessions/${ses010.id}/reassign`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: supCookie },
          body: JSON.stringify({
            operatorId: techSpec.id,
            notes: 'DEMO walkthrough handover to interactive technician.',
          }),
        });
        assert.equal(reassignRes.status, 200);

        // SUPERVISOR blocked from resolving SAFETY_CONCERN and from managing org members
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc005.id}/resolve`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: supCookie },
              body: JSON.stringify({
                resolutionSummary: 'Supervisor cannot resolve safety concern.',
              }),
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/organizations/current/members`, {
              headers: { Cookie: supCookie },
            })
          ).status,
          403,
        );

        // TECHNICIAN: sees ONLY assigned session SES-VW-010, receives Step 12 notification, starts session, records observation,
        // sees ONLY 2 approved procedures, blocked from EVD-VW-007 & analytics
        const techNotifs = (await (
          await fetch(`${baseUrl}/api/notifications`, { headers: { Cookie: techCookie } })
        ).json()) as NotificationListResponse;
        assert.equal(techNotifs.total, 1);
        assert.equal(techNotifs.items[0]!.eventType, 'SESSION_REASSIGNED');

        const techSessions = (await (
          await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: techCookie } })
        ).json()) as TeardownSessionListResponse;
        assert.equal(techSessions.total, 1);
        assert.equal(techSessions.items[0]!.sessionCode, 'SES-VW-010');

        assert.equal(
          (
            await fetch(`${baseUrl}/api/sessions/${ses010.id}/start`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: techCookie },
              body: JSON.stringify({ notes: 'Interactive demo walkthrough start.' }),
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/sessions/${ses010.id}/observations`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: techCookie },
              body: JSON.stringify({
                observationType: 'GENERAL_OBSERVATION',
                description: 'DEMO walkthrough observation: intake manifest verified complete.',
              }),
            })
          ).status,
          201,
        );

        const techApprovedProcs = (await (
          await fetch(`${baseUrl}/api/procedures/approved`, { headers: { Cookie: techCookie } })
        ).json()) as ApprovedProcedureListResponse;
        assert.equal(techApprovedProcs.total, 2);
        assert.equal(
          (await fetch(`${baseUrl}/api/procedures`, { headers: { Cookie: techCookie } })).status,
          403,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/analytics/overview?dataScope=DEMO`, {
              headers: { Cookie: techCookie },
            })
          ).status,
          403,
        );
        const evd007 = [...harness.evidenceRepository.records.values()].find(
          (e) => e.evidenceCode === 'EVD-VW-007',
        )!;
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${evd007.id}/download`, {
              headers: { Cookie: techCookie },
            })
          ).status,
          403,
        );

        // AUTHOR: creates draft procedure & submits for review; cannot approve own procedure (403)
        const draftCreateRes = await fetch(`${baseUrl}/api/procedures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
          body: JSON.stringify({
            code: 'PROC-VW-DEMO-WT',
            title: 'DEMO -- Walkthrough Governance Checklist',
            summary: 'Synthetic administrative documentation template for D7 walkthrough test.',
            batteryPackId: packC.id,
            isDemo: true,
            scope: 'Administrative documentation verification checklist only.',
            steps: [
              {
                stepNumber: 1,
                title: 'Verify dossier metadata',
                description: 'Confirm pack identifier and synthetic DEMO label.',
                safetyNote: null,
              },
            ],
            sourceReferences: [{ title: 'DEMO Reference', citation: 'DEMO-WT-01', url: null }],
            contentOrigin: 'DEMO_SYNTHETIC',
            isAiGenerated: false,
          }),
        });
        assert.equal(draftCreateRes.status, 201);
        const createdProc = (await draftCreateRes.json()) as ProcedureDetail;
        const v1Id = createdProc.versions[0]!.id;

        assert.equal(
          (
            await fetch(`${baseUrl}/api/procedures/${createdProc.id}/versions/${v1Id}/submit`, {
              method: 'POST',
              headers: { Cookie: authorCookie },
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/procedures/${createdProc.id}/versions/${v1Id}/review`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
              body: JSON.stringify({ decision: 'APPROVED', comments: 'Self-approval attempt' }),
            })
          ).status,
          403,
        );

        // REVIEWER: sees review queue (PROC-VW-003 + PROC-VW-DEMO-WT) and approves PROC-VW-DEMO-WT
        const queue = (await (
          await fetch(`${baseUrl}/api/procedures/review-queue`, {
            headers: { Cookie: reviewerCookie },
          })
        ).json()) as ReviewQueueResponse;
        assert.ok(queue.items.some((q) => q.procedure.code === 'PROC-VW-DEMO-WT'));
        assert.equal(
          (
            await fetch(`${baseUrl}/api/procedures/${createdProc.id}/versions/${v1Id}/review`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
              body: JSON.stringify({
                decision: 'APPROVED',
                comments: 'Independent governance review approved for D7 walkthrough.',
              }),
            })
          ).status,
          200,
        );

        // SAFETY_OFFICER: resolves & closes SAFETY_CONCERN INC-VW-005
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc005.id}/resolve`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: safetyCookie },
              body: JSON.stringify({
                resolutionSummary:
                  'DEMO Safety Officer verified quarantine hold documentation and approved closure.',
              }),
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc005.id}/close`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: safetyCookie },
              body: JSON.stringify({ notes: 'Closed under safety:manage authority.' }),
            })
          ).status,
          200,
        );

        // Cross-tenant isolation: my-workspace admin sees 0 records across all modules
        assert.equal(
          (
            (await (
              await fetch(`${baseUrl}/api/batteries`, { headers: { Cookie: opAdminCookie } })
            ).json()) as BatteryListResponse
          ).total,
          0,
        );
        assert.equal(
          (
            (await (
              await fetch(`${baseUrl}/api/analytics/overview?dataScope=ALL`, {
                headers: { Cookie: opAdminCookie },
              })
            ).json()) as AnalyticsOverviewResponse
          ).incidents.totalIncidents,
          0,
        );

        // Logout revokes session cleanly (204 No Content)
        assert.equal(
          (
            await fetch(`${baseUrl}/api/auth/logout`, {
              method: 'POST',
              headers: { Cookie: adminCookie },
            })
          ).status,
          204,
        );
        assert.equal(
          (await fetch(`${baseUrl}/api/batteries`, { headers: { Cookie: adminCookie } })).status,
          401,
        );
      } finally {
        await new Promise<void>((res, rej) => server.close((e) => (e ? rej(e) : res())));
      }
    } finally {
      await harness.cleanup();
    }
  });
});
