import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
  type Role,
} from '@battery-teardown/shared';

import {
  DEMO_BATTERY_PACKS,
  DEMO_NON_LOGIN_PASSWORD_HASH,
  DEMO_PROCEDURES,
  seedDemoEnvironment,
  type BatteryPackSeedRecord,
  type OrganizationSeedRecord,
  type SeedPrismaClient,
  type UserSeedRecord,
} from '../prisma/seed.js';
import { verifyPassword } from '../src/auth/password.js';
import { verifyApprovedVersionIntegrity } from '../src/procedures/integrity.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import {
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
} from './helpers/inMemoryStores.js';

function createMockSeedHarness(initial?: {
  organizations?: OrganizationSeedRecord[];
  batteryPacks?: BatteryPackSeedRecord[];
  users?: UserSeedRecord[];
}) {
  const authRepository = new InMemoryAuthRepository();
  const auditRepository = new InMemoryAuditRepository(authRepository);
  const batteryRepository = new InMemoryBatteryRepository();
  const procedureRepository = new InMemoryProcedureRepository(authRepository, batteryRepository);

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
  };

  return {
    client,
    organizations,
    batteryPacks,
    users,
    procedureRepository,
    auditRepository,
  };
}

describe('Demo Environment Seed (Phases D1 & D2)', () => {
  it('defines 8 valid DEMO battery packs and 5 valid DEMO governance procedures conforming to shared Zod rules', async () => {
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

    // Confirm non-login password sentinel always fails closed
    assert.equal(await verifyPassword(DEMO_NON_LOGIN_PASSWORD_HASH, 'anything'), false);
    assert.equal(
      await verifyPassword(DEMO_NON_LOGIN_PASSWORD_HASH, DEMO_NON_LOGIN_PASSWORD_HASH),
      false,
    );
  });

  it('seeds D1 + D2 idempotently, preserves existing records, enforces separation of duties, and passes integrity checks', async () => {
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

    const { client, organizations, batteryPacks, procedureRepository, auditRepository } =
      createMockSeedHarness({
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

    // Run 1: updates org in place, preserves first 3 packs, creates 5 new packs + 2 governance users + 5 procedures
    const run1 = await seedDemoEnvironment(client, { procedureRepository, auditRepository });
    assert.equal(run1.organization.action, 'UPDATED');
    assert.equal(run1.organization.id, DEFAULT_DEMO_ORGANIZATION_ID);
    assert.equal(run1.organization.name, DEFAULT_DEMO_ORGANIZATION_NAME);
    assert.equal(run1.organization.slug, DEFAULT_DEMO_ORGANIZATION_SLUG);

    assert.equal(run1.summary.governanceUsersCreated, 2);
    assert.equal(run1.summary.packsPreserved, 3);
    assert.equal(run1.summary.packsCreated, 5);
    assert.equal(run1.summary.packsUpdated, 0);
    assert.equal(run1.summary.proceduresCreated, 5);
    assert.equal(run1.summary.proceduresUpdated, 0);
    assert.equal(run1.summary.proceduresPreserved, 0);
    assert.equal(run1.summary.operationalOrganizationsUntouched, 1);
    assert.equal(run1.summary.operationalPacksOutsideDemoOrgUntouched, 1);

    // Verify lifecycle distribution across the 5 seeded procedures: 2 APPROVED, 1 IN_REVIEW, 1 DRAFT, 1 REJECTED
    const statusCounts = new Map<string, number>();
    for (const p of run1.procedures) {
      statusCounts.set(
        p.latestStatus ?? 'NONE',
        (statusCounts.get(p.latestStatus ?? 'NONE') ?? 0) + 1,
      );
    }
    assert.equal(statusCounts.get('APPROVED'), 2);
    assert.equal(statusCounts.get('IN_REVIEW'), 1);
    assert.equal(statusCounts.get('DRAFT'), 1);
    assert.equal(statusCounts.get('REJECTED'), 1);

    // Verify approved candidates pass fail-closed integrity and separation of duties
    const approvedCandidates = await procedureRepository.listApprovedCandidates(
      DEFAULT_DEMO_ORGANIZATION_ID,
    );
    assert.equal(approvedCandidates.length, 2);
    for (const proc of approvedCandidates) {
      assert.ok(proc.activeApprovedVersion);
      assert.equal(verifyApprovedVersionIntegrity(proc, proc.activeApprovedVersion).ok, true);
      assert.notEqual(
        proc.activeApprovedVersion.author.id,
        proc.activeApprovedVersion.approvedBy?.id,
      );
    }

    // Review queue contains exactly 1 IN_REVIEW procedure (PROC-VW-003)
    const queue = await procedureRepository.listReviewQueue(DEFAULT_DEMO_ORGANIZATION_ID);
    assert.equal(queue.length, 1);
    assert.equal(queue[0]!.procedure.code, 'PROC-VW-003');

    // Operational org & battery untouched
    assert.equal(organizations.size, 2);
    assert.deepEqual(batteryPacks.get(operationalPack.id), operationalPack);
    const auditCountAfterRun1 = auditRepository.entries.length;
    assert.ok(auditCountAfterRun1 > 0);

    // Run 2: completely idempotent — zero creates, zero updates, zero extra versions/reviews/audits
    const run2 = await seedDemoEnvironment(client, { procedureRepository, auditRepository });
    assert.equal(run2.organization.action, 'PRESERVED');
    assert.equal(run2.summary.governanceUsersCreated, 0);
    assert.equal(run2.summary.governanceUsersPreserved, 2);
    assert.equal(run2.summary.packsCreated, 0);
    assert.equal(run2.summary.packsUpdated, 0);
    assert.equal(run2.summary.packsPreserved, 8);
    assert.equal(run2.summary.proceduresCreated, 0);
    assert.equal(run2.summary.proceduresUpdated, 0);
    assert.equal(run2.summary.proceduresPreserved, 5);
    assert.equal(procedureRepository.procedures.size, 5);
    const totalVersions = [...procedureRepository.procedures.values()].reduce(
      (sum, p) => sum + p.versions.length,
      0,
    );
    const totalReviews = [...procedureRepository.procedures.values()].reduce(
      (sum, p) => sum + p.versions.reduce((vSum, v) => vSum + v.reviews.length, 0),
      0,
    );
    assert.equal(totalVersions, 7);
    assert.equal(totalReviews, 5);
    assert.equal(auditRepository.entries.length, auditCountAfterRun1);
  });

  it('preserves manual edits to existing DEMO records by default and refuses to modify operational records', async () => {
    const editedPack: BatteryPackSeedRecord = {
      ...DEMO_BATTERY_PACKS[0]!,
      organizationId: DEFAULT_DEMO_ORGANIZATION_ID,
      sourceReference: 'DEMO — Manually edited by presenter before demo.',
    };

    const { client, batteryPacks, procedureRepository, auditRepository } = createMockSeedHarness({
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
      auditRepository,
    });
    assert.equal(syncRun.batteryPacks[0]!.action, 'UPDATED');
    assert.equal(
      batteryPacks.get(editedPack.id)!.sourceReference,
      DEMO_BATTERY_PACKS[0]!.sourceReference,
    );

    // Operational org with target ID must trigger guard error
    const {
      client: operationalClient,
      procedureRepository: opProcRepo,
      auditRepository: opAuditRepo,
    } = createMockSeedHarness({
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
        seedDemoEnvironment(operationalClient, {
          procedureRepository: opProcRepo,
          auditRepository: opAuditRepo,
        }),
      /OPERATIONAL/,
    );
  });
});
