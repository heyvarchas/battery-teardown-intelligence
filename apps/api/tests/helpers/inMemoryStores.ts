import crypto from 'node:crypto';

import {
  getEffectivePermissions,
  type AuditLogEntry,
  type BatteryPack,
  type CreateBatteryPackData,
  type PublicUser,
  type Role,
  type UpdateBatteryPackData,
} from '@battery-teardown/shared';

import type {
  AuditRepository,
  AuthRepository,
  CreateSessionInput,
  CreateUserInput,
  RecordAuditInput,
  SessionRecord,
  SessionWithUser,
  UserWithCredentials,
} from '../../src/repositories/authRepository.js';
import type { BatteryRepository } from '../../src/repositories/batteryRepository.js';

interface StoredUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isActive: boolean;
  roles: Role[];
  createdAt: string;
  updatedAt: string;
}

function toPublic(u: StoredUser): PublicUser {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    isActive: u.isActive,
    roles: [...u.roles],
    permissions: getEffectivePermissions(u.roles),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

export class InMemoryAuthRepository implements AuthRepository {
  public readonly users = new Map<string, StoredUser>();
  public readonly sessions = new Map<string, SessionRecord>();

  async countUsers(): Promise<number> {
    return this.users.size;
  }

  async findUserByEmail(email: string): Promise<UserWithCredentials | null> {
    for (const user of this.users.values()) {
      if (user.email === email) {
        return { user: toPublic(user), passwordHash: user.passwordHash };
      }
    }
    return null;
  }

  async findUserById(id: string): Promise<PublicUser | null> {
    const user = this.users.get(id);
    return user ? toPublic(user) : null;
  }

  async listUsers(): Promise<PublicUser[]> {
    return Array.from(this.users.values()).map(toPublic);
  }

  async createUserWithRoles(input: CreateUserInput): Promise<PublicUser> {
    const now = new Date().toISOString();
    const stored: StoredUser = {
      id: crypto.randomUUID(),
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      isActive: true,
      roles: Array.from(new Set(input.roles)),
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(stored.id, stored);
    return toPublic(stored);
  }

  async replaceUserRoles(userId: string, roles: Role[]): Promise<PublicUser | null> {
    const existing = this.users.get(userId);
    if (!existing) {
      return null;
    }
    existing.roles = Array.from(new Set(roles));
    existing.updatedAt = new Date().toISOString();
    return toPublic(existing);
  }

  async setUserActiveStatus(userId: string, isActive: boolean): Promise<PublicUser | null> {
    const existing = this.users.get(userId);
    if (!existing) {
      return null;
    }
    existing.isActive = isActive;
    existing.updatedAt = new Date().toISOString();
    return toPublic(existing);
  }

  async countActiveAdmins(): Promise<number> {
    let count = 0;
    for (const user of this.users.values()) {
      if (user.isActive && user.roles.includes('ADMINISTRATOR')) {
        count += 1;
      }
    }
    return count;
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const record: SessionRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.sessions.set(record.tokenHash, record);
    return record;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    const session = this.sessions.get(tokenHash);
    if (!session) {
      return null;
    }
    const user = this.users.get(session.userId);
    if (!user) {
      return null;
    }
    return { session, user: toPublic(user) };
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

  async listRecent(limit = 50): Promise<AuditLogEntry[]> {
    return this.entries.slice(0, limit);
  }
}

export class InMemoryBatteryRepository implements BatteryRepository {
  public readonly records = new Map<string, BatteryPack>();

  async list(search?: string): Promise<BatteryPack[]> {
    const all = Array.from(this.records.values());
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

  async findById(id: string): Promise<BatteryPack | null> {
    return this.records.get(id) ?? null;
  }

  async create(data: CreateBatteryPackData, actorUserId?: string | null): Promise<BatteryPack> {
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
    return record;
  }

  async update(
    id: string,
    data: UpdateBatteryPackData,
    actorUserId?: string | null,
  ): Promise<BatteryPack | null> {
    const existing = this.records.get(id);
    if (!existing) {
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

  async delete(id: string): Promise<boolean> {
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
