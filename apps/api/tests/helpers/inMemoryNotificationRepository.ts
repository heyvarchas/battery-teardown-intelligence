import crypto from 'node:crypto';

import {
  hasPermission,
  type NotificationItem,
  type NotificationPreferences,
  type Permission,
  type Role,
  type UpdateNotificationPreferencesData,
} from '@battery-teardown/shared';

import {
  defaultPreferences,
  type CreateNotificationRecordInput,
  type ListNotificationsParams,
  type MarkAllReadParams,
  type NotificationInvitationStatusLookup,
  type NotificationRepository,
  type NotificationVisibilityScope,
} from '../../src/repositories/notificationRepository.js';
import type { InMemoryAuthRepository } from './inMemoryStores.js';

interface StoredNotification extends NotificationItem {
  actorUserId: string | null;
  dedupeKey: string;
}

export class InMemoryNotificationRepository implements NotificationRepository {
  public readonly notifications = new Map<string, StoredNotification>();
  public readonly preferences = new Map<string, NotificationPreferences>();
  public failWrites = false;

  constructor(private readonly authRepo: InMemoryAuthRepository) {}

  private prefKey(organizationId: string, userId: string): string {
    return `${organizationId}::${userId}`;
  }

  private isVisibleInScope(n: StoredNotification, scope: NotificationVisibilityScope): boolean {
    if (n.recipientUserId !== scope.userId) return false;
    if (n.organizationId === scope.activeOrganizationId) return true;

    // Pending external invitation notification addressed to this user for an org not yet joined
    if (
      n.eventType === 'ORGANIZATION_INVITATION_RECEIVED' &&
      n.resourceType === 'ORGANIZATION_INVITATION' &&
      n.resourceId &&
      !scope.activeMemberOrgIds.includes(n.organizationId)
    ) {
      const inv = this.authRepo.invitations.get(n.resourceId);
      const org = inv ? this.authRepo.organizations.get(inv.organizationId) : null;
      const user = this.authRepo.users.get(scope.userId);
      if (
        inv &&
        org &&
        user &&
        org.status === 'ACTIVE' &&
        inv.email === user.email &&
        !inv.acceptedAt &&
        !inv.revokedAt &&
        inv.expiresAt.getTime() > scope.now.getTime()
      ) {
        return true;
      }
    }

    return false;
  }

  private toItem(n: StoredNotification): NotificationItem {
    return {
      id: n.id,
      organizationId: n.organizationId,
      recipientUserId: n.recipientUserId,
      category: n.category,
      eventType: n.eventType,
      title: n.title,
      message: n.message,
      resourceType: n.resourceType,
      resourceId: n.resourceId,
      readAt: n.readAt,
      dismissedAt: n.dismissedAt,
      createdAt: n.createdAt,
    };
  }

