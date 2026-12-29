import {
  auditLogListResponseSchema,
  organizationIdParamSchema,
  organizationSummarySchema,
  platformOrganizationListResponseSchema,
  suspendOrganizationSchema,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { MetricsRegistry } from '../observability/metrics.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type { OrganizationRepository } from '../repositories/organizationRepository.js';

export interface PlatformRouterOptions {
  organizationRepository: OrganizationRepository;
  auditRepository: AuditRepository;
  metrics?: MetricsRegistry;
  now?: () => Date;
}

export function createPlatformRouter(options: PlatformRouterOptions): Router {
  const router = Router();
  const { organizationRepository, auditRepository, metrics } = options;
  const getNow = options.now ?? (() => new Date());

  // Platform administration is strictly separated from organization-level operational permissions
  router.use(requireAuth, requirePlatformAdmin);

  // View high-level organization metadata (no tenant operational data exposed)
  router.get('/organizations', async (_req, res) => {
    const items = await organizationRepository.listAllForPlatform();
    const payload = platformOrganizationListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  // Suspend an organization (blocks operational access across sessions immediately)
  router.post('/organizations/:id/suspend', async (req, res) => {
    const { id } = organizationIdParamSchema.parse(req.params);
    const { reason } = suspendOrganizationSchema.parse(req.body);
    const actor = req.auth!.user;

    const existing = await organizationRepository.findById(id);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }
    if (existing.status === 'SUSPENDED') {
      throw new AppError(409, 'ALREADY_SUSPENDED', 'Organization is already suspended.');
    }

    const updated = await organizationRepository.setOrganizationStatus({
      organizationId: id,
      status: 'SUSPENDED',
      actorUserId: actor.id,
      timestamp: getNow(),
      reason,
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: null,
      actorUserId: actor.id,
      action: 'platform.organization_suspended',
      resourceType: 'organization',
      resourceId: id,
      metadata: { reason },
    });

    res.status(200).json(organizationSummarySchema.parse(updated));
  });

  // Reactivate a suspended organization
  router.post('/organizations/:id/reactivate', async (req, res) => {
    const { id } = organizationIdParamSchema.parse(req.params);
    const actor = req.auth!.user;

    const existing = await organizationRepository.findById(id);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }
    if (existing.status === 'ACTIVE') {
      throw new AppError(409, 'ALREADY_ACTIVE', 'Organization is already active.');
    }

    const updated = await organizationRepository.setOrganizationStatus({
      organizationId: id,
      status: 'ACTIVE',
      actorUserId: actor.id,
      timestamp: getNow(),
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Organization "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: null,
      actorUserId: actor.id,
      action: 'platform.organization_reactivated',
      resourceType: 'organization',
      resourceId: id,
    });

    res.status(200).json(organizationSummarySchema.parse(updated));
  });

  // Operational request/error/security metrics (Platform Admin only, no tenant data or secrets)
  router.get('/metrics', (_req, res) => {
    res.status(200).json(
      metrics?.snapshot() ?? {
        startedAt: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        requestsTotal: 0,
        status2xx: 0,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        authFailuresTotal: 0,
        rateLimitedTotal: 0,
        csrfBlockedTotal: 0,
        averageDurationMs: 0,
      },
    );
  });

  // Platform-level audit logs only (never leaks tenant-private operational audit logs)
  router.get('/audit-logs', async (req, res) => {
    const rawLimit =
      typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
    const items = await auditRepository.listRecent({ platformOnly: true, limit });
    const payload = auditLogListResponseSchema.parse({
      items,
      total: items.length,
    });
    res.status(200).json(payload);
  });

  return router;
}
