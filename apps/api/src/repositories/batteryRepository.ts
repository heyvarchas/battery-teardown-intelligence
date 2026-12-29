import type {
  BatteryPack,
  CreateBatteryPackData,
  UpdateBatteryPackData,
} from '@battery-teardown/shared';
import { Prisma, type BatteryPack as PrismaBatteryPack } from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface BatteryRepository {
  list(organizationId: string, search?: string): Promise<BatteryPack[]>;
  findById(organizationId: string, id: string): Promise<BatteryPack | null>;
  create(
    organizationId: string,
    data: CreateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack>;
  update(
    organizationId: string,
    id: string,
    data: UpdateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack | null>;
  delete(organizationId: string, id: string): Promise<boolean>;
}

function serializeBatteryPack(record: PrismaBatteryPack): BatteryPack {
  return {
    id: record.id,
    manufacturer: record.manufacturer,
    modelName: record.modelName,
    chemistry: record.chemistry,
    packConfiguration: record.packConfiguration,
    nominalVoltageV: record.nominalVoltageV,
    capacityAh: record.capacityAh,
    energyCapacityKwh: record.energyCapacityKwh,
    sourceReference: record.sourceReference,
    isDemo: record.isDemo,
    createdById: record.createdById,
    updatedById: record.updatedById,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function isRecordNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

export class PrismaBatteryRepository implements BatteryRepository {
  async list(organizationId: string, search?: string): Promise<BatteryPack[]> {
    const where: Prisma.BatteryPackWhereInput = {
      organizationId,
      ...(search
        ? {
            OR: [
              { manufacturer: { contains: search, mode: 'insensitive' } },
              { modelName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const rows = await prisma.batteryPack.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { manufacturer: 'asc' }],
    });

    return rows.map(serializeBatteryPack);
  }

  async findById(organizationId: string, id: string): Promise<BatteryPack | null> {
    const row = await prisma.batteryPack.findFirst({ where: { id, organizationId } });
    return row ? serializeBatteryPack(row) : null;
  }

  async create(
    organizationId: string,
    data: CreateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack> {
    const row = await prisma.batteryPack.create({
      data: {
        organizationId,
        manufacturer: data.manufacturer,
        modelName: data.modelName,
        chemistry: data.chemistry ?? null,
        packConfiguration: data.packConfiguration ?? null,
        nominalVoltageV: data.nominalVoltageV ?? null,
        capacityAh: data.capacityAh ?? null,
        energyCapacityKwh: data.energyCapacityKwh ?? null,
        sourceReference: data.sourceReference ?? null,
        isDemo: data.isDemo ?? false,
        createdById: actorUserId ?? null,
        updatedById: actorUserId ?? null,
      },
    });

    return serializeBatteryPack(row);
  }

  async update(
    organizationId: string,
    id: string,
    data: UpdateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack | null> {
    const existing = await prisma.batteryPack.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!existing) {
      return null;
    }

    const updateData: Prisma.BatteryPackUpdateInput = {};

    if (data.manufacturer !== undefined) updateData.manufacturer = data.manufacturer;
    if (data.modelName !== undefined) updateData.modelName = data.modelName;
    if (data.chemistry !== undefined) updateData.chemistry = data.chemistry;
    if (data.packConfiguration !== undefined) updateData.packConfiguration = data.packConfiguration;
    if (data.nominalVoltageV !== undefined) updateData.nominalVoltageV = data.nominalVoltageV;
    if (data.capacityAh !== undefined) updateData.capacityAh = data.capacityAh;
    if (data.energyCapacityKwh !== undefined) updateData.energyCapacityKwh = data.energyCapacityKwh;
    if (data.sourceReference !== undefined) updateData.sourceReference = data.sourceReference;
    if (data.isDemo !== undefined) updateData.isDemo = data.isDemo;
    if (actorUserId !== undefined) {
      updateData.updatedBy = actorUserId ? { connect: { id: actorUserId } } : { disconnect: true };
    }

    try {
      const row = await prisma.batteryPack.update({
        where: { id_organizationId: { id, organizationId } },
        data: updateData,
      });
      return serializeBatteryPack(row);
    } catch (error) {
      if (isRecordNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async delete(organizationId: string, id: string): Promise<boolean> {
    try {
      await prisma.batteryPack.delete({
        where: { id_organizationId: { id, organizationId } },
      });
      return true;
    } catch (error) {
      if (isRecordNotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }
}

export const defaultBatteryRepository = new PrismaBatteryRepository();