  async createBatch(entries: CreateNotificationRecordInput[]): Promise<{ insertedCount: number }> {
    if (this.failWrites) {
      throw new Error('Simulated notification persistence failure');
    }

    let insertedCount = 0;
    for (const entry of entries) {
      let duplicate = false;
      for (const existing of this.notifications.values()) {
        if (
          existing.organizationId === entry.organizationId &&
          existing.recipientUserId === entry.recipientUserId &&
          existing.dedupeKey === entry.dedupeKey
        ) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;

      const stored: StoredNotification = {
        id: crypto.randomUUID(),
        organizationId: entry.organizationId,
        recipientUserId: entry.recipientUserId,
        actorUserId: entry.actorUserId,
        category: entry.category,
        eventType: entry.eventType,
        title: entry.title,
        message: entry.message,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        dedupeKey: entry.dedupeKey,
        readAt: null,
        dismissedAt: null,
        createdAt: entry.createdAt.toISOString(),
      };
      this.notifications.set(stored.id, stored);
      insertedCount += 1;
    }

    return { insertedCount };
  }

  async list(params: ListNotificationsParams): Promise<{
    items: NotificationItem[];
    total: number;
    unreadCount: number;
  }> {
    const visible = Array.from(this.notifications.values()).filter((n) =>
      this.isVisibleInScope(n, params),
    );
    const unreadCount = visible.filter((n) => n.readAt === null && n.dismissedAt === null).length;

    const filtered = visible
      .filter((n) => {
        if (!params.includeDismissed && n.dismissedAt !== null) return false;
        if (params.category && n.category !== params.category) return false;
        if (params.status === 'UNREAD' && n.readAt !== null) return false;
        if (params.status === 'READ' && n.readAt === null) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));

    const skip = (params.page - 1) * params.pageSize;
    const paged = filtered.slice(skip, skip + params.pageSize).map((n) => this.toItem(n));

    return {
      items: paged,
      total: filtered.length,
      unreadCount,
    };
  }

  async countUnread(scope: NotificationVisibilityScope): Promise<number> {
    let count = 0;
    for (const n of this.notifications.values()) {
      if (this.isVisibleInScope(n, scope) && n.readAt === null && n.dismissedAt === null) {
        count += 1;
      }
    }
    return count;
  }

  async findByIdForRecipient(
    id: string,
    scope: NotificationVisibilityScope,
  ): Promise<NotificationItem | null> {
    const n = this.notifications.get(id);
    if (!n || !this.isVisibleInScope(n, scope)) return null;
    return this.toItem(n);
  }

  async markRead(
    id: string,
    scope: NotificationVisibilityScope,
    readAt: Date,
  ): Promise<NotificationItem | null> {
    const n = this.notifications.get(id);
    if (!n || !this.isVisibleInScope(n, scope)) return null;
    if (n.readAt === null) {
      n.readAt = readAt.toISOString();
    }
    return this.toItem(n);
  }

  async dismiss(
    id: string,
    scope: NotificationVisibilityScope,
    dismissedAt: Date,
  ): Promise<NotificationItem | null> {
    const n = this.notifications.get(id);
    if (!n || !this.isVisibleInScope(n, scope)) return null;
    const ts = dismissedAt.toISOString();
    if (n.dismissedAt === null) {
      n.dismissedAt = ts;
    }
    if (n.readAt === null) {
      n.readAt = ts;
    }
    return this.toItem(n);
  }

  async markAllRead(params: MarkAllReadParams): Promise<number> {
    let updated = 0;
    const ts = params.readAt.toISOString();
    for (const n of this.notifications.values()) {
      if (!this.isVisibleInScope(n, params)) continue;
      if (n.dismissedAt !== null || n.readAt !== null) continue;
      if (params.category && n.category !== params.category) continue;
      n.readAt = ts;
      updated += 1;
    }
    return updated;
  }

  async getPreferences(organizationId: string, userId: string): Promise<NotificationPreferences> {
    const existing = this.preferences.get(this.prefKey(organizationId, userId));
    return existing ? structuredClone(existing) : defaultPreferences(organizationId, userId);
  }

  async hasUserDisabledInvitationNotifications(userId: string): Promise<boolean> {
    for (const pref of this.preferences.values()) {
      if (pref.userId === userId && (!pref.inAppEnabled || !pref.organizationInvitation)) {
        return true;
      }
    }
    return false;
  }

  async upsertPreferences(
    organizationId: string,
    userId: string,
    data: UpdateNotificationPreferencesData,
  ): Promise<NotificationPreferences> {
    const current = await this.getPreferences(organizationId, userId);
    const updated: NotificationPreferences = {
      ...current,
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
      updatedAt: new Date().toISOString(),
    };
    this.preferences.set(this.prefKey(organizationId, userId), updated);
    return structuredClone(updated);
  }

  async findEligibleOrgRecipientsByPermission(
    organizationId: string,
    permission: Permission,
    excludeUserIds: string[],
  ): Promise<Array<{ userId: string; roles: Role[] }>> {
    const org = this.authRepo.organizations.get(organizationId);
    if (!org || org.status !== 'ACTIVE') return [];
    const exclude = new Set(excludeUserIds);
    const results: Array<{ userId: string; roles: Role[] }> = [];

    for (const m of this.authRepo.memberships.values()) {
      if (m.organizationId !== organizationId || m.status !== 'ACTIVE') continue;
      if (exclude.has(m.userId)) continue;
      const u = this.authRepo.users.get(m.userId);
      if (!u || !u.isActive) continue;
      if (hasPermission(m.roles, permission)) {
        results.push({ userId: m.userId, roles: [...m.roles] });
      }
    }
    return results;
  }

  async findActiveOrgMember(
    organizationId: string,
    userId: string,
  ): Promise<{ userId: string; roles: Role[] } | null> {
    const org = this.authRepo.organizations.get(organizationId);
    if (!org || org.status !== 'ACTIVE') return null;
    const u = this.authRepo.users.get(userId);
    if (!u || !u.isActive) return null;
    const m = this.authRepo.getMembership(organizationId, userId);
    if (!m || m.status !== 'ACTIVE') return null;
    return { userId, roles: [...m.roles] };
  }

  async findActiveUserByEmail(email: string): Promise<{ userId: string; email: string } | null> {
    const normalized = email.trim().toLowerCase();
    for (const u of this.authRepo.users.values()) {
      if (u.email === normalized && u.isActive) {
        return { userId: u.id, email: u.email };
      }
    }
    return null;
  }

  async findInvitationStatus(
    invitationId: string,
    now: Date,
  ): Promise<NotificationInvitationStatusLookup | null> {
    const inv = this.authRepo.invitations.get(invitationId);
    if (!inv) return null;
    const org = this.authRepo.organizations.get(inv.organizationId);
    if (!org) return null;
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
      organizationStatus: org.status,
      email: inv.email,
      status,
    };
  }
}
