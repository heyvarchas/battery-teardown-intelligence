import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  createBatteryPackSchema,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  LEGACY_DEMO_ORGANIZATION_SLUG,
} from '@battery-teardown/shared';

import {
  DEMO_BATTERY_PACKS,
  seedDemoEnvironment,
  type BatteryPackSeedRecord,
  type OrganizationSeedRecord,
  type SeedPrismaClient,
} from '../prisma/seed.js';

function createMockSeedClient(initial?: {
  organizations?: OrganizationSeedRecord[];
  batteryPacks?: BatteryPackSeedRecord[];
}): {
  client: SeedPrismaClient;
  organizations: Map<string, OrganizationSeedRecord>;
  batteryPacks: Map<string, BatteryPackSeedRecord>;
} {
  const organizations = new Map<string, OrganizationSeedRecord>();
  const batteryPacks = new Map<string, BatteryPackSeedRecord>();

  for (const org of initial?.organizations ?? []) {
    organizations.set(org.id, { ...org });
  }
  for (const pack of initial?.batteryPacks ?? []) {
    batteryPacks.set(pack.id, { ...pack });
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
        return { ...record };
      },
      async update({ where, data }) {
        const existing = batteryPacks.get(where.id_organizationId.id);
        if (!existing || existing.organizationId !== where.id_organizationId.organizationId) {
          throw new Error(`BatteryPack ${where.id_organizationId.id} not found`);
        }
        const updated: BatteryPackSeedRecord = { ...existing, ...data };
        batteryPacks.set(updated.id, updated);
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
  };

  return { client, organizations, batteryPacks };
}

describe('Demo Environment Foundation Seed (Phase D1)', () => {
  it('defines 8 valid synthetic DEMO battery packs conforming to shared Zod rules', () => {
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
  });

  it('reuses legacy demo-workspace in place, preserves existing 3 packs, creates 5 new packs, and is idempotent', async () => {
    const operationalOrgId = '6b225365-bcd5-4d33-bb97-8606e2a1e43d';
    const operationalPack: BatteryPackSeedRecord = {
      id: '22222222-2222-4222-8222-222222222201',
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

    const { client, organizations, batteryPacks } = createMockSeedClient({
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

    // Run 1: updates org in place, preserves first 3 packs, creates 5 new packs
    const run1 = await seedDemoEnvironment(client);
    assert.equal(run1.organization.action, 'UPDATED');
    assert.equal(run1.organization.id, DEFAULT_DEMO_ORGANIZATION_ID);
    assert.equal(run1.organization.name, DEFAULT_DEMO_ORGANIZATION_NAME);
    assert.equal(run1.organization.slug, DEFAULT_DEMO_ORGANIZATION_SLUG);
    assert.equal(run1.summary.packsPreserved, 3);
    assert.equal(run1.summary.packsCreated, 5);
    assert.equal(run1.summary.packsUpdated, 0);
    assert.equal(run1.summary.operationalOrganizationsUntouched, 1);
    assert.equal(run1.summary.operationalPacksOutsideDemoOrgUntouched, 1);

    // Exactly 1 demo org and 1 operational org
    const demoOrgs = [...organizations.values()].filter((o) => o.isDemo);
    assert.equal(demoOrgs.length, 1);
    assert.equal(organizations.size, 2);

    // 8 DEMO packs in demo org + 1 untouched operational pack in operational org
    const demoOrgPacks = [...batteryPacks.values()].filter(
      (p) => p.organizationId === DEFAULT_DEMO_ORGANIZATION_ID,
    );
    assert.equal(demoOrgPacks.length, 8);
    assert.ok(demoOrgPacks.every((p) => p.isDemo));
    assert.deepEqual(batteryPacks.get(operationalPack.id), operationalPack);

    // Run 2: completely idempotent — zero creates, zero updates, zero duplicates
    const run2 = await seedDemoEnvironment(client);
    assert.equal(run2.organization.action, 'PRESERVED');
    assert.equal(run2.summary.packsCreated, 0);
    assert.equal(run2.summary.packsUpdated, 0);
    assert.equal(run2.summary.packsPreserved, 8);
    assert.equal(batteryPacks.size, 9);
  });

  it('preserves manual edits to existing DEMO records by default and refuses to modify operational records', async () => {
    const editedPack: BatteryPackSeedRecord = {
      ...DEMO_BATTERY_PACKS[0]!,
      organizationId: DEFAULT_DEMO_ORGANIZATION_ID,
      sourceReference: 'DEMO — Manually edited by presenter before demo.',
    };

    const { client, batteryPacks } = createMockSeedClient({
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

    const preserveRun = await seedDemoEnvironment(client);
    assert.equal(preserveRun.batteryPacks[0]!.action, 'PRESERVED');
    assert.equal(
      batteryPacks.get(editedPack.id)!.sourceReference,
      'DEMO — Manually edited by presenter before demo.',
    );

    const syncRun = await seedDemoEnvironment(client, { updateExistingDemo: true });
    assert.equal(syncRun.batteryPacks[0]!.action, 'UPDATED');
    assert.equal(
      batteryPacks.get(editedPack.id)!.sourceReference,
      DEMO_BATTERY_PACKS[0]!.sourceReference,
    );

    // Operational org with target ID must trigger guard error
    const { client: operationalClient } = createMockSeedClient({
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
    await assert.rejects(() => seedDemoEnvironment(operationalClient), /OPERATIONAL/);
  });
});
