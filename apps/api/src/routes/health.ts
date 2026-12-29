import fs from 'node:fs';
import fsp from 'node:fs/promises';

import {
  healthResponseSchema,
  readinessResponseSchema,
  type HealthResponse,
  type ReadinessResponse,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { logger } from '../observability/logger.js';

export interface HealthRouterOptions {
  checkDatabase?: () => Promise<boolean>;
  checkStorage?: () => Promise<boolean>;
}

async function defaultDatabaseCheck(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (err) {
    logger.warn('readiness.database_check_failed', { error: err });
    return false;
  }
}

async function defaultStorageCheck(): Promise<boolean> {
  try {
    await fsp.mkdir(env.evidenceStorageDir, { recursive: true, mode: 0o700 });
    await fsp.access(env.evidenceStorageDir, fs.constants.R_OK | fs.constants.W_OK);
    return true;
  } catch (err) {
    logger.warn('readiness.storage_check_failed', { error: err });
    return false;
  }
}

export function createHealthRouter(options: HealthRouterOptions = {}): Router {
  const router = Router();
  const checkDatabase = options.checkDatabase ?? defaultDatabaseCheck;
  const checkStorage = options.checkStorage ?? defaultStorageCheck;

  const sendLiveness = (_req: unknown, res: Parameters<Parameters<Router['get']>[1]>[1]) => {
    const payload: HealthResponse = healthResponseSchema.parse({
      status: 'ok',
      service: env.appName,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(payload);
  };

  router.get('/', sendLiveness);
  router.get('/live', sendLiveness);

  router.get('/ready', async (_req, res) => {
    const [dbOk, storageOk] = await Promise.all([
      checkDatabase().catch(() => false),
      checkStorage().catch(() => false),
    ]);

    const ready = dbOk && storageOk;
    const payload: ReadinessResponse = readinessResponseSchema.parse({
      status: ready ? 'ok' : 'degraded',
      service: env.appName,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      checks: {
        database: dbOk ? 'ok' : 'error',
        storage: storageOk ? 'ok' : 'error',
      },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(ready ? 200 : 503).json(payload);
  });

  return router;
}

export const healthRouter = createHealthRouter();
