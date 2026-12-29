import type {
  AnalyticsDataScope,
  ApiErrorResponse,
  CreateEvidenceAssociationInput,
  EvidenceCategory,
  EvidenceDetail,
  EvidenceHistoryResponse,
  EvidenceListResponse,
  EvidenceStorageStatus,
  EvidenceTargetType,
} from '@battery-teardown/shared';

import { ApiClientError } from './batteries';

async function parseJsonResponse<T>(response: Response): Promise<T> {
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

export interface ListEvidenceParams {
  search?: string;
  category?: EvidenceCategory;
  storageStatus?: EvidenceStorageStatus;
  dataScope?: AnalyticsDataScope;
  batteryPackId?: string;
  teardownSessionId?: string;
  sessionObservationId?: string;
  incidentId?: string;
  procedureId?: string;
  procedureVersionId?: string;
}

export async function listEvidence(
  params: ListEvidenceParams = {},
  signal?: AbortSignal,
): Promise<EvidenceListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.category) qs.set('category', params.category);
  if (params.storageStatus) qs.set('storageStatus', params.storageStatus);
  if (params.dataScope) qs.set('dataScope', params.dataScope);
  if (params.batteryPackId) qs.set('batteryPackId', params.batteryPackId);
  if (params.teardownSessionId) qs.set('teardownSessionId', params.teardownSessionId);
  if (params.sessionObservationId) qs.set('sessionObservationId', params.sessionObservationId);
  if (params.incidentId) qs.set('incidentId', params.incidentId);
  if (params.procedureId) qs.set('procedureId', params.procedureId);
  if (params.procedureVersionId) qs.set('procedureVersionId', params.procedureVersionId);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  const response = await fetch(`/api/evidence${query}`, { credentials: 'include', signal });
  return parseJsonResponse<EvidenceListResponse>(response);
}

export async function getEvidence(id: string, signal?: AbortSignal): Promise<EvidenceDetail> {
  const response = await fetch(`/api/evidence/${encodeURIComponent(id)}`, {
    credentials: 'include',
    signal,
  });
  return parseJsonResponse<EvidenceDetail>(response);
}

export async function getEvidenceHistory(
  id: string,
  signal?: AbortSignal,
): Promise<EvidenceHistoryResponse> {
  const response = await fetch(`/api/evidence/${encodeURIComponent(id)}/history`, {
    credentials: 'include',
    signal,
  });
  return parseJsonResponse<EvidenceHistoryResponse>(response);
}

export interface UploadEvidenceFormPayload {
  file: File;
  evidenceCode?: string;
  category: EvidenceCategory;
  description?: string;
  isDemo: boolean;
  targetType?: EvidenceTargetType;
  targetId?: string;
}

export async function uploadEvidence(payload: UploadEvidenceFormPayload): Promise<EvidenceDetail> {
  const form = new FormData();
  if (payload.evidenceCode?.trim()) {
    form.append('evidenceCode', payload.evidenceCode.trim().toUpperCase());
  }
  form.append('category', payload.category);
  if (payload.description?.trim()) {
    form.append('description', payload.description.trim());
  }
  form.append('isDemo', String(payload.isDemo));
  if (payload.targetType && payload.targetId) {
    form.append('targetType', payload.targetType);
    form.append('targetId', payload.targetId);
  }
  form.append('file', payload.file, payload.file.name);

  const response = await fetch('/api/evidence', {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  return parseJsonResponse<EvidenceDetail>(response);
}

export async function addEvidenceAssociation(
  evidenceId: string,
  payload: CreateEvidenceAssociationInput,
): Promise<EvidenceDetail> {
  const response = await fetch(`/api/evidence/${encodeURIComponent(evidenceId)}/associations`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<EvidenceDetail>(response);
}

export async function removeEvidenceAssociation(
  evidenceId: string,
  associationId: string,
  reason?: string,
): Promise<EvidenceDetail> {
  const response = await fetch(
    `/api/evidence/${encodeURIComponent(evidenceId)}/associations/${encodeURIComponent(associationId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reason ? { reason } : {}),
    },
  );
  return parseJsonResponse<EvidenceDetail>(response);
}

export async function archiveEvidence(evidenceId: string, reason: string): Promise<EvidenceDetail> {
  const response = await fetch(`/api/evidence/${encodeURIComponent(evidenceId)}/archive`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  return parseJsonResponse<EvidenceDetail>(response);
}

export function getEvidenceDownloadUrl(id: string, inline = false): string {
  const base = `/api/evidence/${encodeURIComponent(id)}/download`;
  return inline ? `${base}?disposition=inline` : base;
}
