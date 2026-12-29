import { z } from 'zod';

function nullableOptionalText(maxLength: number, fieldLabel: string) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      if (value === null) {
        return null;
      }
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine((value) => value === undefined || value === null || value.length <= maxLength, {
      message: `${fieldLabel} must be at most ${maxLength} characters.`,
    });
}

function nullableOptionalPositiveNumber(max: number, fieldLabel: string) {
  return z
    .union([
      z
        .number({ invalid_type_error: `${fieldLabel} must be a valid number.` })
        .finite(`${fieldLabel} must be a finite number.`)
        .positive(`${fieldLabel} must be greater than zero.`)
        .max(max, `${fieldLabel} must be at most ${max}.`),
      z.null(),
      z.undefined(),
    ])
    .optional();
}

export const batteryPackSchema = z.object({
  id: z.string().uuid(),
  manufacturer: z.string().min(1).max(120),
  modelName: z.string().min(1).max(160),
  chemistry: z.string().max(80).nullable(),
  packConfiguration: z.string().max(120).nullable(),
  nominalVoltageV: z.number().positive().nullable(),
  capacityAh: z.number().positive().nullable(),
  energyCapacityKwh: z.number().positive().nullable(),
  sourceReference: z.string().max(2000).nullable(),
  isDemo: z.boolean(),
  createdById: z.string().uuid().nullable().optional(),
  updatedById: z.string().uuid().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const createBatteryPackSchema = z
  .object({
    manufacturer: z
      .string({ required_error: 'Manufacturer is required.' })
      .trim()
      .min(1, 'Manufacturer is required.')
      .max(120, 'Manufacturer must be at most 120 characters.'),
    modelName: z
      .string({ required_error: 'Model name is required.' })
      .trim()
      .min(1, 'Model name is required.')
      .max(160, 'Model name must be at most 160 characters.'),
    chemistry: nullableOptionalText(80, 'Battery chemistry'),
    packConfiguration: nullableOptionalText(120, 'Pack configuration'),
    nominalVoltageV: nullableOptionalPositiveNumber(5000, 'Nominal voltage (V)'),
    capacityAh: nullableOptionalPositiveNumber(100000, 'Capacity (Ah)'),
    energyCapacityKwh: nullableOptionalPositiveNumber(100000, 'Energy capacity (kWh)'),
    sourceReference: nullableOptionalText(2000, 'Source or reference'),
    isDemo: z.boolean().optional().default(false),
  })
  .strict();

export const updateBatteryPackSchema = z
  .object({
    manufacturer: z
      .string()
      .trim()
      .min(1, 'Manufacturer cannot be empty.')
      .max(120, 'Manufacturer must be at most 120 characters.')
      .optional(),
    modelName: z
      .string()
      .trim()
      .min(1, 'Model name cannot be empty.')
      .max(160, 'Model name must be at most 160 characters.')
      .optional(),
    chemistry: nullableOptionalText(80, 'Battery chemistry'),
    packConfiguration: nullableOptionalText(120, 'Pack configuration'),
    nominalVoltageV: nullableOptionalPositiveNumber(5000, 'Nominal voltage (V)'),
    capacityAh: nullableOptionalPositiveNumber(100000, 'Capacity (Ah)'),
    energyCapacityKwh: nullableOptionalPositiveNumber(100000, 'Energy capacity (kWh)'),
    sourceReference: nullableOptionalText(2000, 'Source or reference'),
    isDemo: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field must be provided to update a battery pack.',
  });

export const batteryIdParamSchema = z.object({
  id: z.string().uuid('Battery ID must be a valid UUID.'),
});

export const listBatteriesQuerySchema = z.object({
  search: z
    .union([z.string(), z.undefined()])
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      const trimmed = value.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    })
    .refine((value) => value === undefined || value.length <= 120, {
      message: 'Search query must be at most 120 characters.',
    }),
});

export const batteryListResponseSchema = z.object({
  items: z.array(batteryPackSchema),
  total: z.number().int().nonnegative(),
});

export type BatteryPack = z.infer<typeof batteryPackSchema>;
export type CreateBatteryPackInput = z.input<typeof createBatteryPackSchema>;
export type CreateBatteryPackData = z.output<typeof createBatteryPackSchema>;
export type UpdateBatteryPackInput = z.input<typeof updateBatteryPackSchema>;
export type UpdateBatteryPackData = z.output<typeof updateBatteryPackSchema>;
export type BatteryListResponse = z.infer<typeof batteryListResponseSchema>;
