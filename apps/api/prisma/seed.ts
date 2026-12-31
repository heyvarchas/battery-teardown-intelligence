import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createBatteryPackSchema,
  createOrganizationSchema,
  DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  LEGACY_DEMO_ORGANIZATION_SLUG,
} from '@battery-teardown/shared';
import { PrismaClient } from '@prisma/client';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, '../../../.env');

if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

export const DEFAULT_DEMO_ORGANIZATION = {
  id: DEFAULT_DEMO_ORGANIZATION_ID,
  name: DEFAULT_DEMO_ORGANIZATION_NAME,
  slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
  description: DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
  status: 'ACTIVE' as const,
  isDemo: true as const,
};

export interface DemoBatteryPackSpec {
  id: string;
  manufacturer: string;
  modelName: string;
  chemistry: string | null;
  packConfiguration: string | null;
  nominalVoltageV: number | null;
  capacityAh: number | null;
  energyCapacityKwh: number | null;
  sourceReference: string;
  isDemo: true;
}

/**
 * Coherent synthetic DEMO battery pack dataset for VoltWorks Battery Operations
 * (Bengaluru, India — battery refurbishment and recycling).
 *
 * - Records ...1101 through ...1103 preserve the original 3 seeded synthetic packs
 *   without overwriting or deleting pre-existing DEMO records.
 * - Records ...1104 through ...1108 expand the catalogue to 8 diverse packs across
 *   chemistries (LFP, NMC, NCA, LTO, and unspecified intake), voltage tiers
 *   (51.2 V to 614.4 V), and fictional regional/industrial OEMs.
 * - All specifications are illustrative synthetic values only; never real OEM data.
 */
export const DEMO_BATTERY_PACKS: readonly DemoBatteryPackSpec[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    manufacturer: 'DEMO — Meridian Mobility',
    modelName: 'DEMO Pack-A (Synthetic Example)',
    chemistry: 'LFP (DEMO)',
    packConfiguration: 'DEMO 100S1P',
    nominalVoltageV: 320,
    capacityAh: 150,
    energyCapacityKwh: 48,
    sourceReference:
      'DEMO — Synthetic demonstration record for catalogue testing. Not a real manufacturer specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    manufacturer: 'DEMO — Northstar Cells',
    modelName: 'DEMO Pack-B (Synthetic Example)',
    chemistry: 'NMC (DEMO)',
    packConfiguration: 'DEMO 96S2P',
    nominalVoltageV: 350,
    capacityAh: 200,
    energyCapacityKwh: 70,
    sourceReference:
      'DEMO — Synthetic demonstration record for catalogue testing. Not a real manufacturer specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    manufacturer: 'DEMO — Solaris Industrial',
    modelName: 'DEMO Pack-C (Partial Spec Example)',
    chemistry: null,
    packConfiguration: null,
    nominalVoltageV: null,
    capacityAh: null,
    energyCapacityKwh: null,
    sourceReference:
      'DEMO — Synthetic partial-record example demonstrating nullable technical specification fields.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    manufacturer: 'DEMO — Deccan E-Drive',
    modelName: 'DEMO Swappable-2W 51V (Synthetic)',
    chemistry: 'LFP (DEMO)',
    packConfiguration: 'DEMO 16S2P',
    nominalVoltageV: 51.2,
    capacityAh: 60,
    energyCapacityKwh: 3.07,
    sourceReference:
      'DEMO — Synthetic VoltWorks intake profile for removable two-wheeler refurbishment packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    manufacturer: 'DEMO — Kaveri Fleet Systems',
    modelName: 'DEMO Cargo-3W 72V (Synthetic)',
    chemistry: 'NMC (DEMO)',
    packConfiguration: 'DEMO 20S4P',
    nominalVoltageV: 72,
    capacityAh: 120,
    energyCapacityKwh: 8.64,
    sourceReference:
      'DEMO — Synthetic VoltWorks intake profile for light commercial three-wheeler fleet packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    manufacturer: 'DEMO — Meridian Mobility',
    modelName: 'DEMO Touring-HV 400V (Synthetic)',
    chemistry: 'NCA (DEMO)',
    packConfiguration: 'DEMO 110S3P',
    nominalVoltageV: 396,
    capacityAh: 185,
    energyCapacityKwh: 73.26,
    sourceReference:
      'DEMO — Synthetic VoltWorks intake profile for high-voltage passenger EV traction packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111107',
    manufacturer: 'DEMO — Sahyadri Transit Power',
    modelName: 'DEMO TransitBus-HV 614V (Synthetic)',
    chemistry: 'LTO (DEMO)',
    packConfiguration: 'DEMO 256S2P',
    nominalVoltageV: 614.4,
    capacityAh: 160,
    energyCapacityKwh: 98.3,
    sourceReference:
      'DEMO — Synthetic VoltWorks intake profile for heavy-duty transit bus fast-charge packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111108',
    manufacturer: 'DEMO — Solaris Industrial',
    modelName: 'DEMO GridRack-ESS 51V (Synthetic)',
    chemistry: 'LFP (DEMO)',
    packConfiguration: 'DEMO 16S1P',
    nominalVoltageV: 51.2,
    capacityAh: 280,
    energyCapacityKwh: 14.34,
    sourceReference:
      'DEMO — Synthetic VoltWorks intake profile for stationary telecom and energy-storage rack modules. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
];

