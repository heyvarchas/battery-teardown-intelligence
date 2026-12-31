import {
  getEffectivePermissions,
  type ActorSummary,
  type CreateOrganizationData,
  type InvitationStatus,
  type MembershipStatus,
  type OrganizationInvitation,
  type OrganizationMember,
  type OrganizationStatus,
  type OrganizationSummary,
  type Role,
  type UpdateOrganizationData,
  type UserOrganizationMembership,
} from '@battery-teardown/shared';
import {
  Prisma,
  type MembershipStatus as PrismaMembershipStatus,
  type Role as PrismaRole,
} from '@prisma/client';

import { prisma } from '../db/prisma.js';
import { mapUserMembership } from './authRepository.js';

export interface StoredInvitationRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: OrganizationStatus;
  email: string;
  roles: Role[];
  tokenHash: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  invitedById: string;
  invitedBy: ActorSummary;
  createdAt: Date;
}

export interface OrganizationRepository {
  findById(id: string): Promise<OrganizationSummary | null>;
  findBySlug(slug: string): Promise<{ id: string } | null>;
  listAllForPlatform(): Promise<OrganizationSummary[]>;
  createOrganization(params: {
    data: CreateOrganizationData;
    creatorUserId: string;
    now: Date;
  }): Promise<{ organization: OrganizationSummary; membership: UserOrganizationMembership }>;
  updateOrganization(
    organizationId: string,
    data: UpdateOrganizationData,
  ): Promise<OrganizationSummary | null>;
  setOrganizationStatus(params: {
    organizationId: string;
    status: OrganizationStatus;
    actorUserId: string;
    timestamp: Date;
    reason?: string | null;
  }): Promise<OrganizationSummary | null>;
  listMembers(organizationId: string): Promise<OrganizationMember[]>;
  findMember(organizationId: string, userId: string): Promise<OrganizationMember | null>;
  addExistingUserMember(params: {
    organizationId: string;
    userId: string;
    roles: Role[];
    addedByUserId: string;
    now: Date;
  }): Promise<{ membership: UserOrganizationMembership; organization: OrganizationSummary } | null>;
  updateMemberRoles(params: {
    organizationId: string;
    userId: string;
    roles: Role[];
    assignedBy: string;
  }): Promise<OrganizationMember | null>;
  updateMemberStatus(params: {
    organizationId: string;
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED';
  }): Promise<OrganizationMember | null>;
  removeMember(organizationId: string, userId: string): Promise<boolean>;
  countActiveOrgAdmins(organizationId: string): Promise<number>;
  createInvitation(params: {
    organizationId: string;
    email: string;
    roles: Role[];
    tokenHash: string;
    expiresAt: Date;
    invitedById: string;
    now: Date;
    onBeforeCommit?: (tx: unknown, invitation: OrganizationInvitation) => Promise<void>;
  }): Promise<OrganizationInvitation>;
  listInvitations(organizationId: string, now: Date): Promise<OrganizationInvitation[]>;
  findInvitationByTokenHash(tokenHash: string): Promise<StoredInvitationRecord | null>;
  revokeInvitation(params: {
    organizationId: string;
    invitationId: string;
    revokedById: string;
    now: Date;
  }): Promise<OrganizationInvitation | null>;
  acceptInvitation(params: {
    invitationId: string;
    userId: string;
    now: Date;
  }): Promise<UserOrganizationMembership | null>;
}

const actorSelect = {
  id: true,
  displayName: true,
  email: true,
} as const;

function mapActor(u: { id: string; displayName: string; email: string }): ActorSummary {
  return { id: u.id, displayName: u.displayName, email: u.email };
}

