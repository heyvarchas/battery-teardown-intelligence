import {
  hasPermission,
  type NotificationCategory,
  type NotificationEventType,
  type NotificationItem,
  type NotificationPreferences,
  type NotificationReadFilter,
  type NotificationResourceType,
  type Permission,
  type Role,
  type UpdateNotificationPreferencesData,
} from '@battery-teardown/shared';
import {
  Prisma,
  type Notification as PrismaNotification,
  type NotificationCategory as PrismaNotificationCategory,
  type NotificationEventType as PrismaNotificationEventType,
  type NotificationPreference as PrismaNotificationPreference,
  type NotificationResourceType as PrismaNotificationResourceType,
} from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface CreateNotificationRecordInput {
  organizationId: string;
  recipientUserId: string;
  actorUserId: string | null;
  category: NotificationCategory;
  eventType: NotificationEventType;
  title: string;
  message: string;
  resourceType: NotificationResourceType | null;
  resourceId: string | null;
  dedupeKey: string;
  createdAt: Date;
}

export interface NotificationVisibilityScope {
  userId: string;
  activeOrganizationId: string;
  activeMemberOrgIds: string[];
  now: Date;
}

export interface ListNotificationsParams extends NotificationVisibilityScope {
  page: number;
  pageSize: number;
  status: NotificationReadFilter;
  category?: NotificationCategory;
  includeDismissed: boolean;
}

export interface MarkAllReadParams extends NotificationVisibilityScope {
  category?: NotificationCategory;
  readAt: Date;
}

export interface NotificationInvitationStatusLookup {
  exists: boolean;
  organizationId: string;
  organizationStatus: 'ACTIVE' | 'SUSPENDED';
  email: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
}

export interface NotificationRepository {
  createBatch(
    entries: CreateNotificationRecordInput[],
    tx?: unknown,
  ): Promise<{ insertedCount: number }>;
  list(params: ListNotificationsParams): Promise<{
    items: NotificationItem[];
    total: number;
    unreadCount: number;
  }>;
  countUnread(scope: NotificationVisibilityScope): Promise<number>;
  findByIdForRecipient(
    id: string,
    scope: NotificationVisibilityScope,
  ): Promise<NotificationItem | null>;
  markRead(
    id: string,
    scope: NotificationVisibilityScope,
    readAt: Date,
  ): Promise<NotificationItem | null>;
  dismiss(
    id: string,
    scope: NotificationVisibilityScope,
    dismissedAt: Date,
  ): Promise<NotificationItem | null>;
  markAllRead(params: MarkAllReadParams): Promise<number>;
  getPreferences(
    organizationId: string,
    userId: string,
    tx?: unknown,
  ): Promise<NotificationPreferences>;
  hasUserDisabledInvitationNotifications(userId: string, tx?: unknown): Promise<boolean>;
  upsertPreferences(
    organizationId: string,
    userId: string,
    data: UpdateNotificationPreferencesData,
  ): Promise<NotificationPreferences>;
  findEligibleOrgRecipientsByPermission(
    organizationId: string,
    permission: Permission,
    excludeUserIds: string[],
    tx?: unknown,
  ): Promise<Array<{ userId: string; roles: Role[] }>>;
  findActiveOrgMember(
    organizationId: string,
    userId: string,
    tx?: unknown,
  ): Promise<{ userId: string; roles: Role[] } | null>;
  findActiveUserByEmail(
    email: string,
    tx?: unknown,
  ): Promise<{ userId: string; email: string } | null>;
  findInvitationStatus(
    invitationId: string,
    now: Date,
  ): Promise<NotificationInvitationStatusLookup | null>;
}

