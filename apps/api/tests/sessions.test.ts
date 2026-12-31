import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type {
  AuthSessionResponse,
  BatteryPack,
  ProcedureDetail,
  SessionHistoryResponse,
  SessionObservation,
  SessionOperatorsResponse,
  TeardownSessionDetail,
  TeardownSessionListResponse,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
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

const DEMO_STEPS_V1 = [
  {
    stepNumber: 1,
    title: 'DEMO Step 1 -- Synthetic Intake Verification',
    description: 'DEMO placeholder step confirming fixture staging and reference ID check.',
    safetyNote: 'DEMO synthetic safety note -- not a real teardown instruction.',
  },
];

const DEMO_STEPS_V2 = [
  ...DEMO_STEPS_V1,
  {
    stepNumber: 2,
    title: 'DEMO Step 2 -- Synthetic Documentation Sign-off',
    description: 'DEMO placeholder step added in revision 2 for historical reference testing.',
    safetyNote: null,
  },
];

const DEMO_REFS = [
  {
    title: 'DEMO Synthetic Reference Sheet',
    citation: 'DEMO-REF-SES-001 Rev 1',
    url: null,
  },
];

describe('Teardown Session Management Lifecycle, RBAC, Procedure Pinning & Append-Only Observations', () => {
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
  const notificationRepository = new InMemoryNotificationRepository(authRepository);

  const app = createApp({
    batteryRepository,
    authRepository,
    organizationRepository,
    auditRepository,
    procedureRepository,
    sessionRepository,
    notificationRepository,
    authSecret: 'test-sessions-secret-at-least-32-characters-long',
  });

  let baseUrl = '';
  let closeServer: () => Promise<void>;

  let adminCookie = '';
  let supervisorCookie = '';
  let authorCookie = '';
  let reviewerCookie = '';
  let safetyOfficerCookie = '';
  let tech1Cookie = '';
  let tech2Cookie = '';

  let authorId = '';
  let tech1Id = '';
  let tech2Id = '';
  let batteryId = '';
  let approvedProcId = '';
  let approvedV1Id = '';
  let draftVersionId = '';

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

    async function register(email: string, displayName: string) {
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

    const admin = await register('ses-admin@example.com', 'Session Admin');
    adminCookie = admin.cookie;

    const supervisor = await register('ses-supervisor@example.com', 'Bay Supervisor');
    supervisorCookie = supervisor.cookie;

    const author = await register('ses-author@example.com', 'Procedure Author');
    authorCookie = author.cookie;
    authorId = author.userId;

    const reviewer = await register('ses-reviewer@example.com', 'Independent Reviewer');
    reviewerCookie = reviewer.cookie;

    const safety = await register('ses-safety@example.com', 'Safety Officer');
    safetyOfficerCookie = safety.cookie;

    const tech1 = await register('ses-tech1@example.com', 'Technician One');
    tech1Cookie = tech1.cookie;
    tech1Id = tech1.userId;

    const tech2 = await register('ses-tech2@example.com', 'Technician Two');
    tech2Cookie = tech2.cookie;
    tech2Id = tech2.userId;

    // Assign roles via Administrator
    for (const [uid, roles] of [
      [supervisor.userId, ['SUPERVISOR']],
      [author.userId, ['AUTHOR']],
      [reviewer.userId, ['REVIEWER']],
      [safety.userId, ['SAFETY_OFFICER']],
    ] as const) {
      const r = await fetch(`${baseUrl}/api/admin/users/${uid}/roles`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ roles }),
      });
      assert.equal(r.status, 200);
    }

    // Create a DEMO battery pack
    const batteryRes = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        manufacturer: 'DEMO Motors',
        modelName: 'DEMO-SES-PACK-100',
        chemistry: 'LFP',
        isDemo: true,
      }),
    });
    assert.equal(batteryRes.status, 201);
    const battery = (await batteryRes.json()) as BatteryPack;
    batteryId = battery.id;

    // Create & approve a DEMO procedure (v1)
    const createProcRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        code: 'DEMO-PROC-SES-001',
        title: 'DEMO Session Reference Procedure',
        batteryPackId: batteryId,
        isDemo: true,
        scope: 'DEMO synthetic scope for teardown session tests.',
        steps: DEMO_STEPS_V1,
        sourceReferences: DEMO_REFS,
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(createProcRes.status, 201);
    const proc = (await createProcRes.json()) as ProcedureDetail;
    approvedProcId = proc.id;
    approvedV1Id = proc.latestVersion!.id;

    const submitRes = await fetch(
      `${baseUrl}/api/procedures/${approvedProcId}/versions/${approvedV1Id}/submit`,
      { method: 'POST', headers: { Cookie: authorCookie } },
    );
    assert.equal(submitRes.status, 200);

    const approveRes = await fetch(
      `${baseUrl}/api/procedures/${approvedProcId}/versions/${approvedV1Id}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
        body: JSON.stringify({
          decision: 'APPROVED',
          comments: 'Approved synthetic DEMO procedure v1 for session tests.',
        }),
      },
    );
    assert.equal(approveRes.status, 200);

    // Create a second procedure left in DRAFT (must NEVER be usable in a session)
    const draftRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        code: 'DEMO-PROC-DRAFT-ONLY',
        title: 'DEMO Unapproved Draft Procedure',
        batteryPackId: batteryId,
        isDemo: true,
        scope: 'Unapproved draft scope.',
        steps: DEMO_STEPS_V1,
        sourceReferences: DEMO_REFS,
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(draftRes.status, 201);
    const draftProc = (await draftRes.json()) as ProcedureDetail;
    draftVersionId = draftProc.latestVersion!.id;
  });

  after(async () => {
    await closeServer();
  });

  it('enforces RBAC on session endpoints and operator listing', async () => {
    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/sessions`);
    assert.equal(unauth.status, 401);

    // Roles without sessions:manage or sessions:execute are forbidden
    for (const cookie of [authorCookie, reviewerCookie, safetyOfficerCookie]) {
      const listRes = await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: cookie } });
      assert.equal(listRes.status, 403);

      const opsRes = await fetch(`${baseUrl}/api/sessions/operators`, {
        headers: { Cookie: cookie },
      });
      assert.equal(opsRes.status, 403);
    }

    // Technician cannot list operators or create sessions
    const techOps = await fetch(`${baseUrl}/api/sessions/operators`, {
      headers: { Cookie: tech1Cookie },
    });
    assert.equal(techOps.status, 403);

    const techCreate = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-TECH-DENY',
        batteryPackId: batteryId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: tech1Id,
        isDemo: true,
      }),
    });
    assert.equal(techCreate.status, 403);

    // Supervisor can list assignable operators (only active users with sessions:execute)
    const supOps = await fetch(`${baseUrl}/api/sessions/operators`, {
      headers: { Cookie: supervisorCookie },
    });
    assert.equal(supOps.status, 200);
    const opsBody = (await supOps.json()) as SessionOperatorsResponse;
    assert.ok(opsBody.items.some((u) => u.id === tech1Id));
    assert.ok(opsBody.items.some((u) => u.id === tech2Id));
    assert.equal(
      opsBody.items.some((u) => u.id === authorId),
      false,
    );
  });

  it('rejects unapproved procedure versions and ineligible operators on session creation', async () => {
    // Reject DRAFT procedure version
    const draftAttempt = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-BAD-PROC',
        batteryPackId: batteryId,
        procedureVersionId: draftVersionId,
        assignedOperatorId: tech1Id,
        isDemo: true,
      }),
    });
    assert.equal(draftAttempt.status, 422);
    const draftErr = (await draftAttempt.json()) as { error: { code: string } };
    assert.equal(draftErr.error.code, 'PROCEDURE_VERSION_NOT_ELIGIBLE');

    // Reject operator without sessions:execute (Author)
    const badOpAttempt = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-BAD-OP',
        batteryPackId: batteryId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: authorId,
        isDemo: true,
      }),
    });
    assert.equal(badOpAttempt.status, 400);
    const badOpErr = (await badOpAttempt.json()) as { error: { code: string } };
    assert.equal(badOpErr.error.code, 'INVALID_OPERATOR');
  });

  it('runs full lifecycle, enforces technician assignment isolation, append-only observations, and invalid transition checks', async () => {
    // 1. Supervisor creates PLANNED session assigned to Tech 1
    const createRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-001',
        batteryPackId: batteryId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: tech1Id,
        summary: 'DEMO synthetic planned session for Bay 1.',
        isDemo: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as TeardownSessionDetail;
    assert.equal(created.status, 'PLANNED');
    assert.equal(created.procedureVersionId, approvedV1Id);
    assert.equal(created.procedureVersion.versionNumber, 1);
    assert.equal(created.assignedOperator.id, tech1Id);

    // 2. Tech 1 sees the session; Tech 2 does NOT see it and cannot access or mutate it
    const tech1List = (await (
      await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: tech1Cookie } })
    ).json()) as TeardownSessionListResponse;
    assert.equal(
      tech1List.items.some((s) => s.id === created.id),
      true,
    );

    const tech2List = (await (
      await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: tech2Cookie } })
    ).json()) as TeardownSessionListResponse;
    assert.equal(
      tech2List.items.some((s) => s.id === created.id),
      false,
    );

    for (const [method, path, body] of [
      ['GET', `/api/sessions/${created.id}`, undefined],
      ['GET', `/api/sessions/${created.id}/history`, undefined],
      ['POST', `/api/sessions/${created.id}/start`, {}],
      ['POST', `/api/sessions/${created.id}/pause`, {}],
      ['POST', `/api/sessions/${created.id}/resume`, {}],
      ['POST', `/api/sessions/${created.id}/complete`, {}],
      [
        'POST',
        `/api/sessions/${created.id}/observations`,
        { observationType: 'GENERAL_OBSERVATION', description: 'Unauthorized observation attempt' },
      ],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          Cookie: tech2Cookie,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      assert.equal(res.status, 403, `Expected 403 for unassigned Tech 2 on ${method} ${path}`);
    }

    // 3. Invalid transitions while PLANNED: cannot pause, resume, complete, or record observations
    for (const path of [
      `/api/sessions/${created.id}/pause`,
      `/api/sessions/${created.id}/resume`,
      `/api/sessions/${created.id}/complete`,
    ]) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 409, `Expected 409 on ${path} while PLANNED`);
    }

    const obsBeforeStart = await fetch(`${baseUrl}/api/sessions/${created.id}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        observationType: 'GENERAL_OBSERVATION',
        description: 'Cannot log before start.',
      }),
    });
    assert.equal(obsBeforeStart.status, 409);

    // Technician cannot cancel their own session (sessions:manage required)
    const techCancel = await fetch(`${baseUrl}/api/sessions/${created.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ reason: 'Technician attempting cancel' }),
    });
    assert.equal(techCancel.status, 403);

    // 4. Tech 1 starts session (PLANNED -> IN_PROGRESS)
    const startRes = await fetch(`${baseUrl}/api/sessions/${created.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ notes: 'DEMO shift intake started' }),
    });
    assert.equal(startRes.status, 200);
    const started = (await startRes.json()) as TeardownSessionDetail;
    assert.equal(started.status, 'IN_PROGRESS');
    assert.ok(started.startedAt);
    assert.equal(started.startedBy?.id, tech1Id);

    // 5. Append structured observations across categories (IN_PROGRESS)
    const obs1Res = await fetch(`${baseUrl}/api/sessions/${created.id}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        observationType: 'ANOMALY',
        description: 'DEMO synthetic enclosure fastener label discrepancy noted.',
        referenceMetadata: {
          label: 'DEMO intake photo ref',
          referenceId: 'DEMO-IMG-001',
          mimeType: 'image/jpeg',
          uri: null,
        },
      }),
    });
    assert.equal(obs1Res.status, 201);
    const obs1 = (await obs1Res.json()) as SessionObservation;
    assert.equal(obs1.recordedBy.id, tech1Id);
    assert.equal(obs1.observationType, 'ANOMALY');
    assert.equal(obs1.referenceMetadata?.referenceId, 'DEMO-IMG-001');

    // Verify no PATCH/DELETE observation or session endpoints exist (append-only & no silent deletion)
    const patchObs = await fetch(`${baseUrl}/api/sessions/${created.id}/observations/${obs1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ description: 'Attempted overwrite' }),
    });
    assert.equal(patchObs.status, 404);

    const deleteSession = await fetch(`${baseUrl}/api/sessions/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: supervisorCookie },
    });
    assert.equal(deleteSession.status, 404);

    // 6. Pause (IN_PROGRESS -> PAUSED)
    const pauseRes = await fetch(`${baseUrl}/api/sessions/${created.id}/pause`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ notes: 'DEMO shift handover pause' }),
    });
    assert.equal(pauseRes.status, 200);
    const paused = (await pauseRes.json()) as TeardownSessionDetail;
    assert.equal(paused.status, 'PAUSED');
    assert.ok(paused.pausedAt);

    // Cannot complete while PAUSED
    const completePaused = await fetch(`${baseUrl}/api/sessions/${created.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ summary: 'Should fail while paused' }),
    });
    assert.equal(completePaused.status, 409);

    // Can record an observation while PAUSED
    const obs2Res = await fetch(`${baseUrl}/api/sessions/${created.id}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        observationType: 'EQUIPMENT_ISSUE',
        description: 'DEMO torque logger calibration certificate check logged during pause.',
      }),
    });
    assert.equal(obs2Res.status, 201);

    // 7. Resume (PAUSED -> IN_PROGRESS)
    const resumeRes = await fetch(`${baseUrl}/api/sessions/${created.id}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    assert.equal(resumeRes.status, 200);
    const resumed = (await resumeRes.json()) as TeardownSessionDetail;
    assert.equal(resumed.status, 'IN_PROGRESS');
    assert.equal(resumed.pausedAt, null);

    // 8. Complete (IN_PROGRESS -> COMPLETED)
    const completeRes = await fetch(`${baseUrl}/api/sessions/${created.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ summary: 'DEMO session completed with 2 observations recorded.' }),
    });
    assert.equal(completeRes.status, 200);
    const completed = (await completeRes.json()) as TeardownSessionDetail;
    assert.equal(completed.status, 'COMPLETED');
    assert.ok(completed.completedAt);
    assert.equal(completed.completedBy?.id, tech1Id);
    assert.equal(completed.observationCount, 2);
    assert.equal(completed.observations.length, 2);

    // Cannot cancel, pause, start, or log observations after COMPLETED
    const cancelCompleted = await fetch(`${baseUrl}/api/sessions/${created.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ reason: 'Cannot cancel completed session' }),
    });
    assert.equal(cancelCompleted.status, 409);

    const obsAfterComplete = await fetch(`${baseUrl}/api/sessions/${created.id}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        observationType: 'OTHER',
        description: 'Cannot append after completion.',
      }),
    });
    assert.equal(obsAfterComplete.status, 409);

    // 9. History preserves chronological lifecycle events & observations
    const historyRes = await fetch(`${baseUrl}/api/sessions/${created.id}/history`, {
      headers: { Cookie: tech1Cookie },
    });
    assert.equal(historyRes.status, 200);
    const history = (await historyRes.json()) as SessionHistoryResponse;
    assert.deepEqual(
      history.events.map((e) => e.eventType),
      [
        'CREATED',
        'STARTED',
        'OBSERVATION_RECORDED',
        'PAUSED',
        'OBSERVATION_RECORDED',
        'RESUMED',
        'COMPLETED',
      ],
    );
    assert.equal(history.observations.length, 2);

    // 10. Audit log recorded all lifecycle actions
    const auditActions = new Set(auditRepository.entries.map((e) => e.action));
    for (const expectedAction of [
      'session.created',
      'session.started',
      'session.observation_recorded',
      'session.paused',
      'session.resumed',
      'session.completed',
    ]) {
      assert.ok(auditActions.has(expectedAction), `Missing audit action ${expectedAction}`);
    }
  });

  it('preserves historical pinned procedure version on active sessions while blocking start of PLANNED sessions when superseded or tampered', async () => {
    // Create TWO planned sessions pinned to approved v1
    const sActiveRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-HIST-ACTIVE',
        batteryPackId: batteryId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: tech1Id,
        isDemo: true,
      }),
    });
    assert.equal(sActiveRes.status, 201);
    const sActive = (await sActiveRes.json()) as TeardownSessionDetail;

    const sPlannedRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-HIST-PLANNED',
        batteryPackId: batteryId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: tech2Id,
        isDemo: true,
      }),
    });
    assert.equal(sPlannedRes.status, 201);
    const sPlanned = (await sPlannedRes.json()) as TeardownSessionDetail;

    // Start sActive while v1 is still the active approved version
    const startActiveRes = await fetch(`${baseUrl}/api/sessions/${sActive.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    assert.equal(startActiveRes.status, 200);

    // Now Author creates v2, submits, and Reviewer approves v2 (archiving v1)
    const v2CreateRes = await fetch(`${baseUrl}/api/procedures/${approvedProcId}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        scope: 'DEMO synthetic scope v2.',
        steps: DEMO_STEPS_V2,
        sourceReferences: DEMO_REFS,
        changeSummary: 'Added synthetic step 2',
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(v2CreateRes.status, 201);
    const procWithV2 = (await v2CreateRes.json()) as ProcedureDetail;
    const v2Id = procWithV2.latestVersion!.id;

    const submitV2 = await fetch(
      `${baseUrl}/api/procedures/${approvedProcId}/versions/${v2Id}/submit`,
      { method: 'POST', headers: { Cookie: authorCookie } },
    );
    assert.equal(submitV2.status, 200);

    const approveV2 = await fetch(
      `${baseUrl}/api/procedures/${approvedProcId}/versions/${v2Id}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
        body: JSON.stringify({
          decision: 'APPROVED',
          comments: 'Approving v2 supersedes v1.',
        }),
      },
    );
    assert.equal(approveV2.status, 200);

    // A) sPlanned MUST BE BLOCKED from starting because v1 was superseded/archived
    const blockedStart = await fetch(`${baseUrl}/api/sessions/${sPlanned.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech2Cookie },
      body: JSON.stringify({}),
    });
    assert.equal(blockedStart.status, 409);
    const blockedBody = (await blockedStart.json()) as { error: { code: string } };
    assert.equal(blockedBody.error.code, 'PROCEDURE_VERSION_NOT_ELIGIBLE');
    assert.ok(
      auditRepository.entries.some(
        (e) => e.action === 'session.start_blocked_procedure_ineligible',
      ),
    );

    // Supervisor can cancel sPlanned cleanly with a reason
    const cancelPlanned = await fetch(`${baseUrl}/api/sessions/${sPlanned.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ reason: 'Superseded by v2 before session start.' }),
    });
    assert.equal(cancelPlanned.status, 200);
    const cancelled = (await cancelPlanned.json()) as TeardownSessionDetail;
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.cancellationReason, 'Superseded by v2 before session start.');
    assert.ok(auditRepository.entries.some((e) => e.action === 'session.cancelled'));

    // B) sActive STILL preserves exact historical v1 reference and completes cleanly
    const completeActive = await fetch(`${baseUrl}/api/sessions/${sActive.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ summary: 'Completed under historical v1 reference.' }),
    });
    assert.equal(completeActive.status, 200);
    const activeCompleted = (await completeActive.json()) as TeardownSessionDetail;
    assert.equal(activeCompleted.procedureVersionId, approvedV1Id);
    assert.equal(activeCompleted.procedureVersion.versionNumber, 1);
    assert.equal(activeCompleted.procedureVersion.status, 'ARCHIVED');

    // C) Integrity failure check: plan a session on v2, tamper with v2's scope in storage, and verify start fails closed (500)
    const sTamperRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-TAMPER-CHK',
        batteryPackId: batteryId,
        procedureVersionId: v2Id,
        assignedOperatorId: tech1Id,
        isDemo: true,
      }),
    });
    assert.equal(sTamperRes.status, 201);
    const sTamper = (await sTamperRes.json()) as TeardownSessionDetail;

    const storedProc = procedureRepository.procedures.get(approvedProcId)!;
    const storedV2 = storedProc.versions.find((v) => v.id === v2Id)!;
    storedV2.scope = 'TAMPERED OUT-OF-BAND SCOPE';

    const tamperStart = await fetch(`${baseUrl}/api/sessions/${sTamper.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    assert.equal(tamperStart.status, 500);
    const tamperBody = (await tamperStart.json()) as { error: { code: string } };
    assert.equal(tamperBody.error.code, 'INTEGRITY_CHECK_FAILED');
  });
});
