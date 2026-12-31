import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type {
  AnalyticsOverviewResponse,
  AuthSessionResponse,
  BatteryAnalyticsResponse,
  BatteryPack,
  EvidenceAnalyticsResponse,
  IncidentAnalyticsResponse,
  IncidentDetail,
  OperatorAnalyticsResponse,
  ProcedureAnalyticsResponse,
  ProcedureDetail,
  SessionAnalyticsResponse,
  SessionObservation,
  TeardownSessionDetail,
  TimeSeriesAnalyticsResponse,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { InMemoryAnalyticsRepository } from './helpers/inMemoryAnalyticsRepository.js';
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

describe('Operational Analytics & Intelligence: Calculations, Filters, DEMO Isolation, Nullability & RBAC', () => {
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
  const notificationRepository = new InMemoryNotificationRepository(authRepository);

  let clockMs = Date.UTC(2026, 5, 10, 8, 0, 0); // 2026-06-10T08:00:00Z

  const app = createApp({
    batteryRepository,
    authRepository,
    organizationRepository,
    auditRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
    analyticsRepository,
    notificationRepository,
    now: () => new Date(clockMs),
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
    authSecret: 'test-analytics-secret-at-least-32-characters-long',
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

  let tech1Id = '';
  let tech2Id = '';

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

    const admin = await register('an-admin@example.com', 'Analytics Admin');
    adminCookie = admin.cookie;
    const supervisor = await register('an-sup@example.com', 'Analytics Supervisor');
    supervisorCookie = supervisor.cookie;
    const safety = await register('an-safety@example.com', 'Analytics Safety Officer');
    safetyOfficerCookie = safety.cookie;
    const author = await register('an-author@example.com', 'Analytics Author');
    authorCookie = author.cookie;
    const reviewer = await register('an-reviewer@example.com', 'Analytics Reviewer');
    reviewerCookie = reviewer.cookie;
    const tech1 = await register('an-tech1@example.com', 'Operator Alpha');
    tech1Cookie = tech1.cookie;
    tech1Id = tech1.userId;
    const tech2 = await register('an-tech2@example.com', 'Operator Beta');
    tech2Cookie = tech2.cookie;
    tech2Id = tech2.userId;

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
  });

  after(async () => {
    await closeServer();
  });

  it('enforces RBAC restrictions across all analytics endpoints', async () => {
    const endpoints = [
      '/api/analytics/overview',
      '/api/analytics/batteries',
      '/api/analytics/sessions',
      '/api/analytics/incidents',
      '/api/analytics/procedures',
      '/api/analytics/evidence',
      '/api/analytics/operators',
      '/api/analytics/timeseries',
    ];

    for (const path of endpoints) {
      assert.equal((await fetch(`${baseUrl}${path}`)).status, 401);
      for (const denied of [tech1Cookie, authorCookie, reviewerCookie]) {
        assert.equal(
          (await fetch(`${baseUrl}${path}`, { headers: { Cookie: denied } })).status,
          403,
          `Expected 403 on ${path}`,
        );
      }
    }

    for (const allowed of [supervisorCookie, safetyOfficerCookie, adminCookie]) {
      const res = await fetch(`${baseUrl}/api/analytics/overview`, {
        headers: { Cookie: allowed },
      });
      assert.equal(res.status, 200);
    }
  });

  it('handles empty datasets safely with null rates/durations (no division-by-zero)', async () => {
    const [ov, bat, ses, inc, proc, ops, ts] = await Promise.all([
      fetch(`${baseUrl}/api/analytics/overview`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<AnalyticsOverviewResponse>,
      ),
      fetch(`${baseUrl}/api/analytics/batteries`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<BatteryAnalyticsResponse>,
      ),
      fetch(`${baseUrl}/api/analytics/sessions`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<SessionAnalyticsResponse>,
      ),
      fetch(`${baseUrl}/api/analytics/incidents`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<IncidentAnalyticsResponse>,
      ),
      fetch(`${baseUrl}/api/analytics/procedures`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<ProcedureAnalyticsResponse>,
      ),
      fetch(`${baseUrl}/api/analytics/operators`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<OperatorAnalyticsResponse>,
      ),
      fetch(`${baseUrl}/api/analytics/timeseries`, { headers: { Cookie: supervisorCookie } }).then(
        (r) => r.json() as Promise<TimeSeriesAnalyticsResponse>,
      ),
    ]);

    assert.equal(ov.appliedFilters.dataScope, 'OPERATIONAL');
    assert.equal(bat.totalBatteryPacks, 0);
    assert.equal(ses.totalSessions, 0);
    assert.equal(ses.completionRatePercent, null);
    assert.equal(ses.cancellationRatePercent, null);
    assert.equal(ses.durationStats.averageMinutes, null);
    assert.equal(ses.durationStats.sampleSize, 0);
    assert.equal(inc.totalIncidents, 0);
    assert.equal(inc.linkedToSessionPercent, null);
    assert.equal(inc.resolutionTimeStats.averageHours, null);
    assert.equal(proc.totalProcedures, 0);
    assert.equal(proc.averageVersionsPerProcedure, null);
    assert.equal(proc.reviewSummary.approvalRatePercent, null);
    assert.equal(ops.totalActiveOperators, 0);
    assert.deepEqual(ts.sessionsOverTime, []);
    assert.deepEqual(ts.incidentsOverTime, []);
    assert.deepEqual(ts.procedureReviewsOverTime, []);

    // Invalid date range (from > to) rejected with 400
    const badRange = await fetch(
      `${baseUrl}/api/analytics/overview?from=2026-06-20&to=2026-06-10`,
      {
        headers: { Cookie: supervisorCookie },
      },
    );
    assert.equal(badRange.status, 400);
  });

  it('computes exact metrics, separates DEMO vs operational records, handles nullable fields, and applies date/category filters', async () => {
    // 1. Seed known operational + DEMO battery packs (including nullable chemistry!)
    const bOp1 = (await (
      await fetch(`${baseUrl}/api/batteries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({
          manufacturer: 'NorthCell',
          modelName: 'NC-400',
          chemistry: 'LFP',
          packConfiguration: '100S1P',
          isDemo: false,
        }),
      })
    ).json()) as BatteryPack;

    const bOpNullChem = (await (
      await fetch(`${baseUrl}/api/batteries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({
          manufacturer: 'VoltForge',
          modelName: 'VF-NullChem',
          chemistry: null,
          isDemo: false,
        }),
      })
    ).json()) as BatteryPack;

    const bDemo = (await (
      await fetch(`${baseUrl}/api/batteries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({
          manufacturer: 'DEMO Corp',
          modelName: 'DEMO-PACK-X',
          chemistry: 'NMC',
          isDemo: true,
        }),
      })
    ).json()) as BatteryPack;

    // 2. Operational procedure: v1 rejected, v2 approved -> approval rate = 1/2 = 50%
    const procOp = (await (
      await fetch(`${baseUrl}/api/procedures`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
        body: JSON.stringify({
          code: 'OP-PROC-001',
          title: 'Operational Reference Procedure',
          batteryPackId: bOp1.id,
          isDemo: false,
          scope: 'Operational scope.',
          steps: [
            {
              stepNumber: 1,
              title: 'Step 1',
              description: 'Operational step 1.',
              safetyNote: null,
            },
          ],
          sourceReferences: [{ title: 'Ref 1', citation: 'REF-OP-1', url: null }],
          contentOrigin: 'HUMAN_AUTHORED',
        }),
      })
    ).json()) as ProcedureDetail;
    const opV1Id = procOp.latestVersion!.id;

    await fetch(`${baseUrl}/api/procedures/${procOp.id}/versions/${opV1Id}/submit`, {
      method: 'POST',
      headers: { Cookie: authorCookie },
    });
    await fetch(`${baseUrl}/api/procedures/${procOp.id}/versions/${opV1Id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
      body: JSON.stringify({ decision: 'REJECTED', comments: 'Needs revision.' }),
    });

    const procOpV2 = (await (
      await fetch(`${baseUrl}/api/procedures/${procOp.id}/versions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
        body: JSON.stringify({
          scope: 'Operational scope v2.',
          steps: [
            { stepNumber: 1, title: 'Step 1', description: 'Revised step 1.', safetyNote: null },
          ],
          sourceReferences: [{ title: 'Ref 1', citation: 'REF-OP-1 Rev2', url: null }],
          changeSummary: 'Addressed review comments',
          contentOrigin: 'HUMAN_AUTHORED',
        }),
      })
    ).json()) as ProcedureDetail;
    const opV2Id = procOpV2.latestVersion!.id;

    await fetch(`${baseUrl}/api/procedures/${procOp.id}/versions/${opV2Id}/submit`, {
      method: 'POST',
      headers: { Cookie: authorCookie },
    });
    await fetch(`${baseUrl}/api/procedures/${procOp.id}/versions/${opV2Id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
      body: JSON.stringify({ decision: 'APPROVED', comments: 'Approved operational v2.' }),
    });

    // Also create a DEMO procedure + approved version
    const procDemo = (await (
      await fetch(`${baseUrl}/api/procedures`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
        body: JSON.stringify({
          code: 'DEMO-PROC-001',
          title: 'DEMO Procedure',
          batteryPackId: bDemo.id,
          isDemo: true,
          scope: 'DEMO scope.',
          steps: [{ stepNumber: 1, title: 'DEMO', description: 'DEMO step.', safetyNote: null }],
          sourceReferences: [{ title: 'DEMO Ref', citation: 'DEMO-1', url: null }],
          contentOrigin: 'DEMO_SYNTHETIC',
        }),
      })
    ).json()) as ProcedureDetail;
    const demoV1Id = procDemo.latestVersion!.id;
    await fetch(`${baseUrl}/api/procedures/${procDemo.id}/versions/${demoV1Id}/submit`, {
      method: 'POST',
      headers: { Cookie: authorCookie },
    });
    await fetch(`${baseUrl}/api/procedures/${procDemo.id}/versions/${demoV1Id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
      body: JSON.stringify({ decision: 'APPROVED', comments: 'Approved DEMO.' }),
    });

    // 3. Create 4 operational sessions + 1 DEMO session with exact controlled timestamps
    // Session 1 (Day 1 = 2026-06-10): Completed by Tech 1 in EXACTLY 90.0 min (including a pause)
    clockMs = Date.UTC(2026, 5, 10, 8, 0, 0);
    const s1 = (await (
      await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({
          sessionCode: 'OP-SES-001',
          batteryPackId: bOp1.id,
          procedureVersionId: opV2Id,
          assignedOperatorId: tech1Id,
          isDemo: false,
        }),
      })
    ).json()) as TeardownSessionDetail;

    clockMs = Date.UTC(2026, 5, 10, 9, 0, 0); // start 09:00
    await fetch(`${baseUrl}/api/sessions/${s1.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    clockMs = Date.UTC(2026, 5, 10, 9, 30, 0); // pause 09:30
    await fetch(`${baseUrl}/api/sessions/${s1.id}/pause`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    const obs1 = (await (
      await fetch(`${baseUrl}/api/sessions/${s1.id}/observations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
        body: JSON.stringify({
          observationType: 'ANOMALY',
          description: 'Operational anomaly observed during session 1.',
        }),
      })
    ).json()) as SessionObservation;

    clockMs = Date.UTC(2026, 5, 10, 10, 0, 0); // resume 10:00
    await fetch(`${baseUrl}/api/sessions/${s1.id}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    clockMs = Date.UTC(2026, 5, 10, 10, 30, 0); // complete 10:30 -> 90.0 min wall-clock
    await fetch(`${baseUrl}/api/sessions/${s1.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ summary: 'Completed S1' }),
    });

    // Session 2 (Day 2 = 2026-06-12): Completed by Tech 1 in EXACTLY 30.0 min
    clockMs = Date.UTC(2026, 5, 12, 11, 0, 0);
    const s2 = (await (
      await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({
          sessionCode: 'OP-SES-002',
          batteryPackId: bOp1.id,
          procedureVersionId: opV2Id,
          assignedOperatorId: tech1Id,
          isDemo: false,
        }),
      })
    ).json()) as TeardownSessionDetail;

    clockMs = Date.UTC(2026, 5, 12, 11, 0, 0);
    await fetch(`${baseUrl}/api/sessions/${s2.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });
    clockMs = Date.UTC(2026, 5, 12, 11, 30, 0); // 30.0 min
    await fetch(`${baseUrl}/api/sessions/${s2.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });

    // Session 3 (Day 2 = 2026-06-12): Started then CANCELLED by Supervisor (counts in started denominator!)
    const s3 = (await (
      await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({
          sessionCode: 'OP-SES-003',
          batteryPackId: bOpNullChem.id,
          procedureVersionId: opV2Id,
          assignedOperatorId: tech2Id,
          isDemo: false,
        }),
      })
    ).json()) as TeardownSessionDetail;
    await fetch(`${baseUrl}/api/sessions/${s3.id}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech2Cookie },
      body: JSON.stringify({}),
    });
    await fetch(`${baseUrl}/api/sessions/${s3.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ reason: 'Fixture unavailable' }),
    });

    // Session 4 (Day 2 = 2026-06-12): Remains PLANNED (NOT in started denominator!)
    await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'OP-SES-004',
        batteryPackId: bOpNullChem.id,
        procedureVersionId: opV2Id,
        assignedOperatorId: tech2Id,
        isDemo: false,
      }),
    });

    // DEMO Session (must be excluded from default OPERATIONAL analytics!)
    await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        sessionCode: 'DEMO-SES-999',
        batteryPackId: bDemo.id,
        procedureVersionId: demoV1Id,
        assignedOperatorId: tech1Id,
        isDemo: true,
      }),
    });

    // 4. Create 3 operational incidents + 1 DEMO incident with exact resolution times
    // Incident 1 (from obs1): created 2026-06-10 10:00, resolved 2026-06-10 14:00 -> EXACTLY 4.0 hr
    clockMs = Date.UTC(2026, 5, 10, 10, 0, 0);
    const inc1 = (await (
      await fetch(`${baseUrl}/api/incidents/from-observation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
        body: JSON.stringify({
          sessionId: s1.id,
          observationId: obs1.id,
          incidentCode: 'OP-INC-001',
          title: 'Operational Anomaly Incident',
          classification: 'ANOMALY',
          severity: 'HIGH',
          isDemo: false,
        }),
      })
    ).json()) as IncidentDetail;

    await fetch(`${baseUrl}/api/incidents/${inc1.id}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({}),
    });
    clockMs = Date.UTC(2026, 5, 10, 14, 0, 0); // +4.0 hours
    await fetch(`${baseUrl}/api/incidents/${inc1.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ resolutionSummary: 'Resolved after inspection and verification.' }),
    });

    // Incident 2 (unlinked battery, manual): created 2026-06-12 08:00, resolved 2026-06-12 16:00 -> EXACTLY 8.0 hr, then CLOSED
    clockMs = Date.UTC(2026, 5, 12, 8, 0, 0);
    const inc2 = (await (
      await fetch(`${baseUrl}/api/incidents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: tech2Cookie },
        body: JSON.stringify({
          incidentCode: 'OP-INC-002',
          title: 'Unlinked Data Integrity Incident',
          description: 'Metadata audit entry without linked battery or session.',
          classification: 'DATA_INTEGRITY',
          severity: 'LOW',
          isDemo: false,
        }),
      })
    ).json()) as IncidentDetail;
    await fetch(`${baseUrl}/api/incidents/${inc2.id}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({}),
    });
    clockMs = Date.UTC(2026, 5, 12, 16, 0, 0); // +8.0 hours
    await fetch(`${baseUrl}/api/incidents/${inc2.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ resolutionSummary: 'Metadata reconciled and verified.' }),
    });
    await fetch(`${baseUrl}/api/incidents/${inc2.id}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({}),
    });

    // Incident 3 (remains OPEN -> excluded from resolution time avg)
    await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({
        incidentCode: 'OP-INC-003',
        title: 'Open Safety Concern',
        description: 'Open safety concern awaiting investigation.',
        classification: 'SAFETY_CONCERN',
        severity: 'CRITICAL',
        teardownSessionId: s2.id,
        isDemo: false,
      }),
    });

    // DEMO Incident (excluded from OPERATIONAL default!)
    await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({
        incidentCode: 'DEMO-INC-999',
        title: 'DEMO Incident',
        description: 'Synthetic DEMO incident record.',
        classification: 'OTHER',
        severity: 'MEDIUM',
        batteryPackId: bDemo.id,
        isDemo: true,
      }),
    });

    // === VERIFY OPERATIONAL DEFAULT METRICS ===
    const batOp = (await (
      await fetch(`${baseUrl}/api/analytics/batteries`, { headers: { Cookie: supervisorCookie } })
    ).json()) as BatteryAnalyticsResponse;
    assert.equal(batOp.totalBatteryPacks, 2);
    assert.deepEqual(batOp.recordSplit, { operationalCount: 2, demoCount: 1, totalAllCount: 3 });
    assert.ok(batOp.byChemistry.some((c) => c.key === 'Unspecified' && c.count === 1));
    assert.ok(batOp.byChemistry.some((c) => c.key === 'LFP' && c.count === 1));
    assert.ok(batOp.byPackConfiguration.some((c) => c.key === 'Unspecified' && c.count === 1));
    assert.ok(batOp.byPackConfiguration.some((c) => c.key === '100S1P' && c.count === 1));

    // DEMO-only and ALL scopes work explicitly
    const batDemo = (await (
      await fetch(`${baseUrl}/api/analytics/batteries?dataScope=DEMO`, {
        headers: { Cookie: supervisorCookie },
      })
    ).json()) as BatteryAnalyticsResponse;
    assert.equal(batDemo.totalBatteryPacks, 1);
    assert.equal(batDemo.byManufacturer[0]?.key, 'DEMO Corp');

    const batAll = (await (
      await fetch(`${baseUrl}/api/analytics/batteries?dataScope=ALL`, {
        headers: { Cookie: supervisorCookie },
      })
    ).json()) as BatteryAnalyticsResponse;
    assert.equal(batAll.totalBatteryPacks, 3);

    // Session analytics: 4 operational (2 completed, 1 cancelled after start, 1 planned)
    const sesOp = (await (
      await fetch(`${baseUrl}/api/analytics/sessions`, { headers: { Cookie: supervisorCookie } })
    ).json()) as SessionAnalyticsResponse;
    assert.equal(sesOp.totalSessions, 4);
    assert.equal(sesOp.completedCount, 2);
    assert.equal(sesOp.cancelledCount, 1);
    assert.equal(sesOp.eligibleStartedCount, 3);
    assert.equal(sesOp.completionRatePercent, 66.67);
    assert.equal(sesOp.cancellationRatePercent, 25);
    assert.deepEqual(sesOp.durationStats, {
      averageMinutes: 60,
      minMinutes: 30,
      maxMinutes: 90,
      sampleSize: 2,
    });

    // Incident analytics: 3 operational (2 linked to sessions, 1 from obs, 2 resolved: avg 6.0 hr)
    const incOp = (await (
      await fetch(`${baseUrl}/api/analytics/incidents`, { headers: { Cookie: supervisorCookie } })
    ).json()) as IncidentAnalyticsResponse;
    assert.equal(incOp.totalIncidents, 3);
    assert.equal(incOp.linkedToSessionCount, 2);
    assert.equal(incOp.linkedToSessionPercent, 66.67);
    assert.equal(incOp.linkedToObservationCount, 1);
    assert.equal(incOp.unlinkedFromObservationCount, 2);
    assert.deepEqual(incOp.observationCoverage, {
      totalObservations: 1,
      linkedObservationCount: 1,
      unlinkedObservationCount: 0,
    });
    assert.deepEqual(incOp.resolutionTimeStats, {
      averageHours: 6,
      minHours: 4,
      maxHours: 8,
      sampleSize: 2,
    });
    assert.ok(incOp.byBatteryModel.some((b) => b.manufacturer === 'Unlinked' && b.count === 1));

    // Procedure analytics: 1 operational procedure, 2 versions (1 REJECTED, 1 APPROVED), 50% approval rate
    const procOpStats = (await (
      await fetch(`${baseUrl}/api/analytics/procedures`, { headers: { Cookie: supervisorCookie } })
    ).json()) as ProcedureAnalyticsResponse;
    assert.equal(procOpStats.totalProcedures, 1);
    assert.equal(procOpStats.totalVersions, 2);
    assert.equal(procOpStats.averageVersionsPerProcedure, 2);
    assert.equal(procOpStats.reviewSummary.totalReviews, 2);
    assert.equal(procOpStats.reviewSummary.approvedCount, 1);
    assert.equal(procOpStats.reviewSummary.rejectedCount, 1);
    assert.equal(procOpStats.reviewSummary.approvalRatePercent, 50);
    assert.equal(procOpStats.mostReferencedApprovedVersions[0]?.procedureVersionId, opV2Id);
    assert.equal(procOpStats.mostReferencedApprovedVersions[0]?.sessionCount, 4);
    assert.equal(
      procOpStats.proceduresByLatestStatus.find((s) => s.status === 'APPROVED')?.count,
      1,
    );

    // Evidence analytics endpoint works cleanly even when 0 evidence files are present
    const evdEmpty = (await (
      await fetch(`${baseUrl}/api/analytics/evidence`, { headers: { Cookie: supervisorCookie } })
    ).json()) as EvidenceAnalyticsResponse;
    assert.equal(evdEmpty.totalEvidence, 0);
    assert.equal(evdEmpty.totalActiveAssociations, 0);
    assert.equal(evdEmpty.recordCoverage.batteryPacks.total, 2);
    assert.equal(evdEmpty.recordCoverage.batteryPacks.withEvidence, 0);
    assert.equal(evdEmpty.recordCoverage.batteryPacks.withoutEvidence, 2);

    // Operator analytics: Tech 1 (2 assigned, 2 completed -> 100%, 2 incidents); Tech 2 (2 assigned, 1 started, 0 completed -> 0%, 1 incident); NO emails exposed!
    const opsRaw = await (
      await fetch(`${baseUrl}/api/analytics/operators`, { headers: { Cookie: supervisorCookie } })
    ).text();
    assert.equal(opsRaw.includes('@example.com'), false, 'Operator analytics must not leak emails');
    const opsStats = JSON.parse(opsRaw) as OperatorAnalyticsResponse;
    const opAlpha = opsStats.operators.find((o) => o.operatorId === tech1Id)!;
    const opBeta = opsStats.operators.find((o) => o.operatorId === tech2Id)!;
    assert.equal(opAlpha.completedSessions, 2);
    assert.equal(opAlpha.completionRatePercent, 100);
    assert.equal(opAlpha.reportedIncidents, 2);
    assert.equal(opBeta.assignedSessions, 2);
    assert.equal(opBeta.completedSessions, 0);
    assert.equal(opBeta.completionRatePercent, 0);
    assert.equal(opBeta.reportedIncidents, 1);

    // Date & category filtering consistency
    const day1Sessions = (await (
      await fetch(
        `${baseUrl}/api/analytics/sessions?from=2026-06-10&to=2026-06-10&manufacturer=NorthCell`,
        { headers: { Cookie: supervisorCookie } },
      )
    ).json()) as SessionAnalyticsResponse;
    assert.equal(day1Sessions.totalSessions, 1);
    assert.equal(day1Sessions.durationStats.averageMinutes, 90);

    const nullChemSessions = (await (
      await fetch(`${baseUrl}/api/analytics/sessions?chemistry=Unspecified`, {
        headers: { Cookie: supervisorCookie },
      })
    ).json()) as SessionAnalyticsResponse;
    assert.equal(nullChemSessions.totalSessions, 2);

    const critIncidents = (await (
      await fetch(
        `${baseUrl}/api/analytics/incidents?incidentSeverity=CRITICAL&incidentClassification=SAFETY_CONCERN`,
        { headers: { Cookie: supervisorCookie } },
      )
    ).json()) as IncidentAnalyticsResponse;
    assert.equal(critIncidents.totalIncidents, 1);

    // Time-series day buckets
    const tsDay = (await (
      await fetch(`${baseUrl}/api/analytics/timeseries?granularity=day`, {
        headers: { Cookie: supervisorCookie },
      })
    ).json()) as TimeSeriesAnalyticsResponse;
    assert.deepEqual(
      tsDay.sessionsOverTime.map((p) => p.bucket),
      ['2026-06-10', '2026-06-12'],
    );
    assert.equal(tsDay.sessionsOverTime[0]?.total, 1);
    assert.equal(tsDay.sessionsOverTime[1]?.total, 3);
  });
});
