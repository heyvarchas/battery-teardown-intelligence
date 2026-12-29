import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PrismaClient } from '@prisma/client';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, '../../../.env');

if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const prisma = new PrismaClient();

export const DEFAULT_DEMO_ORGANIZATION = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'DEMO — Default Workspace',
  slug: 'demo-workspace',
  description:
    'Initial synthetic demonstration workspace created for single-organization migration and local development.',
  status: 'ACTIVE' as const,
  isDemo: true,
};

/**
 * Synthetic demonstration battery pack records.
 * Clearly identified as DEMO data; never represents real OEM specifications.
 */
const DEMO_BATTERY_PACKS = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    organizationId: DEFAULT_DEMO_ORGANIZATION.id,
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
    organizationId: DEFAULT_DEMO_ORGANIZATION.id,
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
    organizationId: DEFAULT_DEMO_ORGANIZATION.id,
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
] as const;

async function main() {
  await prisma.organization.upsert({
    where: { id: DEFAULT_DEMO_ORGANIZATION.id },
    update: {
      name: DEFAULT_DEMO_ORGANIZATION.name,
      description: DEFAULT_DEMO_ORGANIZATION.description,
      isDemo: DEFAULT_DEMO_ORGANIZATION.isDemo,
    },
    create: DEFAULT_DEMO_ORGANIZATION,
  });

  for (const pack of DEMO_BATTERY_PACKS) {
    await prisma.batteryPack.upsert({
      where: { id: pack.id },
      update: {
        manufacturer: pack.manufacturer,
        modelName: pack.modelName,
        chemistry: pack.chemistry,
        packConfiguration: pack.packConfiguration,
        nominalVoltageV: pack.nominalVoltageV,
        capacityAh: pack.capacityAh,
        energyCapacityKwh: pack.energyCapacityKwh,
        sourceReference: pack.sourceReference,
        isDemo: pack.isDemo,
      },
      create: pack,
    });
  }

  console.log(
    `[seed] Upserted DEMO workspace (${DEFAULT_DEMO_ORGANIZATION.slug}) and ${DEMO_BATTERY_PACKS.length} synthetic DEMO battery pack records.`,
  );
}

main()
  .catch((error) => {
    console.error('[seed] Failed to seed database:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
