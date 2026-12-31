import { z } from 'zod';

export const ANALYTICS_DATA_SCOPES = ['OPERATIONAL', 'DEMO', 'ALL'] as const;
export const analyticsDataScopeSchema = z.enum(ANALYTICS_DATA_SCOPES);
export type AnalyticsDataScope = z.infer<typeof analyticsDataScopeSchema>;
