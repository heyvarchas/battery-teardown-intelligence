import { healthResponseSchema, type HealthResponse } from '@battery-teardown/shared';
import { Router } from 'express';

import { env } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  const payload: HealthResponse = healthResponseSchema.parse({
    status: 'ok',
    service: env.appName,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });

  res.status(200).json(payload);
});
