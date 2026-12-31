import crypto from 'node:crypto';

import {
  DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  getEffectivePermissions,
  type ActorSummary,
  type AuditLogEntry,
  type BatteryPack,
  type CreateBatteryPackData,
  type CreateOrganizationData,
  type InvitationStatus,
  type MembershipStatus,
  type OrganizationInvitation,
  type OrganizationMember,
  type OrganizationStatus,
  type OrganizationSummary,
  type PublicUser,
  type Role,
  type UpdateBatteryPackData,
  type UpdateOrganizationData,
  type UserOrganizationMembership,
} from '@battery-teardown/shared';

import {
  buildPublicUser,
  type AuditRepository,
  type AuthRepository,
  type BaseUserRecord,
  type CreateSessionInput,
  type CreateUserWithOrgMembershipInput,
  type ListAuditLogsFilter,
  type RecordAuditInput,
  type SessionRecord,
  type SessionWithContext,
  type UserWithCredentials,
} from '../../src/repositories/authRepository.js';
import type { BatteryRepository } from '../../src/repositories/batteryRepository.js';
import type {
  OrganizationRepository,
  StoredInvitationRecord,
} from '../../src/repositories/organizationRepository.js';

export interface StoredUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredOrganization {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: OrganizationStatus;
  isDemo: boolean;
  createdById: string | null;
  suspendedAt: string | null;
  suspendedById: string | null;
  suspensionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredMembership {
  id: string;
  organizationId: string;
  userId: string;
  status: MembershipStatus;
  roles: Role[];
  joinedAt: string | null;
  invitedById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredInvitation {
  id: string;
  organizationId: string;
  email: string;
  roles: Role[];
  tokenHash: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  invitedById: string;
  createdAt: Date;
}

function toBaseUser(u: StoredUser): BaseUserRecord {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    isActive: u.isActive,
    isPlatformAdmin: u.isPlatformAdmin,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function computeInvitationStatus(inv: StoredInvitation, now: Date): InvitationStatus {
  if (inv.acceptedAt) return 'ACCEPTED';
  if (inv.revokedAt) return 'REVOKED';
  if (inv.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'PENDING';
}

export class InMemoryAuthRepository implements AuthRepository {
  public readonly users = new Map<string, StoredUser>();
  public readonly sessions = new Map<string, SessionRecord>();
  public readonly organizations = new Map<string, StoredOrganization>();
  public readonly memberships = new Map<string, StoredMembership>();
  public readonly invitations = new Map<string, StoredInvitation>();

  constructor() {
    const now = new Date().toISOString();
    this.organizations.set(DEFAULT_DEMO_ORGANIZATION_ID, {
      id: DEFAULT_DEMO_ORGANIZATION_ID,
      name: DEFAULT_DEMO_ORGANIZATION_NAME,
      slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
      description: DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
      status: 'ACTIVE',
      isDemo: true,
      createdById: null,
      suspendedAt: null,
      suspendedById: null,
      suspensionReason: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  public getActor(userId: string): ActorSummary {
    const u = this.users.get(userId);
    if (!u) throw new Error(`Test user ${userId} not found`);
    return { id: u.id, displayName: u.displayName, email: u.email };
  }

  public getUserMemberships(userId: string): UserOrganizationMembership[] {
    const result: UserOrganizationMembership[] = [];
    for (const m of this.memberships.values()) {
      if (m.userId !== userId) continue;
      const org = this.organizations.get(m.organizationId);
      if (!org) continue;
      const usable = m.status === 'ACTIVE' && org.status === 'ACTIVE';
      result.push({
        membershipId: m.id,
        organizationId: org.id,
        organizationName: org.name,
        organizationSlug: org.slug,
        organizationStatus: org.status,
        isDemo: org.isDemo,
        membershipStatus: m.status,
        roles: [...m.roles],
        permissions: usable ? getEffectivePermissions(m.roles) : [],
        joinedAt: m.joinedAt,
      });
    }
    return result.sort((a, b) => a.organizationName.localeCompare(b.organizationName));
  }

  public getMembership(organizationId: string, userId: string): StoredMembership | null {
    for (const m of this.memberships.values()) {
      if (m.organizationId === organizationId && m.userId === userId) return m;
    }
    return null;
  }

  public getUserRolesInOrganization(organizationId: string, userId: string): Role[] {
    const m = this.getMembership(organizationId, userId);
    const org = this.organizations.get(organizationId);
    if (!m || !org || m.status !== 'ACTIVE' || org.status !== 'ACTIVE') return [];
    return [...m.roles];
  }

  async ensureDefaultOrganization(): Promise<{ id: string }> {
    if (!this.organizations.has(DEFAULT_DEMO_ORGANIZATION_ID)) {
      const now = new Date().toISOString();
      this.organizations.set(DEFAULT_DEMO_ORGANIZATION_ID, {
        id: DEFAULT_DEMO_ORGANIZATION_ID,
        name: DEFAULT_DEMO_ORGANIZATION_NAME,
        slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
        description: DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
        status: 'ACTIVE',
        isDemo: true,
        createdById: null,
        suspendedAt: null,
        suspendedById: null,
        suspensionReason: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    return { id: DEFAULT_DEMO_ORGANIZATION_ID };
  }

  async countUsers(): Promise<number> {
    return this.users.size;
  }

  async findUserByEmail(email: string): Promise<UserWithCredentials | null> {
    for (const user of this.users.values()) {
      if (user.email === email) {
        return {
          user: toBaseUser(user),
          memberships: this.getUserMemberships(user.id),
          passwordHash: user.passwordHash,
        };
      }
    }
    return null;
  }

  async findUserById(id: string): Promise<{
    user: BaseUserRecord;
    memberships: UserOrganizationMembership[];
  } | null> {
    const user = this.users.get(id);
    if (!user) return null;
    return {
      user: toBaseUser(user),
      memberships: this.getUserMemberships(user.id),
    };
  }

  async listUsersInOrganization(organizationId: string): Promise<PublicUser[]> {
    const list: PublicUser[] = [];
    for (const m of this.memberships.values()) {
      if (m.organizationId !== organizationId) continue;
      const u = this.users.get(m.userId);
      if (!u) continue;
      const um =
        this.getUserMemberships(u.id).find((x) => x.organizationId === organizationId) ?? null;
      list.push(buildPublicUser(toBaseUser(u), um));
    }
    return list;
  }

  async findUserInOrganization(organizationId: string, userId: string): Promise<PublicUser | null> {
    const m = this.getMembership(organizationId, userId);
    if (!m) return null;
    const u = this.users.get(userId);
    if (!u) return null;
    const um =
      this.getUserMemberships(u.id).find((x) => x.organizationId === organizationId) ?? null;
    return buildPublicUser(toBaseUser(u), um);
  }

  async createUserWithOrganizationMembership(
    input: CreateUserWithOrgMembershipInput,
  ): Promise<{ user: BaseUserRecord; memberships: UserOrganizationMembership[] }> {
    const now = new Date().toISOString();
    const stored: StoredUser = {
      id: crypto.randomUUID(),
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      isActive: true,
      isPlatformAdmin: Boolean(input.isPlatformAdmin),
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(stored.id, stored);

    const membership: StoredMembership = {
      id: crypto.randomUUID(),
      organizationId: input.organizationId,
      userId: stored.id,
      status: 'ACTIVE',
      roles: Array.from(new Set(input.roles)),
      joinedAt: now,
      invitedById: input.assignedBy ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.memberships.set(membership.id, membership);

    return {
      user: toBaseUser(stored),
      memberships: this.getUserMemberships(stored.id),
    };
  }

  async replaceUserRolesInOrganization(
    organizationId: string,
    userId: string,
    roles: Role[],
  ): Promise<PublicUser | null> {
    const m = this.getMembership(organizationId, userId);
    if (!m) return null;
    m.roles = Array.from(new Set(roles));
    m.updatedAt = new Date().toISOString();
    return this.findUserInOrganization(organizationId, userId);
  }

  async setUserActiveStatus(
    organizationId: string,
    userId: string,
    isActive: boolean,
  ): Promise<PublicUser | null> {
    const m = this.getMembership(organizationId, userId);
    if (!m) return null;
    const u = this.users.get(userId);
    if (!u) return null;
    u.isActive = isActive;
    u.updatedAt = new Date().toISOString();
    return this.findUserInOrganization(organizationId, userId);
  }

  async countActiveAdminsInOrganization(organizationId: string): Promise<number> {
    let count = 0;
    for (const m of this.memberships.values()) {
      if (m.organizationId !== organizationId || m.status !== 'ACTIVE') continue;
      if (!m.roles.includes('ADMINISTRATOR')) continue;
      const u = this.users.get(m.userId);
      if (u && u.isActive) count += 1;
    }
    return count;
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const record: SessionRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      activeOrganizationId: input.activeOrganizationId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.sessions.set(record.tokenHash, record);
    return record;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithContext | null> {
    const session = this.sessions.get(tokenHash);
    if (!session) return null;
    const user = this.users.get(session.userId);
    if (!user) return null;
    return {
      session,
      user: toBaseUser(user),
      memberships: this.getUserMemberships(user.id),
    };
  }

  async updateSessionActiveOrganization(
    tokenHash: string,
    organizationId: string | null,
  ): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session) {
      session.activeOrganizationId = organizationId;
    }
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session && !session.revokedAt) {
      session.revokedAt = new Date();
    }
  }

  async revokeAllSessionsForUser(userId: string): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.userId === userId && !session.revokedAt) {
        session.revokedAt = new Date();
      }
    }
  }
}

export class InMemoryOrganizationRepository implements OrganizationRepository {
  constructor(private readonly authRepo: InMemoryAuthRepository) {}

  private toSummary(org: StoredOrganization): OrganizationSummary {
    let memberCount = 0;
    for (const m of this.authRepo.memberships.values()) {
      if (m.organizationId === org.id) memberCount += 1;
    }
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      description: org.description,
      status: org.status,
      isDemo: org.isDemo,
      memberCount,
      suspendedAt: org.suspendedAt,
      suspensionReason: org.suspensionReason,
      createdAt: org.createdAt,
      updatedAt: org.updatedAt,
    };
  }

  private toMember(m: StoredMembership): OrganizationMember {
    const u = this.authRepo.users.get(m.userId);
    if (!u) throw new Error(`Test user ${m.userId} not found`);
    const org = this.authRepo.organizations.get(m.organizationId);
    const usable = m.status === 'ACTIVE' && org?.status === 'ACTIVE';
    return {
      membershipId: m.id,
      organizationId: m.organizationId,
      userId: m.userId,
      email: u.email,
      displayName: u.displayName,
      isActive: u.isActive,
      isPlatformAdmin: u.isPlatformAdmin,
      membershipStatus: m.status,
      roles: [...m.roles],
      permissions: usable ? getEffectivePermissions(m.roles) : [],
      joinedAt: m.joinedAt,
      invitedBy: m.invitedById ? this.authRepo.getActor(m.invitedById) : null,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    };
  }

  private toInvitation(inv: StoredInvitation, now: Date): OrganizationInvitation {
    const org = this.authRepo.organizations.get(inv.organizationId);
    return {
      id: inv.id,
      organizationId: inv.organizationId,
      organizationName: org?.name ?? 'Unknown',
      email: inv.email,
      roles: [...inv.roles],
      status: computeInvitationStatus(inv, now),
      expiresAt: inv.expiresAt.toISOString(),
      acceptedAt: inv.acceptedAt ? inv.acceptedAt.toISOString() : null,
      revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
      invitedBy: this.authRepo.getActor(inv.invitedById),
      createdAt: inv.createdAt.toISOString(),
    };
  }

  async findById(id: string): Promise<OrganizationSummary | null> {
    const org = this.authRepo.organizations.get(id);
    return org ? this.toSummary(org) : null;
  }

  async findBySlug(slug: string): Promise<{ id: string } | null> {
    for (const org of this.authRepo.organizations.values()) {
      if (org.slug === slug) return { id: org.id };
    }
    return null;
  }

  async listAllForPlatform(): Promise<OrganizationSummary[]> {
    return Array.from(this.authRepo.organizations.values())
      .map((o) => this.toSummary(o))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createOrganization(params: {
    data: CreateOrganizationData;
    creatorUserId: string;
    now: Date;
  }): Promise<{ organization: OrganizationSummary; membership: UserOrganizationMembership }> {
    const ts = params.now.toISOString();
    const org: StoredOrganization = {
      id: crypto.randomUUID(),
      name: params.data.name,
      slug: params.data.slug,
      description: params.data.description ?? null,
      status: 'ACTIVE',
      isDemo: params.data.isDemo ?? false,
      createdById: params.creatorUserId,
      suspendedAt: null,
      suspendedById: null,
      suspensionReason: null,
      createdAt: ts,
      updatedAt: ts,
    };
    this.authRepo.organizations.set(org.id, org);

    const membership: StoredMembership = {
      id: crypto.randomUUID(),
      organizationId: org.id,
      userId: params.creatorUserId,
      status: 'ACTIVE',
      roles: ['ADMINISTRATOR'],
      joinedAt: ts,
      invitedById: null,
      createdAt: ts,
      updatedAt: ts,
    };
    this.authRepo.memberships.set(membership.id, membership);

    const um = this.authRepo
      .getUserMemberships(params.creatorUserId)
      .find((x) => x.organizationId === org.id)!;
    return { organization: this.toSummary(org), membership: um };
  }

  async updateOrganization(
    organizationId: string,
    data: UpdateOrganizationData,
  ): Promise<OrganizationSummary | null> {
    const org = this.authRepo.organizations.get(organizationId);
    if (!org) return null;
    if (data.name !== undefined) org.name = data.name;
    if (data.description !== undefined) org.description = data.description;
    org.updatedAt = new Date().toISOString();
    return this.toSummary(org);
  }

  async setOrganizationStatus(params: {
    organizationId: string;
    status: OrganizationStatus;
    actorUserId: string;
    timestamp: Date;
    reason?: string | null;
  }): Promise<OrganizationSummary | null> {
    const org = this.authRepo.organizations.get(params.organizationId);
    if (!org) return null;
    const ts = params.timestamp.toISOString();
    org.status = params.status;
    if (params.status === 'SUSPENDED') {
      org.suspendedAt = ts;
      org.suspendedById = params.actorUserId;
      org.suspensionReason = params.reason ?? null;
    } else {
      org.suspendedAt = null;
      org.suspendedById = null;
      org.suspensionReason = null;
    }
    org.updatedAt = ts;
    return this.toSummary(org);
  }

  async listMembers(organizationId: string): Promise<OrganizationMember[]> {
    const result: OrganizationMember[] = [];
    for (const m of this.authRepo.memberships.values()) {
      if (m.organizationId === organizationId) {
        result.push(this.toMember(m));
      }
    }
    return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async findMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    const m = this.authRepo.getMembership(organizationId, userId);
    return m ? this.toMember(m) : null;
  }

  async addExistingUserMember(params: {
    organizationId: string;
    userId: string;
    roles: Role[];
    addedByUserId: string;
    now: Date;
  }): Promise<{
    membership: UserOrganizationMembership;
    organization: OrganizationSummary;
  } | null> {
    const org = this.authRepo.organizations.get(params.organizationId);
    if (!org) return null;
    if (this.authRepo.getMembership(params.organizationId, params.userId)) {
      return null;
    }

    const ts = params.now.toISOString();
    const created: StoredMembership = {
      id: crypto.randomUUID(),
      organizationId: params.organizationId,
      userId: params.userId,
      status: 'ACTIVE',
      roles: Array.from(new Set(params.roles)),
      joinedAt: ts,
      invitedById: params.addedByUserId,
      createdAt: ts,
      updatedAt: ts,
    };
    this.authRepo.memberships.set(created.id, created);

    const membership = this.authRepo
      .getUserMemberships(params.userId)
      .find((m) => m.organizationId === params.organizationId);
    if (!membership) return null;

    return {
      membership,
      organization: this.toSummary(org),
    };
  }

  async updateMemberRoles(params: {
    organizationId: string;
    userId: string;
    roles: Role[];
    assignedBy: string;
  }): Promise<OrganizationMember | null> {
    const m = this.authRepo.getMembership(params.organizationId, params.userId);
    if (!m) return null;
    m.roles = Array.from(new Set(params.roles));
    m.updatedAt = new Date().toISOString();
    return this.toMember(m);
  }

  async updateMemberStatus(params: {
    organizationId: string;
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED';
  }): Promise<OrganizationMember | null> {
    const m = this.authRepo.getMembership(params.organizationId, params.userId);
    if (!m) return null;
    m.status = params.status;
    m.updatedAt = new Date().toISOString();
    return this.toMember(m);
  }

  async removeMember(organizationId: string, userId: string): Promise<boolean> {
    const m = this.authRepo.getMembership(organizationId, userId);
    if (!m) return false;
    this.authRepo.memberships.delete(m.id);
    for (const s of this.authRepo.sessions.values()) {
      if (s.userId === userId && s.activeOrganizationId === organizationId) {
        s.activeOrganizationId = null;
      }
    }
    return true;
  }

  async countActiveOrgAdmins(organizationId: string): Promise<number> {
    return this.authRepo.countActiveAdminsInOrganization(organizationId);
  }

  async createInvitation(params: {
    organizationId: string;
    email: string;
    roles: Role[];
    tokenHash: string;
    expiresAt: Date;
    invitedById: string;
    now: Date;
    onBeforeCommit?: (tx: unknown, invitation: OrganizationInvitation) => Promise<void>;
  }): Promise<OrganizationInvitation> {
    const inv: StoredInvitation = {
      id: crypto.randomUUID(),
      organizationId: params.organizationId,
      email: params.email,
      roles: Array.from(new Set(params.roles)),
      tokenHash: params.tokenHash,
      expiresAt: params.expiresAt,
      acceptedAt: null,
      revokedAt: null,
      invitedById: params.invitedById,
      createdAt: params.now,
    };
    this.authRepo.invitations.set(inv.id, inv);
    const mapped = this.toInvitation(inv, params.now);
    if (params.onBeforeCommit) {
      await params.onBeforeCommit(undefined, mapped);
    }
    return mapped;
  }

  async listInvitations(organizationId: string, now: Date): Promise<OrganizationInvitation[]> {
    const list: OrganizationInvitation[] = [];
    for (const inv of this.authRepo.invitations.values()) {
      if (inv.organizationId === organizationId) {
        list.push(this.toInvitation(inv, now));
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findInvitationByTokenHash(tokenHash: string): Promise<StoredInvitationRecord | null> {
    for (const inv of this.authRepo.invitations.values()) {
      if (inv.tokenHash === tokenHash) {
        const org = this.authRepo.organizations.get(inv.organizationId);
        if (!org) return null;
        return {
          id: inv.id,
          organizationId: inv.organizationId,
          organizationName: org.name,
          organizationStatus: org.status,
          email: inv.email,
          roles: [...inv.roles],
          tokenHash: inv.tokenHash,
          expiresAt: inv.expiresAt,
          acceptedAt: inv.acceptedAt,
          revokedAt: inv.revokedAt,
          invitedById: inv.invitedById,
          invitedBy: this.authRepo.getActor(inv.invitedById),
          createdAt: inv.createdAt,
        };
      }
    }
    return null;
  }

  async revokeInvitation(params: {
    organizationId: string;
    invitationId: string;
    revokedById: string;
    now: Date;
  }): Promise<OrganizationInvitation | null> {
    const inv = this.authRepo.invitations.get(params.invitationId);
    if (!inv || inv.organizationId !== params.organizationId || inv.acceptedAt || inv.revokedAt) {
      return null;
    }
    inv.revokedAt = params.now;
    return this.toInvitation(inv, params.now);
  }

  async acceptInvitation(params: {
    invitationId: string;
    userId: string;
    now: Date;
  }): Promise<UserOrganizationMembership | null> {
    const inv = this.authRepo.invitations.get(params.invitationId);
    if (!inv || inv.acceptedAt || inv.revokedAt) return null;

    inv.acceptedAt = params.now;
    const ts = params.now.toISOString();
    const existing = this.authRepo.getMembership(inv.organizationId, params.userId);
    if (existing) {
      existing.status = 'ACTIVE';
      existing.joinedAt = existing.joinedAt ?? ts;
      existing.roles = Array.from(new Set(inv.roles));
      existing.updatedAt = ts;
    } else {
      const created: StoredMembership = {
        id: crypto.randomUUID(),
        organizationId: inv.organizationId,
        userId: params.userId,
        status: 'ACTIVE',
        roles: Array.from(new Set(inv.roles)),
        joinedAt: ts,
        invitedById: inv.invitedById,
        createdAt: ts,
        updatedAt: ts,
      };
      this.authRepo.memberships.set(created.id, created);
    }

    return (
      this.authRepo
        .getUserMemberships(params.userId)
        .find((m) => m.organizationId === inv.organizationId) ?? null
    );
  }
}

export class InMemoryAuditRepository implements AuditRepository {
  public readonly entries: AuditLogEntry[] = [];
  private readonly authRepo: InMemoryAuthRepository;

  constructor(authRepo: InMemoryAuthRepository) {
    this.authRepo = authRepo;
  }

  async record(entry: RecordAuditInput): Promise<AuditLogEntry> {
    const actor = entry.actorUserId ? this.authRepo.users.get(entry.actorUserId) : undefined;
    const stored: AuditLogEntry = {
      id: crypto.randomUUID(),
      organizationId: entry.organizationId ?? null,
      actorUserId: entry.actorUserId,
      actorEmail: actor?.email ?? null,
      actorDisplayName: actor?.displayName ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      metadata: entry.metadata ?? null,
      createdAt: new Date().toISOString(),
    };
    this.entries.unshift(stored);
    return stored;
  }

  async listRecent(filter: ListAuditLogsFilter = {}): Promise<AuditLogEntry[]> {
    const limit = filter.limit ?? 50;
    const filtered = this.entries.filter((entry) => {
      if (filter.platformOnly) return entry.organizationId === null;
      if (filter.organizationId !== undefined)
        return entry.organizationId === filter.organizationId;
      return true;
    });
    return filtered.slice(0, limit);
  }
}

export class InMemoryBatteryRepository implements BatteryRepository {
  public readonly records = new Map<string, BatteryPack>();
  public readonly orgByBatteryId = new Map<string, string>();

  async list(organizationId: string, search?: string): Promise<BatteryPack[]> {
    const all = Array.from(this.records.values()).filter(
      (item) => this.orgByBatteryId.get(item.id) === organizationId,
    );
    const filtered = search
      ? all.filter((item) => {
          const needle = search.toLowerCase();
          return (
            item.manufacturer.toLowerCase().includes(needle) ||
            item.modelName.toLowerCase().includes(needle)
          );
        })
      : all;

    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async findById(organizationId: string, id: string): Promise<BatteryPack | null> {
    const item = this.records.get(id);
    if (!item || this.orgByBatteryId.get(id) !== organizationId) return null;
    return item;
  }

  async create(
    organizationId: string,
    data: CreateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack> {
    const now = new Date().toISOString();
    const record: BatteryPack = {
      id: crypto.randomUUID(),
      manufacturer: data.manufacturer,
      modelName: data.modelName,
      chemistry: data.chemistry ?? null,
      packConfiguration: data.packConfiguration ?? null,
      nominalVoltageV: data.nominalVoltageV ?? null,
      capacityAh: data.capacityAh ?? null,
      energyCapacityKwh: data.energyCapacityKwh ?? null,
      sourceReference: data.sourceReference ?? null,
      isDemo: data.isDemo ?? false,
      createdById: actorUserId ?? null,
      updatedById: actorUserId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.id, record);
    this.orgByBatteryId.set(record.id, organizationId);
    return record;
  }

  async update(
    organizationId: string,
    id: string,
    data: UpdateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack | null> {
    const existing = this.records.get(id);
    if (!existing || this.orgByBatteryId.get(id) !== organizationId) {
      return null;
    }

    const updated: BatteryPack = {
      ...existing,
      ...(data.manufacturer !== undefined ? { manufacturer: data.manufacturer } : {}),
      ...(data.modelName !== undefined ? { modelName: data.modelName } : {}),
      ...(data.chemistry !== undefined ? { chemistry: data.chemistry } : {}),
      ...(data.packConfiguration !== undefined
        ? { packConfiguration: data.packConfiguration }
        : {}),
      ...(data.nominalVoltageV !== undefined ? { nominalVoltageV: data.nominalVoltageV } : {}),
      ...(data.capacityAh !== undefined ? { capacityAh: data.capacityAh } : {}),
      ...(data.energyCapacityKwh !== undefined
        ? { energyCapacityKwh: data.energyCapacityKwh }
        : {}),
      ...(data.sourceReference !== undefined ? { sourceReference: data.sourceReference } : {}),
      ...(data.isDemo !== undefined ? { isDemo: data.isDemo } : {}),
      ...(actorUserId !== undefined ? { updatedById: actorUserId } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.records.set(id, updated);
    return updated;
  }

  async delete(organizationId: string, id: string): Promise<boolean> {
    if (this.orgByBatteryId.get(id) !== organizationId) return false;
    this.orgByBatteryId.delete(id);
    return this.records.delete(id);
  }
}

export function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error('Expected Set-Cookie header to be present.');
  }
  const pair = setCookieHeader.split(';')[0]?.trim();
  if (!pair) {
    throw new Error(`Invalid Set-Cookie header: ${setCookieHeader}`);
  }
  return pair;
}