export type SeedAction = 'CREATED' | 'UPDATED' | 'PRESERVED';

export interface OrganizationSeedRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  isDemo: boolean;
}

export interface BatteryPackSeedRecord {
  id: string;
  organizationId: string;
  manufacturer: string;
  modelName: string;
  chemistry: string | null;
  packConfiguration: string | null;
  nominalVoltageV: number | null;
  capacityAh: number | null;
  energyCapacityKwh: number | null;
  sourceReference: string | null;
  isDemo: boolean;
}

export interface SeedPrismaClient {
  organization: {
    findUnique(args: {
      where: { id: string } | { slug: string };
    }): Promise<OrganizationSeedRecord | null>;
    create(args: {
      data: {
        id: string;
        name: string;
        slug: string;
        description: string | null;
        status: 'ACTIVE';
        isDemo: boolean;
      };
    }): Promise<OrganizationSeedRecord>;
    update(args: {
      where: { id: string };
      data: {
        name?: string;
        slug?: string;
        description?: string | null;
      };
    }): Promise<OrganizationSeedRecord>;
    count(args: { where: { isDemo: boolean } }): Promise<number>;
  };
  batteryPack: {
    findUnique(args: { where: { id: string } }): Promise<BatteryPackSeedRecord | null>;
    findFirst(args: {
      where: { organizationId: string; manufacturer: string; modelName: string };
    }): Promise<BatteryPackSeedRecord | null>;
    create(args: {
      data: {
        id: string;
        organizationId: string;
        manufacturer: string;
        modelName: string;
        chemistry: string | null;
        packConfiguration: string | null;
        nominalVoltageV: number | null;
        capacityAh: number | null;
        energyCapacityKwh: number | null;
        sourceReference: string | null;
        isDemo: boolean;
      };
    }): Promise<BatteryPackSeedRecord>;
    update(args: {
      where: { id_organizationId: { id: string; organizationId: string } };
      data: {
        manufacturer: string;
        modelName: string;
        chemistry: string | null;
        packConfiguration: string | null;
        nominalVoltageV: number | null;
        capacityAh: number | null;
        energyCapacityKwh: number | null;
        sourceReference: string | null;
        isDemo: boolean;
      };
    }): Promise<BatteryPackSeedRecord>;
    count(args: {
      where: {
        organizationId?: string | { not: string };
        isDemo?: boolean;
        id?: { notIn: string[] };
      };
    }): Promise<number>;
  };
}

export interface SeedOptions {
  /**
   * When false (default), pre-existing DEMO battery packs matching a seed ID or natural key
   * are preserved without overwriting manual edits.
   * When true, differing fields on matching DEMO seed records in the demo organization are synced.
   */
  updateExistingDemo?: boolean;
}

export interface SeedBatteryPackResult {
  id: string;
  manufacturer: string;
  modelName: string;
  chemistry: string | null;
  action: SeedAction;
  details: string;
}

export interface SeedReport {
  organization: {
    id: string;
    name: string;
    slug: string;
    isDemo: boolean;
    action: SeedAction;
    changedFields: string[];
  };
  batteryPacks: SeedBatteryPackResult[];
  summary: {
    packsCreated: number;
    packsUpdated: number;
    packsPreserved: number;
    totalManagedDemoPacks: number;
    additionalDemoPacksPreserved: number;
    operationalPacksInDemoOrgPreserved: number;
    operationalOrganizationsUntouched: number;
    operationalPacksOutsideDemoOrgUntouched: number;
  };
}

