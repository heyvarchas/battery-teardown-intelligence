import {
  analyticsFilterQuerySchema,
  analyticsOverviewSchema,
  batteryAnalyticsSchema,
  evidenceAnalyticsSchema,
  incidentAnalyticsSchema,
  operatorAnalyticsSchema,
  procedureAnalyticsSchema,
  sessionAnalyticsSchema,
  timeSeriesAnalyticsSchema,
} from '@battery-teardown/shared';
import { Router, type Request } from 'express';

import { requireAuth, requirePermission } from '../middleware/auth.js';
import {
  normalizeAnalyticsFilters,
  type AnalyticsRepository,
  type NormalizedAnalyticsFilters,
} from '../repositories/analyticsRepository.js';

export interface AnalyticsRouterOptions {
  analyticsRepository: AnalyticsRepository;
  now?: () => Date;
}

function parseAnalyticsFilters(req: Request): NormalizedAnalyticsFilters {
  const orgId = req.auth!.activeOrganizationId!;
  const q = req.query;
  const parsed = analyticsFilterQuerySchema.parse({
    dataScope: typeof q.dataScope === 'string' ? q.dataScope : undefined,
    from: typeof q.from === 'string' ? q.from : undefined,
    to: typeof q.to === 'string' ? q.to : undefined,
    manufacturer: typeof q.manufacturer === 'string' ? q.manufacturer : undefined,
    modelName: typeof q.modelName === 'string' ? q.modelName : undefined,
    chemistry: typeof q.chemistry === 'string' ? q.chemistry : undefined,
    sessionStatus: typeof q.sessionStatus === 'string' ? q.sessionStatus : undefined,
    incidentSeverity: typeof q.incidentSeverity === 'string' ? q.incidentSeverity : undefined,
    incidentClassification:
      typeof q.incidentClassification === 'string' ? q.incidentClassification : undefined,
    procedureId: typeof q.procedureId === 'string' ? q.procedureId : undefined,
    granularity: typeof q.granularity === 'string' ? q.granularity : undefined,
  });
  return normalizeAnalyticsFilters(orgId, parsed);
}

export function createAnalyticsRouter(options: AnalyticsRouterOptions): Router {
  const router = Router();
  const { analyticsRepository } = options;
  const getNow = options.now ?? (() => new Date());

  // Enforce backend RBAC across all organization-wide operational analytics endpoints
  router.use(requireAuth, requirePermission('analytics:read'));

  router.get('/overview', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getOverview(filters, getNow());
    res.status(200).json(analyticsOverviewSchema.parse(result));
  });

  router.get('/batteries', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getBatteryAnalytics(filters);
    res.status(200).json(batteryAnalyticsSchema.parse(result));
  });

  router.get('/sessions', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getSessionAnalytics(filters);
    res.status(200).json(sessionAnalyticsSchema.parse(result));
  });

  router.get('/incidents', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getIncidentAnalytics(filters);
    res.status(200).json(incidentAnalyticsSchema.parse(result));
  });

  router.get('/procedures', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getProcedureAnalytics(filters);
    res.status(200).json(procedureAnalyticsSchema.parse(result));
  });

  router.get('/evidence', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getEvidenceAnalytics(filters);
    res.status(200).json(evidenceAnalyticsSchema.parse(result));
  });

  router.get('/operators', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getOperatorAnalytics(filters);
    res.status(200).json(operatorAnalyticsSchema.parse(result));
  });

  router.get('/timeseries', async (req, res) => {
    const filters = parseAnalyticsFilters(req);
    const result = await analyticsRepository.getTimeSeriesAnalytics(filters);
    res.status(200).json(timeSeriesAnalyticsSchema.parse(result));
  });

  return router;
}
