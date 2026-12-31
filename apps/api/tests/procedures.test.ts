import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type {
  ApprovedProcedureListResponse,
  ApprovedProcedureView,
  AuthSessionResponse,
  ProcedureDetail,
  ReviewQueueResponse,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

const DEMO_STEPS = [
  {
    stepNumber: 1,
    title: 'DEMO Step 1 -- Synthetic Intake Check',
    description: 'DEMO placeholder step verifying label visibility and fixture staging.',
    safetyNote: 'DEMO synthetic safety note -- not a real teardown instruction.',
  },
];

const DEMO_REFS = [
  {
    title: 'DEMO Synthetic Reference Document',
    citation: 'DEMO-REF-001 Rev A',
    url: null,
  },
];

describe('Procedure Management Lifecycle, RBAC, Immutability & Integrity', () => {
  const authRepository = new InMemoryAuthRepository();
  const organizationRepository = new InMemoryOrganizationRepository(authRepository);
  const auditRepository = new InMemoryAuditRepository(authRepository);
  const batteryRepository = new InMemoryBatteryRepository();
  const procedureRepository = new InMemoryProcedureRepository(authRepository, batteryRepository);
  const notificationRepository = new InMemoryNotificationRepository(authRepository);

  const app = createApp({
    batteryRepository,
    authRepository,
    organizationRepository,
    auditRepository,
    procedureRepository,
    notificationRepository,
    authSecret: 'test-procedures-secret-at-least-32-characters-long',
  });

  let baseUrl = '';
  let closeServer: () => Promise<void>;

  let adminCookie = '';
  let authorCookie = '';
  let reviewerCookie = '';
  let dualRoleCookie = '';
  let techCookie = '';

  before(async () => {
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

    async function registerAndLogin(email: string, displayName: string) {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, displayName, password: 'StrongPassword2026!' }),
      });
      assert.equal(res.status, 201);
      const cookie = extractSessionCookie(res.headers.get('set-cookie'));
      const body = (await res.json()) as AuthSessionResponse;
      return { cookie, userId: body.user.id };
    }

    const admin = await registerAndLogin('proc-admin@example.com', 'Bare Admin');
    adminCookie = admin.cookie;

    const author = await registerAndLogin('proc-author@example.com', 'Procedure Author');
    authorCookie = author.cookie;

    const reviewer = await registerAndLogin('proc-reviewer@example.com', 'Independent Reviewer');
    reviewerCookie = reviewer.cookie;

    const dual = await registerAndLogin('proc-dual@example.com', 'Author Reviewer Dual');
    dualRoleCookie = dual.cookie;

    const tech = await registerAndLogin('proc-tech@example.com', 'Shop Technician');
    techCookie = tech.cookie;

    // Assign roles via Administrator
    for (const [uid, roles] of [
      [author.userId, ['AUTHOR']],
      [reviewer.userId, ['REVIEWER']],
      [dual.userId, ['AUTHOR', 'REVIEWER']],
    ] as const) {
      const r = await fetch(`${baseUrl}/api/admin/users/${uid}/roles`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ roles }),
      });
      assert.equal(r.status, 200);
    }
  });

  after(async () => {
    await closeServer();
  });

  it('enforces RBAC: blocks bare Admin from bypassing draft/review and restricts Technician to approved only', async () => {
    // Bare Admin cannot author drafts or review (cannot bypass approval workflow)
    const adminCreate = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        code: 'PROC-ADMIN-BYPASS',
        title: 'DEMO Admin Bypass Attempt',
        batteryModelLabel: 'DEMO Pack-A',
        isDemo: true,
        scope: 'DEMO scope',
        steps: DEMO_STEPS,
        sourceReferences: DEMO_REFS,
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(adminCreate.status, 403);

    // Technician cannot access management listing or create drafts
    const techListAll = await fetch(`${baseUrl}/api/procedures`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techListAll.status, 403);

    const techQueue = await fetch(`${baseUrl}/api/procedures/review-queue`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techQueue.status, 403);

    // Technician CAN call /approved (empty initially)
    const techApproved = await fetch(`${baseUrl}/api/procedures/approved`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techApproved.status, 200);
    const approvedBody = (await techApproved.json()) as ApprovedProcedureListResponse;
    assert.equal(approvedBody.total, 0);
  });

  it('runs complete lifecycle, enforces immutability, hides non-approved versions from technicians, and logs audits', async () => {
    // 1. Author creates DEMO draft v1
    const createRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        code: 'PROC-DEMO-001',
        title: 'DEMO Synthetic Intake Workflow',
        summary: 'DEMO placeholder procedure for lifecycle verification.',
        batteryModelLabel: 'DEMO Pack-A (Synthetic)',
        isDemo: true,
        scope: 'DEMO bench staging verification only.',
        steps: DEMO_STEPS,
        sourceReferences: DEMO_REFS,
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as ProcedureDetail;
    const v1Id = created.latestVersion!.id;
    assert.equal(created.latestVersion!.status, 'DRAFT');

    // Technician cannot see DRAFT
    const techDraftCheck = await fetch(`${baseUrl}/api/procedures/approved/${created.id}`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techDraftCheck.status, 404);

    // Reviewer cannot approve a DRAFT directly (must go through IN_REVIEW)
    const directApprove = await fetch(
      `${baseUrl}/api/procedures/${created.id}/versions/${v1Id}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
        body: JSON.stringify({ decision: 'APPROVED', comments: 'Attempting skip.' }),
      },
    );
    assert.equal(directApprove.status, 409);

    // 2. Author edits DRAFT v1
    const editRes = await fetch(`${baseUrl}/api/procedures/${created.id}/versions/${v1Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({ scope: 'DEMO updated scope before submission.' }),
    });
    assert.equal(editRes.status, 200);

    // 3. Author submits v1 -> IN_REVIEW
    const submitRes = await fetch(
      `${baseUrl}/api/procedures/${created.id}/versions/${v1Id}/submit`,
      { method: 'POST', headers: { Cookie: authorCookie } },
    );
    assert.equal(submitRes.status, 200);
    const submitted = (await submitRes.json()) as ProcedureDetail;
    assert.equal(submitted.latestVersion!.status, 'IN_REVIEW');

    // Technician STILL cannot see IN_REVIEW
    const techInReview = await fetch(`${baseUrl}/api/procedures/approved/${created.id}`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techInReview.status, 404);

    // IN_REVIEW version is immutable
    const editInReview = await fetch(`${baseUrl}/api/procedures/${created.id}/versions/${v1Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({ scope: 'Illegal edit during review' }),
    });
    assert.equal(editInReview.status, 409);

    // Reviewer sees it in review queue
    const queueRes = await fetch(`${baseUrl}/api/procedures/review-queue`, {
      headers: { Cookie: reviewerCookie },
    });
    assert.equal(queueRes.status, 200);
    const queue = (await queueRes.json()) as ReviewQueueResponse;
    assert.equal(queue.total, 1);
    assert.equal(queue.items[0]?.canCurrentUserReview, true);

    // 4. Reviewer rejects v1 -> REJECTED
    const rejectRes = await fetch(
      `${baseUrl}/api/procedures/${created.id}/versions/${v1Id}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
        body: JSON.stringify({
          decision: 'REJECTED',
          comments: 'DEMO rejection: add explicit verification note.',
        }),
      },
    );
    assert.equal(rejectRes.status, 200);
    const rejected = (await rejectRes.json()) as ProcedureDetail;
    assert.equal(rejected.latestVersion!.status, 'REJECTED');

    // Technician cannot see REJECTED
    const techRejected = await fetch(`${baseUrl}/api/procedures/approved/${created.id}`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techRejected.status, 404);

    // 5. Author creates v2 DRAFT, submits, and Reviewer approves v2
    const v2Res = await fetch(`${baseUrl}/api/procedures/${created.id}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        scope: 'DEMO v2 revised scope with verification note.',
        steps: DEMO_STEPS,
        sourceReferences: DEMO_REFS,
        changeSummary: 'Addressed reviewer comments.',
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(v2Res.status, 201);
    const withV2 = (await v2Res.json()) as ProcedureDetail;
    const v2Id = withV2.latestVersion!.id;
    assert.equal(withV2.latestVersion!.versionNumber, 2);

    const submitV2 = await fetch(
      `${baseUrl}/api/procedures/${created.id}/versions/${v2Id}/submit`,
      { method: 'POST', headers: { Cookie: authorCookie } },
    );
    assert.equal(submitV2.status, 200);

    const approveV2 = await fetch(
      `${baseUrl}/api/procedures/${created.id}/versions/${v2Id}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
        body: JSON.stringify({
          decision: 'APPROVED',
          comments: 'DEMO approval: verified synthetic placeholder content.',
        }),
      },
    );
    assert.equal(approveV2.status, 200);

    // 6. Approved v2 is strictly IMMUTABLE
    const mutateApproved = await fetch(`${baseUrl}/api/procedures/${created.id}/versions/${v2Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({ scope: 'Attempted in-place mutation of approved version' }),
    });
    assert.equal(mutateApproved.status, 409);

    // 7. Technician can now retrieve ONLY the active approved v2
    const techApprovedSingle = await fetch(`${baseUrl}/api/procedures/approved/${created.id}`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(techApprovedSingle.status, 200);
    const approvedView = (await techApprovedSingle.json()) as ApprovedProcedureView;
    assert.equal(approvedView.approvedVersion.versionNumber, 2);
    assert.equal(approvedView.integrityVerified, true);

    // 8. Integrity verification failure (simulate direct DB tampering -> fails closed!)
    const stored = procedureRepository.procedures.get(created.id)!;
    const storedV2 = stored.versions.find((v) => v.id === v2Id)!;
    const originalScope = storedV2.scope;
    storedV2.scope = 'TAMPERED IN DATABASE WITHOUT UPDATING HASH';

    const tamperedSingle = await fetch(`${baseUrl}/api/procedures/approved/${created.id}`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(tamperedSingle.status, 500);
    const tamperedBody = (await tamperedSingle.json()) as { error: { code: string } };
    assert.equal(tamperedBody.error.code, 'INTEGRITY_CHECK_FAILED');

    const tamperedList = await fetch(`${baseUrl}/api/procedures/approved`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(tamperedList.status, 200);
    const tamperedListBody = (await tamperedList.json()) as ApprovedProcedureListResponse;
    assert.equal(tamperedListBody.total, 0);

    // Restore valid scope, then archive procedure -> disappears from technician view
    storedV2.scope = originalScope;
    const archiveRes = await fetch(`${baseUrl}/api/procedures/${created.id}/archive`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(archiveRes.status, 200);

    const afterArchive = await fetch(`${baseUrl}/api/procedures/approved/${created.id}`, {
      headers: { Cookie: techCookie },
    });
    assert.equal(afterArchive.status, 404);

    // Audit trail captures all lifecycle + integrity failure events
    const actions = new Set(auditRepository.entries.map((e) => e.action));
    for (const expectedAction of [
      'procedure.created',
      'procedure.version_updated',
      'procedure.version_submitted',
      'procedure.version_rejected',
      'procedure.version_created',
      'procedure.version_approved',
      'procedure.integrity_failure',
      'procedure.archived',
    ]) {
      assert.ok(actions.has(expectedAction), `Expected audit action ${expectedAction}`);
    }
  });

  it('rejects self-approval by dual-role Author+Reviewer and blocks AI-generated content approval', async () => {
    // Dual-role user creates and submits a procedure
    const createRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dualRoleCookie },
      body: JSON.stringify({
        code: 'PROC-DEMO-SELF',
        title: 'DEMO Self Approval Test',
        batteryModelLabel: 'DEMO Pack-B',
        isDemo: true,
        scope: 'DEMO scope for separation of duties test.',
        steps: DEMO_STEPS,
        sourceReferences: DEMO_REFS,
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(createRes.status, 201);
    const proc = (await createRes.json()) as ProcedureDetail;
    const v1Id = proc.latestVersion!.id;

    const submitRes = await fetch(`${baseUrl}/api/procedures/${proc.id}/versions/${v1Id}/submit`, {
      method: 'POST',
      headers: { Cookie: dualRoleCookie },
    });
    assert.equal(submitRes.status, 200);

    // Same dual-role user attempts to approve own procedure -> 403 SELF_APPROVAL_FORBIDDEN
    const selfApprove = await fetch(
      `${baseUrl}/api/procedures/${proc.id}/versions/${v1Id}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: dualRoleCookie },
        body: JSON.stringify({ decision: 'APPROVED', comments: 'Trying to self approve.' }),
      },
    );
    assert.equal(selfApprove.status, 403);
    const selfErr = (await selfApprove.json()) as { error: { code: string } };
    assert.equal(selfErr.error.code, 'SELF_APPROVAL_FORBIDDEN');

    // AI-generated draft cannot be submitted for approval
    const aiCreate = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        code: 'PROC-DEMO-AI',
        title: 'DEMO AI Content Block Test',
        batteryModelLabel: 'DEMO Pack-C',
        isDemo: true,
        scope: 'DEMO AI-assisted draft.',
        steps: DEMO_STEPS,
        sourceReferences: DEMO_REFS,
        contentOrigin: 'AI_ASSISTED',
        isAiGenerated: true,
      }),
    });
    assert.equal(aiCreate.status, 201);
    const aiProc = (await aiCreate.json()) as ProcedureDetail;

    const aiSubmit = await fetch(
      `${baseUrl}/api/procedures/${aiProc.id}/versions/${aiProc.latestVersion!.id}/submit`,
      { method: 'POST', headers: { Cookie: authorCookie } },
    );
    assert.equal(aiSubmit.status, 422);
    const aiErr = (await aiSubmit.json()) as { error: { code: string } };
    assert.equal(aiErr.error.code, 'AI_CONTENT_APPROVAL_FORBIDDEN');
  });
});
