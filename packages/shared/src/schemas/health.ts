import { z } from 'zod';

export const healthStatusSchema = z.enum(['ok', 'degraded']);
export const dependencyCheckStatusSchema = z.enum(['ok', 'error']);

export const healthResponseSchema = z.object({
  status: healthStatusSchema,
  service: z.string().min(1),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative(),
});

export const readinessResponseSchema = healthResponseSchema.extend({
  checks: z.object({
    database: dependencyCheckStatusSchema,
    storage: dependencyCheckStatusSchema,
  }),
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;
export type DependencyCheckStatus = z.infer<typeof dependencyCheckStatusSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
