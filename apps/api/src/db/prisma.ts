import { PrismaClient } from '@prisma/client';

import { env } from '../config/env.js';

const globalForPrisma = globalThis as typeof globalThis & {
  __btiPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.__btiPrisma ??
  new PrismaClient({
    log: env.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.nodeEnv !== 'production') {
  globalForPrisma.__btiPrisma = prisma;
}
