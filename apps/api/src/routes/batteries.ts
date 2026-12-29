import {
  batteryIdParamSchema,
  batteryListResponseSchema,
  createBatteryPackSchema,
  listBatteriesQuerySchema,
  updateBatteryPackSchema,
} from '@battery-teardown/shared';
import { Router } from 'express';

import { requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuditRepository } from '../repositories/authRepository.js';
import type { BatteryRepository } from '../repositories/batteryRepository.js';

export function createBatteriesRouter(
  repository: BatteryRepository,
  auditRepository: AuditRepository,
): Router {
  const router = Router();

  router.get('/', requireAuth, requirePermission('batteries:read'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const query = listBatteriesQuerySchema.parse({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });

    const items = await repository.list(orgId, query.search);
    const payload = batteryListResponseSchema.parse({
      items,
      total: items.length,
    });

    res.status(200).json(payload);
  });

  router.get('/:id', requireAuth, requirePermission('batteries:read'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = batteryIdParamSchema.parse(req.params);
    const battery = await repository.findById(orgId, id);

    if (!battery) {
      throw new AppError(404, 'NOT_FOUND', `Battery pack "${id}" was not found.`);
    }

    res.status(200).json(battery);
  });

  router.post('/', requireAuth, requirePermission('batteries:write'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const data = createBatteryPackSchema.parse(req.body);
    const actorUserId = req.auth!.user.id;
    const created = await repository.create(orgId, data, actorUserId);

    await auditRepository.record({
      organizationId: orgId,
      actorUserId,
      action: 'battery.created',
      resourceType: 'battery_pack',
      resourceId: created.id,
      metadata: {
        manufacturer: created.manufacturer,
        modelName: created.modelName,
        isDemo: created.isDemo,
      },
    });

    res.status(201).json(created);
  });

  router.patch('/:id', requireAuth, requirePermission('batteries:write'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = batteryIdParamSchema.parse(req.params);
    const data = updateBatteryPackSchema.parse(req.body);
    const actorUserId = req.auth!.user.id;
    const updated = await repository.update(orgId, id, data, actorUserId);

    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', `Battery pack "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId,
      action: 'battery.updated',
      resourceType: 'battery_pack',
      resourceId: updated.id,
      metadata: {
        updatedFields: Object.keys(data),
      },
    });

    res.status(200).json(updated);
  });

  router.delete('/:id', requireAuth, requirePermission('batteries:write'), async (req, res) => {
    const orgId = req.auth!.activeOrganizationId!;
    const { id } = batteryIdParamSchema.parse(req.params);
    const actorUserId = req.auth!.user.id;
    const deleted = await repository.delete(orgId, id);

    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', `Battery pack "${id}" was not found.`);
    }

    await auditRepository.record({
      organizationId: orgId,
      actorUserId,
      action: 'battery.deleted',
      resourceType: 'battery_pack',
      resourceId: id,
    });

    res.status(204).send();
  });

  return router;
}
