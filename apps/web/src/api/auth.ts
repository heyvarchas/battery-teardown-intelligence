import {
  apiErrorResponseSchema,
  auditLogListResponseSchema,
  authSessionResponseSchema,
  publicUserSchema,
  userListResponseSchema,
  type AuditLogListResponse,
  type AuthSessionResponse,
  type LoginInput,
  type PublicUser,
  type RegisterInput,
  type Role,
  type UserListResponse,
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

async function requestAuthJson<T>(url: string, init?: RequestInit): Promise<T> {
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

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function fetchCurrentSession(
  signal?: AbortSignal,
): Promise<AuthSessionResponse | null> {
  try {
    const data = await requestAuthJson<unknown>('/api/auth/me', { method: 'GET', signal });
    return authSessionResponseSchema.parse(data);
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function registerAccount(input: RegisterInput): Promise<AuthSessionResponse> {
  const data = await requestAuthJson<unknown>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return authSessionResponseSchema.parse(data);
}

export async function loginAccount(input: LoginInput): Promise<AuthSessionResponse> {
  const data = await requestAuthJson<unknown>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return authSessionResponseSchema.parse(data);
}

export async function logoutAccount(): Promise<void> {
  await requestAuthJson<void>('/api/auth/logout', { method: 'POST' });
}

export async function listUsers(signal?: AbortSignal): Promise<UserListResponse> {
  const data = await requestAuthJson<unknown>('/api/admin/users', { method: 'GET', signal });
  return userListResponseSchema.parse(data);
}

export async function updateUserRoles(userId: string, roles: Role[]): Promise<PublicUser> {
  const data = await requestAuthJson<unknown>(
    `/api/admin/users/${encodeURIComponent(userId)}/roles`,
    {
      method: 'PATCH',
      body: JSON.stringify({ roles }),
    },
  );
  return publicUserSchema.parse(data);
}

export async function updateUserStatus(userId: string, isActive: boolean): Promise<PublicUser> {
  const data = await requestAuthJson<unknown>(
    `/api/admin/users/${encodeURIComponent(userId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    },
  );
  return publicUserSchema.parse(data);
}

export async function listAuditLogs(
  limit = 25,
  signal?: AbortSignal,
): Promise<AuditLogListResponse> {
  const data = await requestAuthJson<unknown>(`/api/admin/audit-logs?limit=${limit}`, {
    method: 'GET',
    signal,
  });
  return auditLogListResponseSchema.parse(data);
}
