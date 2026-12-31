import type {
  AnalyticsDataScope,
  AnalyticsGranularity,
  AnalyticsOverviewResponse,
  ApiErrorResponse,
  BatteryAnalyticsResponse,
  EvidenceAnalyticsResponse,
  IncidentAnalyticsResponse,
  IncidentClassification,
  IncidentSeverity,
  OperatorAnalyticsResponse,
  ProcedureAnalyticsResponse,
  SessionAnalyticsResponse,
  TeardownSessionStatus,
  TimeSeriesAnalyticsResponse,
} from '@battery-teardown/shared';

import { ApiClientError } from './batteries';

export interface AnalyticsQueryParams {
  dataScope?: AnalyticsDataScope;
  from?: string;
  to?: string;
  manufacturer?: string;
  modelName?: string;
  chemistry?: string;
  sessionStatus?: TeardownSessionStatus;
  incidentSeverity?: IncidentSeverity;
  incidentClassification?: IncidentClassification;
  procedureId?: string;
  granularity?: AnalyticsGranularity;
}

function toQueryString(params: AnalyticsQueryParams): string {
  const qs = new URLSearchParams();
  if (params.dataScope) qs.set('dataScope', params.dataScope);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.manufacturer) qs.set('manufacturer', params.manufacturer);
  if (params.modelName) qs.set('modelName', params.modelName);
  if (params.chemistry) qs.set('chemistry', params.chemistry);
  if (params.sessionStatus) qs.set('sessionStatus', params.sessionStatus);
  if (params.incidentSeverity) qs.set('incidentSeverity', params.incidentSeverity);
  if (params.incidentClassification)
    qs.set('incidentClassification', params.incidentClassification);
  if (params.procedureId) qs.set('procedureId', params.procedureId);
  if (params.granularity) qs.set('granularity', params.granularity);
  const str = qs.toString();
  return str ? `?${str}` : '';
}

async function request<T>(input: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(input, {
    credentials: 'include',
    signal,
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

export function getAnalyticsOverview(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<AnalyticsOverviewResponse> {
  return request<AnalyticsOverviewResponse>(
    `/api/analytics/overview${toQueryString(params)}`,
    signal,
  );
}

export function getBatteryAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<BatteryAnalyticsResponse> {
  return request<BatteryAnalyticsResponse>(
    `/api/analytics/batteries${toQueryString(params)}`,
    signal,
  );
}

export function getSessionAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<SessionAnalyticsResponse> {
  return request<SessionAnalyticsResponse>(
    `/api/analytics/sessions${toQueryString(params)}`,
    signal,
  );
}

export function getIncidentAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<IncidentAnalyticsResponse> {
  return request<IncidentAnalyticsResponse>(
    `/api/analytics/incidents${toQueryString(params)}`,
    signal,
  );
}

export function getProcedureAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<ProcedureAnalyticsResponse> {
  return request<ProcedureAnalyticsResponse>(
    `/api/analytics/procedures${toQueryString(params)}`,
    signal,
  );
}

export function getEvidenceAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<EvidenceAnalyticsResponse> {
  return request<EvidenceAnalyticsResponse>(
    `/api/analytics/evidence${toQueryString(params)}`,
    signal,
  );
}

export function getOperatorAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<OperatorAnalyticsResponse> {
  return request<OperatorAnalyticsResponse>(
    `/api/analytics/operators${toQueryString(params)}`,
    signal,
  );
}

export function getTimeSeriesAnalytics(
  params: AnalyticsQueryParams,
  signal?: AbortSignal,
): Promise<TimeSeriesAnalyticsResponse> {
  return request<TimeSeriesAnalyticsResponse>(
    `/api/analytics/timeseries${toQueryString(params)}`,
    signal,
  );
}
