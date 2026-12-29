import { z } from 'zod';

export const NOTIFICATION_CATEGORIES = [
  'INCIDENT',
  'PROCEDURE',
  'TEARDOWN_SESSION',
  'ORGANIZATION',
] as const;

export const notificationCategorySchema = z.enum(NOTIFICATION_CATEGORIES);
export type NotificationCategory = z.infer<typeof notificationCategorySchema>;

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  INCIDENT: 'Incidents',
  PROCEDURE: 'Procedures',
  TEARDOWN_SESSION: 'Teardown Sessions',
  ORGANIZATION: 'Organizations',
};

export const NOTIFICATION_EVENT_TYPES = [
  'INCIDENT_ASSIGNED',
  'INCIDENT_REASSIGNED',
  'PROCEDURE_SUBMITTED',
  'PROCEDURE_APPROVED',
  'PROCEDURE_REJECTED',
  'SESSION_ASSIGNED',
  'SESSION_REASSIGNED',
  'SESSION_STATUS_CHANGED',
  'ORGANIZATION_INVITATION_RECEIVED',
] as const;

export const notificationEventTypeSchema = z.enum(NOTIFICATION_EVENT_TYPES);
export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;

export const NOTIFICATION_EVENT_LABELS: Record<NotificationEventType, string> = {
  INCIDENT_ASSIGNED: 'Incident assigned',
  INCIDENT_REASSIGNED: 'Incident reassigned',
  PROCEDURE_SUBMITTED: 'Procedure submitted for review',
  PROCEDURE_APPROVED: 'Procedure approved',
  PROCEDURE_REJECTED: 'Procedure rejected',
  SESSION_ASSIGNED: 'Teardown session assigned',
  SESSION_REASSIGNED: 'Teardown session reassigned',
  SESSION_STATUS_CHANGED: 'Session status changed',
  ORGANIZATION_INVITATION_RECEIVED: 'Organization invitation',
};

export const NOTIFICATION_RESOURCE_TYPES = [
  'INCIDENT',
  'PROCEDURE',
  'PROCEDURE_VERSION',
  'TEARDOWN_SESSION',
  'ORGANIZATION_INVITATION',
] as const;

export const notificationResourceTypeSchema = z.enum(NOTIFICATION_RESOURCE_TYPES);
export type NotificationResourceType = z.infer<typeof notificationResourceTypeSchema>;

export const NOTIFICATION_READ_FILTERS = ['ALL', 'UNREAD', 'READ'] as const;
export const notificationReadFilterSchema = z.enum(NOTIFICATION_READ_FILTERS);
export type NotificationReadFilter = z.infer<typeof notificationReadFilterSchema>;

export const notificationItemSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  recipientUserId: z.string().uuid(),
  category: notificationCategorySchema,
  eventType: notificationEventTypeSchema,
  title: z.string(),
  message: z.string(),
  resourceType: notificationResourceTypeSchema.nullable(),
  resourceId: z.string().uuid().nullable(),
  readAt: z.string().datetime().nullable(),
  dismissedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const notificationListResponseSchema = z.object({
  items: z.array(notificationItemSchema),
  total: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  hasMore: z.boolean(),
});

export const unreadCountResponseSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});

export const markAllReadSchema = z
  .object({
    category: notificationCategorySchema.optional(),
  })
  .strict();

export const markAllReadResponseSchema = z.object({
  updatedCount: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
});

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
  status: notificationReadFilterSchema.optional().default('ALL'),
  category: notificationCategorySchema.optional(),
  includeDismissed: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional()
    .default(false),
});

export const notificationIdParamSchema = z.object({
  id: z.string().uuid('Notification ID must be a valid UUID.'),
});

export const notificationPreferencesSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
  inAppEnabled: z.boolean(),
  incidentAssigned: z.boolean(),
  procedureSubmitted: z.boolean(),
  procedureReviewed: z.boolean(),
  sessionAssigned: z.boolean(),
  sessionStatusChanged: z.boolean(),
  organizationInvitation: z.boolean(),
  updatedAt: z.string().datetime().nullable(),
});

export const updateNotificationPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    incidentAssigned: z.boolean().optional(),
    procedureSubmitted: z.boolean().optional(),
    procedureReviewed: z.boolean().optional(),
    sessionAssigned: z.boolean().optional(),
    sessionStatusChanged: z.boolean().optional(),
    organizationInvitation: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.inAppEnabled !== undefined ||
      data.incidentAssigned !== undefined ||
      data.procedureSubmitted !== undefined ||
      data.procedureReviewed !== undefined ||
      data.sessionAssigned !== undefined ||
      data.sessionStatusChanged !== undefined ||
      data.organizationInvitation !== undefined,
    { message: 'Provide at least one notification preference to update.' },
  );

export const NOTIFICATION_TARGET_REASONS = [
  'OK',
  'FORBIDDEN',
  'NOT_FOUND',
  'ARCHIVED',
  'EXPIRED',
  'REVOKED',
  'NO_TARGET',
] as const;

export const notificationTargetReasonSchema = z.enum(NOTIFICATION_TARGET_REASONS);
export type NotificationTargetReason = z.infer<typeof notificationTargetReasonSchema>;

export const notificationTargetAccessSchema = z.object({
  accessible: z.boolean(),
  reason: notificationTargetReasonSchema,
  message: z.string(),
  route: z.enum(['incidents', 'procedures', 'teardown-sessions', 'settings']).nullable(),
  resourceType: notificationResourceTypeSchema.nullable(),
  resourceId: z.string().uuid().nullable(),
  isArchived: z.boolean().optional(),
});

export type NotificationItem = z.infer<typeof notificationItemSchema>;
export type NotificationListResponse = z.infer<typeof notificationListResponseSchema>;
export type UnreadCountResponse = z.infer<typeof unreadCountResponseSchema>;
export type MarkAllReadInput = z.input<typeof markAllReadSchema>;
export type MarkAllReadResponse = z.infer<typeof markAllReadResponseSchema>;
export type ListNotificationsQuery = z.output<typeof listNotificationsQuerySchema>;
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export type UpdateNotificationPreferencesInput = z.input<
  typeof updateNotificationPreferencesSchema
>;
export type UpdateNotificationPreferencesData = z.output<
  typeof updateNotificationPreferencesSchema
>;
export type NotificationTargetAccessResponse = z.infer<typeof notificationTargetAccessSchema>;
