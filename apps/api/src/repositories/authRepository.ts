import {
  getEffectivePermissions,
  type AuditLogEntry,
  type PublicUser,
  type Role,
} from '@battery-teardown/shared';
import { Prisma, type Role as PrismaRole } from '@prisma/client';

import { prisma } from '../db/prisma.js';

export interface UserWithCredentials {
  user: PublicUser;
  passwordHash: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface SessionWithUser {
  session: SessionRecord;
  user: PublicUser;
}

export interface CreateUserInput {
  email: string;
  displayName: string;
  passwordHash: string;
  roles: Role[];
  assignedBy?: string | null;
}

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface RecordAuditInput {
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuthRepository {
  countUsers(): Promise<number>;
  findUserByEmail(email: string): Promise<UserWithCredentials | null>;
  findUserById(id: string): Promise<PublicUser | null>;
  listUsers(): Promise<PublicUser[]>;
  createUserWithRoles(input: CreateUserInput): Promise<PublicUser>;
  replaceUserRoles(userId: string, roles: Role[], assignedBy: string): Promise<PublicUser | null>;
  setUserActiveStatus(userId: string, isActive: boolean): Promise<PublicUser | null>;
  countActiveAdmins(): Promise<number>;
  createSession(input: CreateSessionInput): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null>;
  revokeSessionByTokenHash(tokenHash: string): Promise<void>;
  revokeAllSessionsForUser(userId: string): Promise<void>;
}

export interface AuditRepository {
  record(entry: RecordAuditInput): Promise<AuditLogEntry>;
  listRecent(limit?: number): Promise<AuditLogEntry[]>;
}

interface PrismaUserWithRoles {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  roles: { role: PrismaRole }[];
}

function toPublicUser(record: PrismaUserWithRoles): PublicUser {
  const roles = record.roles.map((r) => r.role as Role);
  return {
    id: record.id,
    email: record.email,
    displayName: record.displayName,
    isActive: record.isActive,
    roles,
    permissions: getEffectivePermissions(roles),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

export class PrismaAuthRepository implements AuthRepository {
  async countUsers(): Promise<number> {
    return prisma.user.count();
  }

  async findUserByEmail(email: string): Promise<UserWithCredentials | null> {
    const row = await prisma.user.findUnique({
      where: { email },
      include: { roles: { select: { role: true } } },
    });
    if (!row) {
      return null;
    }
    return {
      user: toPublicUser(row),
      passwordHash: row.passwordHash,
    };
  }

  async findUserById(id: string): Promise<PublicUser | null> {
    const row = await prisma.user.findUnique({
      where: { id },
      include: { roles: { select: { role: true } } },
    });
    return row ? toPublicUser(row) : null;
  }

  async listUsers(): Promise<PublicUser[]> {
    const rows = await prisma.user.findMany({
      include: { roles: { select: { role: true } } },
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows.map(toPublicUser);
  }

  async createUserWithRoles(input: CreateUserInput): Promise<PublicUser> {
    const uniqueRoles = Array.from(new Set(input.roles));
    const row = await prisma.user.create({
      data: {
        email: input.email,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        roles: {
          create: uniqueRoles.map((role) => ({
            role: role as PrismaRole,
            assignedBy: input.assignedBy ?? null,
          })),
        },
      },
      include: { roles: { select: { role: true } } },
    });
    return toPublicUser(row);
  }

  async replaceUserRoles(
    userId: string,
    roles: Role[],
    assignedBy: string,
  ): Promise<PublicUser | null> {
    const uniqueRoles = Array.from(new Set(roles));
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
        if (!existing) {
          return null;
        }
        await tx.userRole.deleteMany({ where: { userId } });
        await tx.userRole.createMany({
          data: uniqueRoles.map((role) => ({
            userId,
            role: role as PrismaRole,
            assignedBy,
          })),
        });
        return tx.user.findUnique({
          where: { id: userId },
          include: { roles: { select: { role: true } } },
        });
      });
      return updated ? toPublicUser(updated) : null;
    } catch (error) {
      if (isRecordNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  async setUserActiveStatus(userId: string, isActive: boolean): Promise<PublicUser | null> {
    try {
      const row = await prisma.user.update({
        where: { id: userId },
        data: { isActive },
        include: { roles: { select: { role: true } } },
      });
      return toPublicUser(row);
    } catch (error) {
      if (isRecordNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  async countActiveAdmins(): Promise<number> {
    return prisma.user.count({
      where: {
        isActive: true,
        roles: { some: { role: 'ADMINISTRATOR' } },
      },
    });
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const row = await prisma.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        userAgent: input.userAgent ?? null,
        ipAddress: input.ipAddress ?? null,
      },
    });
    return {
      id: row.id,
      userId: row.userId,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
    };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    const row = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { roles: { select: { role: true } } },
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
        tokenHash: row.tokenHash,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        createdAt: row.createdAt,
      },
      user: toPublicUser(row.user),
    };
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

  async listRecent(limit = 50): Promise<AuditLogEntry[]> {
    const rows = await prisma.auditLog.findMany({
      take: Math.min(Math.max(limit, 1), 200),
      orderBy: { createdAt: 'desc' },
      include: {
        actor: { select: { email: true, displayName: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id,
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