function findDifferingPackFields(
  existing: BatteryPackSeedRecord,
  target: DemoBatteryPackSpec,
): string[] {
  const diffs: string[] = [];
  if (existing.manufacturer !== target.manufacturer) diffs.push('manufacturer');
  if (existing.modelName !== target.modelName) diffs.push('modelName');
  if (existing.chemistry !== target.chemistry) diffs.push('chemistry');
  if (existing.packConfiguration !== target.packConfiguration) diffs.push('packConfiguration');
  if (existing.nominalVoltageV !== target.nominalVoltageV) diffs.push('nominalVoltageV');
  if (existing.capacityAh !== target.capacityAh) diffs.push('capacityAh');
  if (existing.energyCapacityKwh !== target.energyCapacityKwh) diffs.push('energyCapacityKwh');
  if (existing.sourceReference !== target.sourceReference) diffs.push('sourceReference');
  if (existing.isDemo !== target.isDemo) diffs.push('isDemo');
  return diffs;
}

function validateSeedFixtures(): void {
  const validatedOrg = createOrganizationSchema.parse({
    name: DEFAULT_DEMO_ORGANIZATION.name,
    slug: DEFAULT_DEMO_ORGANIZATION.slug,
    description: DEFAULT_DEMO_ORGANIZATION.description,
    isDemo: DEFAULT_DEMO_ORGANIZATION.isDemo,
  });

  if (!validatedOrg.isDemo) {
    throw new Error('Seed guard failed: demo organization fixture must have isDemo = true.');
  }

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const pack of DEMO_BATTERY_PACKS) {
    if (seenIds.has(pack.id)) {
      throw new Error(`Seed guard failed: duplicate battery pack ID "${pack.id}".`);
    }
    seenIds.add(pack.id);

    const naturalKey = `${pack.manufacturer.toLowerCase()}::${pack.modelName.toLowerCase()}`;
    if (seenKeys.has(naturalKey)) {
      throw new Error(
        `Seed guard failed: duplicate manufacturer/model "${pack.manufacturer} / ${pack.modelName}".`,
      );
    }
    seenKeys.add(naturalKey);

    const validatedPack = createBatteryPackSchema.parse({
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

    if (!validatedPack.isDemo) {
      throw new Error(
        `Seed guard failed: battery pack "${pack.modelName}" must have isDemo = true.`,
      );
    }
  }
}

async function resolveAndSyncDemoOrganization(
  client: SeedPrismaClient,
): Promise<SeedReport['organization']> {
  const byId = await client.organization.findUnique({
    where: { id: DEFAULT_DEMO_ORGANIZATION.id },
  });
  const byTargetSlug = await client.organization.findUnique({
    where: { slug: DEFAULT_DEMO_ORGANIZATION.slug },
  });
  const byLegacySlug = await client.organization.findUnique({
    where: { slug: LEGACY_DEMO_ORGANIZATION_SLUG },
  });

  const existing = byId ?? byTargetSlug ?? byLegacySlug;

  if (!existing) {
    const created = await client.organization.create({
      data: {
        id: DEFAULT_DEMO_ORGANIZATION.id,
        name: DEFAULT_DEMO_ORGANIZATION.name,
        slug: DEFAULT_DEMO_ORGANIZATION.slug,
        description: DEFAULT_DEMO_ORGANIZATION.description,
        status: DEFAULT_DEMO_ORGANIZATION.status,
        isDemo: true,
      },
    });
    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      isDemo: created.isDemo,
      action: 'CREATED',
      changedFields: ['id', 'name', 'slug', 'description', 'isDemo'],
    };
  }

  if (!existing.isDemo) {
    throw new Error(
      `Seed guard aborted: existing organization "${existing.slug}" (${existing.id}) is OPERATIONAL (isDemo = false) and will not be modified.`,
    );
  }

  if (byTargetSlug && byTargetSlug.id !== existing.id) {
    throw new Error(
      `Seed guard aborted: target slug "${DEFAULT_DEMO_ORGANIZATION.slug}" is already occupied by a different organization (${byTargetSlug.id}). Resolve the conflict manually before seeding.`,
    );
  }

  const updateData: { name?: string; slug?: string; description?: string | null } = {};
  const changedFields: string[] = [];

  if (existing.name !== DEFAULT_DEMO_ORGANIZATION.name) {
    updateData.name = DEFAULT_DEMO_ORGANIZATION.name;
    changedFields.push(`name: "${existing.name}" -> "${DEFAULT_DEMO_ORGANIZATION.name}"`);
  }
  if (existing.slug !== DEFAULT_DEMO_ORGANIZATION.slug) {
    updateData.slug = DEFAULT_DEMO_ORGANIZATION.slug;
    changedFields.push(`slug: "${existing.slug}" -> "${DEFAULT_DEMO_ORGANIZATION.slug}"`);
  }
  if (existing.description !== DEFAULT_DEMO_ORGANIZATION.description) {
    updateData.description = DEFAULT_DEMO_ORGANIZATION.description;
    changedFields.push('description');
  }

  if (changedFields.length === 0) {
    return {
      id: existing.id,
      name: existing.name,
      slug: existing.slug,
      isDemo: existing.isDemo,
      action: 'PRESERVED',
      changedFields: [],
    };
  }

  const updated = await client.organization.update({
    where: { id: existing.id },
    data: updateData,
  });

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    isDemo: updated.isDemo,
    action: 'UPDATED',
    changedFields,
  };
}

