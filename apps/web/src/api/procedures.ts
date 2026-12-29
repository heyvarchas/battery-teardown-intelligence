import {
  apiErrorResponseSchema,
  approvedProcedureListResponseSchema,
  approvedProcedureViewSchema,
  procedureDetailSchema,
  procedureListResponseSchema,
  reviewQueueResponseSchema,
  type ApprovedProcedureListResponse,
  type ApprovedProcedureView,
  type CreateProcedureInput,
  type CreateProcedureVersionInput,
  type ProcedureDetail,
  type ProcedureListResponse,
  type ProcedureStatus,
  type ReviewProcedureVersionInput,
  type ReviewQueueResponse,
  type UpdateProcedureDraftInput,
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

export async function listProcedures(
  params?: { search?: string; status?: ProcedureStatus; includeArchived?: boolean },
  signal?: AbortSignal,
): Promise<ProcedureListResponse> {
  const qs = new URLSearchParams();
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.status) qs.set('status', params.status);
  if (params?.includeArchived) qs.set('includeArchived', 'true');
  const query = qs.toString();
  const data = await requestJson<unknown>(query ? `/api/procedures?${query}` : '/api/procedures', {
    method: 'GET',
    signal,
  });
  return procedureListResponseSchema.parse(data);
}

export async function getProcedure(id: string, signal?: AbortSignal): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>(`/api/procedures/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  });
  return procedureDetailSchema.parse(data);
}

export async function createProcedure(input: CreateProcedureInput): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>('/api/procedures', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return procedureDetailSchema.parse(data);
}

export async function updateProcedureDraft(
  procedureId: string,
  versionId: string,
  input: UpdateProcedureDraftInput,
): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>(
    `/api/procedures/${encodeURIComponent(procedureId)}/versions/${encodeURIComponent(versionId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
  return procedureDetailSchema.parse(data);
}

export async function createProcedureVersion(
  procedureId: string,
  input: CreateProcedureVersionInput,
): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>(
    `/api/procedures/${encodeURIComponent(procedureId)}/versions`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return procedureDetailSchema.parse(data);
}

export async function submitProcedureVersion(
  procedureId: string,
  versionId: string,
): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>(
    `/api/procedures/${encodeURIComponent(procedureId)}/versions/${encodeURIComponent(versionId)}/submit`,
    { method: 'POST' },
  );
  return procedureDetailSchema.parse(data);
}

export async function reviewProcedureVersion(
  procedureId: string,
  versionId: string,
  input: ReviewProcedureVersionInput,
): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>(
    `/api/procedures/${encodeURIComponent(procedureId)}/versions/${encodeURIComponent(versionId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return procedureDetailSchema.parse(data);
}

export async function archiveProcedure(procedureId: string): Promise<ProcedureDetail> {
  const data = await requestJson<unknown>(
    `/api/procedures/${encodeURIComponent(procedureId)}/archive`,
    { method: 'POST' },
  );
  return procedureDetailSchema.parse(data);
}

export async function listReviewQueue(signal?: AbortSignal): Promise<ReviewQueueResponse> {
  const data = await requestJson<unknown>('/api/procedures/review-queue', {
    method: 'GET',
    signal,
  });
  return reviewQueueResponseSchema.parse(data);
}

export async function listApprovedProcedures(
  search?: string,
  signal?: AbortSignal,
): Promise<ApprovedProcedureListResponse> {
  const qs = new URLSearchParams();
  if (search?.trim()) qs.set('search', search.trim());
  const query = qs.toString();
  const data = await requestJson<unknown>(
    query ? `/api/procedures/approved?${query}` : '/api/procedures/approved',
    { method: 'GET', signal },
  );
  return approvedProcedureListResponseSchema.parse(data);
}

export async function getApprovedProcedure(
  id: string,
  signal?: AbortSignal,
): Promise<ApprovedProcedureView> {
  const data = await requestJson<unknown>(`/api/procedures/approved/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  });
  return approvedProcedureViewSchema.parse(data);
}
