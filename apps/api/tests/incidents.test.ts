import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type {
  AuthSessionResponse,
  BatteryPack,
  IncidentDetail,
  IncidentHistoryResponse,
  IncidentInvestigatorsResponse,
  IncidentListResponse,
  IncidentNote,
  ProcedureDetail,
  SessionObservation,
  TeardownSessionDetail,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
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

describe('Incident Management Lifecycle, Observation Escalation, Duplicate Prevention, RBAC & Audit', () => {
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
  const notificationRepository = new InMemoryNotificationRepository(authRepository);

  const app = createApp({
    batteryRepository,
    authRepository,
    organizationRepository,
    auditRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
    notificationRepository,
    authSecret: 'test-incidents-secret-at-least-32-characters-long',
  });

  let baseUrl = '';
  let closeServer: () => Promise<void>;

  let adminCookie = '';
  let supervisorCookie = '';
  let safetyOfficerCookie = '';
  let authorCookie = '';
  let reviewerCookie = '';
  let tech1Cookie = '';
  let tech2Cookie = '';

  let supervisorId = '';
  let safetyOfficerId = '';
  let authorId = '';
  let tech1Id = '';

  let batteryId = '';
  let sessionId = '';
  let anomalyObsId = '';
  let generalObsId = '';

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

    const admin = await register('inc-admin@example.com', 'Incident Admin');
    adminCookie = admin.cookie;

    const supervisor = await register('inc-sup@example.com', 'Shift Supervisor');
    supervisorCookie = supervisor.cookie;
    supervisorId = supervisor.userId;

    const safety = await register('inc-safety@example.com', 'Lead Safety Officer');
    safetyOfficerCookie = safety.cookie;
    safetyOfficerId = safety.userId;

    const author = await register('inc-author@example.com', 'Procedure Author');
    authorCookie = author.cookie;
    authorId = author.userId;

    const reviewer = await register('inc-reviewer@example.com', 'Procedure Reviewer');
    reviewerCookie = reviewer.cookie;

    const tech1 = await register('inc-tech1@example.com', 'Technician One');
    tech1Cookie = tech1.cookie;
    tech1Id = tech1.userId;

    const tech2 = await register('inc-tech2@example.com', 'Technician Two');
    tech2Cookie = tech2.cookie;

    for (const [uid, roles] of [
      [supervisor.userId, ['SUPERVISOR']],
      [safety.userId, ['SAFETY_OFFICER']],
      [author.userId, ['AUTHOR']],
      [reviewer.userId, ['REVIEWER']],
    ] as const) {
      const r = await fetch(`${baseUrl}/api/admin/users/${uid}/roles`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ roles }),
      });
      assert.equal(r.status, 200);
    }

    // Create DEMO battery pack
    const batRes = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        manufacturer: 'DEMO Motors',
        modelName: 'DEMO-INC-PACK-75',
        chemistry: 'NMC',
        isDemo: true,
      }),
    });
    assert.equal(batRes.status, 201);
    batteryId = ((await batRes.json()) as BatteryPack).id;

    // Create & approve DEMO procedure
    const procRes = await fetch(`${baseUrl}/api/procedures`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        code: 'DEMO-PROC-INC-01',
        title: 'DEMO Incident Test Procedure',
        batteryPackId: batteryId,
        isDemo: true,
        scope: 'DEMO synthetic scope for incident testing.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Intake Step',
            description: 'Synthetic DEMO intake verification.',
            safetyNote: null,
          },
        ],
        sourceReferences: [{ title: 'DEMO Ref', citation: 'DEMO-INC-REF-1', url: null }],
        contentOrigin: 'DEMO_SYNTHETIC',
      }),
    });
    assert.equal(procRes.status, 201);
    const proc = (await procRes.json()) as ProcedureDetail;
    const v1Id = proc.latestVersion!.id;

    assert.equal(
      (
        await fetch(`${baseUrl}/api/procedures/${proc.id}/versions/${v1Id}/submit`, {
          method: 'POST',
          headers: { Cookie: authorCookie },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/procedures/${proc.id}/versions/${v1Id}/review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
          body: JSON.stringify({ decision: 'APPROVED', comments: 'Approved DEMO procedure.' }),
        })
      ).status,
      200,
    );

    // Plan and start a session assigned to Tech 1, and record observations
    const sesRes = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-INC-001',
        batteryPackId: batteryId,
        procedureVersionId: v1Id,
        assignedOperatorId: tech1Id,
        isDemo: true,
      }),
    });
    assert.equal(sesRes.status, 201);
    sessionId = ((await sesRes.json()) as TeardownSessionDetail).id;

    assert.equal(
      (
        await fetch(`${baseUrl}/api/sessions/${sessionId}/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
          body: JSON.stringify({}),
        })
      ).status,
      200,
    );

    const anomalyRes = await fetch(`${baseUrl}/api/sessions/${sessionId}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        observationType: 'ANOMALY',
        description: 'DEMO synthetic housing seal deformation observed during intake.',
      }),
    });
    assert.equal(anomalyRes.status, 201);
    anomalyObsId = ((await anomalyRes.json()) as SessionObservation).id;

    const genRes = await fetch(`${baseUrl}/api/sessions/${sessionId}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        observationType: 'GENERAL_OBSERVATION',
        description: 'DEMO routine ambient lighting note.',
      }),
    });
    assert.equal(genRes.status, 201);
    generalObsId = ((await genRes.json()) as SessionObservation).id;
  });

  after(async () => {
    await closeServer();
  });

  it('enforces RBAC on listing, investigators, and role isolation', async () => {
    // Unauthenticated rejected
    assert.equal((await fetch(`${baseUrl}/api/incidents`)).status, 401);

    // Author & Reviewer have no incident permissions -> 403
    for (const cookie of [authorCookie, reviewerCookie]) {
      assert.equal(
        (await fetch(`${baseUrl}/api/incidents`, { headers: { Cookie: cookie } })).status,
        403,
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/incidents/investigators`, { headers: { Cookie: cookie } }))
          .status,
        403,
      );
    }

    // Technician cannot list investigators
    assert.equal(
      (await fetch(`${baseUrl}/api/incidents/investigators`, { headers: { Cookie: tech1Cookie } }))
        .status,
      403,
    );

    // Supervisor can list active investigators (Supervisors, Safety Officers, Admins only)
    const invRes = await fetch(`${baseUrl}/api/incidents/investigators`, {
      headers: { Cookie: supervisorCookie },
    });
    assert.equal(invRes.status, 200);
    const invBody = (await invRes.json()) as IncidentInvestigatorsResponse;
    assert.ok(invBody.items.some((u) => u.id === supervisorId));
    assert.ok(invBody.items.some((u) => u.id === safetyOfficerId));
    assert.equal(
      invBody.items.some((u) => u.id === tech1Id || u.id === authorId),
      false,
    );
  });

  it('supports observation escalation, preserves original observation, and prevents unauthorized duplicates', async () => {
    // Ineligible observation type (GENERAL_OBSERVATION) rejected with 422
    const badObsType = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        sessionId,
        observationId: generalObsId,
        incidentCode: 'DEMO-INC-BAD-OBS',
        title: 'Should reject general observation',
        classification: 'OTHER',
        severity: 'LOW',
        isDemo: true,
      }),
    });
    assert.equal(badObsType.status, 422);

    // Unassigned Tech 2 cannot escalate an observation on Tech 1's session
    const tech2Escalate = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech2Cookie },
      body: JSON.stringify({
        sessionId,
        observationId: anomalyObsId,
        incidentCode: 'DEMO-INC-UNAUTH',
        title: 'Unauthorized escalation attempt',
        classification: 'ANOMALY',
        severity: 'MEDIUM',
        isDemo: true,
      }),
    });
    assert.equal(tech2Escalate.status, 403);

    // Tech 1 escalates their ANOMALY observation into an OPEN incident
    const createRes = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        sessionId,
        observationId: anomalyObsId,
        incidentCode: 'DEMO-INC-OBS-001',
        title: 'DEMO Seal Deformation Escalation',
        classification: 'ANOMALY',
        severity: 'HIGH',
        isDemo: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as IncidentDetail;
    assert.equal(created.status, 'OPEN');
    assert.equal(created.teardownSessionId, sessionId);
    assert.equal(created.sessionObservationId, anomalyObsId);
    assert.equal(created.batteryPackId, batteryId);
    assert.equal(created.sessionObservation?.id, anomalyObsId);
    assert.equal(created.isDemo, true);

    // Duplicate incident for the same observation is rejected by default (409)
    const dupDefault = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionId,
        observationId: anomalyObsId,
        incidentCode: 'DEMO-INC-OBS-DUP1',
        title: 'Duplicate without authorization',
        classification: 'ANOMALY',
        severity: 'MEDIUM',
        isDemo: true,
      }),
    });
    assert.equal(dupDefault.status, 409);
    assert.equal(
      ((await dupDefault.json()) as { error: { code: string } }).error.code,
      'DUPLICATE_OBSERVATION_INCIDENT',
    );

    // Technician cannot authorize duplicate override (403)
    const techDupOverride = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        sessionId,
        observationId: anomalyObsId,
        incidentCode: 'DEMO-INC-OBS-DUP2',
        title: 'Technician override attempt',
        classification: 'ANOMALY',
        severity: 'MEDIUM',
        allowDuplicate: true,
        duplicateJustification: 'Technician should not be allowed to authorize duplicates.',
        isDemo: true,
      }),
    });
    assert.equal(techDupOverride.status, 403);

    // Manager attempting allowDuplicate without justification fails (400)
    const missingJust = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionId,
        observationId: anomalyObsId,
        incidentCode: 'DEMO-INC-OBS-DUP3',
        title: 'Missing justification',
        classification: 'ANOMALY',
        severity: 'MEDIUM',
        allowDuplicate: true,
        isDemo: true,
      }),
    });
    assert.equal(missingJust.status, 400);

    // Authorized Supervisor with explicit justification CAN create a follow-up incident
    const authorizedDup = await fetch(`${baseUrl}/api/incidents/from-observation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionId,
        observationId: anomalyObsId,
        incidentCode: 'DEMO-INC-OBS-002',
        title: 'DEMO Secondary Equipment Review',
        classification: 'EQUIPMENT_FAILURE',
        severity: 'MEDIUM',
        allowDuplicate: true,
        duplicateJustification:
          'Separate equipment fixture track authorized alongside initial anomaly report.',
        isDemo: true,
      }),
    });
    assert.equal(authorizedDup.status, 201);

    // Original observation in the teardown session remains untouched
    const sesDetail = (await (
      await fetch(`${baseUrl}/api/sessions/${sessionId}`, { headers: { Cookie: tech1Cookie } })
    ).json()) as TeardownSessionDetail;
    const origObs = sesDetail.observations.find((o) => o.id === anomalyObsId);
    assert.ok(origObs);
    assert.equal(
      origObs.description,
      'DEMO synthetic housing seal deformation observed during intake.',
    );
  });

  it('runs complete lifecycle, enforces transitions, mandatory resolution/reopen reasons, append-only notes, and safety authority', async () => {
    // 1. Tech 1 reports a SAFETY_CONCERN incident manually
    const reportRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        incidentCode: 'DEMO-INC-SAFE-001',
        title: 'DEMO Synthetic Thermal Sensor Alert',
        description: 'DEMO synthetic bay sensor reading exceeded baseline threshold.',
        classification: 'SAFETY_CONCERN',
        severity: 'CRITICAL',
        teardownSessionId: sessionId,
        isDemo: true,
      }),
    });
    assert.equal(reportRes.status, 201);
    const inc = (await reportRes.json()) as IncidentDetail;
    assert.equal(inc.status, 'OPEN');
    assert.equal(inc.batteryPackId, batteryId);

    // Tech 2 cannot view Tech 1's incident; Tech 1 CAN view it but cannot manage it
    assert.equal(
      (await fetch(`${baseUrl}/api/incidents/${inc.id}`, { headers: { Cookie: tech2Cookie } }))
        .status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/incidents/${inc.id}`, { headers: { Cookie: tech1Cookie } }))
        .status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/acknowledge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
          body: JSON.stringify({}),
        })
      ).status,
      403,
    );

    // Invalid transitions while OPEN: cannot resolve directly, cannot close, cannot reopen
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
          body: JSON.stringify({
            resolutionSummary: 'Attempting to skip acknowledgement and investigation.',
          }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/close`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
          body: JSON.stringify({}),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/reopen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
          body: JSON.stringify({ reason: 'Cannot reopen an already open incident.' }),
        })
      ).status,
      409,
    );

    // 2. Supervisor acknowledges (OPEN -> ACKNOWLEDGED)
    const ackRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ notes: 'Acknowledged for immediate safety review.' }),
    });
    assert.equal(ackRes.status, 200);
    const acked = (await ackRes.json()) as IncidentDetail;
    assert.equal(acked.status, 'ACKNOWLEDGED');
    assert.equal(acked.acknowledgedBy?.id, supervisorId);

    // 3. Reject assigning ineligible investigator (Technician / Author)
    const badAssign = await fetch(`${baseUrl}/api/incidents/${inc.id}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ investigatorId: tech1Id }),
    });
    assert.equal(badAssign.status, 400);

    // Assign Supervisor first, then reassign to Safety Officer
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/assign`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
          body: JSON.stringify({ investigatorId: supervisorId, notes: 'Initial triage.' }),
        })
      ).status,
      200,
    );

    const reassignRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        investigatorId: safetyOfficerId,
        notes: 'Escalated to Safety Officer.',
      }),
    });
    assert.equal(reassignRes.status, 200);
    assert.equal(
      ((await reassignRes.json()) as IncidentDetail).assignedInvestigator?.id,
      safetyOfficerId,
    );

    // 4. Safety Officer moves to UNDER_INVESTIGATION
    const invStartRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
      body: JSON.stringify({
        status: 'UNDER_INVESTIGATION',
        notes: 'Inspecting bay telemetry logs.',
      }),
    });
    assert.equal(invStartRes.status, 200);
    assert.equal(((await invStartRes.json()) as IncidentDetail).status, 'UNDER_INVESTIGATION');

    // 5. Append-only investigation note
    const noteRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
      body: JSON.stringify({
        noteType: 'SAFETY_ASSESSMENT',
        description: 'DEMO synthetic sensor calibration drift verified against reference log.',
        metadata: { logRef: 'DEMO-TELEMETRY-42' },
      }),
    });
    assert.equal(noteRes.status, 201);
    const note = (await noteRes.json()) as IncidentNote;
    assert.equal(note.author.id, safetyOfficerId);

    // Verify no PATCH/DELETE endpoints exist for notes or incidents
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/notes/${note.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
          body: JSON.stringify({ description: 'Attempted tamper' }),
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}`, {
          method: 'DELETE',
          headers: { Cookie: adminCookie },
        })
      ).status,
      404,
    );

    // 6. Safety Officer authority check: Supervisor (no safety:manage) cannot resolve SAFETY_CONCERN
    const supResolve = await fetch(`${baseUrl}/api/incidents/${inc.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        resolutionSummary: 'Supervisor attempting to resolve safety concern directly.',
      }),
    });
    assert.equal(supResolve.status, 403);
    assert.equal(
      ((await supResolve.json()) as { error: { code: string } }).error.code,
      'SAFETY_AUTHORIZATION_REQUIRED',
    );

    // Mandatory resolution summary check (too short -> 400)
    const shortResolve = await fetch(`${baseUrl}/api/incidents/${inc.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
      body: JSON.stringify({ resolutionSummary: 'fixed' }),
    });
    assert.equal(shortResolve.status, 400);

    // Safety Officer resolves with valid summary (UNDER_INVESTIGATION -> RESOLVED)
    const resolveRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
      body: JSON.stringify({
        resolutionSummary:
          'DEMO sensor module flagged for recalibration and verified clear in synthetic log.',
      }),
    });
    assert.equal(resolveRes.status, 200);
    const resolved = (await resolveRes.json()) as IncidentDetail;
    assert.equal(resolved.status, 'RESOLVED');
    assert.equal(resolved.resolvedBy?.id, safetyOfficerId);

    // Supervisor cannot close SAFETY_CONCERN; Safety Officer closes it (RESOLVED -> CLOSED)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/close`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
          body: JSON.stringify({}),
        })
      ).status,
      403,
    );

    const closeRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
      body: JSON.stringify({ notes: 'Safety Officer sign-off complete.' }),
    });
    assert.equal(closeRes.status, 200);
    assert.equal(((await closeRes.json()) as IncidentDetail).status, 'CLOSED');

    // Cannot add notes or assign investigator while CLOSED
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/notes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
          body: JSON.stringify({
            noteType: 'OTHER',
            description: 'Cannot append note when closed.',
          }),
        })
      ).status,
      409,
    );

    // 7. Reopen requires mandatory reason (short reason -> 400; valid reason -> OPEN)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${inc.id}/reopen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
          body: JSON.stringify({ reason: 'short' }),
        })
      ).status,
      400,
    );

    const reopenRes = await fetch(`${baseUrl}/api/incidents/${inc.id}/reopen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: safetyOfficerCookie },
      body: JSON.stringify({
        reason: 'Follow-up verification log requested by safety audit review.',
      }),
    });
    assert.equal(reopenRes.status, 200);
    const reopened = (await reopenRes.json()) as IncidentDetail;
    assert.equal(reopened.status, 'OPEN');
    assert.equal(reopened.reopenedBy?.id, safetyOfficerId);
    assert.equal(reopened.closedAt, null);

    // 8. Filtering works across status, severity, and classification
    const filtered = (await (
      await fetch(
        `${baseUrl}/api/incidents?status=OPEN&severity=CRITICAL&classification=SAFETY_CONCERN`,
        { headers: { Cookie: supervisorCookie } },
      )
    ).json()) as IncidentListResponse;
    assert.equal(filtered.total, 1);
    assert.equal(filtered.items[0]?.id, inc.id);

    // 9. History captures complete immutable timeline
    const history = (await (
      await fetch(`${baseUrl}/api/incidents/${inc.id}/history`, {
        headers: { Cookie: safetyOfficerCookie },
      })
    ).json()) as IncidentHistoryResponse;
    assert.deepEqual(
      history.events.map((e) => e.eventType),
      [
        'CREATED',
        'ACKNOWLEDGED',
        'INVESTIGATOR_ASSIGNED',
        'INVESTIGATOR_REASSIGNED',
        'INVESTIGATION_STARTED',
        'NOTE_ADDED',
        'RESOLVED',
        'CLOSED',
        'REOPENED',
      ],
    );
    assert.equal(history.notes.length, 1);

    // 10. Audit log recorded all major incident actions
    const auditActions = new Set(auditRepository.entries.map((e) => e.action));
    for (const expectedAction of [
      'incident.created',
      'incident.created_from_observation',
      'incident.acknowledged',
      'incident.assigned',
      'incident.status_updated',
      'incident.note_added',
      'incident.resolved',
      'incident.closed',
      'incident.reopened',
    ]) {
      assert.ok(auditActions.has(expectedAction), `Missing audit action ${expectedAction}`);
    }
  });
});
