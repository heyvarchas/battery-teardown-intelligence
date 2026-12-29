import type {
  ApiErrorResponse,
  CreateIncidentFromObservationInput,
  CreateIncidentInput,
  CreateIncidentNoteInput,
  IncidentClassification,
  IncidentDetail,
  IncidentHistoryResponse,
  IncidentInvestigatorsResponse,
  IncidentListResponse,
  IncidentNote,
  IncidentSeverity,
  IncidentStatus,
} from '@battery-teardown/shared';

import { ApiClientError } from './batteries';

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const errPayload = parsed as ApiErrorResponse | null;
    throw new ApiClientError(
      response.status,
      errPayload?.error?.code ?? 'REQUEST_FAILED',
      errPayload?.error?.message ?? `Request failed with status ${response.status}.`,
      errPayload?.error?.details ?? [],
    );
  }

  return parsed as T;
}

export interface ListIncidentsParams {
  search?: string;
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  classification?: IncidentClassification;
  sessionId?: string;
  batteryPackId?: string;
}

export function listIncidents(
  params: ListIncidentsParams = {},
  signal?: AbortSignal,
): Promise<IncidentListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status) qs.set('status', params.status);
  if (params.severity) qs.set('severity', params.severity);
  if (params.classification) qs.set('classification', params.classification);
  if (params.sessionId) qs.set('sessionId', params.sessionId);
  if (params.batteryPackId) qs.set('batteryPackId', params.batteryPackId);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return request<IncidentListResponse>(`/api/incidents${query}`, { signal });
}

export function listAssignableInvestigators(
  signal?: AbortSignal,
): Promise<IncidentInvestigatorsResponse> {
  return request<IncidentInvestigatorsResponse>('/api/incidents/investigators', { signal });
}

export function getIncident(id: string, signal?: AbortSignal): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}`, { signal });
}

export function getIncidentHistory(
  id: string,
  signal?: AbortSignal,
): Promise<IncidentHistoryResponse> {
  return request<IncidentHistoryResponse>(`/api/incidents/${encodeURIComponent(id)}/history`, {
    signal,
  });
}

export function createIncident(payload: CreateIncidentInput): Promise<IncidentDetail> {
  return request<IncidentDetail>('/api/incidents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createIncidentFromObservation(
  payload: CreateIncidentFromObservationInput,
): Promise<IncidentDetail> {
  return request<IncidentDetail>('/api/incidents/from-observation', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function acknowledgeIncident(id: string, notes?: string): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/acknowledge`, {
    method: 'POST',
    body: JSON.stringify(notes ? { notes } : {}),
  });
}

export function assignIncidentInvestigator(
  id: string,
  investigatorId: string,
  notes?: string,
): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/assign`, {
    method: 'POST',
    body: JSON.stringify({ investigatorId, ...(notes ? { notes } : {}) }),
  });
}

export function updateIncidentStatus(
  id: string,
  status: 'ACKNOWLEDGED' | 'UNDER_INVESTIGATION',
  notes?: string,
): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, ...(notes ? { notes } : {}) }),
  });
}

export function addIncidentNote(
  id: string,
  payload: CreateIncidentNoteInput,
): Promise<IncidentNote> {
  return request<IncidentNote>(`/api/incidents/${encodeURIComponent(id)}/notes`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resolveIncident(id: string, resolutionSummary: string): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ resolutionSummary }),
  });
}

export function closeIncident(id: string, notes?: string): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/close`, {
    method: 'POST',
    body: JSON.stringify(notes ? { notes } : {}),
  });
}

export function reopenIncident(id: string, reason: string): Promise<IncidentDetail> {
  return request<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/reopen`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}
