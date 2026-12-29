import {
  apiErrorResponseSchema,
  markAllReadResponseSchema,
  notificationItemSchema,
  notificationListResponseSchema,
  notificationPreferencesSchema,
  notificationTargetAccessSchema,
  unreadCountResponseSchema,
  type MarkAllReadResponse,
  type NotificationCategory,
  type NotificationItem,
  type NotificationListResponse,
  type NotificationPreferences,
  type NotificationReadFilter,
  type NotificationTargetAccessResponse,
  type UnreadCountResponse,
  type UpdateNotificationPreferencesInput,
} from '@battery-teardown/shared';

import { ApiClientError } from './batteries';

async function parseError(response: Response): Promise<ApiClientError> {
  try {
    const raw: unknown = await response.json();
    const parsed = apiErrorResponseSchema.safeParse(raw);
    if (parsed.success) {
      return new ApiClientError(
        response.status,
        parsed.data.error.code,
        parsed.data.error.message,
        parsed.data.error.details ?? [],
      );
    }
  } catch {
    // Fallback below
  }
  return new ApiClientError(
    response.status,
    'HTTP_ERROR',
    `Request failed with status ${response.status}.`,
  );
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the API server. Ensure the backend is running.',
    );
  }

  if (!response.ok) {
    throw await parseError(response);
  }

  return (await response.json()) as T;
}

export interface ListNotificationsOptions {
  page?: number;
  pageSize?: number;
  status?: NotificationReadFilter;
  category?: NotificationCategory;
  includeDismissed?: boolean;
}

export async function listNotifications(
  options: ListNotificationsOptions = {},
  signal?: AbortSignal,
): Promise<NotificationListResponse> {
  const params = new URLSearchParams();
  if (options.page !== undefined) params.set('page', String(options.page));
  if (options.pageSize !== undefined) params.set('pageSize', String(options.pageSize));
  if (options.status) params.set('status', options.status);
  if (options.category) params.set('category', options.category);
  if (options.includeDismissed) params.set('includeDismissed', 'true');
  const qs = params.toString();
  const data = await requestJson<unknown>(`/api/notifications${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
  return notificationListResponseSchema.parse(data);
}

export async function fetchUnreadCount(signal?: AbortSignal): Promise<UnreadCountResponse> {
  const data = await requestJson<unknown>('/api/notifications/unread-count', {
    method: 'GET',
    signal,
  });
  return unreadCountResponseSchema.parse(data);
}

export async function markNotificationRead(id: string): Promise<NotificationItem> {
  const data = await requestJson<unknown>(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  });
  return notificationItemSchema.parse(data);
}

export async function dismissNotification(id: string): Promise<NotificationItem> {
  const data = await requestJson<unknown>(`/api/notifications/${encodeURIComponent(id)}/dismiss`, {
    method: 'PATCH',
  });
  return notificationItemSchema.parse(data);
}

export async function markAllNotificationsRead(
  category?: NotificationCategory,
): Promise<MarkAllReadResponse> {
  const data = await requestJson<unknown>('/api/notifications/read-all', {
    method: 'POST',
    body: JSON.stringify(category ? { category } : {}),
  });
  return markAllReadResponseSchema.parse(data);
}

export async function checkNotificationTarget(
  id: string,
): Promise<NotificationTargetAccessResponse> {
  const data = await requestJson<unknown>(`/api/notifications/${encodeURIComponent(id)}/target`, {
    method: 'GET',
  });
  return notificationTargetAccessSchema.parse(data);
}

export async function getNotificationPreferences(
  signal?: AbortSignal,
): Promise<NotificationPreferences> {
  const data = await requestJson<unknown>('/api/notifications/preferences', {
    method: 'GET',
    signal,
  });
  return notificationPreferencesSchema.parse(data);
}

export async function updateNotificationPreferences(
  input: UpdateNotificationPreferencesInput,
): Promise<NotificationPreferences> {
  const data = await requestJson<unknown>('/api/notifications/preferences', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return notificationPreferencesSchema.parse(data);
}
