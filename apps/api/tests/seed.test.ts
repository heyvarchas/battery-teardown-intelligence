import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';

import {
  createBatteryPackSchema,
  createProcedureSchema,
  createProcedureVersionSchema,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  LEGACY_DEMO_ORGANIZATION_SLUG,
  reviewProcedureVersionSchema,
  type OperatorAnalyticsResponse,
  type Role,
  type SessionAnalyticsResponse,
  type TeardownSessionListResponse,
} from '@battery-teardown/shared';

import {
  DEMO_BATTERY_PACKS,
  DEMO_NON_LOGIN_PASSWORD_HASH,
  DEMO_OPERATIONS_USERS,
  DEMO_PROCEDURES,
  DEMO_TEARDOWN_SESSIONS,
  seedDemoEnvironment,
  type BatteryPackSeedRecord,
  type OrganizationSeedRecord,
  type SeedPrismaClient,
  type UserSeedRecord,
} from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { verifyPassword } from '../src/auth/password.js';
import { hashSessionToken } from '../src/auth/sessionTokens.js';
import { verifyApprovedVersionIntegrity } from '../src/procedures/integrity.js';
import { NotificationService } from '../src/services/notificationService.js';
import { InMemoryAnalyticsRepository } from './helpers/inMemoryAnalyticsRepository.js';
import { InMemoryIncidentRepository } from './helpers/inMemoryIncidentRepository.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import { InMemorySessionRepository } from './helpers/inMemorySessionRepository.js';
import {
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

function createMockSeedHarness(initial?: {
  organizations?: OrganizationSeedRecord[];
  batteryPacks?: BatteryPackSeedRecord[];
  users?: UserSeedRecord[];
}) {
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
  const analyticsRepository = new InMemoryAnalyticsRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
  );
  const notificationRepository = new InMemoryNotificationRepository(authRepository);
  const notificationService = new NotificationService(notificationRepository);

  authRepository.organizations.clear();
  const organizations = new Map<string, OrganizationSeedRecord>();
  const batteryPacks = new Map<string, BatteryPackSeedRecord>();
  const users = new Map<string, UserSeedRecord>();

  const syncOrgToAuth = (org: OrganizationSeedRecord) => {
    const now = new Date().toISOString();
    authRepository.organizations.set(org.id, {
      id: org.id,
      name: org.name,
      slug: org.slug,
      description: org.description,
      status: org.status,
      isDemo: org.isDemo,
      createdById: null,
      suspendedAt: null,
      suspendedById: null,
      suspensionReason: null,
      createdAt: now,
      updatedAt: now,
    });
  };

  const syncPackToBatteryRepo = (pack: BatteryPackSeedRecord) => {
    const now = new Date().toISOString();
    batteryRepository.records.set(pack.id, {
      id: pack.id,
      manufacturer: pack.manufacturer,
      modelName: pack.modelName,
      chemistry: pack.chemistry,
      packConfiguration: pack.packConfiguration,
      nominalVoltageV: pack.nominalVoltageV,
      capacityAh: pack.capacityAh,
      energyCapacityKwh: pack.energyCapacityKwh,
      sourceReference: pack.sourceReference,
      isDemo: pack.isDemo,
      createdById: null,
      updatedById: null,
      createdAt: now,
      updatedAt: now,
    });
    batteryRepository.orgByBatteryId.set(pack.id, pack.organizationId);
  };

  const syncUserToAuth = (user: UserSeedRecord, passwordHash = DEMO_NON_LOGIN_PASSWORD_HASH) => {
    const now = new Date().toISOString();
    authRepository.users.set(user.id, {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      passwordHash,
      isActive: user.isActive,
      isPlatformAdmin: user.isPlatformAdmin,
      createdAt: now,
      updatedAt: now,
    });
    for (const m of user.memberships ?? []) {
      authRepository.memberships.set(m.id, {
        id: m.id,
        organizationId: m.organizationId,
        userId: user.id,
        status: m.status,
        joinedAt: now,
        invitedById: null,
        roles: m.roles.map((r) => r.role),
        createdAt: now,
        updatedAt: now,
      });
    }
  };

  for (const org of initial?.organizations ?? []) {
    organizations.set(org.id, { ...org });
    syncOrgToAuth(org);
  }
  for (const pack of initial?.batteryPacks ?? []) {
    batteryPacks.set(pack.id, { ...pack });
    syncPackToBatteryRepo(pack);
  }
  for (const user of initial?.users ?? []) {
    users.set(user.id, structuredClone(user));
    syncUserToAuth(user);
  }

  const client: SeedPrismaClient = {
    organization: {
      async findUnique({ where }) {
        if ('id' in where) {
          const found = organizations.get(where.id);
          return found ? { ...found } : null;
        }
        for (const org of organizations.values()) {
          if (org.slug === where.slug) return { ...org };
        }
        return null;
      },
      async create({ data }) {
        const record: OrganizationSeedRecord = { ...data };
        organizations.set(record.id, record);
        syncOrgToAuth(record);
        return { ...record };
      },
      async update({ where, data }) {
        const existing = organizations.get(where.id);
        if (!existing) throw new Error(`Org ${where.id} not found`);
        const updated: OrganizationSeedRecord = {
          ...existing,
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.slug !== undefined ? { slug: data.slug } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
        };
        organizations.set(updated.id, updated);
        syncOrgToAuth(updated);
        return { ...updated };
      },
      async count({ where }) {
        let count = 0;
        for (const org of organizations.values()) {
          if (org.isDemo === where.isDemo) count += 1;
        }
        return count;
      },
    },
    user: {
      async findUnique({ where }) {
        if ('id' in where) {
          const found = users.get(where.id);
          return found ? structuredClone(found) : null;
        }
        for (const user of users.values()) {
          if (user.email === where.email) return structuredClone(user);
        }
        return null;
      },
      async create({ data }) {
        const membershipId = crypto.randomUUID();
        const org = organizations.get(data.memberships.create.organizationId);
        const record: UserSeedRecord = {
          id: data.id,
          email: data.email,
          displayName: data.displayName,
          isActive: data.isActive,
          isPlatformAdmin: data.isPlatformAdmin,
          memberships: [
            {
              id: membershipId,
              organizationId: data.memberships.create.organizationId,
              status: data.memberships.create.status,
              organization: { isDemo: org?.isDemo ?? true },
              roles: [{ role: data.memberships.create.roles.create.role }],
            },
          ],
        };
        users.set(record.id, record);
        syncUserToAuth(record, data.passwordHash);
        return { id: record.id, email: record.email, displayName: record.displayName };
      },
    },
    organizationMembership: {
      async create({ data }) {
        const id = crypto.randomUUID();
        const user = users.get(data.userId);
        const org = organizations.get(data.organizationId);
        if (user) {
          user.memberships = user.memberships ?? [];
          user.memberships.push({
            id,
            organizationId: data.organizationId,
            status: data.status,
            organization: { isDemo: org?.isDemo ?? true },
            roles: [{ role: data.roles.create.role }],
          });
          syncUserToAuth(user);
        }
        return { id };
      },
    },
    organizationMembershipRole: {
      async create({ data }) {
        const id = crypto.randomUUID();
        for (const user of users.values()) {
          const m = (user.memberships ?? []).find((x) => x.id === data.membershipId);
          if (m) {
            m.roles.push({ role: data.role as Role });
            syncUserToAuth(user);
          }
        }
        return { id };
      },
    },
    batteryPack: {
      async findUnique({ where }) {
        const found = batteryPacks.get(where.id);
        return found ? { ...found } : null;
      },
      async findFirst({ where }) {
        for (const pack of batteryPacks.values()) {
          if (
            pack.organizationId === where.organizationId &&
            pack.manufacturer === where.manufacturer &&
            pack.modelName === where.modelName
          ) {
            return { ...pack };
          }
        }
        return null;
      },
      async create({ data }) {
        const record: BatteryPackSeedRecord = { ...data };
        batteryPacks.set(record.id, record);
        syncPackToBatteryRepo(record);
        return { ...record };
      },
      async update({ where, data }) {
        const existing = batteryPacks.get(where.id_organizationId.id);
        if (!existing || existing.organizationId !== where.id_organizationId.organizationId) {
          throw new Error(`BatteryPack ${where.id_organizationId.id} not found`);
        }
        const updated: BatteryPackSeedRecord = { ...existing, ...data };
        batteryPacks.set(updated.id, updated);
        syncPackToBatteryRepo(updated);
        return { ...updated };
      },
      async count({ where }) {
        let count = 0;
        for (const pack of batteryPacks.values()) {
          if (
            typeof where.organizationId === 'string' &&
            pack.organizationId !== where.organizationId
          ) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            pack.organizationId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && pack.isDemo !== where.isDemo) {
            continue;
          }
          if (where.id?.notIn && where.id.notIn.includes(pack.id)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
    procedure: {
      async count({ where }) {
        let count = 0;
        for (const proc of procedureRepository.procedures.values()) {
          const procOrgId = procedureRepository.orgByProcedureId.get(proc.id);
          if (typeof where.organizationId === 'string' && procOrgId !== where.organizationId) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            procOrgId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && proc.isDemo !== where.isDemo) {
            continue;
          }
          if (where.code?.notIn && where.code.notIn.includes(proc.code)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
    teardownSession: {
      async count({ where }) {
        let count = 0;
        for (const ses of sessionRepository.sessions.values()) {
          if (
            typeof where.organizationId === 'string' &&
            ses.organizationId !== where.organizationId
          ) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            ses.organizationId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && ses.isDemo !== where.isDemo) {
            continue;
          }
          if (where.sessionCode?.notIn && where.sessionCode.notIn.includes(ses.sessionCode)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
  };

  return {
    client,
    organizations,
    batteryPacks,
    users,
    authRepository,
    organizationRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    analyticsRepository,
    auditRepository,
    notificationRepository,
    notificationService,
  };
}

describe('Demo Environment Seed (Phases D1, D2 & D3)', () => {
  it('defines valid D1 battery packs, D2 governance procedures, and D3 teardown sessions conforming to shared Zod rules', async () => {
    assert.equal(DEMO_BATTERY_PACKS.length, 8);
    for (const pack of DEMO_BATTERY_PACKS) {
      const parsed = createBatteryPackSchema.parse({
        manufacturer: pack.manufacturer,
        modelName: pack.modelName,
        chemistry: pack.chemistry,
        packConfiguration: pack.packConfiguration,
        nominalVoltageV: pack.nominalVoltageV,
        capacityAh: pack.capacityAh,
        energyCapacityKwh: pack.energyCapacityKwh,
        sourceReference: pack.sourceReference,
        isDemo: pack.isDemo,
      });
      assert.equal(parsed.isDemo, true);
      assert.ok(parsed.manufacturer.startsWith('DEMO'));
      assert.ok(parsed.modelName.startsWith('DEMO'));
      assert.ok(parsed.sourceReference?.startsWith('DEMO'));
    }

    assert.equal(DEMO_PROCEDURES.length, 5);
    for (const proc of DEMO_PROCEDURES) {
      const v1 = proc.versions[0]!;
      const parsedCreate = createProcedureSchema.parse({
        code: proc.code,
        title: proc.title,
        summary: proc.summary,
        batteryPackId: proc.batteryPackId,
        batteryModelLabel: proc.batteryModelLabel,
        isDemo: proc.isDemo,
        scope: v1.scope,
        steps: v1.steps,
        sourceReferences: v1.sourceReferences,
        changeSummary: v1.changeSummary,
        contentOrigin: 'DEMO_SYNTHETIC',
        isAiGenerated: false,
      });
      assert.equal(parsedCreate.isDemo, true);
      assert.equal(parsedCreate.contentOrigin, 'DEMO_SYNTHETIC');
      assert.equal(parsedCreate.isAiGenerated, false);

      for (let i = 0; i < proc.versions.length; i += 1) {
        const ver = proc.versions[i]!;
        if (i > 0) {
          createProcedureVersionSchema.parse({
            scope: ver.scope,
            steps: ver.steps,
            sourceReferences: ver.sourceReferences,
            changeSummary: ver.changeSummary,
            contentOrigin: 'DEMO_SYNTHETIC',
            isAiGenerated: false,
          });
        }
        if (ver.review) {
          reviewProcedureVersionSchema.parse(ver.review);
        }
      }
    }

    // Confirm D3 operational identities and 12 sessions / 20 observations fixture counts
    assert.equal(DEMO_OPERATIONS_USERS.length, 4);
    assert.equal(DEMO_TEARDOWN_SESSIONS.length, 12);
    const totalObs = DEMO_TEARDOWN_SESSIONS.reduce(
      (sum, s) => sum + s.timeline.filter((a) => a.type === 'OBSERVATION').length,
      0,
    );
    assert.equal(totalObs, 20);

    // Confirm non-login password sentinel always fails closed
    assert.equal(await verifyPassword(DEMO_NON_LOGIN_PASSWORD_HASH, 'anything'), false);
    assert.equal(
      await verifyPassword(DEMO_NON_LOGIN_PASSWORD_HASH, DEMO_NON_LOGIN_PASSWORD_HASH),
      false,
    );
  });

  it('seeds D1 + D2 + D3 idempotently, preserves existing records, maintains chronological events, and enforces integrity', async () => {
    const operationalOrgId = '6b225365-bcd5-4d33-bb97-8606e2a1e43d';
    const operationalPack: BatteryPackSeedRecord = {
      id: '33333333-3333-4333-8333-333333333301',
      organizationId: operationalOrgId,
      manufacturer: 'Operational OEM',
      modelName: 'OP-Pack-1',
      chemistry: 'LFP',
      packConfiguration: '100S1P',
      nominalVoltageV: 320,
      capacityAh: 100,
      energyCapacityKwh: 32,
      sourceReference: 'Internal lab report #1',
      isDemo: false,
    };

    const existing3DemoPacks: BatteryPackSeedRecord[] = DEMO_BATTERY_PACKS.slice(0, 3).map((p) => ({
      ...p,
      organizationId: DEFAULT_DEMO_ORGANIZATION_ID,
    }));

    const {
      client,
      organizations,
      batteryPacks,
      procedureRepository,
      sessionRepository,
      auditRepository,
      notificationRepository,
      notificationService,
    } = createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: 'DEMO — Default Workspace',
          slug: LEGACY_DEMO_ORGANIZATION_SLUG,
          description: 'Initial synthetic demonstration workspace.',
          status: 'ACTIVE',
          isDemo: true,
        },
        {
          id: operationalOrgId,
          name: 'My Workspace',
          slug: 'my-workspace',
          description: 'Operational workspace',
          status: 'ACTIVE',
          isDemo: false,
        },
      ],
      batteryPacks: [...existing3DemoPacks, operationalPack],
    });

    // Run 1: updates org in place, preserves 3 packs, creates 5 packs + 6 synthetic users + 5 procedures + 12 sessions
    const run1 = await seedDemoEnvironment(client, {
      procedureRepository,
      sessionRepository,
      auditRepository,
      notificationService,
    });
    assert.equal(run1.organization.action, 'UPDATED');
    assert.equal(run1.organization.id, DEFAULT_DEMO_ORGANIZATION_ID);
    assert.equal(run1.organization.name, DEFAULT_DEMO_ORGANIZATION_NAME);
    assert.equal(run1.organization.slug, DEFAULT_DEMO_ORGANIZATION_SLUG);

    assert.equal(run1.summary.governanceUsersCreated, 2);
    assert.equal(run1.summary.operationsUsersCreated, 4);
    assert.equal(run1.summary.packsPreserved, 3);
    assert.equal(run1.summary.packsCreated, 5);
    assert.equal(run1.summary.proceduresCreated, 5);
    assert.equal(run1.summary.sessionsCreated, 12);
    assert.equal(run1.summary.sessionsUpdated, 0);
    assert.equal(run1.summary.sessionsPreserved, 0);
    assert.equal(run1.summary.operationalOrganizationsUntouched, 1);
    assert.equal(run1.summary.operationalPacksOutsideDemoOrgUntouched, 1);

    // Verify D2 approved procedures pass fail-closed integrity and separation of duties
    const approvedCandidates = await procedureRepository.listApprovedCandidates(
      DEFAULT_DEMO_ORGANIZATION_ID,
    );
    assert.equal(approvedCandidates.length, 2);
    const approvedVersionIds = new Set<string>();
    for (const proc of approvedCandidates) {
      assert.ok(proc.activeApprovedVersion);
      assert.equal(verifyApprovedVersionIntegrity(proc, proc.activeApprovedVersion).ok, true);
      assert.notEqual(
        proc.activeApprovedVersion.author.id,
        proc.activeApprovedVersion.approvedBy?.id,
      );
      approvedVersionIds.add(proc.activeApprovedVersion.id);
    }

    // Verify D3 session counts by status: 3 PLANNED, 3 IN_PROGRESS, 2 PAUSED, 4 COMPLETED
    const sessionStatusCounts = new Map<string, number>();
    const observationTypeCounts = new Map<string, number>();
    const eventTypeCounts = new Map<string, number>();
    const coveredPacks = new Set<string>();

    for (const stored of sessionRepository.sessions.values()) {
      assert.equal(stored.organizationId, DEFAULT_DEMO_ORGANIZATION_ID);
      assert.equal(stored.isDemo, true);
      assert.ok(
        approvedVersionIds.has(stored.procedureVersionId),
        `Session ${stored.sessionCode} must pin an active approved procedure version`,
      );
      coveredPacks.add(stored.batteryPackId);
      sessionStatusCounts.set(stored.status, (sessionStatusCounts.get(stored.status) ?? 0) + 1);

      // Verify chronological monotonicity across events
      let prevEventMs = -Infinity;
      for (const ev of stored.events) {
        const ms = Date.parse(ev.createdAt);
        assert.ok(
          ms >= prevEventMs,
          `Events on ${stored.sessionCode} must be chronologically ordered`,
        );
        prevEventMs = ms;
        eventTypeCounts.set(ev.eventType, (eventTypeCounts.get(ev.eventType) ?? 0) + 1);
      }

      for (const obs of stored.observations) {
        observationTypeCounts.set(
          obs.observationType,
          (observationTypeCounts.get(obs.observationType) ?? 0) + 1,
        );
      }
    }

    assert.equal(coveredPacks.size, 8, 'All 8 D1 battery packs represented');
    assert.equal(sessionStatusCounts.get('PLANNED'), 3);
    assert.equal(sessionStatusCounts.get('IN_PROGRESS'), 3);
    assert.equal(sessionStatusCounts.get('PAUSED'), 2);
    assert.equal(sessionStatusCounts.get('COMPLETED'), 4);
    assert.equal(observationTypeCounts.get('GENERAL_OBSERVATION'), 6);
    assert.equal(observationTypeCounts.get('ANOMALY'), 4);
    assert.equal(observationTypeCounts.get('EQUIPMENT_ISSUE'), 4);
    assert.equal(observationTypeCounts.get('PROCESS_DEVIATION'), 4);
    assert.equal(observationTypeCounts.get('OTHER'), 2);
    assert.equal(eventTypeCounts.get('CREATED'), 12);
    assert.equal(eventTypeCounts.get('OPERATOR_REASSIGNED'), 2);
    assert.equal(eventTypeCounts.get('STARTED'), 9);
    assert.equal(eventTypeCounts.get('PAUSED'), 5);
    assert.equal(eventTypeCounts.get('RESUMED'), 3);
    assert.equal(eventTypeCounts.get('COMPLETED'), 4);
    assert.equal(eventTypeCounts.get('OBSERVATION_RECORDED'), 20);

    // Simulate a manual presenter edit on an existing DEMO session summary; re-run must preserve it
    const firstSession = [...sessionRepository.sessions.values()].find(
      (s) => s.sessionCode === 'SES-VW-010',
    )!;
    firstSession.summary = 'DEMO — Presenter custom planning note.';

    const auditCountAfterRun1 = auditRepository.entries.length;
    const notifCountAfterRun1 = notificationRepository.notifications.size;
    assert.ok(auditCountAfterRun1 > 0);
    assert.ok(notifCountAfterRun1 > 0);

    // Run 2: completely idempotent — zero creates, zero updates, zero duplicate events/observations/notifications
    const run2 = await seedDemoEnvironment(client, {
      procedureRepository,
      sessionRepository,
      auditRepository,
      notificationService,
    });
    assert.equal(run2.organization.action, 'PRESERVED');
    assert.equal(run2.summary.governanceUsersCreated, 0);
    assert.equal(run2.summary.governanceUsersPreserved, 2);
    assert.equal(run2.summary.operationsUsersCreated, 0);
    assert.equal(run2.summary.operationsUsersPreserved, 4);
    assert.equal(run2.summary.packsCreated, 0);
    assert.equal(run2.summary.packsPreserved, 8);
    assert.equal(run2.summary.proceduresCreated, 0);
    assert.equal(run2.summary.proceduresPreserved, 5);
    assert.equal(run2.summary.sessionsCreated, 0);
    assert.equal(run2.summary.sessionsUpdated, 0);
    assert.equal(run2.summary.sessionsPreserved, 12);

    assert.equal(firstSession.summary, 'DEMO — Presenter custom planning note.');
    assert.equal(organizations.size, 2);
    assert.deepEqual(batteryPacks.get(operationalPack.id), operationalPack);
    assert.equal(procedureRepository.procedures.size, 5);
    assert.equal(sessionRepository.sessions.size, 12);
    assert.equal(auditRepository.entries.length, auditCountAfterRun1);
    assert.equal(notificationRepository.notifications.size, notifCountAfterRun1);
  });

  it('enforces ineligible procedure rejection, technician isolation, tenant isolation, and DEMO vs OPERATIONAL analytics on seeded D3 data', async () => {
    const operationalOrgId = '6b225365-bcd5-4d33-bb97-8606e2a1e43d';
    const harness = createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: DEFAULT_DEMO_ORGANIZATION_NAME,
          slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
          description:
            'Synthetic DEMO workspace for VoltWorks Battery Operations (battery refurbishment and recycling, Bengaluru, India). Contains synthetic demonstration records only.',
          status: 'ACTIVE',
          isDemo: true,
        },
        {
          id: operationalOrgId,
          name: 'My Workspace',
          slug: 'my-workspace',
          description: 'Operational workspace',
          status: 'ACTIVE',
          isDemo: false,
        },
      ],
    });

    await seedDemoEnvironment(harness.client, {
      procedureRepository: harness.procedureRepository,
      sessionRepository: harness.sessionRepository,
      auditRepository: harness.auditRepository,
      notificationService: harness.notificationService,
    });

    const authSecret = 'test-d3-api-verification-secret-at-least-32-chars';
    const expiresAt = new Date(Date.now() + 60_000);
    const supervisorSpec = DEMO_OPERATIONS_USERS.find((u) => u.key === 'SUPERVISOR')!;
    const tech1Spec = DEMO_OPERATIONS_USERS.find((u) => u.key === 'TECH_1')!;
    const tech2Spec = DEMO_OPERATIONS_USERS.find((u) => u.key === 'TECH_2')!;

    // Create an operational workspace user (not a member of voltworks-demo)
    const opAdmin = await harness.authRepository.createUserWithOrganizationMembership({
      email: 'op.admin@my-workspace.example',
      displayName: 'Operational Admin',
      passwordHash: DEMO_NON_LOGIN_PASSWORD_HASH,
      isPlatformAdmin: false,
      organizationId: operationalOrgId,
      roles: ['ADMINISTRATOR'],
    });

    const supToken = 'seed-test-sup-token-00000000000001';
    const tech1Token = 'seed-test-tech1-token-000000000002';
    const tech2Token = 'seed-test-tech2-token-000000000003';
    const opAdminToken = 'seed-test-op-token-000000000000004';

    for (const [uid, orgId, raw] of [
      [supervisorSpec.id, DEFAULT_DEMO_ORGANIZATION_ID, supToken],
      [tech1Spec.id, DEFAULT_DEMO_ORGANIZATION_ID, tech1Token],
      [tech2Spec.id, DEFAULT_DEMO_ORGANIZATION_ID, tech2Token],
      [opAdmin.user.id, operationalOrgId, opAdminToken],
    ] as const) {
      await harness.authRepository.createSession({
        userId: uid,
        activeOrganizationId: orgId,
        tokenHash: hashSessionToken(raw, authSecret),
        expiresAt,
      });
    }

    const app = createApp({
      authRepository: harness.authRepository,
      organizationRepository: harness.organizationRepository,
      auditRepository: harness.auditRepository,
      batteryRepository: harness.batteryRepository,
      procedureRepository: harness.procedureRepository,
      sessionRepository: harness.sessionRepository,
      analyticsRepository: harness.analyticsRepository,
      notificationRepository: harness.notificationRepository,
      authSecret,
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      // 1. Supervisor sees all 12 sessions in voltworks-demo
      const supListRes = await fetch(`${baseUrl}/api/sessions`, {
        headers: { Cookie: `bti_session=${supToken}` },
      });
      assert.equal(supListRes.status, 200);
      const supList = (await supListRes.json()) as TeardownSessionListResponse;
      assert.equal(supList.total, 12);

      // 2. Technician isolation: TECH_1 sees only its 4 sessions and gets 403 on TECH_2's session
      const t1ListRes = await fetch(`${baseUrl}/api/sessions`, {
        headers: { Cookie: `bti_session=${tech1Token}` },
      });
      assert.equal(t1ListRes.status, 200);
      const t1List = (await t1ListRes.json()) as TeardownSessionListResponse;
      assert.equal(t1List.total, 4);
      assert.ok(t1List.items.every((s) => s.assignedOperator.id === tech1Spec.id));

      const tech2Session = supList.items.find((s) => s.assignedOperator.id === tech2Spec.id)!;
      const t1CrossAccess = await fetch(`${baseUrl}/api/sessions/${tech2Session.id}`, {
        headers: { Cookie: `bti_session=${tech1Token}` },
      });
      assert.equal(t1CrossAccess.status, 403);
      const t1CrossHistory = await fetch(`${baseUrl}/api/sessions/${tech2Session.id}/history`, {
        headers: { Cookie: `bti_session=${tech1Token}` },
      });
      assert.equal(t1CrossHistory.status, 403);

      // 3. Ineligible procedure version rejection (DRAFT, IN_REVIEW, REJECTED, ARCHIVED)
      const allProcs = [...harness.procedureRepository.procedures.values()];
      const ineligibleVersions = allProcs.flatMap((p) =>
        p.versions.filter((v) => v.status !== 'APPROVED').map((v) => v.id),
      );
      assert.ok(ineligibleVersions.length >= 4);

      for (let i = 0; i < ineligibleVersions.length; i += 1) {
        const res = await fetch(`${baseUrl}/api/sessions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `bti_session=${supToken}`,
          },
          body: JSON.stringify({
            sessionCode: `SES-REJECT-${i + 1}`,
            batteryPackId: DEMO_BATTERY_PACKS[0]!.id,
            procedureVersionId: ineligibleVersions[i],
            assignedOperatorId: tech1Spec.id,
            isDemo: true,
          }),
        });
        assert.equal(res.status, 422);
      }

      // 4. Tenant isolation: my-workspace sees 0 sessions and gets 404 on voltworks-demo session ID
      const opListRes = await fetch(`${baseUrl}/api/sessions`, {
        headers: { Cookie: `bti_session=${opAdminToken}` },
      });
      assert.equal(opListRes.status, 200);
      assert.equal(((await opListRes.json()) as TeardownSessionListResponse).total, 0);

      const opCrossTenant = await fetch(`${baseUrl}/api/sessions/${tech2Session.id}`, {
        headers: { Cookie: `bti_session=${opAdminToken}` },
      });
      assert.equal(opCrossTenant.status, 404);

      // 5. DEMO vs OPERATIONAL analytics
      const opSessionAnalyticsRes = await fetch(`${baseUrl}/api/analytics/sessions`, {
        headers: { Cookie: `bti_session=${supToken}` },
      });
      assert.equal(opSessionAnalyticsRes.status, 200);
      const opSessionAnalytics = (await opSessionAnalyticsRes.json()) as SessionAnalyticsResponse;
      assert.equal(opSessionAnalytics.totalSessions, 0);

      const demoSessionAnalyticsRes = await fetch(
        `${baseUrl}/api/analytics/sessions?dataScope=DEMO`,
        { headers: { Cookie: `bti_session=${supToken}` } },
      );
      assert.equal(demoSessionAnalyticsRes.status, 200);
      const demoSessionAnalytics =
        (await demoSessionAnalyticsRes.json()) as SessionAnalyticsResponse;
      assert.equal(demoSessionAnalytics.totalSessions, 12);
      assert.equal(demoSessionAnalytics.completedCount, 4);
      assert.equal(demoSessionAnalytics.eligibleStartedCount, 9);
      assert.equal(demoSessionAnalytics.durationStats.sampleSize, 4);
      assert.equal(demoSessionAnalytics.durationStats.averageMinutes, 67.5);

      const demoOpAnalyticsRes = await fetch(`${baseUrl}/api/analytics/operators?dataScope=DEMO`, {
        headers: { Cookie: `bti_session=${supToken}` },
      });
      assert.equal(demoOpAnalyticsRes.status, 200);
      const demoOpAnalytics = (await demoOpAnalyticsRes.json()) as OperatorAnalyticsResponse;
      assert.equal(demoOpAnalytics.totalActiveOperators, 3);
    } finally {
      await new Promise<void>((res, rej) => server.close((e) => (e ? rej(e) : res())));
    }
  });

  it('preserves manual edits to existing DEMO records by default and refuses to modify operational records', async () => {
    const editedPack: BatteryPackSeedRecord = {
      ...DEMO_BATTERY_PACKS[0]!,
      organizationId: DEFAULT_DEMO_ORGANIZATION_ID,
      sourceReference: 'DEMO — Manually edited by presenter before demo.',
    };

    const { client, batteryPacks, procedureRepository, sessionRepository, auditRepository } =
      createMockSeedHarness({
        organizations: [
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
        batteryPacks: [editedPack],
      });

    const preserveRun = await seedDemoEnvironment(client, {
      procedureRepository,
      sessionRepository,
      auditRepository,
    });
    assert.equal(preserveRun.batteryPacks[0]!.action, 'PRESERVED');
    assert.equal(
      batteryPacks.get(editedPack.id)!.sourceReference,
      'DEMO — Manually edited by presenter before demo.',
    );

    const syncRun = await seedDemoEnvironment(client, {
      updateExistingDemo: true,
      procedureRepository,
      sessionRepository,
      auditRepository,
    });
    assert.equal(syncRun.batteryPacks[0]!.action, 'UPDATED');
    assert.equal(
      batteryPacks.get(editedPack.id)!.sourceReference,
      DEMO_BATTERY_PACKS[0]!.sourceReference,
    );

    // Operational org with target ID must trigger guard error
    const opHarness = createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: 'Real Customer Org',
          slug: 'real-customer',
          description: null,
          status: 'ACTIVE',
          isDemo: false,
        },
      ],
    });
    await assert.rejects(
      () =>
        seedDemoEnvironment(opHarness.client, {
          procedureRepository: opHarness.procedureRepository,
          sessionRepository: opHarness.sessionRepository,
          auditRepository: opHarness.auditRepository,
        }),
      /OPERATIONAL/,
    );
  });
});
