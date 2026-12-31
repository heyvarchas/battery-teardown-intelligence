import {
  apiErrorResponseSchema,
  auditLogListResponseSchema,
  authSessionResponseSchema,
  createInvitationResponseSchema,
  organizationInvitationsResponseSchema,
  organizationInvitationSchema,
  organizationListResponseSchema,
  organizationMemberSchema,
  organizationMembersResponseSchema,
  organizationSummarySchema,
  platformAddOrganizationMemberResponseSchema,
  platformOrganizationListResponseSchema,
  userOrganizationMembershipSchema,
  type AuditLogListResponse,
  type AuthSessionResponse,
  type CreateInvitationResponse,
  type CreateOrganizationInput,
  type CreateOrganizationInvitationInput,
  type OrganizationInvitation,
  type OrganizationInvitationsResponse,
  type OrganizationListResponse,
  type OrganizationMember,
  type OrganizationMembersResponse,
  type OrganizationSummary,
  type PlatformAddOrganizationMemberInput,
  type PlatformAddOrganizationMemberResponse,
  type PlatformOrganizationListResponse,
  type Role,
  type UpdateOrganizationInput,
  type UserOrganizationMembership,
} from '@battery-teardown/shared';
import { z } from 'zod';

import { ApiClientError } from './batteries';

const createOrgResponseSchema = z.object({
  organization: organizationSummarySchema,
  membership: userOrganizationMembershipSchema,
});

export interface CreateOrgResponse {
  organization: OrganizationSummary;
  membership: UserOrganizationMembership;
}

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

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function listMyOrganizations(signal?: AbortSignal): Promise<OrganizationListResponse> {
  const data = await requestJson<unknown>('/api/organizations', { method: 'GET', signal });
  return organizationListResponseSchema.parse(data);
}

export async function createOrganization(
  input: CreateOrganizationInput,
): Promise<CreateOrgResponse> {
  const data = await requestJson<unknown>('/api/organizations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return createOrgResponseSchema.parse(data);
}

export async function switchOrganization(organizationId: string): Promise<AuthSessionResponse> {
  const data = await requestJson<unknown>('/api/organizations/switch', {
    method: 'POST',
    body: JSON.stringify({ organizationId }),
  });
  return authSessionResponseSchema.parse(data);
}

export async function getCurrentOrganization(signal?: AbortSignal): Promise<OrganizationSummary> {
  const data = await requestJson<unknown>('/api/organizations/current', { method: 'GET', signal });
  return organizationSummarySchema.parse(data);
}

export async function updateCurrentOrganization(
  input: UpdateOrganizationInput,
): Promise<OrganizationSummary> {
  const data = await requestJson<unknown>('/api/organizations/current', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return organizationSummarySchema.parse(data);
}

export async function listOrganizationMembers(
  signal?: AbortSignal,
): Promise<OrganizationMembersResponse> {
  const data = await requestJson<unknown>('/api/organizations/current/members', {
    method: 'GET',
    signal,
  });
  return organizationMembersResponseSchema.parse(data);
}

export async function updateMemberRoles(
  userId: string,
  roles: Role[],
): Promise<OrganizationMember> {
  const data = await requestJson<unknown>(
    `/api/organizations/current/members/${encodeURIComponent(userId)}/roles`,
    {
      method: 'PATCH',
      body: JSON.stringify({ roles }),
    },
  );
  return organizationMemberSchema.parse(data);
}

export async function updateMemberStatus(
  userId: string,
  status: 'ACTIVE' | 'SUSPENDED',
): Promise<OrganizationMember> {
  const data = await requestJson<unknown>(
    `/api/organizations/current/members/${encodeURIComponent(userId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  );
  return organizationMemberSchema.parse(data);
}

export async function removeOrganizationMember(userId: string): Promise<void> {
  await requestJson<void>(`/api/organizations/current/members/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function listOrganizationInvitations(
  signal?: AbortSignal,
): Promise<OrganizationInvitationsResponse> {
  const data = await requestJson<unknown>('/api/organizations/current/invitations', {
    method: 'GET',
    signal,
  });
  return organizationInvitationsResponseSchema.parse(data);
}

export async function createOrganizationInvitation(
  input: CreateOrganizationInvitationInput,
): Promise<CreateInvitationResponse> {
  const data = await requestJson<unknown>('/api/organizations/current/invitations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return createInvitationResponseSchema.parse(data);
}

export async function revokeOrganizationInvitation(
  invitationId: string,
): Promise<OrganizationInvitation> {
  const data = await requestJson<unknown>(
    `/api/organizations/current/invitations/${encodeURIComponent(invitationId)}`,
    {
      method: 'DELETE',
    },
  );
  return organizationInvitationSchema.parse(data);
}

export async function acceptOrganizationInvitation(token: string): Promise<AuthSessionResponse> {
  const data = await requestJson<unknown>('/api/organizations/invitations/accept', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
  return authSessionResponseSchema.parse(data);
}

export async function listPlatformOrganizations(
  signal?: AbortSignal,
): Promise<PlatformOrganizationListResponse> {
  const data = await requestJson<unknown>('/api/platform/organizations', {
    method: 'GET',
    signal,
  });
  return platformOrganizationListResponseSchema.parse(data);
}

export async function addPlatformOrganizationMember(
  organizationId: string,
  input: PlatformAddOrganizationMemberInput,
): Promise<PlatformAddOrganizationMemberResponse> {
  const data = await requestJson<unknown>(
    `/api/platform/organizations/${encodeURIComponent(organizationId)}/members`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return platformAddOrganizationMemberResponseSchema.parse(data);
}

export async function suspendPlatformOrganization(
  organizationId: string,
  reason: string,
): Promise<OrganizationSummary> {
  const data = await requestJson<unknown>(
    `/api/platform/organizations/${encodeURIComponent(organizationId)}/suspend`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
  );
  return organizationSummarySchema.parse(data);
}

export async function reactivatePlatformOrganization(
  organizationId: string,
): Promise<OrganizationSummary> {
  const data = await requestJson<unknown>(
    `/api/platform/organizations/${encodeURIComponent(organizationId)}/reactivate`,
    {
      method: 'POST',
    },
  );
  return organizationSummarySchema.parse(data);
}

export async function listPlatformAuditLogs(
  limit = 50,
  signal?: AbortSignal,
): Promise<AuditLogListResponse> {
  const data = await requestJson<unknown>(`/api/platform/audit-logs?limit=${limit}`, {
    method: 'GET',
    signal,
  });
  return auditLogListResponseSchema.parse(data);
}