function computeInvitationStatus(
  inv: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date,
): InvitationStatus {
  if (inv.acceptedAt) return 'ACCEPTED';
  if (inv.revokedAt) return 'REVOKED';
  if (inv.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'PENDING';
}

function mapOrganizationSummary(row: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  isDemo: boolean;
  suspendedAt: Date | null;
  suspensionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { memberships: number };
}): OrganizationSummary {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    status: row.status as OrganizationStatus,
    isDemo: row.isDemo,
    memberCount: row._count.memberships,
    suspendedAt: row.suspendedAt ? row.suspendedAt.toISOString() : null,
    suspensionReason: row.suspensionReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const memberInclude = {
  user: true,
  invitedBy: { select: actorSelect },
  roles: { select: { role: true } },
} as const;

type PrismaMemberRow = Prisma.OrganizationMembershipGetPayload<{ include: typeof memberInclude }>;

function mapMember(row: PrismaMemberRow): OrganizationMember {
  const roles = row.roles.map((r) => r.role as Role);
  return {
    membershipId: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    email: row.user.email,
    displayName: row.user.displayName,
    isActive: row.user.isActive,
    isPlatformAdmin: row.user.isPlatformAdmin,
    membershipStatus: row.status as MembershipStatus,
    roles,
    permissions: getEffectivePermissions(roles),
    joinedAt: row.joinedAt ? row.joinedAt.toISOString() : null,
    invitedBy: row.invitedBy ? mapActor(row.invitedBy) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapInvitation(
  row: {
    id: string;
    organizationId: string;
    email: string;
    roles: PrismaRole[];
    expiresAt: Date;
    acceptedAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    organization: { name: string };
    invitedBy: { id: string; displayName: string; email: string };
  },
  now: Date,
): OrganizationInvitation {
  return {
    id: row.id,
    organizationId: row.organizationId,
    organizationName: row.organization.name,
    email: row.email,
    roles: row.roles.map((r) => r as Role),
    status: computeInvitationStatus(row, now),
    expiresAt: row.expiresAt.toISOString(),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    invitedBy: mapActor(row.invitedBy),
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaOrganizationRepository implements OrganizationRepository {
  async findById(id: string): Promise<OrganizationSummary | null> {
    const row = await prisma.organization.findUnique({
      where: { id },
      include: { _count: { select: { memberships: true } } },
    });
    return row ? mapOrganizationSummary(row) : null;
  }

  async findBySlug(slug: string): Promise<{ id: string } | null> {
    return prisma.organization.findUnique({ where: { slug }, select: { id: true } });
  }

  async listAllForPlatform(): Promise<OrganizationSummary[]> {
    const rows = await prisma.organization.findMany({
      include: { _count: { select: { memberships: true } } },
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows.map(mapOrganizationSummary);
  }

  async createOrganization(params: {
    data: CreateOrganizationData;
    creatorUserId: string;
    now: Date;
  }): Promise<{ organization: OrganizationSummary; membership: UserOrganizationMembership }> {
    const result = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: params.data.name,
          slug: params.data.slug,
          description: params.data.description ?? null,
          status: 'ACTIVE',
          isDemo: params.data.isDemo,
          createdById: params.creatorUserId,
          createdAt: params.now,
          memberships: {
            create: {
              userId: params.creatorUserId,
              status: 'ACTIVE',
              joinedAt: params.now,
              roles: {
                create: [{ role: 'ADMINISTRATOR', assignedBy: params.creatorUserId }],
              },
            },
          },
        },
        include: {
          _count: { select: { memberships: true } },
          memberships: {
            where: { userId: params.creatorUserId },
            include: {
              organization: {
                select: { id: true, name: true, slug: true, status: true, isDemo: true },
              },
              roles: { select: { role: true } },
            },
          },
        },
      });

      return {
        organization: mapOrganizationSummary(org),
        membership: mapUserMembership(org.memberships[0]!),
      };
    });

    return result;
  }

  async updateOrganization(
    organizationId: string,
    data: UpdateOrganizationData,
  ): Promise<OrganizationSummary | null> {
    try {
      const updated = await prisma.organization.update({
        where: { id: organizationId },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
        },
        include: { _count: { select: { memberships: true } } },
      });
      return mapOrganizationSummary(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  async setOrganizationStatus(params: {
    organizationId: string;
    status: OrganizationStatus;
    actorUserId: string;
    timestamp: Date;
    reason?: string | null;
  }): Promise<OrganizationSummary | null> {
    try {
      const updated = await prisma.organization.update({
        where: { id: params.organizationId },
        data:
          params.status === 'SUSPENDED'
            ? {
                status: 'SUSPENDED',
                suspendedAt: params.timestamp,
                suspendedById: params.actorUserId,
                suspensionReason: params.reason ?? null,
              }
            : {
                status: 'ACTIVE',
                suspendedAt: null,
                suspendedById: null,
                suspensionReason: null,
              },
        include: { _count: { select: { memberships: true } } },
      });
      return mapOrganizationSummary(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  async listMembers(organizationId: string): Promise<OrganizationMember[]> {
    const rows = await prisma.organizationMembership.findMany({
      where: { organizationId },
      include: memberInclude,
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows.map(mapMember);
  }

  async findMember(organizationId: string, userId: string): Promise<OrganizationMember | null> {
    const row = await prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      include: memberInclude,
    });
    return row ? mapMember(row) : null;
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
    const uniqueRoles = Array.from(new Set(params.roles));
    return prisma.$transaction(async (tx) => {
      const existing = await tx.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: params.organizationId,
            userId: params.userId,
          },
        },
        select: { id: true },
      });
      if (existing) {
        return null;
      }

      const createdMembership = await tx.organizationMembership.create({
        data: {
          organizationId: params.organizationId,
          userId: params.userId,
          status: 'ACTIVE',
          joinedAt: params.now,
          invitedById: params.addedByUserId,
          createdAt: params.now,
          roles: {
            create: uniqueRoles.map((role) => ({
              role: role as PrismaRole,
              assignedBy: params.addedByUserId,
            })),
          },
        },
        include: {
          organization: {
            select: { id: true, name: true, slug: true, status: true, isDemo: true },
          },
          roles: { select: { role: true } },
        },
      });

      const orgRow = await tx.organization.findUnique({
        where: { id: params.organizationId },
        include: { _count: { select: { memberships: true } } },
      });
      if (!orgRow) {
        return null;
      }

      return {
        membership: mapUserMembership(createdMembership),
        organization: mapOrganizationSummary(orgRow),
      };
    });
  }

  async updateMemberRoles(params: {
    organizationId: string;
    userId: string;
    roles: Role[];
    assignedBy: string;
  }): Promise<OrganizationMember | null> {
    const uniqueRoles = Array.from(new Set(params.roles));
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: params.organizationId,
            userId: params.userId,
          },
        },
        select: { id: true },
      });
      if (!existing) return null;

      await tx.organizationMembershipRole.deleteMany({ where: { membershipId: existing.id } });
      await tx.organizationMembershipRole.createMany({
        data: uniqueRoles.map((role) => ({
          membershipId: existing.id,
          role: role as PrismaRole,
          assignedBy: params.assignedBy,
        })),
      });

      return tx.organizationMembership.findUnique({
        where: { id: existing.id },
        include: memberInclude,
      });
    });

    return updated ? mapMember(updated) : null;
  }

  async updateMemberStatus(params: {
    organizationId: string;
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED';
  }): Promise<OrganizationMember | null> {
    try {
      const updated = await prisma.organizationMembership.update({
        where: {
          organizationId_userId: {
            organizationId: params.organizationId,
            userId: params.userId,
          },
        },
        data: { status: params.status as PrismaMembershipStatus },
        include: memberInclude,
      });
      return mapMember(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  async removeMember(organizationId: string, userId: string): Promise<boolean> {
    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { id: true },
      });
      if (!existing) return false;

      await tx.organizationMembership.delete({ where: { id: existing.id } });
      await tx.session.updateMany({
        where: { userId, activeOrganizationId: organizationId },
        data: { activeOrganizationId: null },
      });
      return true;
    });
    return deleted;
  }

  async countActiveOrgAdmins(organizationId: string): Promise<number> {
    return prisma.organizationMembership.count({
      where: {
        organizationId,
        status: 'ACTIVE',
        user: { isActive: true },
        roles: { some: { role: 'ADMINISTRATOR' } },
      },
    });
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
    return prisma.$transaction(async (tx) => {
      const row = await tx.organizationInvitation.create({
        data: {
          organizationId: params.organizationId,
          email: params.email,
          roles: params.roles as PrismaRole[],
          tokenHash: params.tokenHash,
          expiresAt: params.expiresAt,
          invitedById: params.invitedById,
          createdAt: params.now,
        },
        include: {
          organization: { select: { name: true } },
          invitedBy: { select: actorSelect },
        },
      });

      const mapped = mapInvitation(row, params.now);
      if (params.onBeforeCommit) {
        await params.onBeforeCommit(tx, mapped);
      }
      return mapped;
    });
  }

  async listInvitations(organizationId: string, now: Date): Promise<OrganizationInvitation[]> {
    const rows = await prisma.organizationInvitation.findMany({
      where: { organizationId },
      include: {
        organization: { select: { name: true } },
        invitedBy: { select: actorSelect },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    return rows.map((r) => mapInvitation(r, now));
  }

  async findInvitationByTokenHash(tokenHash: string): Promise<StoredInvitationRecord | null> {
    const row = await prisma.organizationInvitation.findUnique({
      where: { tokenHash },
      include: {
        organization: { select: { name: true, status: true } },
        invitedBy: { select: actorSelect },
      },
    });
    if (!row) return null;

    return {
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organization.name,
      organizationStatus: row.organization.status as OrganizationStatus,
      email: row.email,
      roles: row.roles.map((r) => r as Role),
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      acceptedAt: row.acceptedAt,
      revokedAt: row.revokedAt,
      invitedById: row.invitedById,
      invitedBy: mapActor(row.invitedBy),
      createdAt: row.createdAt,
    };
  }

  async revokeInvitation(params: {
    organizationId: string;
    invitationId: string;
    revokedById: string;
    now: Date;
  }): Promise<OrganizationInvitation | null> {
    const existing = await prisma.organizationInvitation.findFirst({
      where: {
        id: params.invitationId,
        organizationId: params.organizationId,
        acceptedAt: null,
        revokedAt: null,
      },
    });
    if (!existing) return null;

    const updated = await prisma.organizationInvitation.update({
      where: { id: existing.id },
      data: {
        revokedAt: params.now,
        revokedById: params.revokedById,
      },
      include: {
        organization: { select: { name: true } },
        invitedBy: { select: actorSelect },
      },
    });

    return mapInvitation(updated, params.now);
  }

  async acceptInvitation(params: {
    invitationId: string;
    userId: string;
    now: Date;
  }): Promise<UserOrganizationMembership | null> {
    const membership = await prisma.$transaction(async (tx) => {
      const inv = await tx.organizationInvitation.findUnique({
        where: { id: params.invitationId },
      });
      if (!inv || inv.acceptedAt || inv.revokedAt) {
        return null;
      }

      await tx.organizationInvitation.update({
        where: { id: inv.id },
        data: {
          acceptedAt: params.now,
          acceptedById: params.userId,
        },
      });

      const existing = await tx.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: inv.organizationId,
            userId: params.userId,
          },
        },
        select: { id: true },
      });

      let membershipId: string;
      if (existing) {
        membershipId = existing.id;
        await tx.organizationMembership.update({
          where: { id: existing.id },
          data: { status: 'ACTIVE', joinedAt: params.now, invitedById: inv.invitedById },
        });
        await tx.organizationMembershipRole.deleteMany({ where: { membershipId: existing.id } });
        await tx.organizationMembershipRole.createMany({
          data: inv.roles.map((role) => ({
            membershipId: existing.id,
            role,
            assignedBy: inv.invitedById,
          })),
        });
      } else {
        const created = await tx.organizationMembership.create({
          data: {
            organizationId: inv.organizationId,
            userId: params.userId,
            status: 'ACTIVE',
            joinedAt: params.now,
            invitedById: inv.invitedById,
            roles: {
              create: inv.roles.map((role) => ({
                role,
                assignedBy: inv.invitedById,
              })),
            },
          },
          select: { id: true },
        });
        membershipId = created.id;
      }

      const full = await tx.organizationMembership.findUnique({
        where: { id: membershipId },
        include: {
          organization: {
            select: { id: true, name: true, slug: true, status: true, isDemo: true },
          },
          roles: { select: { role: true } },
        },
      });

      return full ? mapUserMembership(full) : null;
    });

    return membership;
  }
}

export const defaultOrganizationRepository = new PrismaOrganizationRepository();
