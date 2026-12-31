import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import {
  DEFAULT_DEMO_ORGANIZATION_ID,
  type AnalyticsOverviewResponse,
  type AuditLogListResponse,
  type AuthSessionResponse,
  type BatteryPack,
  type CreateInvitationResponse,
  type EvidenceDetail,
  type EvidenceListResponse,
  type IncidentDetail,
  type IncidentListResponse,
  type OrganizationInvitationsResponse,
  type OrganizationListResponse,
  type OrganizationMembersResponse,
  type OrganizationSummary,
  type PlatformAddOrganizationMemberResponse,
  type PlatformOrganizationListResponse,
  type ProcedureDetail,
  type SessionObservation,
  type TeardownSessionDetail,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { LocalEvidenceStorage } from '../src/storage/evidenceStorage.js';
import { InMemoryAnalyticsRepository } from './helpers/inMemoryAnalyticsRepository.js';
import { InMemoryEvidenceRepository } from './helpers/inMemoryEvidenceRepository.js';
import { InMemoryIncidentRepository } from './helpers/inMemoryIncidentRepository.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import { InMemorySessionRepository } from './helpers/inMemorySessionRepository.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
);

function buildMultipart(
  fields: Record<string, string>,
  file: { filename: string; contentType: string; content: Buffer },
): { body: Buffer; contentType: string } {
  const boundary = `----BtiMultiTenantTest${crypto.randomBytes(6).toString('hex')}`;
  const chunks: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`),
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
    ),
  );
  chunks.push(file.content);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('Organization & Workspace Management: Multi-Tenancy, Org-Scoped RBAC, Isolation, Invitations & Platform Admin', () => {
  const authRepository = new InMemoryAuthRepository();
  const organizationRepository = new InMemoryOrganizationRepository(authRepository);
  const auditRepository = new InMemoryAuditRepository(authRepository);
  const batteryRepository = new InMemoryBatteryRepository();
  const procedureRepository = new InMemoryProcedureRepository(authRepository, batteryRepository);
  const sessionRepository = new InMemorySessionRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
  );
  const incidentRepository = new InMemoryIncidentRepository(
    authRepository,
    batteryRepository,
    sessionRepository,
  );
  const analyticsRepository = new InMemoryAnalyticsRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
  );
  const evidenceRepository = new InMemoryEvidenceRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
  );
  const notificationRepository = new InMemoryNotificationRepository(authRepository);

  let clockMs = Date.UTC(2026, 6, 15, 9, 0, 0);
  let tempStorageDir = '';
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  let platformAdminCookie = '';
  let platformAdminId = '';
  let orgAAdminCookie = '';
  let orgAAdminId = '';
  let orgBAdminCookie = '';
  let orgBAdminId = '';
  let dualUserCookie = '';
  let dualUserId = '';
  let reviewerACookie = '';

  let orgAId = '';
  let orgBId = '';

  // Org A operational records used to verify cross-tenant isolation
  let orgABatteryId = '';
  let orgAProcId = '';
  let orgAProcV1Id = '';
  let orgASessionId = '';
  let orgAObsId = '';
  let orgAIncidentId = '';
  let orgAEvidenceId = '';

  before(async () => {
    tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bti-org-test-'));
    const storage = new LocalEvidenceStorage(tempStorageDir);

    const app = createApp({
      batteryRepository,
      authRepository,
      organizationRepository,
      auditRepository,
      procedureRepository,
      sessionRepository,
      incidentRepository,
      analyticsRepository,
      evidenceRepository,
      notificationRepository,
      evidenceStorage: storage,
      now: () => new Date(clockMs),
      sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
      authSecret: 'test-organizations-multitenant-secret-32-chars',
    });

    await new Promise<void>((resolve) => {
      const server = app.listen(0, () => {
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        closeServer = () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          });
        resolve();
      });
    });

    async function register(email: string, displayName: string, invitationToken?: string) {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          displayName,
          password: 'StrongPassword2026!',
          ...(invitationToken ? { invitationToken } : {}),
        }),
      });
      return res;
    }

    // 1. First user bootstraps as Platform Admin + Admin of DEFAULT DEMO org
    const pAdminRes = await register('platform.admin@example.com', 'Platform Admin');
    assert.equal(pAdminRes.status, 201);
    platformAdminCookie = extractSessionCookie(pAdminRes.headers.get('set-cookie'));
    const pAdminBody = (await pAdminRes.json()) as AuthSessionResponse;
    platformAdminId = pAdminBody.user.id;
    assert.equal(pAdminBody.user.isPlatformAdmin, true);
    assert.equal(pAdminBody.activeOrganization?.organizationId, DEFAULT_DEMO_ORGANIZATION_ID);

    // 2. Register Org A creator (not platform admin) & create Organization A
    const aRes = await register('alice.org-a@example.com', 'Alice OrgA');
    assert.equal(aRes.status, 201);
    orgAAdminCookie = extractSessionCookie(aRes.headers.get('set-cookie'));
    const aBody = (await aRes.json()) as AuthSessionResponse;
    orgAAdminId = aBody.user.id;
    assert.equal(aBody.user.isPlatformAdmin, false);

    const createOrgA = await fetch(`${baseUrl}/api/organizations`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alpha Lab',
        slug: 'alpha-lab',
        description: 'Organization A workspace',
      }),
    });
    assert.equal(createOrgA.status, 201);
    const orgAPayload = (await createOrgA.json()) as { organization: OrganizationSummary };
    orgAId = orgAPayload.organization.id;

    // 3. Register Org B creator (not platform admin) & create Organization B
    const bRes = await register('bob.org-b@example.com', 'Bob OrgB');
    assert.equal(bRes.status, 201);
    orgBAdminCookie = extractSessionCookie(bRes.headers.get('set-cookie'));
    const bBody = (await bRes.json()) as AuthSessionResponse;
    orgBAdminId = bBody.user.id;

    const createOrgB = await fetch(`${baseUrl}/api/organizations`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Beta Robotics',
        slug: 'beta-robotics',
        description: 'Organization B workspace',
      }),
    });
    assert.equal(createOrgB.status, 201);
    const orgBPayload = (await createOrgB.json()) as { organization: OrganizationSummary };
    orgBId = orgBPayload.organization.id;

    // 4. Invite a reviewer into Org A so we can approve procedures cleanly in Org A
    const revInviteRes = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'reviewer.a@example.com',
        roles: ['REVIEWER', 'SUPERVISOR'],
      }),
    });
    assert.equal(revInviteRes.status, 201);
    const revInvite = (await revInviteRes.json()) as CreateInvitationResponse;

    const revReg = await register(
      'reviewer.a@example.com',
      'Reviewer A',
      revInvite.invitationToken,
    );
    assert.equal(revReg.status, 201);
    reviewerACookie = extractSessionCookie(revReg.headers.get('set-cookie'));
    const revBody = (await revReg.json()) as AuthSessionResponse;
    // Registering via invitation joins ONLY Org A with exact invited roles (not default DEMO org!)
    assert.equal(revBody.activeOrganization?.organizationId, orgAId);
    assert.equal(revBody.memberships.length, 1);
    assert.deepEqual([...revBody.user.roles].sort(), ['REVIEWER', 'SUPERVISOR']);
    assert.equal(revBody.user.isPlatformAdmin, false);

    // 5. Give Alice (orgAAdmin) AUTHOR + SUPERVISOR + TECHNICIAN in Org A too so she can seed records
    const promoteAlice = await fetch(
      `${baseUrl}/api/organizations/current/members/${orgAAdminId}/roles`,
      {
        method: 'PATCH',
        headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roles: ['ADMINISTRATOR', 'AUTHOR', 'SUPERVISOR', 'TECHNICIAN'],
        }),
      },
    );
    assert.equal(promoteAlice.status, 200);

    // Give Bob (orgBAdmin) AUTHOR + SUPERVISOR + TECHNICIAN in Org B as well
    const promoteBob = await fetch(
      `${baseUrl}/api/organizations/current/members/${orgBAdminId}/roles`,
      {
        method: 'PATCH',
        headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roles: ['ADMINISTRATOR', 'AUTHOR', 'SUPERVISOR', 'TECHNICIAN'],
        }),
      },
    );
    assert.equal(promoteBob.status, 200);

    // 6. Seed operational records in Org A across ALL modules
    const batRes = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        manufacturer: 'AlphaCell',
        modelName: 'AC-900',
        chemistry: 'LFP',
        isDemo: false,
      }),
    });
    assert.equal(batRes.status, 201);
    orgABatteryId = ((await batRes.json()) as BatteryPack).id;

    const procRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'PROC-SHARED-001',
        title: 'Alpha Confidential Procedure',
        batteryPackId: orgABatteryId,
        scope: 'Org A intake scope',
        steps: [{ stepNumber: 1, title: 'Step 1', description: 'Org A placeholder step' }],
        sourceReferences: [{ title: 'Alpha Ref', citation: 'A-1', url: null }],
        contentOrigin: 'HUMAN_AUTHORED',
        isAiGenerated: false,
        isDemo: false,
      }),
    });
    assert.equal(procRes.status, 201);
    const procBody = (await procRes.json()) as ProcedureDetail;
    orgAProcId = procBody.id;
    orgAProcV1Id = procBody.versions[0]!.id;

    // Submit & approve Org A procedure
    const subRes = await fetch(
      `${baseUrl}/api/procedures/${orgAProcId}/versions/${orgAProcV1Id}/submit`,
      { method: 'POST', headers: { Cookie: orgAAdminCookie } },
    );
    assert.equal(subRes.status, 200);

    const appRes = await fetch(
      `${baseUrl}/api/procedures/${orgAProcId}/versions/${orgAProcV1Id}/review`,
      {
        method: 'POST',
        headers: { Cookie: reviewerACookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'APPROVED', comments: 'Approved for Alpha Lab' }),
      },
    );
    assert.equal(appRes.status, 200);

    // Create & start Teardown Session + Observation in Org A
    const sesRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionCode: 'SES-SHARED-001',
        batteryPackId: orgABatteryId,
        procedureVersionId: orgAProcV1Id,
        assignedOperatorId: orgAAdminId,
        isDemo: false,
      }),
    });
    assert.equal(sesRes.status, 201);
    orgASessionId = ((await sesRes.json()) as TeardownSessionDetail).id;

    const startRes = await fetch(`${baseUrl}/api/sessions/${orgASessionId}/start`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie },
    });
    assert.equal(startRes.status, 200);

    const obsRes = await fetch(`${baseUrl}/api/sessions/${orgASessionId}/observations`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        observationType: 'ANOMALY',
        description: 'Org A anomaly observation',
      }),
    });
    assert.equal(obsRes.status, 201);
    orgAObsId = ((await obsRes.json()) as SessionObservation).id;

    // Create Incident in Org A
    const incRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        incidentCode: 'INC-SHARED-001',
        title: 'Org A Private Incident',
        description: 'Strictly scoped to Alpha Lab',
        classification: 'ANOMALY',
        severity: 'HIGH',
        teardownSessionId: orgASessionId,
        batteryPackId: orgABatteryId,
        isDemo: false,
      }),
    });
    assert.equal(incRes.status, 201);
    orgAIncidentId = ((await incRes.json()) as IncidentDetail).id;

    // Upload Evidence in Org A linked to Org A battery pack
    const mp = buildMultipart(
      {
        evidenceCode: 'EVD-SHARED-001',
        category: 'BATTERY_PHOTO',
        description: 'Alpha Lab confidential photo',
        isDemo: 'false',
        targetType: 'BATTERY_PACK',
        targetId: orgABatteryId,
      },
      { filename: 'alpha.png', contentType: 'image/png', content: VALID_PNG },
    );
    const evdRes = await fetch(`${baseUrl}/api/evidence`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': mp.contentType },
      body: mp.body,
    });
    assert.equal(evdRes.status, 201);
    orgAEvidenceId = ((await evdRes.json()) as EvidenceDetail).id;
  });

  after(async () => {
    await closeServer();
    if (tempStorageDir) {
      await fsp.rm(tempStorageDir, { recursive: true, force: true });
    }
  });

  it('supports multiple organizations per user with distinct org-scoped roles and server-side switching', async () => {
    // Org A invites Dana as ADMINISTRATOR + AUTHOR
    const invARes = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dana.multi@example.com',
        roles: ['ADMINISTRATOR', 'AUTHOR'],
      }),
    });
    assert.equal(invARes.status, 201);
    const invA = (await invARes.json()) as CreateInvitationResponse;

    // Dana registers via Org A invitation
    const regDana = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dana.multi@example.com',
        displayName: 'Dana MultiOrg',
        password: 'StrongPassword2026!',
        invitationToken: invA.invitationToken,
      }),
    });
    assert.equal(regDana.status, 201);
    dualUserCookie = extractSessionCookie(regDana.headers.get('set-cookie'));
    const danaBody = (await regDana.json()) as AuthSessionResponse;
    dualUserId = danaBody.user.id;
    assert.equal(danaBody.activeOrganization?.organizationId, orgAId);
    assert.deepEqual([...danaBody.user.roles].sort(), ['ADMINISTRATOR', 'AUTHOR']);

    // Org B invites Dana as TECHNICIAN only
    const invBRes = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dana.multi@example.com',
        roles: ['TECHNICIAN'],
      }),
    });
    assert.equal(invBRes.status, 201);
    const invB = (await invBRes.json()) as CreateInvitationResponse;

    // Dana accepts Org B invitation -> switches to Org B with TECHNICIAN role only
    const acceptB = await fetch(`${baseUrl}/api/organizations/invitations/accept`, {
      method: 'POST',
      headers: { Cookie: dualUserCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: invB.invitationToken }),
    });
    assert.equal(acceptB.status, 200);
    const acceptBody = (await acceptB.json()) as AuthSessionResponse;
    assert.equal(acceptBody.activeOrganization?.organizationId, orgBId);
    assert.deepEqual(acceptBody.user.roles, ['TECHNICIAN']);
    assert.equal(acceptBody.memberships.length, 2);

    // In Org B (TECHNICIAN), Dana CANNOT manage members or write batteries
    const membersInB = await fetch(`${baseUrl}/api/organizations/current/members`, {
      headers: { Cookie: dualUserCookie },
    });
    assert.equal(membersInB.status, 403);

    const writeBatInB = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: { Cookie: dualUserCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ manufacturer: 'Blocked', modelName: 'NoWrite' }),
    });
    assert.equal(writeBatInB.status, 403);

    // Switch Dana to Org A -> immediately gains ADMINISTRATOR + AUTHOR permissions in Org A
    const switchA = await fetch(`${baseUrl}/api/organizations/switch`, {
      method: 'POST',
      headers: { Cookie: dualUserCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: orgAId }),
    });
    assert.equal(switchA.status, 200);
    const switchABody = (await switchA.json()) as AuthSessionResponse;
    assert.equal(switchABody.activeOrganization?.organizationId, orgAId);
    assert.deepEqual([...switchABody.user.roles].sort(), ['ADMINISTRATOR', 'AUTHOR']);

    const membersInA = await fetch(`${baseUrl}/api/organizations/current/members`, {
      headers: { Cookie: dualUserCookie },
    });
    assert.equal(membersInA.status, 200);

    // Dana CANNOT switch to or forge X-Organization-Id for DEFAULT_DEMO_ORGANIZATION_ID (not a member)
    const illegalSwitch = await fetch(`${baseUrl}/api/organizations/switch`, {
      method: 'POST',
      headers: { Cookie: dualUserCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: DEFAULT_DEMO_ORGANIZATION_ID }),
    });
    assert.equal(illegalSwitch.status, 403);
    assert.equal(
      ((await illegalSwitch.json()) as { error: { code: string } }).error.code,
      'ORGANIZATION_ACCESS_DENIED',
    );

    const forgedHeader = await fetch(`${baseUrl}/api/batteries`, {
      headers: {
        Cookie: dualUserCookie,
        'X-Organization-Id': DEFAULT_DEMO_ORGANIZATION_ID,
      },
    });
    assert.equal(forgedHeader.status, 403);
    assert.equal(
      ((await forgedHeader.json()) as { error: { code: string } }).error.code,
      'ORGANIZATION_ACCESS_DENIED',
    );

    // Listing user's organizations returns both Org A and Org B
    const myOrgs = await fetch(`${baseUrl}/api/organizations`, {
      headers: { Cookie: dualUserCookie },
    });
    assert.equal(myOrgs.status, 200);
    const orgList = (await myOrgs.json()) as OrganizationListResponse;
    assert.equal(orgList.total, 2);
  });

  it('strictly isolates records, downloads, analytics, and audit logs across organizations', async () => {
    // Org B Admin lists all operational endpoints -- must see ZERO of Org A's records
    const batListB = await fetch(`${baseUrl}/api/batteries`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(batListB.status, 200);
    assert.equal(((await batListB.json()) as { total: number }).total, 0);

    // Direct ID access (IDOR) to Org A's battery pack fails closed with 404
    const batGetB = await fetch(`${baseUrl}/api/batteries/${orgABatteryId}`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(batGetB.status, 404);

    // Direct ID access to Org A's procedure & approved procedure fails closed with 404
    assert.equal(
      (
        await fetch(`${baseUrl}/api/procedures/${orgAProcId}`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/procedures/approved/${orgAProcId}`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );

    // Direct ID access to Org A's session & history fails closed with 404
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sessions/${orgASessionId}`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/sessions/${orgASessionId}/history`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );

    // Direct ID access to Org A's incident & list fails closed
    const incListB = await fetch(`${baseUrl}/api/incidents`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(((await incListB.json()) as IncidentListResponse).total, 0);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${orgAIncidentId}`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );

    // Evidence isolation: list, metadata, download, history all blocked across tenants
    const evdListB = await fetch(`${baseUrl}/api/evidence`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(((await evdListB.json()) as EvidenceListResponse).total, 0);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${orgAEvidenceId}`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${orgAEvidenceId}/download`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${orgAEvidenceId}/history`, {
          headers: { Cookie: orgBAdminCookie },
        })
      ).status,
      404,
    );

    // Analytics isolation: Org B sees 0 across all domains while Org A sees its own records
    const analyticsB = await fetch(`${baseUrl}/api/analytics/overview?dataScope=ALL`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(analyticsB.status, 200);
    const ovB = (await analyticsB.json()) as AnalyticsOverviewResponse;
    assert.equal(ovB.batteries.totalBatteryPacks, 0);
    assert.equal(ovB.sessions.totalSessions, 0);
    assert.equal(ovB.incidents.totalIncidents, 0);
    assert.equal(ovB.procedures.totalProcedures, 0);

    const analyticsA = await fetch(`${baseUrl}/api/analytics/overview?dataScope=ALL`, {
      headers: { Cookie: orgAAdminCookie },
    });
    assert.equal(analyticsA.status, 200);
    const ovA = (await analyticsA.json()) as AnalyticsOverviewResponse;
    assert.equal(ovA.batteries.totalBatteryPacks, 1);
    assert.equal(ovA.sessions.totalSessions, 1);
    assert.equal(ovA.incidents.totalIncidents, 1);
    assert.equal(ovA.procedures.totalProcedures, 1);

    // Audit log isolation: Org B audit logs contain ZERO entries belonging to Org A
    const auditB = await fetch(`${baseUrl}/api/admin/audit-logs?limit=100`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(auditB.status, 200);
    const logsB = (await auditB.json()) as AuditLogListResponse;
    assert.ok(logsB.items.length > 0);
    assert.ok(logsB.items.every((entry) => entry.organizationId === orgBId));

    // Org B can reuse the exact same codes (PROC-SHARED-001) independently of Org A
    const procBRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'PROC-SHARED-001',
        title: 'Beta Independent Procedure',
        batteryModelLabel: 'Beta-Pack-1',
        scope: 'Org B scope',
        steps: [{ stepNumber: 1, title: 'Step 1', description: 'Org B placeholder step' }],
        sourceReferences: [{ title: 'Beta Ref', citation: 'B-1', url: null }],
        contentOrigin: 'HUMAN_AUTHORED',
        isAiGenerated: false,
        isDemo: false,
      }),
    });
    assert.equal(procBRes.status, 201);
  });

  it('prevents cross-tenant relational associations across procedures, sessions, incidents, and evidence', async () => {
    // 1. Org B cannot link a new procedure to Org A's battery pack
    const crossProc = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'PROC-CROSS-1',
        title: 'Cross Tenant Attempt',
        batteryPackId: orgABatteryId,
        scope: 'Blocked cross-tenant scope',
        steps: [{ stepNumber: 1, title: 'Step 1', description: 'Blocked step' }],
        sourceReferences: [{ title: 'Ref', citation: 'X', url: null }],
        contentOrigin: 'HUMAN_AUTHORED',
        isAiGenerated: false,
      }),
    });
    assert.equal(crossProc.status, 400);
    assert.equal(
      ((await crossProc.json()) as { error: { code: string } }).error.code,
      'INVALID_BATTERY_PACK',
    );

    // 2. Org B cannot create a session referencing Org A's battery pack or approved procedure version
    const crossSes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionCode: 'SES-CROSS-1',
        batteryPackId: orgABatteryId,
        procedureVersionId: orgAProcV1Id,
        assignedOperatorId: orgBAdminId,
      }),
    });
    assert.ok(crossSes.status === 400 || crossSes.status === 404);

    // 3. Org B cannot create an incident linked to Org A's session, observation, or battery pack
    const crossInc = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        incidentCode: 'INC-CROSS-1',
        title: 'Cross-tenant incident attempt',
        description: 'Should be rejected across tenants',
        classification: 'ANOMALY',
        severity: 'MEDIUM',
        teardownSessionId: orgASessionId,
      }),
    });
    assert.ok(crossInc.status === 400 || crossInc.status === 404);

    const crossFromObs = await fetch(
      `${baseUrl}/api/incidents/from-observation/${orgASessionId}/${orgAObsId}`,
      {
        method: 'POST',
        headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incidentCode: 'INC-CROSS-OBS',
          title: 'Cross observation escalation',
          classification: 'ANOMALY',
          severity: 'MEDIUM',
        }),
      },
    );
    assert.equal(crossFromObs.status, 404);

    // 4. Org B cannot upload evidence associated with Org A's battery pack or incident
    const mpCross = buildMultipart(
      {
        evidenceCode: 'EVD-CROSS-1',
        category: 'INCIDENT_EVIDENCE',
        targetType: 'INCIDENT',
        targetId: orgAIncidentId,
      },
      { filename: 'cross.png', contentType: 'image/png', content: VALID_PNG },
    );
    const crossEvd = await fetch(`${baseUrl}/api/evidence`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': mpCross.contentType },
      body: mpCross.body,
    });
    assert.equal(crossEvd.status, 404);

    // 5. Org B cannot associate its own evidence with Org A's battery pack
    const mpOwn = buildMultipart(
      {
        evidenceCode: 'EVD-B-OWN',
        category: 'OTHER',
        description: 'Org B own evidence',
      },
      { filename: 'beta.png', contentType: 'image/png', content: VALID_PNG },
    );
    const ownEvdRes = await fetch(`${baseUrl}/api/evidence`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': mpOwn.contentType },
      body: mpOwn.body,
    });
    assert.equal(ownEvdRes.status, 201);
    const orgBEvidenceId = ((await ownEvdRes.json()) as EvidenceDetail).id;

    const crossAssoc = await fetch(`${baseUrl}/api/evidence/${orgBEvidenceId}/associations`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: 'BATTERY_PACK', targetId: orgABatteryId }),
    });
    assert.equal(crossAssoc.status, 404);
  });

  it('enforces invitation token hashing, non-logging, expiry, revocation, email match, and single-use', async () => {
    // Issue an invitation from Org B for eve@example.com expiring in 2 hours
    const invRes = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'eve@example.com',
        roles: ['REVIEWER'],
        expiresInHours: 2,
      }),
    });
    assert.equal(invRes.status, 201);
    const invPayload = (await invRes.json()) as CreateInvitationResponse;
    const rawToken = invPayload.invitationToken;

    // Raw token is NEVER stored directly in repository (only hash)
    const storedInv = authRepository.invitations.get(invPayload.invitation.id);
    assert.ok(storedInv);
    assert.notEqual(storedInv.tokenHash, rawToken);
    assert.equal(storedInv.tokenHash.length, 64); // SHA-256 hex digest

    // Raw token is NEVER exposed in invitation list or audit logs
    const listRes = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      headers: { Cookie: orgBAdminCookie },
    });
    const listText = await listRes.text();
    assert.ok(!listText.includes(rawToken));
    const parsedList = JSON.parse(listText) as OrganizationInvitationsResponse;
    assert.ok(parsedList.items.some((i) => i.id === invPayload.invitation.id));

    const auditDump = JSON.stringify(auditRepository.entries);
    assert.ok(!auditDump.includes(rawToken));

    // Email mismatch rejected (Alice cannot hijack Eve's invitation!)
    const hijackRes = await fetch(`${baseUrl}/api/organizations/invitations/accept`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    assert.equal(hijackRes.status, 403);
    assert.equal(
      ((await hijackRes.json()) as { error: { code: string } }).error.code,
      'INVITATION_EMAIL_MISMATCH',
    );

    // Advance clock past expiry -> rejected on both unauthenticated register (400) & authenticated accept (410)
    clockMs += 3 * 60 * 60 * 1000;
    const expiredReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'eve@example.com',
        displayName: 'Eve',
        password: 'StrongPassword2026!',
        invitationToken: rawToken,
      }),
    });
    assert.equal(expiredReg.status, 400);
    assert.equal(
      ((await expiredReg.json()) as { error: { code: string } }).error.code,
      'INVALID_INVITATION',
    );

    const expiredAccept = await fetch(`${baseUrl}/api/organizations/invitations/accept`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    assert.equal(expiredAccept.status, 410);
    assert.equal(
      ((await expiredAccept.json()) as { error: { code: string } }).error.code,
      'INVITATION_EXPIRED',
    );

    // Issue another invitation and revoke it -> rejected on register (400) & authenticated accept (410)
    const inv2Res = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'frank@example.com', roles: ['TECHNICIAN'] }),
    });
    assert.equal(inv2Res.status, 201);
    const inv2 = (await inv2Res.json()) as CreateInvitationResponse;

    const revRes = await fetch(
      `${baseUrl}/api/organizations/current/invitations/${inv2.invitation.id}`,
      { method: 'DELETE', headers: { Cookie: orgBAdminCookie } },
    );
    assert.equal(revRes.status, 200);

    const revokedReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'frank@example.com',
        displayName: 'Frank',
        password: 'StrongPassword2026!',
        invitationToken: inv2.invitationToken,
      }),
    });
    assert.equal(revokedReg.status, 400);

    const revokedAccept = await fetch(`${baseUrl}/api/organizations/invitations/accept`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: inv2.invitationToken }),
    });
    assert.equal(revokedAccept.status, 410);
    assert.equal(
      ((await revokedAccept.json()) as { error: { code: string } }).error.code,
      'INVITATION_REVOKED',
    );
    assert.equal(
      ((await revokedReg.json()) as { error: { code: string } }).error.code,
      'INVALID_INVITATION',
    );

    // Issue a 3rd invitation, use it once, then verify replay is rejected (409)
    const inv3Res = await fetch(`${baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'grace@example.com', roles: ['SAFETY_OFFICER'] }),
    });
    assert.equal(inv3Res.status, 201);
    const inv3 = (await inv3Res.json()) as CreateInvitationResponse;

    const graceReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'grace@example.com',
        displayName: 'Grace',
        password: 'StrongPassword2026!',
        invitationToken: inv3.invitationToken,
      }),
    });
    assert.equal(graceReg.status, 201);
    const graceCookie = extractSessionCookie(graceReg.headers.get('set-cookie'));

    const replayRes = await fetch(`${baseUrl}/api/organizations/invitations/accept`, {
      method: 'POST',
      headers: { Cookie: graceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: inv3.invitationToken }),
    });
    assert.equal(replayRes.status, 409);
    assert.equal(
      ((await replayRes.json()) as { error: { code: string } }).error.code,
      'INVITATION_ALREADY_ACCEPTED',
    );
  });

  it('prevents demoting, suspending, or removing the last active organization Administrator', async () => {
    // Bob is the sole active Administrator in Org B
    const demoteLast = await fetch(
      `${baseUrl}/api/organizations/current/members/${orgBAdminId}/roles`,
      {
        method: 'PATCH',
        headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ roles: ['SUPERVISOR'] }),
      },
    );
    assert.equal(demoteLast.status, 409);
    assert.equal(
      ((await demoteLast.json()) as { error: { code: string } }).error.code,
      'LAST_ADMIN_REQUIRED',
    );

    const suspendLast = await fetch(
      `${baseUrl}/api/organizations/current/members/${orgBAdminId}/status`,
      {
        method: 'PATCH',
        headers: { Cookie: orgBAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'SUSPENDED' }),
      },
    );
    assert.equal(suspendLast.status, 409);
    assert.equal(
      ((await suspendLast.json()) as { error: { code: string } }).error.code,
      'LAST_ADMIN_REQUIRED',
    );

    const removeLast = await fetch(`${baseUrl}/api/organizations/current/members/${orgBAdminId}`, {
      method: 'DELETE',
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(removeLast.status, 409);
    assert.equal(
      ((await removeLast.json()) as { error: { code: string } }).error.code,
      'LAST_ADMIN_REQUIRED',
    );

    // Org A has TWO active admins (Alice + Dana), so Alice can remove Dana cleanly
    const orgAMembersBefore = await fetch(`${baseUrl}/api/organizations/current/members`, {
      headers: { Cookie: orgAAdminCookie },
    });
    const beforeList = (await orgAMembersBefore.json()) as OrganizationMembersResponse;
    assert.ok(beforeList.items.some((m) => m.userId === dualUserId));

    const removeDanaFromA = await fetch(
      `${baseUrl}/api/organizations/current/members/${dualUserId}`,
      {
        method: 'DELETE',
        headers: { Cookie: orgAAdminCookie },
      },
    );
    assert.equal(removeDanaFromA.status, 204);

    // Dana's active Org A access is immediately revoked on subsequent requests
    const danaBlockedInA = await fetch(`${baseUrl}/api/batteries`, {
      headers: { Cookie: dualUserCookie, 'X-Organization-Id': orgAId },
    });
    assert.equal(danaBlockedInA.status, 403);
  });

  it('separates Platform Administration from Organization Administration and enforces org suspension', async () => {
    // Org A Admin is NOT a platform admin -> blocked from /api/platform/*
    const deniedPlatform = await fetch(`${baseUrl}/api/platform/organizations`, {
      headers: { Cookie: orgAAdminCookie },
    });
    assert.equal(deniedPlatform.status, 403);
    assert.equal(
      ((await deniedPlatform.json()) as { error: { code: string } }).error.code,
      'PLATFORM_ADMIN_REQUIRED',
    );

    // Platform Admin can list all organizations' high-level metadata
    const platformOrgsRes = await fetch(`${baseUrl}/api/platform/organizations`, {
      headers: { Cookie: platformAdminCookie },
    });
    assert.equal(platformOrgsRes.status, 200);
    const platformOrgs = (await platformOrgsRes.json()) as PlatformOrganizationListResponse;
    assert.ok(platformOrgs.items.some((o) => o.id === DEFAULT_DEMO_ORGANIZATION_ID));
    assert.ok(platformOrgs.items.some((o) => o.id === orgAId));
    assert.ok(platformOrgs.items.some((o) => o.id === orgBId));

    // Platform Admin CANNOT directly access Org A's private data without being a member of Org A
    const platformCrossHeader = await fetch(`${baseUrl}/api/batteries`, {
      headers: {
        Cookie: platformAdminCookie,
        'X-Organization-Id': orgAId,
      },
    });
    assert.equal(platformCrossHeader.status, 403);

    // Platform Admin suspends Org B with mandatory reason
    const suspendB = await fetch(`${baseUrl}/api/platform/organizations/${orgBId}/suspend`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Compliance audit hold on Beta Robotics' }),
    });
    assert.equal(suspendB.status, 200);
    const suspendedOrg = (await suspendB.json()) as OrganizationSummary;
    assert.equal(suspendedOrg.status, 'SUSPENDED');
    assert.equal(suspendedOrg.suspensionReason, 'Compliance audit hold on Beta Robotics');

    // Org B Admin is immediately blocked from operational routes while Org B is suspended
    const blockedOpB = await fetch(`${baseUrl}/api/batteries`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(blockedOpB.status, 403);
    assert.equal(
      ((await blockedOpB.json()) as { error: { code: string } }).error.code,
      'ORGANIZATION_SUSPENDED',
    );

    // Platform Admin audit log contains ONLY platform events (organizationId === null)
    const platformLogsRes = await fetch(`${baseUrl}/api/platform/audit-logs`, {
      headers: { Cookie: platformAdminCookie },
    });
    assert.equal(platformLogsRes.status, 200);
    const platformLogs = (await platformLogsRes.json()) as AuditLogListResponse;
    assert.ok(platformLogs.items.some((e) => e.action === 'platform.organization_suspended'));
    assert.ok(platformLogs.items.every((e) => e.organizationId === null));

    // Platform Admin reactivates Org B -> operational access resumes cleanly
    const reactivateB = await fetch(`${baseUrl}/api/platform/organizations/${orgBId}/reactivate`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie },
    });
    assert.equal(reactivateB.status, 200);
    assert.equal(((await reactivateB.json()) as OrganizationSummary).status, 'ACTIVE');

    const resumedOpB = await fetch(`${baseUrl}/api/batteries`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(resumedOpB.status, 200);

    // Org A Admin updates Org A settings cleanly (confirming platformAdminId unused check)
    assert.ok(platformAdminId.length > 0);
    const updateOrgA = await fetch(`${baseUrl}/api/organizations/current`, {
      method: 'PATCH',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alpha Lab Updated' }),
    });
    assert.equal(updateOrgA.status, 200);
    assert.equal(((await updateOrgA.json()) as OrganizationSummary).name, 'Alpha Lab Updated');
  });

  it('allows Platform Admins to safely add an existing user to an active organization with auditing and strict isolation', async () => {
    // 1. Unauthenticated caller -> 401
    const unauthRes = await fetch(`${baseUrl}/api/platform/organizations/${orgAId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'platform.admin@example.com', roles: ['ADMINISTRATOR'] }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Non-platform Organization Administrator -> 403 PLATFORM_ADMIN_REQUIRED
    const nonPlatformRes = await fetch(`${baseUrl}/api/platform/organizations/${orgBId}/members`, {
      method: 'POST',
      headers: { Cookie: orgAAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice.org-a@example.com', roles: ['ADMINISTRATOR'] }),
    });
    assert.equal(nonPlatformRes.status, 403);
    assert.equal(
      ((await nonPlatformRes.json()) as { error: { code: string } }).error.code,
      'PLATFORM_ADMIN_REQUIRED',
    );

    // 3. Invalid roles, empty roles, missing identifier, and unknown fields (e.g. isPlatformAdmin) -> 400
    const invalidRoleRes = await fetch(`${baseUrl}/api/platform/organizations/${orgAId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob.org-b@example.com', roles: ['PLATFORM_SUPERADMIN'] }),
    });
    assert.equal(invalidRoleRes.status, 400);

    const emptyRolesRes = await fetch(`${baseUrl}/api/platform/organizations/${orgAId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob.org-b@example.com', roles: [] }),
    });
    assert.equal(emptyRolesRes.status, 400);

    const extraFieldRes = await fetch(`${baseUrl}/api/platform/organizations/${orgAId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bob.org-b@example.com',
        roles: ['ADMINISTRATOR'],
        isPlatformAdmin: true,
      }),
    });
    assert.equal(extraFieldRes.status, 400);

    // 4. Non-existent user -> 404 USER_NOT_FOUND
    const missingUserRes = await fetch(`${baseUrl}/api/platform/organizations/${orgAId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does.not.exist@example.com', roles: ['TECHNICIAN'] }),
    });
    assert.equal(missingUserRes.status, 404);
    assert.equal(
      ((await missingUserRes.json()) as { error: { code: string } }).error.code,
      'USER_NOT_FOUND',
    );

    // 5. Suspended organization rejects adding members -> 403 ORGANIZATION_SUSPENDED
    const suspendForTest = await fetch(`${baseUrl}/api/platform/organizations/${orgBId}/suspend`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Testing suspended org member rejection' }),
    });
    assert.equal(suspendForTest.status, 200);

    const addToSuspendedRes = await fetch(
      `${baseUrl}/api/platform/organizations/${orgBId}/members`,
      {
        method: 'POST',
        headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice.org-a@example.com', roles: ['TECHNICIAN'] }),
      },
    );
    assert.equal(addToSuspendedRes.status, 403);
    assert.equal(
      ((await addToSuspendedRes.json()) as { error: { code: string } }).error.code,
      'ORGANIZATION_SUSPENDED',
    );

    const reactivateAfterTest = await fetch(
      `${baseUrl}/api/platform/organizations/${orgBId}/reactivate`,
      {
        method: 'POST',
        headers: { Cookie: platformAdminCookie },
      },
    );
    assert.equal(reactivateAfterTest.status, 200);

    // 6. Deactivated user cannot be added -> 409 USER_INACTIVE
    const dormantReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dormant.user@example.com',
        displayName: 'Dormant User',
        password: 'StrongPassword2026!',
      }),
    });
    assert.equal(dormantReg.status, 201);
    const dormantUser = ((await dormantReg.json()) as AuthSessionResponse).user;
    authRepository.users.get(dormantUser.id)!.isActive = false;

    const addInactiveRes = await fetch(`${baseUrl}/api/platform/organizations/${orgAId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dormant.user@example.com', roles: ['TECHNICIAN'] }),
    });
    assert.equal(addInactiveRes.status, 409);
    assert.equal(
      ((await addInactiveRes.json()) as { error: { code: string } }).error.code,
      'USER_INACTIVE',
    );

    // 7. Create a zero-member active organization (mirroring demo-workspace with 0 members)
    //    and seed a battery pack in it to verify records are untouched and never leaked via platform API.
    const orphanOrgId = '00000000-0000-4000-8000-000000000099';
    const nowIso = new Date(clockMs).toISOString();
    authRepository.organizations.set(orphanOrgId, {
      id: orphanOrgId,
      name: 'Orphaned Seeded Workspace',
      slug: 'orphaned-seeded',
      description: 'Contains seeded batteries with 0 members initially',
      status: 'ACTIVE',
      isDemo: true,
      createdById: null,
      suspendedAt: null,
      suspendedById: null,
      suspensionReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const seededBattery = await batteryRepository.create(
      orphanOrgId,
      {
        manufacturer: 'DEMO CellWorks',
        modelName: 'DW-400',
        chemistry: 'LFP',
        isDemo: true,
      },
      null,
    );

    // Before membership assignment, Platform Admin CANNOT switch into orphanOrgId
    const preSwitchRes = await fetch(`${baseUrl}/api/organizations/switch`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: orphanOrgId }),
    });
    assert.equal(preSwitchRes.status, 403);

    // Platform Admin adds themselves to orphanOrgId with organization-level ADMINISTRATOR role
    const addSelfRes = await fetch(`${baseUrl}/api/platform/organizations/${orphanOrgId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'platform.admin@example.com',
        roles: ['ADMINISTRATOR'],
      }),
    });
    assert.equal(addSelfRes.status, 201);
    const addedBody = (await addSelfRes.json()) as PlatformAddOrganizationMemberResponse;
    assert.equal(addedBody.membership.organizationId, orphanOrgId);
    assert.deepEqual(addedBody.membership.roles, ['ADMINISTRATOR']);
    assert.equal(addedBody.organization.memberCount, 1);
    assert.equal(addedBody.user.id, platformAdminId);
    // Platform API response contains zero operational tenant data
    const addedBodyJson = JSON.stringify(addedBody);
    assert.ok(!addedBodyJson.includes('DEMO CellWorks'));
    assert.ok(!addedBodyJson.includes(seededBattery.id));

    // 8. Duplicate membership is rejected with 409 MEMBER_ALREADY_EXISTS
    const dupRes = await fetch(`${baseUrl}/api/platform/organizations/${orphanOrgId}/members`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: platformAdminId,
        roles: ['TECHNICIAN'],
      }),
    });
    assert.equal(dupRes.status, 409);
    assert.equal(
      ((await dupRes.json()) as { error: { code: string } }).error.code,
      'MEMBER_ALREADY_EXISTS',
    );

    // 9. Platform-level audit log records actor, target user, org, and assigned roles (and is NOT leaked to tenant audit logs)
    const platformLogsRes = await fetch(`${baseUrl}/api/platform/audit-logs?limit=20`, {
      headers: { Cookie: platformAdminCookie },
    });
    assert.equal(platformLogsRes.status, 200);
    const platformLogs = (await platformLogsRes.json()) as AuditLogListResponse;
    const memberAddedEvent = platformLogs.items.find(
      (entry) =>
        entry.action === 'platform.organization_member_added' &&
        entry.resourceId === addedBody.membership.membershipId,
    );
    assert.ok(memberAddedEvent);
    assert.equal(memberAddedEvent.organizationId, null);
    assert.equal(memberAddedEvent.actorUserId, platformAdminId);
    assert.equal(memberAddedEvent.metadata?.organizationId, orphanOrgId);
    assert.equal(memberAddedEvent.metadata?.organizationSlug, 'orphaned-seeded');
    assert.equal(memberAddedEvent.metadata?.targetUserId, platformAdminId);
    assert.equal(memberAddedEvent.metadata?.targetUserEmail, 'platform.admin@example.com');
    assert.deepEqual(memberAddedEvent.metadata?.assignedRoles, ['ADMINISTRATOR']);

    const orgAAuditLogs = (await (
      await fetch(`${baseUrl}/api/admin/audit-logs?limit=100`, {
        headers: { Cookie: orgAAdminCookie },
      })
    ).json()) as AuditLogListResponse;
    assert.ok(
      !orgAAuditLogs.items.some((entry) => entry.action === 'platform.organization_member_added'),
    );

    // 10. Switching to orphanOrgId now succeeds and exposes the exact untouched seeded battery pack
    const switchOrphanRes = await fetch(`${baseUrl}/api/organizations/switch`, {
      method: 'POST',
      headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: orphanOrgId }),
    });
    assert.equal(switchOrphanRes.status, 200);

    const orphanBatteriesRes = await fetch(`${baseUrl}/api/batteries`, {
      headers: { Cookie: platformAdminCookie },
    });
    assert.equal(orphanBatteriesRes.status, 200);
    const orphanBatteries = (await orphanBatteriesRes.json()) as {
      items: BatteryPack[];
      total: number;
    };
    assert.equal(orphanBatteries.total, 1);
    assert.equal(orphanBatteries.items[0]!.id, seededBattery.id);
    assert.equal(orphanBatteries.items[0]!.manufacturer, 'DEMO CellWorks');

    // 11. Adding a non-platform user as org ADMINISTRATOR NEVER grants isPlatformAdmin
    const addNonPlatformUserRes = await fetch(
      `${baseUrl}/api/platform/organizations/${orphanOrgId}/members`,
      {
        method: 'POST',
        headers: { Cookie: platformAdminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'bob.org-b@example.com',
          roles: ['ADMINISTRATOR'],
        }),
      },
    );
    assert.equal(addNonPlatformUserRes.status, 201);
    assert.equal(authRepository.users.get(orgBAdminId)!.isPlatformAdmin, false);

    const bobPlatformCheck = await fetch(`${baseUrl}/api/platform/organizations`, {
      headers: { Cookie: orgBAdminCookie },
    });
    assert.equal(bobPlatformCheck.status, 403);

    // Org A's isolated battery records remain inaccessible from orphanOrgId
    const crossTenantCheck = await fetch(`${baseUrl}/api/batteries/${orgABatteryId}`, {
      headers: { Cookie: platformAdminCookie },
    });
    assert.equal(crossTenantCheck.status, 404);
  });
});
