import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type {
  AuthSessionResponse,
  BatteryPack,
  CreateInvitationResponse,
  IncidentDetail,
  MarkAllReadResponse,
  NotificationItem,
  NotificationListResponse,
  NotificationPreferences,
  NotificationTargetAccessResponse,
  OrganizationSummary,
  ProcedureDetail,
  TeardownSessionDetail,
  UnreadCountResponse,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { NotificationService } from '../src/services/notificationService.js';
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

describe('Milestone M9: Notifications & Activity Center (Events, Deduplication, Preferences, Isolation & Target Recheck)', () => {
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
  const notificationService = new NotificationService(notificationRepository);

  let clockMs = Date.UTC(2026, 8, 1, 10, 0, 0);
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  let adminCookie = '';
  let authorCookie = '';
  let reviewerCookie = '';
  let supervisorCookie = '';
  let safetyCookie = '';
  let tech1Cookie = '';
  let tech2Cookie = '';
  let orgBAdminCookie = '';

  let authorId = '';
  let reviewerId = '';
  let supervisorId = '';
  let safetyId = '';
  let tech1Id = '';
  let tech2Id = '';

  let orgAId = '';
  let orgBId = '';
  let batteryAId = '';
  let approvedProcId = '';
  let approvedV1Id = '';

  async function req(
    method: string,
    urlPath: string,
    opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(opts.cookie ? { Cookie: opts.cookie } : {}),
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...opts.headers,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // non-json
    }
    return { status: res.status, headers: res.headers, json, text };
  }

  before(async () => {
    const app = createApp({
      batteryRepository,
      authRepository,
      organizationRepository,
      auditRepository,
      procedureRepository,
      sessionRepository,
      incidentRepository,
      notificationRepository,
      notificationService,
      now: () => new Date(clockMs),
      sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
      authSecret: 'test-notifications-m9-secret-at-least-32-characters',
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
      const res = await req('POST', '/api/auth/register', {
        body: {
          email,
          displayName,
          password: 'StrongPassword2026!',
          ...(invitationToken ? { invitationToken } : {}),
        },
      });
      assert.equal(res.status, 201);
      const cookie = extractSessionCookie(res.headers.get('set-cookie'));
      const data = res.json as AuthSessionResponse;
      return { cookie, userId: data.user.id };
    }

    // Bootstrap primary admin & create Org A
    const admin = await register('notif.admin@example.com', 'Notif Admin');
    adminCookie = admin.cookie;
    const createA = await req('POST', '/api/organizations', {
      cookie: adminCookie,
      body: { name: 'Notif Org A', slug: 'notif-org-a' },
    });
    assert.equal(createA.status, 201);
    orgAId = (createA.json as { organization: OrganizationSummary }).organization.id;

    async function inviteAndJoinOrgA(email: string, displayName: string, roles: string[]) {
      const inv = await req('POST', '/api/organizations/current/invitations', {
        cookie: adminCookie,
        body: { email, roles },
      });
      assert.equal(inv.status, 201);
      return register(email, displayName, (inv.json as CreateInvitationResponse).invitationToken);
    }

    const author = await inviteAndJoinOrgA('notif.author@example.com', 'Notif Author', ['AUTHOR']);
    authorCookie = author.cookie;
    authorId = author.userId;

    const reviewer = await inviteAndJoinOrgA('notif.reviewer@example.com', 'Notif Reviewer', [
      'REVIEWER',
    ]);
    reviewerCookie = reviewer.cookie;
    reviewerId = reviewer.userId;

    const supervisor = await inviteAndJoinOrgA('notif.supervisor@example.com', 'Notif Supervisor', [
      'SUPERVISOR',
    ]);
    supervisorCookie = supervisor.cookie;
    supervisorId = supervisor.userId;

    const safety = await inviteAndJoinOrgA('notif.safety@example.com', 'Notif Safety', [
      'SAFETY_OFFICER',
    ]);
    safetyCookie = safety.cookie;
    safetyId = safety.userId;

    const tech1 = await inviteAndJoinOrgA('notif.tech1@example.com', 'Notif Tech 1', [
      'TECHNICIAN',
    ]);
    tech1Cookie = tech1.cookie;
    tech1Id = tech1.userId;

    const tech2 = await inviteAndJoinOrgA('notif.tech2@example.com', 'Notif Tech 2', [
      'TECHNICIAN',
    ]);
    tech2Cookie = tech2.cookie;
    tech2Id = tech2.userId;

    // Register Org B admin & create Org B
    const orgBUser = await register('notif.orgb@example.com', 'Org B Admin');
    orgBAdminCookie = orgBUser.cookie;
    const createB = await req('POST', '/api/organizations', {
      cookie: orgBAdminCookie,
      body: { name: 'Notif Org B', slug: 'notif-org-b' },
    });
    assert.equal(createB.status, 201);
    orgBId = (createB.json as { organization: OrganizationSummary }).organization.id;

    // Seed battery in Org A
    const bat = await req('POST', '/api/batteries', {
      cookie: supervisorCookie,
      body: { manufacturer: 'NotifCell', modelName: 'NC-100', chemistry: 'LFP', isDemo: true },
    });
    assert.equal(bat.status, 201);
    batteryAId = (bat.json as BatteryPack).id;
  });

  after(async () => {
    await closeServer();
  });

  it('rejects unauthenticated access to all notification endpoints', async () => {
    assert.equal((await req('GET', '/api/notifications')).status, 401);
    assert.equal((await req('GET', '/api/notifications/unread-count')).status, 401);
    assert.equal((await req('POST', '/api/notifications/read-all')).status, 401);
    assert.equal((await req('GET', '/api/notifications/preferences')).status, 401);
    assert.equal(
      (await req('PATCH', '/api/notifications/preferences', { body: { inAppEnabled: false } }))
        .status,
      401,
    );
  });

  it('generates procedure submission, approval, and rejection notifications for eligible recipients only', async () => {
    // Author creates procedure v1 & submits for review
    const procRes = await req('POST', '/api/procedures', {
      cookie: authorCookie,
      body: {
        code: 'NOTIF-PROC-001',
        title: 'DEMO Notification Procedure',
        batteryPackId: batteryAId,
        scope: 'DEMO scope for notification review workflow',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1',
            description: 'Synthetic placeholder step -- not operational guidance.',
          },
        ],
        sourceReferences: [{ title: 'DEMO Ref', citation: 'REF-1', url: null }],
        contentOrigin: 'DEMO_SYNTHETIC',
        isAiGenerated: false,
        isDemo: true,
      },
    });
    assert.equal(procRes.status, 201);
    const proc = procRes.json as ProcedureDetail;
    approvedProcId = proc.id;
    approvedV1Id = proc.versions[0]!.id;

    clockMs += 1000;
    const submitRes = await req(
      'POST',
      `/api/procedures/${approvedProcId}/versions/${approvedV1Id}/submit`,
      { cookie: authorCookie },
    );
    assert.equal(submitRes.status, 200);

    // Reviewer AND Safety Officer (both have procedures:review) receive PROCEDURE_SUBMITTED
    const revNotifs = (await req('GET', '/api/notifications', { cookie: reviewerCookie }))
      .json as NotificationListResponse;
    assert.ok(
      revNotifs.items.some(
        (n) =>
          n.eventType === 'PROCEDURE_SUBMITTED' &&
          n.category === 'PROCEDURE' &&
          n.resourceId === approvedProcId,
      ),
    );
    const safetyNotifs = (await req('GET', '/api/notifications', { cookie: safetyCookie }))
      .json as NotificationListResponse;
    assert.ok(safetyNotifs.items.some((n) => n.eventType === 'PROCEDURE_SUBMITTED'));

    // Author (submitter), Technician, and Org B Admin must NOT receive PROCEDURE_SUBMITTED
    const authorNotifs = (await req('GET', '/api/notifications', { cookie: authorCookie }))
      .json as NotificationListResponse;
    assert.equal(authorNotifs.items.length, 0);
    const techNotifs = (await req('GET', '/api/notifications', { cookie: tech1Cookie }))
      .json as NotificationListResponse;
    assert.equal(techNotifs.items.length, 0);
    const orgBNotifs = (await req('GET', '/api/notifications', { cookie: orgBAdminCookie }))
      .json as NotificationListResponse;
    assert.equal(orgBNotifs.items.length, 0);

    // Reviewer approves v1 -> Author receives PROCEDURE_APPROVED; Reviewer does NOT self-notify
    clockMs += 1000;
    const approveRes = await req(
      'POST',
      `/api/procedures/${approvedProcId}/versions/${approvedV1Id}/review`,
      {
        cookie: reviewerCookie,
        body: { decision: 'APPROVED', comments: 'Approved for DEMO workflow.' },
      },
    );
    assert.equal(approveRes.status, 200);

    const authorAfterApprove = (await req('GET', '/api/notifications', { cookie: authorCookie }))
      .json as NotificationListResponse;
    assert.equal(authorAfterApprove.items.length, 1);
    assert.equal(authorAfterApprove.items[0]!.eventType, 'PROCEDURE_APPROVED');

    // Create v2, submit, and reject -> Author receives PROCEDURE_REJECTED
    const v2Res = await req('POST', `/api/procedures/${approvedProcId}/versions`, {
      cookie: authorCookie,
      body: {
        scope: 'DEMO v2 scope for rejection notification test',
        steps: [
          { stepNumber: 1, title: 'DEMO v2 Step', description: 'Synthetic placeholder step v2.' },
        ],
        sourceReferences: [{ title: 'DEMO Ref v2', citation: 'REF-2', url: null }],
        contentOrigin: 'DEMO_SYNTHETIC',
        isAiGenerated: false,
      },
    });
    assert.equal(v2Res.status, 201);
    const v2Id = (v2Res.json as ProcedureDetail).versions.find((v) => v.versionNumber === 2)!.id;

    clockMs += 1000;
    assert.equal(
      (
        await req('POST', `/api/procedures/${approvedProcId}/versions/${v2Id}/submit`, {
          cookie: authorCookie,
        })
      ).status,
      200,
    );

    clockMs += 1000;
    assert.equal(
      (
        await req('POST', `/api/procedures/${approvedProcId}/versions/${v2Id}/review`, {
          cookie: safetyCookie,
          body: { decision: 'REJECTED', comments: 'Needs clearer scope label.' },
        })
      ).status,
      200,
    );

    const authorAfterReject = (await req('GET', '/api/notifications', { cookie: authorCookie }))
      .json as NotificationListResponse;
    assert.ok(authorAfterReject.items.some((n) => n.eventType === 'PROCEDURE_REJECTED'));
  });

  it('generates session assignment, reassignment, and status-change notifications and rechecks access after reassignment', async () => {
    // Supervisor creates session assigned to Tech 1 -> Tech 1 receives SESSION_ASSIGNED
    clockMs += 1000;
    const sesRes = await req('POST', '/api/sessions', {
      cookie: supervisorCookie,
      body: {
        sessionCode: 'NOTIF-SES-001',
        batteryPackId: batteryAId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: tech1Id,
        isDemo: true,
      },
    });
    assert.equal(sesRes.status, 201);
    const session = sesRes.json as TeardownSessionDetail;

    const tech1List = (
      await req('GET', '/api/notifications?category=TEARDOWN_SESSION', { cookie: tech1Cookie })
    ).json as NotificationListResponse;
    assert.equal(tech1List.items.length, 1);
    assert.equal(tech1List.items[0]!.eventType, 'SESSION_ASSIGNED');
    const tech1AssignedNotifId = tech1List.items[0]!.id;

    // Target check while Tech 1 IS assigned -> accessible: true
    const tech1TargetBefore = (
      await req('GET', `/api/notifications/${tech1AssignedNotifId}/target`, { cookie: tech1Cookie })
    ).json as NotificationTargetAccessResponse;
    assert.equal(tech1TargetBefore.accessible, true);
    assert.equal(tech1TargetBefore.route, 'teardown-sessions');

    // Tech 1 starts the session -> Supervisor (session creator) receives SESSION_STATUS_CHANGED; Tech 1 does NOT self-notify
    clockMs += 1000;
    assert.equal(
      (await req('POST', `/api/sessions/${session.id}/start`, { cookie: tech1Cookie })).status,
      200,
    );

    const supList = (
      await req('GET', '/api/notifications?category=TEARDOWN_SESSION', { cookie: supervisorCookie })
    ).json as NotificationListResponse;
    assert.ok(
      supList.items.some(
        (n) =>
          n.eventType === 'SESSION_STATUS_CHANGED' &&
          n.title.includes('IN_PROGRESS') &&
          n.resourceId === session.id,
      ),
    );

    // Supervisor pauses the session -> Tech 1 receives SESSION_STATUS_CHANGED
    clockMs += 1000;
    assert.equal(
      (await req('POST', `/api/sessions/${session.id}/pause`, { cookie: supervisorCookie })).status,
      200,
    );
    const tech1AfterPause = (
      await req('GET', '/api/notifications?category=TEARDOWN_SESSION', { cookie: tech1Cookie })
    ).json as NotificationListResponse;
    assert.ok(
      tech1AfterPause.items.some(
        (n) => n.eventType === 'SESSION_STATUS_CHANGED' && n.title.includes('PAUSED'),
      ),
    );

    // Supervisor reassigns session from Tech 1 to Tech 2 -> Tech 2 receives SESSION_REASSIGNED
    clockMs += 1000;
    const reassignRes = await req('POST', `/api/sessions/${session.id}/reassign`, {
      cookie: supervisorCookie,
      body: { operatorId: tech2Id, notes: 'Shift handover' },
    });
    assert.equal(reassignRes.status, 200);

    const tech2List = (
      await req('GET', '/api/notifications?category=TEARDOWN_SESSION', { cookie: tech2Cookie })
    ).json as NotificationListResponse;
    assert.ok(
      tech2List.items.some(
        (n) => n.eventType === 'SESSION_REASSIGNED' && n.resourceId === session.id,
      ),
    );

    // Recheck target for Tech 1's OLD notification -> NOW forbidden (possession of notification !== authorization!)
    const tech1TargetAfter = (
      await req('GET', `/api/notifications/${tech1AssignedNotifId}/target`, { cookie: tech1Cookie })
    ).json as NotificationTargetAccessResponse;
    assert.equal(tech1TargetAfter.accessible, false);
    assert.equal(tech1TargetAfter.reason, 'FORBIDDEN');
    assert.equal(tech1TargetAfter.route, null);

    // Supervisor cancels session -> Tech 2 receives CANCELLED notification; Tech 1 does NOT
    clockMs += 1000;
    const tech1CountBeforeCancel = (await req('GET', '/api/notifications', { cookie: tech1Cookie }))
      .json as NotificationListResponse;

    assert.equal(
      (
        await req('POST', `/api/sessions/${session.id}/cancel`, {
          cookie: supervisorCookie,
          body: { reason: 'Fixture recalibration needed' },
        })
      ).status,
      200,
    );

    const tech2AfterCancel = (
      await req('GET', '/api/notifications?category=TEARDOWN_SESSION', { cookie: tech2Cookie })
    ).json as NotificationListResponse;
    assert.ok(
      tech2AfterCancel.items.some(
        (n) => n.eventType === 'SESSION_STATUS_CHANGED' && n.title.includes('CANCELLED'),
      ),
    );

    const tech1CountAfterCancel = (await req('GET', '/api/notifications', { cookie: tech1Cookie }))
      .json as NotificationListResponse;
    assert.equal(tech1CountAfterCancel.total, tech1CountBeforeCancel.total);
  });

  it('generates incident assignment and reassignment notifications without self-notifying', async () => {
    const incRes = await req('POST', '/api/incidents', {
      cookie: tech1Cookie,
      body: {
        incidentCode: 'NOTIF-INC-001',
        title: 'DEMO Thermal Anomaly',
        description: 'Synthetic DEMO incident for notification testing.',
        classification: 'ANOMALY',
        severity: 'HIGH',
        batteryPackId: batteryAId,
        isDemo: true,
      },
    });
    assert.equal(incRes.status, 201);
    const incident = incRes.json as IncidentDetail;

    // Supervisor self-assigns -> should NOT self-notify
    clockMs += 1000;
    assert.equal(
      (
        await req('POST', `/api/incidents/${incident.id}/assign`, {
          cookie: supervisorCookie,
          body: { investigatorId: supervisorId },
        })
      ).status,
      200,
    );
    const supIncNotifs = (
      await req('GET', '/api/notifications?category=INCIDENT', { cookie: supervisorCookie })
    ).json as NotificationListResponse;
    assert.equal(supIncNotifs.items.length, 0);

    // Supervisor reassigns to Safety Officer -> Safety Officer receives INCIDENT_REASSIGNED
    clockMs += 1000;
    assert.equal(
      (
        await req('POST', `/api/incidents/${incident.id}/assign`, {
          cookie: supervisorCookie,
          body: { investigatorId: safetyId, notes: 'Escalated to safety officer' },
        })
      ).status,
      200,
    );

    const safetyIncNotifs = (
      await req('GET', '/api/notifications?category=INCIDENT', { cookie: safetyCookie })
    ).json as NotificationListResponse;
    assert.equal(safetyIncNotifs.items.length, 1);
    assert.equal(safetyIncNotifs.items[0]!.eventType, 'INCIDENT_REASSIGNED');
    assert.equal(safetyIncNotifs.items[0]!.resourceId, incident.id);

    // Safety Officer reassigns back to Supervisor -> BOTH Supervisor (new) receives INCIDENT_REASSIGNED, Safety does NOT self-notify
    clockMs += 1000;
    assert.equal(
      (
        await req('POST', `/api/incidents/${incident.id}/assign`, {
          cookie: safetyCookie,
          body: { investigatorId: supervisorId },
        })
      ).status,
      200,
    );

    const supAfterReassign = (
      await req('GET', '/api/notifications?category=INCIDENT', { cookie: supervisorCookie })
    ).json as NotificationListResponse;
    assert.equal(supAfterReassign.items.length, 1);
    assert.equal(supAfterReassign.items[0]!.eventType, 'INCIDENT_REASSIGNED');
  });

  it('generates organization invitation notifications without leaking raw tokens and updates target status when revoked', async () => {
    // Org B invites Tech 1 (who currently belongs only to Org A)
    clockMs += 1000;
    const invRes = await req('POST', '/api/organizations/current/invitations', {
      cookie: orgBAdminCookie,
      body: { email: 'notif.tech1@example.com', roles: ['TECHNICIAN'] },
    });
    assert.equal(invRes.status, 201);
    const invPayload = invRes.json as CreateInvitationResponse;

    // Tech 1 (active in Org A) receives ORGANIZATION_INVITATION_RECEIVED without raw token exposure
    const tech1OrgNotifs = (
      await req('GET', '/api/notifications?category=ORGANIZATION', { cookie: tech1Cookie })
    ).json as NotificationListResponse;
    assert.equal(tech1OrgNotifs.items.length, 1);
    const invNotif = tech1OrgNotifs.items[0]!;
    assert.equal(invNotif.eventType, 'ORGANIZATION_INVITATION_RECEIVED');
    assert.equal(invNotif.resourceId, invPayload.invitation.id);
    assert.ok(!invNotif.title.includes(invPayload.invitationToken));
    assert.ok(!invNotif.message.includes(invPayload.invitationToken));

    // Target check while pending -> accessible: true -> routes to settings
    const pendingTarget = (
      await req('GET', `/api/notifications/${invNotif.id}/target`, { cookie: tech1Cookie })
    ).json as NotificationTargetAccessResponse;
    assert.equal(pendingTarget.accessible, true);
    assert.equal(pendingTarget.route, 'settings');

    // Org B revokes the invitation -> external invitation notification is no longer exposed in Org A
    assert.equal(
      (
        await req('DELETE', `/api/organizations/current/invitations/${invPayload.invitation.id}`, {
          cookie: orgBAdminCookie,
        })
      ).status,
      200,
    );
    const tech1AfterRevoke = (
      await req('GET', '/api/notifications?category=ORGANIZATION', { cookie: tech1Cookie })
    ).json as NotificationListResponse;
    assert.equal(tech1AfterRevoke.items.length, 0);
  });

  it('prevents duplicates on event retries and isolates notification failures from business operations', async () => {
    const dedupeKey = 'retry.dedupe.test.key.001';
    const entry = {
      organizationId: orgAId,
      recipientUserId: reviewerId,
      actorUserId: authorId,
      category: 'PROCEDURE' as const,
      eventType: 'PROCEDURE_SUBMITTED' as const,
      title: 'Retry Idempotency Check',
      message: 'Should only persist once across retries.',
      resourceType: 'PROCEDURE' as const,
      resourceId: approvedProcId,
      dedupeKey,
      createdAt: new Date(clockMs),
    };

    const first = await notificationRepository.createBatch([entry]);
    const retry = await notificationRepository.createBatch([entry]);
    assert.equal(first.insertedCount, 1);
    assert.equal(retry.insertedCount, 0);

    // Simulate notification store failure -> underlying business workflow MUST still succeed cleanly
    const auditCountBefore = auditRepository.entries.length;
    notificationRepository.failWrites = true;
    try {
      const sesWhileFailing = await req('POST', '/api/sessions', {
        cookie: supervisorCookie,
        body: {
          sessionCode: 'NOTIF-FAILSAFE-001',
          batteryPackId: batteryAId,
          procedureVersionId: approvedV1Id,
          assignedOperatorId: tech2Id,
          isDemo: true,
        },
      });
      assert.equal(sesWhileFailing.status, 201);
      assert.ok(auditRepository.entries.length > auditCountBefore);
    } finally {
      notificationRepository.failWrites = false;
    }
  });

  it('supports pagination, read/unread filters, mark-read, mark-all-read, dismiss, and notification preferences', async () => {
    // Check Reviewer unread count, pagination, mark single read, and mark all read
    const unreadRes = (
      await req('GET', '/api/notifications/unread-count', { cookie: reviewerCookie })
    ).json as UnreadCountResponse;
    assert.ok(unreadRes.unreadCount >= 2);

    const page1 = (
      await req('GET', '/api/notifications?page=1&pageSize=1&status=UNREAD', {
        cookie: reviewerCookie,
      })
    ).json as NotificationListResponse;
    assert.equal(page1.items.length, 1);
    assert.equal(page1.hasMore, true);

    const firstId = page1.items[0]!.id;
    const marked = (await req('PATCH', `/api/notifications/${firstId}/read`, {
      cookie: reviewerCookie,
    })) as { status: number; json: NotificationItem };
    assert.equal(marked.status, 200);
    assert.ok(marked.json.readAt !== null);

    // Idempotent second mark-read preserves original readAt timestamp
    clockMs += 5000;
    const markedAgain = (await req('PATCH', `/api/notifications/${firstId}/read`, {
      cookie: reviewerCookie,
    })) as { status: number; json: NotificationItem };
    assert.equal(markedAgain.json.readAt, marked.json.readAt);

    // Mark all read clears remaining unread count
    const markAll = (
      await req('POST', '/api/notifications/read-all', { cookie: reviewerCookie, body: {} })
    ).json as MarkAllReadResponse;
    assert.equal(markAll.unreadCount, 0);

    // Dismiss hides from default list but preserves record in history (includeDismissed=true)
    const dismissed = await req('PATCH', `/api/notifications/${firstId}/dismiss`, {
      cookie: reviewerCookie,
    });
    assert.equal(dismissed.status, 200);
    const defaultList = (await req('GET', '/api/notifications', { cookie: reviewerCookie }))
      .json as NotificationListResponse;
    assert.ok(!defaultList.items.some((i) => i.id === firstId));
    const withDismissed = (
      await req('GET', '/api/notifications?includeDismissed=true', { cookie: reviewerCookie })
    ).json as NotificationListResponse;
    assert.ok(withDismissed.items.some((i) => i.id === firstId));

    // Preferences: Tech 2 disables sessionAssigned notifications -> new session assignment is suppressed
    const defaultPrefs = (
      await req('GET', '/api/notifications/preferences', { cookie: tech2Cookie })
    ).json as NotificationPreferences;
    assert.equal(defaultPrefs.inAppEnabled, true);
    assert.equal(defaultPrefs.sessionAssigned, true);

    const updatedPrefsRes = await req('PATCH', '/api/notifications/preferences', {
      cookie: tech2Cookie,
      body: { sessionAssigned: false },
    });
    assert.equal(updatedPrefsRes.status, 200);
    assert.equal((updatedPrefsRes.json as NotificationPreferences).sessionAssigned, false);

    const tech2CountBefore = (await req('GET', '/api/notifications', { cookie: tech2Cookie }))
      .json as NotificationListResponse;

    const suppressedSes = await req('POST', '/api/sessions', {
      cookie: supervisorCookie,
      body: {
        sessionCode: 'NOTIF-PREF-SUPPRESS-001',
        batteryPackId: batteryAId,
        procedureVersionId: approvedV1Id,
        assignedOperatorId: tech2Id,
        isDemo: true,
      },
    });
    assert.equal(suppressedSes.status, 201);

    const tech2CountAfter = (await req('GET', '/api/notifications', { cookie: tech2Cookie }))
      .json as NotificationListResponse;
    assert.equal(tech2CountAfter.total, tech2CountBefore.total);
  });

  it('enforces cross-organization isolation, per-recipient isolation, and graceful deleted/archived resource handling', async () => {
    const authorNotifs = (await req('GET', '/api/notifications', { cookie: authorCookie }))
      .json as NotificationListResponse;
    assert.ok(authorNotifs.items.length > 0);
    const authorNotifId = authorNotifs.items[0]!.id;

    // Another user in the SAME organization cannot read, dismiss, or inspect target of Author's notification
    assert.equal(
      (await req('PATCH', `/api/notifications/${authorNotifId}/read`, { cookie: tech1Cookie }))
        .status,
      404,
    );
    assert.equal(
      (await req('PATCH', `/api/notifications/${authorNotifId}/dismiss`, { cookie: tech1Cookie }))
        .status,
      404,
    );
    assert.equal(
      (await req('GET', `/api/notifications/${authorNotifId}/target`, { cookie: tech1Cookie }))
        .status,
      404,
    );

    // Org B user cannot access Org A notifications directly or via forged X-Organization-Id header
    assert.equal(
      (await req('PATCH', `/api/notifications/${authorNotifId}/read`, { cookie: orgBAdminCookie }))
        .status,
      404,
    );
    assert.equal(
      (
        await req('GET', '/api/notifications', {
          cookie: orgBAdminCookie,
          headers: { 'X-Organization-Id': orgAId },
        })
      ).status,
      403,
    );

    // Invite Author into Org B, switch Author to Org B -> Org A notifications MUST NOT appear in Org B!
    const invToB = await req('POST', '/api/organizations/current/invitations', {
      cookie: orgBAdminCookie,
      body: { email: 'notif.author@example.com', roles: ['TECHNICIAN'] },
    });
    assert.equal(invToB.status, 201);
    const acceptB = await req('POST', '/api/organizations/invitations/accept', {
      cookie: authorCookie,
      body: { token: (invToB.json as CreateInvitationResponse).invitationToken },
    });
    assert.equal(acceptB.status, 200);
    assert.equal((acceptB.json as AuthSessionResponse).activeOrganization?.organizationId, orgBId);

    // While active in Org B, Author sees ZERO operational notifications from Org A
    const authorInOrgB = (await req('GET', '/api/notifications', { cookie: authorCookie }))
      .json as NotificationListResponse;
    assert.ok(authorInOrgB.items.every((n) => n.organizationId === orgBId));
    assert.equal(
      (await req('PATCH', `/api/notifications/${authorNotifId}/read`, { cookie: authorCookie }))
        .status,
      404,
    );

    // Switch Author back to Org A -> Org A notifications reappear cleanly
    assert.equal(
      (
        await req('POST', '/api/organizations/switch', {
          cookie: authorCookie,
          body: { organizationId: orgAId },
        })
      ).status,
      200,
    );

    // Archive the linked procedure -> target check reports ARCHIVED gracefully
    assert.equal(
      (await req('POST', `/api/procedures/${approvedProcId}/archive`, { cookie: supervisorCookie }))
        .status,
      200,
    );
    const archivedTarget = (
      await req('GET', `/api/notifications/${authorNotifId}/target`, { cookie: authorCookie })
    ).json as NotificationTargetAccessResponse;
    assert.equal(archivedTarget.reason, 'ARCHIVED');
    assert.equal(archivedTarget.isArchived, true);

    // Simulate deleted linked record -> target check reports NOT_FOUND gracefully
    const missingTargetId = '99999999-9999-4999-8999-999999999998';
    await notificationRepository.createBatch([
      {
        organizationId: orgAId,
        recipientUserId: authorId,
        actorUserId: supervisorId,
        category: 'INCIDENT',
        eventType: 'INCIDENT_ASSIGNED',
        title: 'Deleted Incident Check',
        message: 'References a removed incident ID.',
        resourceType: 'INCIDENT',
        resourceId: missingTargetId,
        dedupeKey: 'deleted.target.check',
        createdAt: new Date(clockMs + 10000),
      },
    ]);
    const listWithMissing = (await req('GET', '/api/notifications', { cookie: authorCookie }))
      .json as NotificationListResponse;
    const missingNotif = listWithMissing.items.find((n) => n.resourceId === missingTargetId)!;
    assert.ok(missingNotif);

    const deletedTarget = (
      await req('GET', `/api/notifications/${missingNotif.id}/target`, { cookie: authorCookie })
    ).json as NotificationTargetAccessResponse;
    assert.equal(deletedTarget.accessible, false);
    assert.equal(deletedTarget.reason, 'NOT_FOUND');
    assert.equal(deletedTarget.route, null);
  });
});