export async function seedDemoEnvironment(
  client: SeedPrismaClient,
  options: SeedOptions = {},
): Promise<SeedReport> {
  validateSeedFixtures();

  const updateExistingDemo = options.updateExistingDemo ?? false;
  const organization = await resolveAndSyncDemoOrganization(client);

  const batteryPacks: SeedBatteryPackResult[] = [];
  let packsCreated = 0;
  let packsUpdated = 0;
  let packsPreserved = 0;

  for (const spec of DEMO_BATTERY_PACKS) {
    const existingById = await client.batteryPack.findUnique({ where: { id: spec.id } });

    if (existingById) {
      if (!existingById.isDemo) {
        throw new Error(
          `Seed guard aborted: battery pack ${existingById.id} is marked OPERATIONAL (isDemo = false) and must not be modified.`,
        );
      }
      if (existingById.organizationId !== organization.id) {
        throw new Error(
          `Seed guard aborted: battery pack ${existingById.id} belongs to organization ${existingById.organizationId}, not demo organization ${organization.id}. Refusing silent cross-tenant migration.`,
        );
      }

      const diffs = findDifferingPackFields(existingById, spec);
      if (diffs.length === 0) {
        packsPreserved += 1;
        batteryPacks.push({
          id: existingById.id,
          manufacturer: existingById.manufacturer,
          modelName: existingById.modelName,
          chemistry: existingById.chemistry,
          action: 'PRESERVED',
          details: 'Already up to date; no write performed.',
        });
        continue;
      }

      if (!updateExistingDemo) {
        packsPreserved += 1;
        batteryPacks.push({
          id: existingById.id,
          manufacturer: existingById.manufacturer,
          modelName: existingById.modelName,
          chemistry: existingById.chemistry,
          action: 'PRESERVED',
          details: `Existing DEMO record preserved without overwrite (differs on: ${diffs.join(', ')}; pass SEED_UPDATE_EXISTING_DEMO=true to sync).`,
        });
        continue;
      }

      const updated = await client.batteryPack.update({
        where: { id_organizationId: { id: existingById.id, organizationId: organization.id } },
        data: {
          manufacturer: spec.manufacturer,
          modelName: spec.modelName,
          chemistry: spec.chemistry,
          packConfiguration: spec.packConfiguration,
          nominalVoltageV: spec.nominalVoltageV,
          capacityAh: spec.capacityAh,
          energyCapacityKwh: spec.energyCapacityKwh,
          sourceReference: spec.sourceReference,
          isDemo: true,
        },
      });
      packsUpdated += 1;
      batteryPacks.push({
        id: updated.id,
        manufacturer: updated.manufacturer,
        modelName: updated.modelName,
        chemistry: updated.chemistry,
        action: 'UPDATED',
        details: `Synced fields: ${diffs.join(', ')}.`,
      });
      continue;
    }

    // Prevent duplicates when a matching manufacturer + model already exists in the demo organization
    const existingByNaturalKey = await client.batteryPack.findFirst({
      where: {
        organizationId: organization.id,
        manufacturer: spec.manufacturer,
        modelName: spec.modelName,
      },
    });

    if (existingByNaturalKey) {
      if (!existingByNaturalKey.isDemo) {
        throw new Error(
          `Seed guard aborted: operational battery pack "${existingByNaturalKey.manufacturer} / ${existingByNaturalKey.modelName}" (${existingByNaturalKey.id}) conflicts with demo seed fixture.`,
        );
      }
      packsPreserved += 1;
      batteryPacks.push({
        id: existingByNaturalKey.id,
        manufacturer: existingByNaturalKey.manufacturer,
        modelName: existingByNaturalKey.modelName,
        chemistry: existingByNaturalKey.chemistry,
        action: 'PRESERVED',
        details: `Existing DEMO pack with identical manufacturer/model already present under ID ${existingByNaturalKey.id}; skipped creation to prevent duplicates.`,
      });
      continue;
    }

    const created = await client.batteryPack.create({
      data: {
        id: spec.id,
        organizationId: organization.id,
        manufacturer: spec.manufacturer,
        modelName: spec.modelName,
        chemistry: spec.chemistry,
        packConfiguration: spec.packConfiguration,
        nominalVoltageV: spec.nominalVoltageV,
        capacityAh: spec.capacityAh,
        energyCapacityKwh: spec.energyCapacityKwh,
        sourceReference: spec.sourceReference,
        isDemo: true,
      },
    });
    packsCreated += 1;
    batteryPacks.push({
      id: created.id,
      manufacturer: created.manufacturer,
      modelName: created.modelName,
      chemistry: created.chemistry,
      action: 'CREATED',
      details: 'Created synthetic DEMO battery pack record.',
    });
  }

  const managedIds = batteryPacks.map((p) => p.id);

  const [
    additionalDemoPacksPreserved,
    operationalPacksInDemoOrgPreserved,
    operationalOrganizationsUntouched,
    operationalPacksOutsideDemoOrgUntouched,
  ] = await Promise.all([
    client.batteryPack.count({
      where: {
        organizationId: organization.id,
        isDemo: true,
        id: { notIn: managedIds },
      },
    }),
    client.batteryPack.count({
      where: {
        organizationId: organization.id,
        isDemo: false,
      },
    }),
    client.organization.count({
      where: { isDemo: false },
    }),
    client.batteryPack.count({
      where: {
        organizationId: { not: organization.id },
        isDemo: false,
      },
    }),
  ]);

  return {
    organization,
    batteryPacks,
    summary: {
      packsCreated,
      packsUpdated,
      packsPreserved,
      totalManagedDemoPacks: DEMO_BATTERY_PACKS.length,
      additionalDemoPacksPreserved,
      operationalPacksInDemoOrgPreserved,
      operationalOrganizationsUntouched,
      operationalPacksOutsideDemoOrgUntouched,
    },
  };
}