function serializeNotification(row: PrismaNotification): NotificationItem {
  return {
    id: row.id,
    organizationId: row.organizationId,
    recipientUserId: row.recipientUserId,
    category: row.category as NotificationCategory,
    eventType: row.eventType as NotificationEventType,
    title: row.title,
    message: row.message,
    resourceType: (row.resourceType as NotificationResourceType | null) ?? null,
    resourceId: row.resourceId,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    dismissedAt: row.dismissedAt ? row.dismissedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function defaultPreferences(
  organizationId: string,
  userId: string,
): NotificationPreferences {
  return {
    organizationId,
    userId,
    inAppEnabled: true,
    incidentAssigned: true,
    procedureSubmitted: true,
    procedureReviewed: true,
    sessionAssigned: true,
    sessionStatusChanged: true,
    organizationInvitation: true,
    updatedAt: null,
  };
}

function serializePreferences(row: PrismaNotificationPreference): NotificationPreferences {
  return {
    organizationId: row.organizationId,
    userId: row.userId,
    inAppEnabled: row.inAppEnabled,
    incidentAssigned: row.incidentAssigned,
    procedureSubmitted: row.procedureSubmitted,
    procedureReviewed: row.procedureReviewed,
    sessionAssigned: row.sessionAssigned,
    sessionStatusChanged: row.sessionStatusChanged,
    organizationInvitation: row.organizationInvitation,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function asPrismaClient(tx?: unknown): Prisma.TransactionClient | typeof prisma {
  if (tx && typeof tx === 'object' && 'notification' in tx) {
    return tx as Prisma.TransactionClient;
  }
  return prisma;
}

export class PrismaNotificationRepository implements NotificationRepository {
  /**
   * Builds a strict tenant-scoped visibility predicate:
   * - All operational notifications are strictly restricted to activeOrganizationId AND recipientUserId.
   * - Pending ORGANIZATION_INVITATION_RECEIVED notifications addressed to this user for organizations
   *   they have not yet joined are also visible until accepted, revoked, or expired.
   */
  private async buildVisibilityWhere(
    scope: NotificationVisibilityScope,
  ): Promise<Prisma.NotificationWhereInput> {
    // Look up IDs of active pending invitations for this user in orgs they have not yet joined
    const userRow = await prisma.user.findUnique({
      where: { id: scope.userId },
      select: { email: true },
    });

    let pendingExternalInvitationIds: string[] = [];
    if (userRow) {
      const pendingInvs = await prisma.organizationInvitation.findMany({
        where: {
          email: userRow.email,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: scope.now },
          organization: { status: 'ACTIVE' },
          ...(scope.activeMemberOrgIds.length > 0
            ? { organizationId: { notIn: scope.activeMemberOrgIds } }
            : {}),
        },
        select: { id: true },
      });
      pendingExternalInvitationIds = pendingInvs.map((inv) => inv.id);
    }

    if (pendingExternalInvitationIds.length === 0) {
      return {
        recipientUserId: scope.userId,
        organizationId: scope.activeOrganizationId,
      };
    }

    return {
      recipientUserId: scope.userId,
      OR: [
        { organizationId: scope.activeOrganizationId },
        {
          eventType: 'ORGANIZATION_INVITATION_RECEIVED',
          resourceType: 'ORGANIZATION_INVITATION',
          resourceId: { in: pendingExternalInvitationIds },
        },
      ],
    };
  }

  async createBatch(
    entries: CreateNotificationRecordInput[],
    tx?: unknown,
  ): Promise<{ insertedCount: number }> {
    if (entries.length === 0) {
      return { insertedCount: 0 };
    }

    const data: Prisma.NotificationCreateManyInput[] = entries.map((entry) => ({
      organizationId: entry.organizationId,
      recipientUserId: entry.recipientUserId,
      actorUserId: entry.actorUserId,
      category: entry.category as PrismaNotificationCategory,
      eventType: entry.eventType as PrismaNotificationEventType,
      title: entry.title,
      message: entry.message,
      resourceType: (entry.resourceType as PrismaNotificationResourceType | null) ?? null,
      resourceId: entry.resourceId,
      dedupeKey: entry.dedupeKey,
      createdAt: entry.createdAt,
    }));

    const client = asPrismaClient(tx);

    if (tx && client !== prisma) {
      // Savepoint ensures a notification DB error never aborts the parent business transaction
      await client.$executeRawUnsafe('SAVEPOINT bti_notif_sp');
      try {
        const result = await client.notification.createMany({
          data,
          skipDuplicates: true,
        });
        await client.$executeRawUnsafe('RELEASE SAVEPOINT bti_notif_sp');
        return { insertedCount: result.count };
      } catch (err) {
        await client.$executeRawUnsafe('ROLLBACK TO SAVEPOINT bti_notif_sp');
        throw err;
      }
    }

    const result = await prisma.$transaction(async (innerTx) =>
      innerTx.notification.createMany({
        data,
        skipDuplicates: true,
      }),
    );

    return { insertedCount: result.count };
  }

  async list(params: ListNotificationsParams): Promise<{
    items: NotificationItem[];
    total: number;
    unreadCount: number;
  }> {
    const baseWhere = await this.buildVisibilityWhere(params);

    const filterWhere: Prisma.NotificationWhereInput = {
      AND: [
        baseWhere,
        ...(params.includeDismissed ? [] : [{ dismissedAt: null }]),
        ...(params.category ? [{ category: params.category as PrismaNotificationCategory }] : []),
        ...(params.status === 'UNREAD'
          ? [{ readAt: null }]
          : params.status === 'READ'
            ? [{ readAt: { not: null } }]
            : []),
      ],
    };

    const unreadWhere: Prisma.NotificationWhereInput = {
      AND: [baseWhere, { readAt: null, dismissedAt: null }],
    };

    const skip = (params.page - 1) * params.pageSize;

    const [rows, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: filterWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: params.pageSize,
      }),
      prisma.notification.count({ where: filterWhere }),
      prisma.notification.count({ where: unreadWhere }),
    ]);

    return {
      items: rows.map(serializeNotification),
      total,
      unreadCount,
    };
  }

  async countUnread(scope: NotificationVisibilityScope): Promise<number> {
    const baseWhere = await this.buildVisibilityWhere(scope);
    return prisma.notification.count({
      where: {
        AND: [baseWhere, { readAt: null, dismissedAt: null }],
      },
    });
  }

  async findByIdForRecipient(
    id: string,
    scope: NotificationVisibilityScope,
  ): Promise<NotificationItem | null> {
    const baseWhere = await this.buildVisibilityWhere(scope);
    const row = await prisma.notification.findFirst({
      where: { AND: [baseWhere, { id }] },
    });
    return row ? serializeNotification(row) : null;
  }

  async markRead(
    id: string,
    scope: NotificationVisibilityScope,
    readAt: Date,
  ): Promise<NotificationItem | null> {
    const existing = await this.findByIdForRecipient(id, scope);
    if (!existing) {
      return null;
    }
    if (existing.readAt !== null) {
      return existing;
    }

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { readAt },
    });
    return serializeNotification(updated);
  }

  async dismiss(
    id: string,
    scope: NotificationVisibilityScope,
    dismissedAt: Date,
  ): Promise<NotificationItem | null> {
    const existing = await this.findByIdForRecipient(id, scope);
    if (!existing) {
      return null;
    }
    if (existing.dismissedAt !== null) {
      return existing;
    }

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: {
        dismissedAt,
        readAt: existing.readAt ? new Date(existing.readAt) : dismissedAt,
      },
    });
    return serializeNotification(updated);
  }

  async markAllRead(params: MarkAllReadParams): Promise<number> {
    const baseWhere = await this.buildVisibilityWhere(params);
    const result = await prisma.notification.updateMany({
      where: {
        AND: [
          baseWhere,
          { readAt: null, dismissedAt: null },
          ...(params.category ? [{ category: params.category as PrismaNotificationCategory }] : []),
        ],
      },
      data: { readAt: params.readAt },
    });
    return result.count;
  }

  async getPreferences(
    organizationId: string,
    userId: string,
    tx?: unknown,
  ): Promise<NotificationPreferences> {
    const client = asPrismaClient(tx);
    const row = await client.notificationPreference.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
    });
    return row ? serializePreferences(row) : defaultPreferences(organizationId, userId);
  }

  async hasUserDisabledInvitationNotifications(userId: string, tx?: unknown): Promise<boolean> {
    const client = asPrismaClient(tx);
    const disabledRow = await client.notificationPreference.findFirst({
      where: {
        userId,
        OR: [{ inAppEnabled: false }, { organizationInvitation: false }],
      },
      select: { id: true },
    });
    return disabledRow !== null;
  }

  async upsertPreferences(
    organizationId: string,
    userId: string,
    data: UpdateNotificationPreferencesData,
  ): Promise<NotificationPreferences> {
    const row = await prisma.notificationPreference.upsert({
      where: { organizationId_userId: { organizationId, userId } },
      create: {
        organizationId,
        userId,
        inAppEnabled: data.inAppEnabled ?? true,
        incidentAssigned: data.incidentAssigned ?? true,
        procedureSubmitted: data.procedureSubmitted ?? true,
        procedureReviewed: data.procedureReviewed ?? true,
        sessionAssigned: data.sessionAssigned ?? true,
        sessionStatusChanged: data.sessionStatusChanged ?? true,
        organizationInvitation: data.organizationInvitation ?? true,
      },
      update: {
        ...(data.inAppEnabled !== undefined ? { inAppEnabled: data.inAppEnabled } : {}),
        ...(data.incidentAssigned !== undefined ? { incidentAssigned: data.incidentAssigned } : {}),
        ...(data.procedureSubmitted !== undefined
          ? { procedureSubmitted: data.procedureSubmitted }
          : {}),
        ...(data.procedureReviewed !== undefined
          ? { procedureReviewed: data.procedureReviewed }
          : {}),
        ...(data.sessionAssigned !== undefined ? { sessionAssigned: data.sessionAssigned } : {}),
        ...(data.sessionStatusChanged !== undefined
          ? { sessionStatusChanged: data.sessionStatusChanged }
          : {}),
        ...(data.organizationInvitation !== undefined
          ? { organizationInvitation: data.organizationInvitation }
          : {}),
      },
    });
    return serializePreferences(row);
  }

  async findEligibleOrgRecipientsByPermission(
    organizationId: string,
    permission: Permission,
    excludeUserIds: string[],
    tx?: unknown,
  ): Promise<Array<{ userId: string; roles: Role[] }>> {
    const client = asPrismaClient(tx);
    const excludeSet = new Set(excludeUserIds);

    const memberships = await client.organizationMembership.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        organization: { status: 'ACTIVE' },
        user: { isActive: true },
      },
      include: { roles: { select: { role: true } } },
    });

    const eligible: Array<{ userId: string; roles: Role[] }> = [];
    for (const m of memberships) {
      if (excludeSet.has(m.userId)) continue;
      const roles = m.roles.map((r) => r.role as Role);
      if (hasPermission(roles, permission)) {
        eligible.push({ userId: m.userId, roles });
      }
    }
    return eligible;
  }

  async findActiveOrgMember(
    organizationId: string,
    userId: string,
    tx?: unknown,
  ): Promise<{ userId: string; roles: Role[] } | null> {
    const client = asPrismaClient(tx);
    const m = await client.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      include: {
        organization: { select: { status: true } },
        user: { select: { isActive: true } },
        roles: { select: { role: true } },
      },
    });
    if (!m || m.status !== 'ACTIVE' || m.organization.status !== 'ACTIVE' || !m.user.isActive) {
      return null;
    }
    return {
      userId: m.userId,
      roles: m.roles.map((r) => r.role as Role),
    };
  }

  async findActiveUserByEmail(
    email: string,
    tx?: unknown,
  ): Promise<{ userId: string; email: string } | null> {
    const client = asPrismaClient(tx);
    const user = await client.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, email: true, isActive: true },
    });
    if (!user || !user.isActive) return null;
    return { userId: user.id, email: user.email };
  }

  async findInvitationStatus(
    invitationId: string,
    now: Date,
  ): Promise<NotificationInvitationStatusLookup | null> {
    const inv = await prisma.organizationInvitation.findUnique({
      where: { id: invitationId },
      include: { organization: { select: { status: true } } },
    });
    if (!inv) {
      return null;
    }
    const status = inv.acceptedAt
      ? 'ACCEPTED'
      : inv.revokedAt
        ? 'REVOKED'
        : inv.expiresAt.getTime() <= now.getTime()
          ? 'EXPIRED'
          : 'PENDING';
    return {
      exists: true,
      organizationId: inv.organizationId,
      organizationStatus: inv.organization.status as 'ACTIVE' | 'SUSPENDED',
      email: inv.email,
      status,
    };
  }
}

export const defaultNotificationRepository = new PrismaNotificationRepository();
