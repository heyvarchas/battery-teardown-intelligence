import crypto from 'node:crypto';

import type { RequestHandler } from 'express';

import { logger } from '../observability/logger.js';
import type { MetricsRegistry } from '../observability/metrics.js';

const REQUEST_ID_PATTERN = /^[a-zA-Z0-9._-]{8,64}$/;

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
  }
}

export function createObservabilityMiddleware(metrics: MetricsRegistry): RequestHandler {
  return (req, res, next) => {
    const incomingId = req.get('x-request-id')?.trim();
    const requestId =
      incomingId && REQUEST_ID_PATTERN.test(incomingId) ? incomingId : crypto.randomUUID();

    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const roundedDuration = Math.round(durationMs * 100) / 100;
      metrics.recordRequest(res.statusCode, roundedDuration);

      const logPayload = {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: roundedDuration,
        ...(req.auth?.user.id ? { actorUserId: req.auth.user.id } : {}),
        ...(req.auth?.activeOrganizationId
          ? { organizationId: req.auth.activeOrganizationId }
          : {}),
      };

      if (res.statusCode >= 500) {
        logger.error('http.request.completed', logPayload);
      } else if (res.statusCode >= 400) {
        logger.warn('http.request.completed', logPayload);
      } else {
        logger.info('http.request.completed', logPayload);
      }
    });

    next();
  };
}
