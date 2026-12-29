import {
  apiErrorResponseSchema,
  batteryListResponseSchema,
  batteryPackSchema,
  type ApiErrorDetail,
  type BatteryListResponse,
  type BatteryPack,
  type CreateBatteryPackInput,
  type UpdateBatteryPackInput,
} from '@battery-teardown/shared';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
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
    // Fall back to HTTP status message below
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
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function listBatteries(
  search?: string,
  signal?: AbortSignal,
): Promise<BatteryListResponse> {
  const params = new URLSearchParams();
  if (search && search.trim().length > 0) {
    params.set('search', search.trim());
  }
  const query = params.toString();
  const url = query ? `/api/batteries?${query}` : '/api/batteries';

  const data = await requestJson<unknown>(url, { method: 'GET', signal });
  return batteryListResponseSchema.parse(data);
}

export async function getBattery(id: string, signal?: AbortSignal): Promise<BatteryPack> {
  const data = await requestJson<unknown>(`/api/batteries/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  });
  return batteryPackSchema.parse(data);
}

export async function createBattery(input: CreateBatteryPackInput): Promise<BatteryPack> {
  const data = await requestJson<unknown>('/api/batteries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return batteryPackSchema.parse(data);
}

export async function updateBattery(
  id: string,
  input: UpdateBatteryPackInput,
): Promise<BatteryPack> {
  const data = await requestJson<unknown>(`/api/batteries/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return batteryPackSchema.parse(data);
}

export async function deleteBattery(id: string): Promise<void> {
  await requestJson<void>(`/api/batteries/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
