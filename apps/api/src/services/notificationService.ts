import {
  hasPermission,
  type IncidentDetail,
  type NotificationEventType,
  type NotificationPreferences,
  type ProcedureDetail,
  type ProcedureVersion,
  type ReviewDecision,
  type TeardownSessionDetail,
  type TeardownSessionStatus,
} from '@battery-teardown/shared';

import {
  defaultNotificationRepository,
  type CreateNotificationRecordInput,
  type NotificationRepository,
} from '../repositories/notificationRepository.js';

/**
 * Extensible channel abstraction for future delivery adapters (e.g., email/push).
 * Milestone M9 implements in-app persistence only.
 */
export interface NotificationDeliveryChannel {
  readonly channelId: string;
  deliver(entries: CreateNotificationRecordInput[], tx?: unknown): Promise<void>;
}

function truncateText(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1)}…`;
}

function isPreferenceEnabledForEvent(
  prefs: NotificationPreferences,
  eventType: NotificationEventType,
): boolean {
  if (!prefs.inAppEnabled) return false;
  switch (eventType) {
    case 'INCIDENT_ASSIGNED':
    case 'INCIDENT_REASSIGNED':
      return prefs.incidentAssigned;
    case 'PROCEDURE_SUBMITTED':
      return prefs.procedureSubmitted;
    case 'PROCEDURE_APPROVED':
    case 'PROCEDURE_REJECTED':
      return prefs.procedureReviewed;
    case 'SESSION_ASSIGNED':
    case 'SESSION_REASSIGNED':
      return prefs.sessionAssigned;
    case 'SESSION_STATUS_CHANGED':
      return prefs.sessionStatusChanged;
    case 'ORGANIZATION_INVITATION_RECEIVED':
      return prefs.organizationInvitation;
  }
}

export class NotificationService {
  private readonly repo: NotificationRepository;
  private readonly channels: NotificationDeliveryChannel[];

  constructor(
    notificationRepository: NotificationRepository = defaultNotificationRepository,
    extraChannels: NotificationDeliveryChannel[] = [],
  ) {
    this.repo = notificationRepository;
    this.channels = [
      {
        channelId: 'in_app',
        deliver: async (entries, tx) => {
          await this.repo.createBatch(entries, tx);
        },
      },
      ...extraChannels,
    ];
  }

  /**
   * Dispatches prepared notifications through registered channels.
   * Failures are isolated and logged so they never corrupt the underlying business transaction.
   */
  public async dispatchSafe(
    entries: CreateNotificationRecordInput[],
    tx?: unknown,
  ): Promise<{ delivered: number }> {
    if (entries.length === 0) return { delivered: 0 };

    const filtered: CreateNotificationRecordInput[] = [];
    for (const entry of entries) {
      try {
        if (entry.eventType === 'ORGANIZATION_INVITATION_RECEIVED') {
          const disabled = await this.repo.hasUserDisabledInvitationNotifications(
            entry.recipientUserId,
            tx,
          );
          if (disabled) continue;
        } else {
          const prefs = await this.repo.getPreferences(
            entry.organizationId,
            entry.recipientUserId,
            tx,
          );
          if (!isPreferenceEnabledForEvent(prefs, entry.eventType)) {
            continue;
          }
        }
        filtered.push(entry);
      } catch (err) {
        console.error('[notifications] preference lookup failed; skipping recipient safely:', err);
      }
    }

    if (filtered.length === 0) return { delivered: 0 };

    let delivered = 0;
    for (const channel of this.channels) {
      try {
        await channel.deliver(filtered, tx);
        if (channel.channelId === 'in_app') {
          delivered = filtered.length;
        }
      } catch (err) {
        console.error(
          `[notifications] channel "${channel.channelId}" failed (business operation preserved):`,
          err,
        );
      }
    }
    return { delivered };
  }

  public async notifyIncidentAssigned(params: {
    organizationId: string;
    incident: IncidentDetail;
    previousInvestigatorId: string | null;
    actorUserId: string;
    eventId: string;
    timestamp: Date;
    tx?: unknown;
  }): Promise<void> {
    try {
      const { organizationId, incident, previousInvestigatorId, actorUserId, eventId, timestamp } =
        params;
      const newInvestigatorId = incident.assignedInvestigator?.id ?? null;
      if (!newInvestigatorId) return;

      const isReassign = Boolean(previousInvestigatorId);
      const eventType: NotificationEventType = isReassign
        ? 'INCIDENT_REASSIGNED'
        : 'INCIDENT_ASSIGNED';

      const entries: CreateNotificationRecordInput[] = [];

      // Notify newly assigned investigator (never self-notify)
      if (newInvestigatorId !== actorUserId) {
        const member = await this.repo.findActiveOrgMember(
          organizationId,
          newInvestigatorId,
          params.tx,
        );
        if (
          member &&
          (hasPermission(member.roles, 'incidents:manage') ||
            hasPermission(member.roles, 'incidents:report'))
        ) {
          entries.push({
            organizationId,
            recipientUserId: newInvestigatorId,
            actorUserId,
            category: 'INCIDENT',
            eventType,
            title: truncateText(
              isReassign
                ? `Incident reassigned to you: ${incident.incidentCode}`
                : `Incident assigned to you: ${incident.incidentCode}`,
              180,
            ),
            message: truncateText(
              `${incident.title} (${incident.severity} · ${incident.status})`,
              500,
            ),
            resourceType: 'INCIDENT',
            resourceId: incident.id,
            dedupeKey: `incident.${isReassign ? 'reassigned' : 'assigned'}:${incident.id}:${eventId}:assignee`,
            createdAt: timestamp,
          });
        }
      }

      // On reassignment, inform previous investigator only if still an active org member with access
      if (
        isReassign &&
        previousInvestigatorId &&
        previousInvestigatorId !== newInvestigatorId &&
        previousInvestigatorId !== actorUserId
      ) {
        const prevMember = await this.repo.findActiveOrgMember(
          organizationId,
          previousInvestigatorId,
          params.tx,
        );
        const canStillView =
          prevMember !== null &&
          (hasPermission(prevMember.roles, 'incidents:manage') ||
            (hasPermission(prevMember.roles, 'incidents:report') &&
              (incident.reporter.id === previousInvestigatorId ||
                incident.teardownSession?.assignedOperatorId === previousInvestigatorId)));

        if (canStillView) {
          entries.push({
            organizationId,
            recipientUserId: previousInvestigatorId,
            actorUserId,
            category: 'INCIDENT',
            eventType: 'INCIDENT_REASSIGNED',
            title: truncateText(`Incident reassigned: ${incident.incidentCode}`, 180),
            message: truncateText(
              `Investigation for "${incident.title}" has been reassigned.`,
              500,
            ),
            resourceType: 'INCIDENT',
            resourceId: incident.id,
            dedupeKey: `incident.reassigned:${incident.id}:${eventId}:previous`,
            createdAt: timestamp,
          });
        }
      }

      await this.dispatchSafe(entries, params.tx);
    } catch (err) {
      console.error('[notifications] notifyIncidentAssigned failed safely:', err);
    }
  }

  public async notifyProcedureSubmitted(params: {
    organizationId: string;
    procedure: ProcedureDetail;
    version: ProcedureVersion;
    actorUserId: string;
    timestamp: Date;
    tx?: unknown;
  }): Promise<void> {
    try {
      const { organizationId, procedure, version, actorUserId, timestamp } = params;
      // Only active org members with procedures:review; exclude submitter AND author (self-review forbidden)
      const reviewers = await this.repo.findEligibleOrgRecipientsByPermission(
        organizationId,
        'procedures:review',
        [actorUserId, version.author.id],
        params.tx,
      );

      const entries: CreateNotificationRecordInput[] = reviewers.map((r) => ({
        organizationId,
        recipientUserId: r.userId,
        actorUserId,
        category: 'PROCEDURE',
        eventType: 'PROCEDURE_SUBMITTED',
        title: truncateText(
          `Procedure ready for review: ${procedure.code} v${version.versionNumber}`,
          180,
        ),
        message: truncateText(`"${procedure.title}" was submitted for review.`, 500),
        resourceType: 'PROCEDURE',
        resourceId: procedure.id,
        dedupeKey: `procedure.submitted:${version.id}`,
        createdAt: timestamp,
      }));

      await this.dispatchSafe(entries, params.tx);
    } catch (err) {
      console.error('[notifications] notifyProcedureSubmitted failed safely:', err);
    }
  }

  public async notifyProcedureReviewed(params: {
    organizationId: string;
    procedure: ProcedureDetail;
    version: ProcedureVersion;
    decision: ReviewDecision;
    actorUserId: string;
    timestamp: Date;
    tx?: unknown;
  }): Promise<void> {
    try {
      const { organizationId, procedure, version, decision, actorUserId, timestamp } = params;
      const eventType: NotificationEventType =
        decision === 'APPROVED' ? 'PROCEDURE_APPROVED' : 'PROCEDURE_REJECTED';

      const candidateIds = Array.from(
        new Set([version.author.id, version.submittedBy?.id].filter(Boolean) as string[]),
      ).filter((uid) => uid !== actorUserId);

      const entries: CreateNotificationRecordInput[] = [];
      for (const recipientId of candidateIds) {
        const member = await this.repo.findActiveOrgMember(organizationId, recipientId, params.tx);
        if (!member) continue;
        // Verify recipient still has access to view the procedure version
        const hasAccess =
          decision === 'APPROVED'
            ? hasPermission(member.roles, 'procedures:read_all') ||
              hasPermission(member.roles, 'procedures:read_approved')
            : hasPermission(member.roles, 'procedures:read_all');
        if (!hasAccess) continue;

        entries.push({
          organizationId,
          recipientUserId: recipientId,
          actorUserId,
          category: 'PROCEDURE',
          eventType,
          title: truncateText(
            decision === 'APPROVED'
              ? `Procedure approved: ${procedure.code} v${version.versionNumber}`
              : `Procedure rejected: ${procedure.code} v${version.versionNumber}`,
            180,
          ),
          message: truncateText(
            decision === 'APPROVED'
              ? `"${procedure.title}" v${version.versionNumber} has been approved.`
              : `"${procedure.title}" v${version.versionNumber} was rejected in review.`,
            500,
          ),
          resourceType: 'PROCEDURE',
          resourceId: procedure.id,
          dedupeKey: `procedure.reviewed:${version.id}:${decision}`,
          createdAt: timestamp,
        });
      }

      await this.dispatchSafe(entries, params.tx);
    } catch (err) {
      console.error('[notifications] notifyProcedureReviewed failed safely:', err);
    }
  }

  public async notifySessionAssigned(params: {
    organizationId: string;
    session: TeardownSessionDetail;
    actorUserId: string;
    isReassignment: boolean;
    eventId: string;
    timestamp: Date;
    tx?: unknown;
  }): Promise<void> {
    try {
      const { organizationId, session, actorUserId, isReassignment, eventId, timestamp } = params;
      const operatorId = session.assignedOperator.id;
      if (operatorId === actorUserId) return;

      const member = await this.repo.findActiveOrgMember(organizationId, operatorId, params.tx);
      if (
        !member ||
        (!hasPermission(member.roles, 'sessions:execute') &&
          !hasPermission(member.roles, 'sessions:manage'))
      ) {
        return;
      }

      const eventType: NotificationEventType = isReassignment
        ? 'SESSION_REASSIGNED'
        : 'SESSION_ASSIGNED';

      const dedupeKey = isReassignment
        ? `session.reassigned:${session.id}:${eventId}`
        : `session.assigned:${session.id}`;

      await this.dispatchSafe(
        [
          {
            organizationId,
            recipientUserId: operatorId,
            actorUserId,
            category: 'TEARDOWN_SESSION',
            eventType,
            title: truncateText(
              isReassignment
                ? `Teardown session reassigned to you: ${session.sessionCode}`
                : `Teardown session assigned to you: ${session.sessionCode}`,
              180,
            ),
            message: truncateText(
              `${session.batteryPack.manufacturer} ${session.batteryPack.modelName} (${session.procedureVersion.procedureCode} v${session.procedureVersion.versionNumber})`,
              500,
            ),
            resourceType: 'TEARDOWN_SESSION',
            resourceId: session.id,
            dedupeKey,
            createdAt: timestamp,
          },
        ],
        params.tx,
      );
    } catch (err) {
      console.error('[notifications] notifySessionAssigned failed safely:', err);
    }
  }

  public async notifySessionStatusChanged(params: {
    organizationId: string;
    session: TeardownSessionDetail;
    fromStatus: TeardownSessionStatus;
    toStatus: TeardownSessionStatus;
    actorUserId: string;
    eventId: string;
    timestamp: Date;
    tx?: unknown;
  }): Promise<void> {
    try {
      const { organizationId, session, fromStatus, toStatus, actorUserId, eventId, timestamp } =
        params;

      // Notify assigned operator (if not actor) AND session creator/supervisor (if not actor & has sessions:manage)
      const candidates: Array<{ userId: string; requiresManage: boolean }> = [];
      if (session.assignedOperator.id !== actorUserId) {
        candidates.push({ userId: session.assignedOperator.id, requiresManage: false });
      }
      if (
        session.createdBy.id !== actorUserId &&
        session.createdBy.id !== session.assignedOperator.id
      ) {
        candidates.push({ userId: session.createdBy.id, requiresManage: true });
      }

      const entries: CreateNotificationRecordInput[] = [];
      for (const candidate of candidates) {
        const member = await this.repo.findActiveOrgMember(
          organizationId,
          candidate.userId,
          params.tx,
        );
        if (!member) continue;
        const allowed = candidate.requiresManage
          ? hasPermission(member.roles, 'sessions:manage')
          : hasPermission(member.roles, 'sessions:execute') ||
            hasPermission(member.roles, 'sessions:manage');
        if (!allowed) continue;

        entries.push({
          organizationId,
          recipientUserId: candidate.userId,
          actorUserId,
          category: 'TEARDOWN_SESSION',
          eventType: 'SESSION_STATUS_CHANGED',
          title: truncateText(`Session ${session.sessionCode} is now ${toStatus}`, 180),
          message: truncateText(
            `Teardown session ${session.sessionCode} moved from ${fromStatus} to ${toStatus}.`,
            500,
          ),
          resourceType: 'TEARDOWN_SESSION',
          resourceId: session.id,
          dedupeKey: `session.status:${session.id}:${eventId}`,
          createdAt: timestamp,
        });
      }

      await this.dispatchSafe(entries, params.tx);
    } catch (err) {
      console.error('[notifications] notifySessionStatusChanged failed safely:', err);
    }
  }

  public async notifyOrganizationInvitationReceived(params: {
    organizationId: string;
    organizationName: string;
    invitationId: string;
    inviteeEmail: string;
    actorUserId: string;
    timestamp: Date;
    tx?: unknown;
  }): Promise<void> {
    try {
      const {
        organizationId,
        organizationName,
        invitationId,
        inviteeEmail,
        actorUserId,
        timestamp,
      } = params;

      const user = await this.repo.findActiveUserByEmail(inviteeEmail, params.tx);
      if (!user || user.userId === actorUserId) return;

      // Never include the raw invitation token or internal details in notification content!
      await this.dispatchSafe(
        [
          {
            organizationId,
            recipientUserId: user.userId,
            actorUserId,
            category: 'ORGANIZATION',
            eventType: 'ORGANIZATION_INVITATION_RECEIVED',
            title: truncateText(`Organization invitation: ${organizationName}`, 180),
            message: truncateText(
              `You have been invited to join "${organizationName}". Open Settings to accept with your invitation token.`,
              500,
            ),
            resourceType: 'ORGANIZATION_INVITATION',
            resourceId: invitationId,
            dedupeKey: `organization.invitation:${invitationId}`,
            createdAt: timestamp,
          },
        ],
        params.tx,
      );
    } catch (err) {
      console.error('[notifications] notifyOrganizationInvitationReceived failed safely:', err);
    }
  }
}

export const defaultNotificationService = new NotificationService(defaultNotificationRepository);