export function formatSeedReport(report: SeedReport): string {
  const lines: string[] = [];
  lines.push('[seed] Demo Environment Seeding Report (Phase D1)');
  lines.push(
    `[seed] Organization: ${report.organization.action} — "${report.organization.name}" (slug: ${report.organization.slug}, id: ${report.organization.id}, isDemo: ${report.organization.isDemo})`,
  );
  if (report.organization.changedFields.length > 0) {
    lines.push(`[seed]   Changes: ${report.organization.changedFields.join('; ')}`);
  }

  lines.push('[seed] Battery Packs:');
  for (const pack of report.batteryPacks) {
    lines.push(
      `[seed]   [${pack.action}] ${pack.id} | ${pack.manufacturer} — ${pack.modelName} (${pack.chemistry ?? 'Unspecified'}) | ${pack.details}`,
    );
  }

  const s = report.summary;
  lines.push(
    `[seed] Summary: created=${s.packsCreated}, updated=${s.packsUpdated}, preserved=${s.packsPreserved} (managed DEMO packs=${s.totalManagedDemoPacks})`,
  );
  lines.push(
    `[seed] Safeguards: additionalDemoPacksPreserved=${s.additionalDemoPacksPreserved}, operationalPacksInDemoOrgPreserved=${s.operationalPacksInDemoOrgPreserved}, operationalOrganizationsUntouched=${s.operationalOrganizationsUntouched}, operationalPacksOutsideDemoOrgUntouched=${s.operationalPacksOutsideDemoOrgUntouched}`,
  );
  return lines.join('\n');
}

async function main() {
  const prisma = new PrismaClient();
  const updateExistingDemo = process.env.SEED_UPDATE_EXISTING_DEMO === 'true';

  try {
    const report = await seedDemoEnvironment(prisma, { updateExistingDemo });
    console.log(formatSeedReport(report));
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((error) => {
    console.error('[seed] Failed to seed demo environment:', error);
    process.exitCode = 1;
  });
}
