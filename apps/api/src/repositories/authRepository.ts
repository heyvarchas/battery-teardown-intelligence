import {
  DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  getEffectivePermissions,
  type AuditLogEntry,
  type MembershipStatus,
  type OrganizationStatus,
  type PublicUser,
  type Role,
  type UserOrganizationMembership,
} from '@battery-teardown/shared';
import { Prisma, type Role as PrismaRole } from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface BaseUserRecord {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserWithCredentials {
  user: BaseUserRecord;
  memberships: UserOrganizationMembership[];
  passwordHash: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  activeOrganizationId: string | null;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface SessionWithContext {
  session: SessionRecord;
  user: BaseUserRecord;
  memberships: UserOrganizationMembership[];
}

export interface CreateUserWithOrgMembershipInput {
  email: string;
  displayName: string;
  passwordHash: string;
  isPlatformAdmin?: boolean;
  organizationId: string;
  roles: Role[];
  assignedBy?: string | null;
}

export interface CreateSessionInput {
  userId: string;
  activeOrganizationId: string | null;
  tokenHash: string;
  expiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface RecordAuditInput {
  organizationId?: string | null;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ListAuditLogsFilter {
  organizationId?: string | null;
  platformOnly?: boolean;
  limit?: number;
}

export function buildPublicUser(
  base: BaseUserRecord,
  activeMembership: UserOrganizationMembership | null,
): PublicUser {
  const isUsable =
    activeMembership !== null &&
    activeMembership.membershipStatus === 'ACTIVE' &&
    activeMembership.organizationStatus === 'ACTIVE';
  const roles = isUsable ? [...activeMembership.roles] : [];
  return {
    id: base.id,
    email: base.email,
    displayName: base.displayName,
    isActive: base.isActive,
    isPlatformAdmin: base.isPlatformAdmin,
    roles,
    permissions: getEffectivePermissions(roles),
    createdAt: base.createdAt,
    updatedAt: base.updatedAt,
  };
}

export interface AuthRepository {
  ensureDefaultOrganization(): Promise<{ id: string }>;
  countUsers(): Promise<number>;
  findUserByEmail(email: string): Promise<UserWithCredentials | null>;
  findUserById(id: string): Promise<{
    user: BaseUserRecord;
    memberships: UserOrganizationMembership[];
  } | null>;
  listUsersInOrganization(organizationId: string): Promise<PublicUser[]>;
  findUserInOrganization(organizationId: string, userId: string): Promise<PublicUser | null>;
  createUserWithOrganizationMembership(
    input: CreateUserWithOrgMembershipInput,
  ): Promise<{ user: BaseUserRecord; memberships: UserOrganizationMembership[] }>;
  replaceUserRolesInOrganization(
    organizationId: string,
    userId: string,
    roles: Role[],
    assignedBy: string,
  ): Promise<PublicUser | null>;
  setUserActiveStatus(
    organizationId: string,
    userId: string,
    isActive: boolean,
  ): Promise<PublicUser | null>;
  countActiveAdminsInOrganization(organizationId: string): Promise<number>;
  createSession(input: CreateSessionInput): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionWithContext | null>;
  updateSessionActiveOrganization(tokenHash: string, organizationId: string | null): Promise<void>;
  revokeSessionByTokenHash(tokenHash: string): Promise<void>;
  revokeAllSessionsForUser(userId: string): Promise<void>;
}

export interface AuditRepository {
  record(entry: RecordAuditInput): Promise<AuditLogEntry>;
  listRecent(filter?: ListAuditLogsFilter): Promise<AuditLogEntry[]>;
}

const membershipInclude = {
  organization: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      isDemo: true,
    },
  },
  roles: { select: { role: true } },
} as const;

type PrismaMembershipRow = Prisma.OrganizationMembershipGetPayload<{
  include: typeof membershipInclude;
}>;

export function mapUserMembership(row: PrismaMembershipRow): UserOrganizationMembership {
  const roles = row.roles.map((r) => r.role as Role);
  return {
    membershipId: row.id,
    organizationId: row.organization.id,
    organizationName: row.organization.name,
    organizationSlug: row.organization.slug,
    organizationStatus: row.organization.status as OrganizationStatus,
    isDemo: row.organization.isDemo,
    membershipStatus: row.status as MembershipStatus,
    roles,
    permissions: getEffectivePermissions(roles),
    joinedAt: row.joinedAt ? row.joinedAt.toISOString() : null,
  };
}

function mapBaseUser(row: {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  createdAt: Date;
  updatedAt: Date;
}): BaseUserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    isActive: row.isActive,
    isPlatformAdmin: row.isPlatformAdmin,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

export class PrismaAuthRepository implements AuthRepository {
  async ensureDefaultOrganization(): Promise<{ id: string }> {
    const org = await prisma.organization.upsert({
      where: { id: DEFAULT_DEMO_ORGANIZATION_ID },
      update: {},
      create: {
        id: DEFAULT_DEMO_ORGANIZATION_ID,
        name: DEFAULT_DEMO_ORGANIZATION_NAME,
        slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
        description: DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
        status: 'ACTIVE',
        isDemo: true,
      },
      select: { id: true },
    });
    return org;
  }

  async countUsers(): Promise<number> {
    return prisma.user.count();
  }

  async findUserByEmail(email: string): Promise<UserWithCredentials | null> {
    const row = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          include: membershipInclude,
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!row) {
      return null;
    }
    return {
      user: mapBaseUser(row),
      memberships: row.memberships.map(mapUserMembership),
      passwordHash: row.passwordHash,
    };
  }

  async findUserById(id: string): Promise<{
    user: BaseUserRecord;
    memberships: UserOrganizationMembership[];
  } | null> {
    const row = await prisma.user.findUnique({
      where: { id },
      include: {
        memberships: {
          include: membershipInclude,
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!row) return null;
    return {
      user: mapBaseUser(row),
      memberships: row.memberships.map(mapUserMembership),
    };
  }

  async listUsersInOrganization(organizationId: string): Promise<PublicUser[]> {
    const rows = await prisma.organizationMembership.findMany({
      where: { organizationId },
      include: {
        user: true,
        ...membershipInclude,
      },
      orderBy: [{ createdAt: 'asc' }],
    });

    return rows.map((row) => buildPublicUser(mapBaseUser(row.user), mapUserMembership(row)));
  }

  async findUserInOrganization(organizationId: string, userId: string): Promise<PublicUser | null> {
    const row = await prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      include: {
        user: true,
        ...membershipInclude,
      },
    });
    if (!row) return null;
    return buildPublicUser(mapBaseUser(row.user), mapUserMembership(row));
  }

  async createUserWithOrganizationMembership(
    input: CreateUserWithOrgMembershipInput,
  ): Promise<{ user: BaseUserRecord; memberships: UserOrganizationMembership[] }> {
    const uniqueRoles = Array.from(new Set(input.roles));
    const now = new Date();
    const row = await prisma.user.create({
      data: {
        email: input.email,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        isPlatformAdmin: input.isPlatformAdmin ?? false,
        memberships: {
          create: {
            organizationId: input.organizationId,
            status: 'ACTIVE',
            joinedAt: now,
            invitedById: input.assignedBy ?? null,
            roles: {
              create: uniqueRoles.map((role) => ({
                role: role as PrismaRole,
                assignedBy: input.assignedBy ?? null,
              })),
            },
          },
        },
      },
      include: {
        memberships: {
          include: membershipInclude,
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    return {
      user: mapBaseUser(row),
      memberships: row.memberships.map(mapUserMembership),
    };
  }

  async replaceUserRolesInOrganization(
    organizationId: string,
    userId: string,
    roles: Role[],
    assignedBy: string,
  ): Promise<PublicUser | null> {
    const uniqueRoles = Array.from(new Set(roles));
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const membership = await tx.organizationMembership.findUnique({
          where: { organizationId_userId: { organizationId, userId } },
          select: { id: true },
        });
        if (!membership) {
          return null;
        }
        await tx.organizationMembershipRole.deleteMany({
          where: { membershipId: membership.id },
        });
        await tx.organizationMembershipRole.createMany({
          data: uniqueRoles.map((role) => ({
            membershipId: membership.id,
            role: role as PrismaRole,
            assignedBy,
          })),
        });
        return tx.organizationMembership.findUnique({
          where: { id: membership.id },
          include: { user: true, ...membershipInclude },
        });
      });
      return updated
        ? buildPublicUser(mapBaseUser(updated.user), mapUserMembership(updated))
        : null;
    } catch (error) {
      if (isRecordNotFound(error)) return null;
      throw error;
    }
  }

  async setUserActiveStatus(
    organizationId: string,
    userId: string,
    isActive: boolean,
  ): Promise<PublicUser | null> {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const membership = await tx.organizationMembership.findUnique({
          where: { organizationId_userId: { organizationId, userId } },
          select: { id: true },
        });
        if (!membership) return null;

        await tx.user.update({
          where: { id: userId },
          data: { isActive },
        });
        await tx.organizationMembership.update({
          where: { id: membership.id },
          data: { status: isActive ? 'ACTIVE' : 'SUSPENDED' },
        });

        return tx.organizationMembership.findUnique({
          where: { id: membership.id },
          include: { user: true, ...membershipInclude },
        });
      });
      return updated
        ? buildPublicUser(mapBaseUser(updated.user), mapUserMembership(updated))
        : null;
    } catch (error) {
      if (isRecordNotFound(error)) return null;
      throw error;
    }
  }

  async countActiveAdminsInOrganization(organizationId: string): Promise<number> {
    return prisma.organizationMembership.count({
      where: {
        organizationId,
        status: 'ACTIVE',
        user: { isActive: true },
        roles: { some: { role: 'ADMINISTRATOR' } },
      },
    });
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const row = await prisma.session.create({
      data: {
        userId: input.userId,
        activeOrganizationId: input.activeOrganizationId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        userAgent: input.userAgent ?? null,
        ipAddress: input.ipAddress ?? null,
      },
    });
    return {
      id: row.id,
      userId: row.userId,
      activeOrganizationId: row.activeOrganizationId,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithContext | null> {
    const row = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              include: membershipInclude,
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
    });
    if (!row) {
      return null;
    }
    return {
      session: {
        id: row.id,
        userId: row.userId,
        activeOrganizationId: row.activeOrganizationId,
        tokenHash: row.tokenHash,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        createdAt: row.createdAt,
      },
      user: mapBaseUser(row.user),
      memberships: row.user.memberships.map(mapUserMembership),
    };
  }

  async updateSessionActiveOrganization(
    tokenHash: string,
    organizationId: string | null,
  ): Promise<void> {
    await prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { activeOrganizationId: organizationId },
    });
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    await prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllSessionsForUser(userId: string): Promise<void> {
    await prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export class PrismaAuditRepository implements AuditRepository {
  async record(entry: RecordAuditInput): Promise<AuditLogEntry> {
    const row = await prisma.auditLog.create({
      data: {
        organizationId: entry.organizationId ?? null,
        actorUserId: entry.actorUserId,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? null,
        metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
      include: {
        actor: { select: { email: true, displayName: true } },
      },
    });

    return {
      id: row.id,
      organizationId: row.organizationId,
      actorUserId: row.actorUserId,
      actorEmail: row.actor?.email ?? null,
      actorDisplayName: row.actor?.displayName ?? null,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata:
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listRecent(filter: ListAuditLogsFilter = {}): Promise<AuditLogEntry[]> {
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const where: Prisma.AuditLogWhereInput = filter.platformOnly
      ? { organizationId: null }
      : filter.organizationId !== undefined
        ? { organizationId: filter.organizationId }
        : {};

    const rows = await prisma.auditLog.findMany({
      where,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        actor: { select: { email: true, displayName: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      actorUserId: row.actorUserId,
      actorEmail: row.actor?.email ?? null,
      actorDisplayName: row.actor?.displayName ?? null,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata:
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

export const defaultAuthRepository = new PrismaAuthRepository();
export const defaultAuditRepository = new PrismaAuditRepository();
