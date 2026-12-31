import {
  apiErrorResponseSchema,
  sessionHistoryResponseSchema,
  sessionObservationSchema,
  sessionOperatorsResponseSchema,
  teardownSessionDetailSchema,
  teardownSessionListResponseSchema,
  type CreateSessionObservationInput,
  type CreateTeardownSessionInput,
  type SessionHistoryResponse,
  type SessionObservation,
  type SessionOperatorsResponse,
  type TeardownSessionDetail,
  type TeardownSessionListResponse,
  type TeardownSessionStatus,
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

export async function listSessions(
  params?: { search?: string; status?: TeardownSessionStatus },
  signal?: AbortSignal,
): Promise<TeardownSessionListResponse> {
  const qs = new URLSearchParams();
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.status) qs.set('status', params.status);
  const query = qs.toString();
  const data = await requestJson<unknown>(query ? `/api/sessions?${query}` : '/api/sessions', {
    method: 'GET',
    signal,
  });
  return teardownSessionListResponseSchema.parse(data);
}

export async function listAssignableOperators(
  signal?: AbortSignal,
): Promise<SessionOperatorsResponse> {
  const data = await requestJson<unknown>('/api/sessions/operators', { method: 'GET', signal });
  return sessionOperatorsResponseSchema.parse(data);
}

export async function getSession(id: string, signal?: AbortSignal): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function getSessionHistory(
  id: string,
  signal?: AbortSignal,
): Promise<SessionHistoryResponse> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/history`, {
    method: 'GET',
    signal,
  });
  return sessionHistoryResponseSchema.parse(data);
}

export async function createSession(
  input: CreateTeardownSessionInput,
): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function startSession(id: string, notes?: string): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/start`, {
    method: 'POST',
    body: JSON.stringify(notes ? { notes } : {}),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function pauseSession(id: string, notes?: string): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
    body: JSON.stringify(notes ? { notes } : {}),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function resumeSession(id: string, notes?: string): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    body: JSON.stringify(notes ? { notes } : {}),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function completeSession(
  id: string,
  summary?: string,
): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    body: JSON.stringify(summary ? { summary } : {}),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function cancelSession(id: string, reason: string): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function reassignSessionOperator(
  id: string,
  operatorId: string,
  notes?: string,
): Promise<TeardownSessionDetail> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/reassign`, {
    method: 'POST',
    body: JSON.stringify({ operatorId, ...(notes ? { notes } : {}) }),
  });
  return teardownSessionDetailSchema.parse(data);
}

export async function recordSessionObservation(
  id: string,
  input: CreateSessionObservationInput,
): Promise<SessionObservation> {
  const data = await requestJson<unknown>(`/api/sessions/${encodeURIComponent(id)}/observations`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return sessionObservationSchema.parse(data);
}
