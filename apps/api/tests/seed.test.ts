import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  createBatteryPackSchema,
  createProcedureSchema,
  createProcedureVersionSchema,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  LEGACY_DEMO_ORGANIZATION_SLUG,
  reviewProcedureVersionSchema,
  type AnalyticsOverviewResponse,
  type BatteryAnalyticsResponse,
  type EvidenceAnalyticsResponse,
  type EvidenceListResponse,
  type IncidentAnalyticsResponse,
  type IncidentDetail,
  type IncidentHistoryResponse,
  type IncidentListResponse,
  type OperatorAnalyticsResponse,
  type ProcedureAnalyticsResponse,
  type Role,
  type SessionAnalyticsResponse,
  type TeardownSessionListResponse,
  type TimeSeriesAnalyticsResponse,
} from '@battery-teardown/shared';

import {
  DEMO_BATTERY_PACKS,
  DEMO_EVIDENCE_ITEMS,
  DEMO_INCIDENTS,
  DEMO_NON_LOGIN_PASSWORD_HASH,
  DEMO_OPERATIONS_USERS,
  DEMO_PROCEDURES,
  DEMO_SAFETY_USERS,
  DEMO_TEARDOWN_SESSIONS,
  seedDemoEnvironment,
  type BatteryPackSeedRecord,
  type OrganizationSeedRecord,
  type SeedPrismaClient,
  type UserSeedRecord,
} from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { verifyPassword } from '../src/auth/password.js';
import { hashSessionToken } from '../src/auth/sessionTokens.js';
import { verifyApprovedVersionIntegrity } from '../src/procedures/integrity.js';
import { NotificationService } from '../src/services/notificationService.js';
import {
  isValidStorageKey,
  LocalEvidenceStorage,
  validateFileSignature,
} from '../src/storage/evidenceStorage.js';
import { InMemoryAnalyticsRepository } from './helpers/inMemoryAnalyticsRepository.js';
import { InMemoryEvidenceRepository } from './helpers/inMemoryEvidenceRepository.js';
import { InMemoryIncidentRepository } from './helpers/inMemoryIncidentRepository.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import { InMemorySessionRepository } from './helpers/inMemorySessionRepository.js';
import {
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

async function createMockSeedHarness(initial?: {
  organizations?: OrganizationSeedRecord[];
  batteryPacks?: BatteryPackSeedRecord[];
  users?: UserSeedRecord[];
}) {
  const tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bti-seed-d4-'));
  const evidenceStorage = new LocalEvidenceStorage(tempStorageDir);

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
  const evidenceRepository = new InMemoryEvidenceRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
  );
  const analyticsRepository = new InMemoryAnalyticsRepository(
    authRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
    evidenceRepository,
  );
  const notificationRepository = new InMemoryNotificationRepository(authRepository);
  const notificationService = new NotificationService(notificationRepository);

  authRepository.organizations.clear();
  const organizations = new Map<string, OrganizationSeedRecord>();
  const batteryPacks = new Map<string, BatteryPackSeedRecord>();
  const users = new Map<string, UserSeedRecord>();

  const syncOrgToAuth = (org: OrganizationSeedRecord) => {
    const now = new Date().toISOString();
    authRepository.organizations.set(org.id, {
      id: org.id,
      name: org.name,
      slug: org.slug,
      description: org.description,
      status: org.status,
      isDemo: org.isDemo,
      createdById: null,
      suspendedAt: null,
      suspendedById: null,
      suspensionReason: null,
      createdAt: now,
      updatedAt: now,
    });
  };

  const syncPackToBatteryRepo = (pack: BatteryPackSeedRecord) => {
    const now = new Date().toISOString();
    batteryRepository.records.set(pack.id, {
      id: pack.id,
      manufacturer: pack.manufacturer,
      modelName: pack.modelName,
      chemistry: pack.chemistry,
      packConfiguration: pack.packConfiguration,
      nominalVoltageV: pack.nominalVoltageV,
      capacityAh: pack.capacityAh,
      energyCapacityKwh: pack.energyCapacityKwh,
      sourceReference: pack.sourceReference,
      isDemo: pack.isDemo,
      createdById: null,
      updatedById: null,
      createdAt: now,
      updatedAt: now,
    });
    batteryRepository.orgByBatteryId.set(pack.id, pack.organizationId);
  };

  const syncUserToAuth = (user: UserSeedRecord, passwordHash = DEMO_NON_LOGIN_PASSWORD_HASH) => {
    const now = new Date().toISOString();
    authRepository.users.set(user.id, {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      passwordHash,
      isActive: user.isActive,
      isPlatformAdmin: user.isPlatformAdmin,
      createdAt: now,
      updatedAt: now,
    });
    for (const m of user.memberships ?? []) {
      authRepository.memberships.set(m.id, {
        id: m.id,
        organizationId: m.organizationId,
        userId: user.id,
        status: m.status,
        joinedAt: now,
        invitedById: null,
        roles: m.roles.map((r) => r.role),
        createdAt: now,
        updatedAt: now,
      });
    }
  };

  for (const org of initial?.organizations ?? []) {
    organizations.set(org.id, { ...org });
    syncOrgToAuth(org);
  }
  for (const pack of initial?.batteryPacks ?? []) {
    batteryPacks.set(pack.id, { ...pack });
    syncPackToBatteryRepo(pack);
  }
  for (const user of initial?.users ?? []) {
    users.set(user.id, structuredClone(user));
    syncUserToAuth(user);
  }

  const client: SeedPrismaClient = {
    organization: {
      async findUnique({ where }) {
        if ('id' in where) {
          const found = organizations.get(where.id);
          return found ? { ...found } : null;
        }
        for (const org of organizations.values()) {
          if (org.slug === where.slug) return { ...org };
        }
        return null;
      },
      async create({ data }) {
        const record: OrganizationSeedRecord = { ...data };
        organizations.set(record.id, record);
        syncOrgToAuth(record);
        return { ...record };
      },
      async update({ where, data }) {
        const existing = organizations.get(where.id);
        if (!existing) throw new Error(`Org ${where.id} not found`);
        const updated: OrganizationSeedRecord = {
          ...existing,
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.slug !== undefined ? { slug: data.slug } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
        };
        organizations.set(updated.id, updated);
        syncOrgToAuth(updated);
        return { ...updated };
      },
      async count({ where }) {
        let count = 0;
        for (const org of organizations.values()) {
          if (org.isDemo === where.isDemo) count += 1;
        }
        return count;
      },
    },
    user: {
      async findUnique({ where }) {
        if ('id' in where) {
          const found = users.get(where.id);
          return found ? structuredClone(found) : null;
        }
        for (const user of users.values()) {
          if (user.email === where.email) return structuredClone(user);
        }
        return null;
      },
      async create({ data }) {
        const membershipId = crypto.randomUUID();
        const org = organizations.get(data.memberships.create.organizationId);
        const record: UserSeedRecord = {
          id: data.id,
          email: data.email,
          displayName: data.displayName,
          isActive: data.isActive,
          isPlatformAdmin: data.isPlatformAdmin,
          memberships: [
            {
              id: membershipId,
              organizationId: data.memberships.create.organizationId,
              status: data.memberships.create.status,
              organization: { isDemo: org?.isDemo ?? true },
              roles: [{ role: data.memberships.create.roles.create.role }],
            },
          ],
        };
        users.set(record.id, record);
        syncUserToAuth(record, data.passwordHash);
        return { id: record.id, email: record.email, displayName: record.displayName };
      },
    },
    organizationMembership: {
      async create({ data }) {
        const id = crypto.randomUUID();
        const user = users.get(data.userId);
        const org = organizations.get(data.organizationId);
        if (user) {
          user.memberships = user.memberships ?? [];
          user.memberships.push({
            id,
            organizationId: data.organizationId,
            status: data.status,
            organization: { isDemo: org?.isDemo ?? true },
            roles: [{ role: data.roles.create.role }],
          });
          syncUserToAuth(user);
        }
        return { id };
      },
    },
    organizationMembershipRole: {
      async create({ data }) {
        const id = crypto.randomUUID();
        for (const user of users.values()) {
          const m = (user.memberships ?? []).find((x) => x.id === data.membershipId);
          if (m) {
            m.roles.push({ role: data.role as Role });
            syncUserToAuth(user);
          }
        }
        return { id };
      },
    },
    batteryPack: {
      async findUnique({ where }) {
        const found = batteryPacks.get(where.id);
        return found ? { ...found } : null;
      },
      async findFirst({ where }) {
        for (const pack of batteryPacks.values()) {
          if (
            pack.organizationId === where.organizationId &&
            pack.manufacturer === where.manufacturer &&
            pack.modelName === where.modelName
          ) {
            return { ...pack };
          }
        }
        return null;
      },
      async create({ data }) {
        const record: BatteryPackSeedRecord = { ...data };
        batteryPacks.set(record.id, record);
        syncPackToBatteryRepo(record);
        return { ...record };
      },
      async update({ where, data }) {
        const existing = batteryPacks.get(where.id_organizationId.id);
        if (!existing || existing.organizationId !== where.id_organizationId.organizationId) {
          throw new Error(`BatteryPack ${where.id_organizationId.id} not found`);
        }
        const updated: BatteryPackSeedRecord = { ...existing, ...data };
        batteryPacks.set(updated.id, updated);
        syncPackToBatteryRepo(updated);
        return { ...updated };
      },
      async count({ where }) {
        let count = 0;
        for (const pack of batteryPacks.values()) {
          if (
            typeof where.organizationId === 'string' &&
            pack.organizationId !== where.organizationId
          ) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            pack.organizationId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && pack.isDemo !== where.isDemo) {
            continue;
          }
          if (where.id?.notIn && where.id.notIn.includes(pack.id)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
    procedure: {
      async count({ where }) {
        let count = 0;
        for (const proc of procedureRepository.procedures.values()) {
          const procOrgId = procedureRepository.orgByProcedureId.get(proc.id);
          if (typeof where.organizationId === 'string' && procOrgId !== where.organizationId) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            procOrgId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && proc.isDemo !== where.isDemo) {
            continue;
          }
          if (where.code?.notIn && where.code.notIn.includes(proc.code)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
    teardownSession: {
      async count({ where }) {
        let count = 0;
        for (const ses of sessionRepository.sessions.values()) {
          if (
            typeof where.organizationId === 'string' &&
            ses.organizationId !== where.organizationId
          ) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            ses.organizationId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && ses.isDemo !== where.isDemo) {
            continue;
          }
          if (where.sessionCode?.notIn && where.sessionCode.notIn.includes(ses.sessionCode)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
    evidence: {
      async count({ where }) {
        let count = 0;
        for (const evd of evidenceRepository.records.values()) {
          if (
            typeof where.organizationId === 'string' &&
            evd.organizationId !== where.organizationId
          ) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            evd.organizationId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && evd.isDemo !== where.isDemo) {
            continue;
          }
          if (where.evidenceCode?.notIn && where.evidenceCode.notIn.includes(evd.evidenceCode)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
    incident: {
      async count({ where }) {
        let count = 0;
        for (const inc of incidentRepository.incidents.values()) {
          if (
            typeof where.organizationId === 'string' &&
            inc.organizationId !== where.organizationId
          ) {
            continue;
          }
          if (
            where.organizationId &&
            typeof where.organizationId === 'object' &&
            inc.organizationId === where.organizationId.not
          ) {
            continue;
          }
          if (where.isDemo !== undefined && inc.isDemo !== where.isDemo) {
            continue;
          }
          if (where.incidentCode?.notIn && where.incidentCode.notIn.includes(inc.incidentCode)) {
            continue;
          }
          count += 1;
        }
        return count;
      },
    },
  };

  return {
    client,
    organizations,
    batteryPacks,
    users,
    authRepository,
    organizationRepository,
    batteryRepository,
    procedureRepository,
    sessionRepository,
    incidentRepository,
    evidenceRepository,
    evidenceStorage,
    tempStorageDir,
    analyticsRepository,
    auditRepository,
    notificationRepository,
    notificationService,
    cleanup: () => fsp.rm(tempStorageDir, { recursive: true, force: true }),
  };
}

describe('Demo Environment Seed (Phases D1, D2, D3, D4 & D5)', () => {
  it('defines valid D1–D5 fixtures including 25 readable synthetic evidence files and 9 incident scenarios', async () => {
    assert.equal(DEMO_BATTERY_PACKS.length, 8);
    for (const pack of DEMO_BATTERY_PACKS) {
      const parsed = createBatteryPackSchema.parse({
        manufacturer: pack.manufacturer,
        modelName: pack.modelName,
        chemistry: pack.chemistry,
        packConfiguration: pack.packConfiguration,
        nominalVoltageV: pack.nominalVoltageV,
        capacityAh: pack.capacityAh,
        energyCapacityKwh: pack.energyCapacityKwh,
        sourceReference: pack.sourceReference,
        isDemo: pack.isDemo,
      });
      assert.equal(parsed.isDemo, true);
    }

    assert.equal(DEMO_PROCEDURES.length, 5);
    for (const proc of DEMO_PROCEDURES) {
      const v1 = proc.versions[0]!;
      createProcedureSchema.parse({
        code: proc.code,
        title: proc.title,
        summary: proc.summary,
        batteryPackId: proc.batteryPackId,
        batteryModelLabel: proc.batteryModelLabel,
        isDemo: proc.isDemo,
        scope: v1.scope,
        steps: v1.steps,
        sourceReferences: v1.sourceReferences,
        changeSummary: v1.changeSummary,
        contentOrigin: 'DEMO_SYNTHETIC',
        isAiGenerated: false,
      });
      for (let i = 1; i < proc.versions.length; i += 1) {
        const ver = proc.versions[i]!;
        createProcedureVersionSchema.parse({
          scope: ver.scope,
          steps: ver.steps,
          sourceReferences: ver.sourceReferences,
          changeSummary: ver.changeSummary,
          contentOrigin: 'DEMO_SYNTHETIC',
          isAiGenerated: false,
        });
        if (ver.review) reviewProcedureVersionSchema.parse(ver.review);
      }
    }

    assert.equal(DEMO_OPERATIONS_USERS.length, 4);
    assert.equal(DEMO_SAFETY_USERS.length, 1);
    assert.equal(DEMO_TEARDOWN_SESSIONS.length, 12);
    assert.equal(DEMO_EVIDENCE_ITEMS.length, 25);
    assert.equal(DEMO_INCIDENTS.length, 9);

    const mimeCounts = new Map<string, number>();
    for (const item of DEMO_EVIDENCE_ITEMS) {
      const buf = item.generateContent();
      assert.ok(buf.length > 0, `${item.evidenceCode} must produce non-empty file`);
      const sig = validateFileSignature(item.mimeType, buf.subarray(0, 4096), buf.length);
      assert.equal(sig.ok, true, `${item.evidenceCode} signature check failed`);
      assert.ok(
        buf.toString('latin1').includes('DEMO'),
        `${item.evidenceCode} file content must contain explicit DEMO label`,
      );
      mimeCounts.set(item.mimeType, (mimeCounts.get(item.mimeType) ?? 0) + 1);
    }

    assert.equal(mimeCounts.get('application/pdf'), 9);
    assert.equal(mimeCounts.get('image/png'), 7);
    assert.equal(mimeCounts.get('image/jpeg'), 4);
    assert.equal(mimeCounts.get('text/csv'), 3);
    assert.equal(mimeCounts.get('text/plain'), 2);

    assert.equal(await verifyPassword(DEMO_NON_LOGIN_PASSWORD_HASH, 'anything'), false);
  });

  it('seeds D1–D5 idempotently, verifies stored files and incident lifecycle, and preserves D1–D4 records', async () => {
    const operationalOrgId = '6b225365-bcd5-4d33-bb97-8606e2a1e43d';
    const operationalPack: BatteryPackSeedRecord = {
      id: '33333333-3333-4333-8333-333333333301',
      organizationId: operationalOrgId,
      manufacturer: 'Operational OEM',
      modelName: 'OP-Pack-1',
      chemistry: 'LFP',
      packConfiguration: '100S1P',
      nominalVoltageV: 320,
      capacityAh: 100,
      energyCapacityKwh: 32,
      sourceReference: 'Internal lab report #1',
      isDemo: false,
    };
    const existing3DemoPacks: BatteryPackSeedRecord[] = DEMO_BATTERY_PACKS.slice(0, 3).map((p) => ({
      ...p,
      organizationId: DEFAULT_DEMO_ORGANIZATION_ID,
    }));

    const harness = await createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: 'DEMO -- Default Workspace',
          slug: LEGACY_DEMO_ORGANIZATION_SLUG,
          description: 'Initial synthetic demonstration workspace.',
          status: 'ACTIVE',
          isDemo: true,
        },
        {
          id: operationalOrgId,
          name: 'My Workspace',
          slug: 'my-workspace',
          description: 'Operational workspace',
          status: 'ACTIVE',
          isDemo: false,
        },
      ],
      batteryPacks: [...existing3DemoPacks, operationalPack],
    });

    try {
      // Run 1: seeds D1 + D2 + D3 + D4 + D5
      const run1 = await seedDemoEnvironment(harness.client, {
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        evidenceRepository: harness.evidenceRepository,
        incidentRepository: harness.incidentRepository,
        evidenceStorage: harness.evidenceStorage,
        auditRepository: harness.auditRepository,
        notificationService: harness.notificationService,
      });

      assert.equal(run1.organization.action, 'UPDATED');
      assert.equal(run1.organization.name, DEFAULT_DEMO_ORGANIZATION_NAME);
      assert.equal(run1.organization.slug, DEFAULT_DEMO_ORGANIZATION_SLUG);
      assert.equal(run1.summary.safetyUsersCreated, 1);
      assert.equal(run1.summary.packsPreserved, 3);
      assert.equal(run1.summary.packsCreated, 5);
      assert.equal(run1.summary.proceduresCreated, 5);
      assert.equal(run1.summary.sessionsCreated, 12);
      assert.equal(run1.summary.evidenceCreated, 25);
      assert.equal(run1.summary.evidenceUpdated, 0);
      assert.equal(run1.summary.evidencePreserved, 0);
      assert.equal(run1.summary.incidentsCreated, 9);
      assert.equal(run1.summary.incidentsUpdated, 0);
      assert.equal(run1.summary.incidentsPreserved, 0);
      assert.equal(run1.summary.incidentEvidenceLinksAdded, 16);

      // Verify all 25 files exist with valid opaque storage keys, matching SHA-256 hashes, and expected associations
      const assocCounts = new Map<string, number>();
      for (const rec of harness.evidenceRepository.records.values()) {
        assert.equal(rec.organizationId, DEFAULT_DEMO_ORGANIZATION_ID);
        assert.equal(rec.isDemo, true);
        assert.equal(isValidStorageKey(rec.storageKey), true);

        const verified = await harness.evidenceStorage.verifyAndOpenReadStream(
          rec.storageKey,
          rec.sha256Hash,
        );
        assert.equal(verified.ok, true, `${rec.evidenceCode} must verify on disk`);
        if (verified.ok) verified.stream.destroy();

        for (const a of rec.associations) {
          assert.equal(a.removedAt, null);
          assocCounts.set(a.targetType, (assocCounts.get(a.targetType) ?? 0) + 1);
        }
      }

      assert.equal(assocCounts.get('BATTERY_PACK'), 17);
      assert.equal(assocCounts.get('TEARDOWN_SESSION'), 13);
      assert.equal(assocCounts.get('SESSION_OBSERVATION'), 6);
      assert.equal(assocCounts.get('PROCEDURE'), 5);
      assert.equal(assocCounts.get('PROCEDURE_VERSION'), 2);
      assert.equal(assocCounts.get('INCIDENT'), 16);

      // Verify D5 incident distributions, chronological immutable events, notes, and notifications
      const incByClass = new Map<string, number>();
      const incBySev = new Map<string, number>();
      const incByStatus = new Map<string, number>();
      const noteByType = new Map<string, number>();
      let totalEvents = 0;

      for (const inc of harness.incidentRepository.incidents.values()) {
        assert.equal(inc.organizationId, DEFAULT_DEMO_ORGANIZATION_ID);
        assert.equal(inc.isDemo, true);
        incByClass.set(inc.classification, (incByClass.get(inc.classification) ?? 0) + 1);
        incBySev.set(inc.severity, (incBySev.get(inc.severity) ?? 0) + 1);
        incByStatus.set(inc.status, (incByStatus.get(inc.status) ?? 0) + 1);

        let prevEvMs = 0;
        for (const ev of inc.events) {
          const evMs = Date.parse(ev.createdAt);
          assert.ok(evMs >= prevEvMs, `${inc.incidentCode} events must be chronological`);
          prevEvMs = evMs;
        }
        totalEvents += inc.events.length;

        for (const note of inc.notes) {
          noteByType.set(note.noteType, (noteByType.get(note.noteType) ?? 0) + 1);
        }
      }

      assert.equal(incByClass.get('ANOMALY'), 2);
      assert.equal(incByClass.get('EQUIPMENT_FAILURE'), 1);
      assert.equal(incByClass.get('PROCESS_DEVIATION'), 2);
      assert.equal(incByClass.get('SAFETY_CONCERN'), 2);
      assert.equal(incByClass.get('DATA_INTEGRITY'), 1);
      assert.equal(incByClass.get('OTHER'), 1);

      assert.equal(incBySev.get('LOW'), 2);
      assert.equal(incBySev.get('MEDIUM'), 4);
      assert.equal(incBySev.get('HIGH'), 2);
      assert.equal(incBySev.get('CRITICAL'), 1);

      assert.equal(incByStatus.get('OPEN'), 1);
      assert.equal(incByStatus.get('ACKNOWLEDGED'), 2);
      assert.equal(incByStatus.get('UNDER_INVESTIGATION'), 2);
      assert.equal(incByStatus.get('RESOLVED'), 2);
      assert.equal(incByStatus.get('CLOSED'), 2);

      assert.equal(noteByType.get('INVESTIGATION_UPDATE'), 3);
      assert.equal(noteByType.get('EVIDENCE_REFERENCE'), 3);
      assert.equal(noteByType.get('SAFETY_ASSESSMENT'), 2);
      assert.equal(noteByType.get('COORDINATION'), 3);
      assert.equal(noteByType.get('OTHER'), 1);
      assert.ok(totalEvents >= 45);

      const incNotifs = [...harness.notificationRepository.notifications.values()].filter(
        (n) => n.category === 'INCIDENT',
      );
      assert.equal(incNotifs.length, 8);
      assert.equal(incNotifs.filter((n) => n.eventType === 'INCIDENT_ASSIGNED').length, 7);
      assert.equal(incNotifs.filter((n) => n.eventType === 'INCIDENT_REASSIGNED').length, 1);
      assert.ok(incNotifs.every((n) => n.organizationId === DEFAULT_DEMO_ORGANIZATION_ID));

      // Verify D2 approved procedures remain intact
      const approvedCandidates = await harness.procedureRepository.listApprovedCandidates(
        DEFAULT_DEMO_ORGANIZATION_ID,
      );
      assert.equal(approvedCandidates.length, 2);
      for (const proc of approvedCandidates) {
        assert.equal(verifyApprovedVersionIntegrity(proc, proc.activeApprovedVersion!).ok, true);
      }

      // Simulate manual edits on existing DEMO evidence & incident; re-run must preserve both
      const firstEvd = [...harness.evidenceRepository.records.values()].find(
        (e) => e.evidenceCode === 'EVD-VW-001',
      )!;
      firstEvd.description = 'DEMO -- Manually edited description by presenter.';
      const firstInc = [...harness.incidentRepository.incidents.values()].find(
        (i) => i.incidentCode === 'INC-VW-009',
      )!;
      firstInc.title = 'DEMO -- Manually edited incident title by presenter.';

      const auditCountAfterRun1 = harness.auditRepository.entries.length;
      const notifCountAfterRun1 = harness.notificationRepository.notifications.size;

      // Run 2: completely idempotent -- zero creates, zero updates, zero duplicate records, links, or notifications
      const run2 = await seedDemoEnvironment(harness.client, {
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        evidenceRepository: harness.evidenceRepository,
        incidentRepository: harness.incidentRepository,
        evidenceStorage: harness.evidenceStorage,
        auditRepository: harness.auditRepository,
        notificationService: harness.notificationService,
      });

      assert.equal(run2.organization.action, 'PRESERVED');
      assert.equal(run2.summary.safetyUsersPreserved, 1);
      assert.equal(run2.summary.packsPreserved, 8);
      assert.equal(run2.summary.proceduresPreserved, 5);
      assert.equal(run2.summary.sessionsPreserved, 12);
      assert.equal(run2.summary.evidenceCreated, 0);
      assert.equal(run2.summary.evidenceUpdated, 0);
      assert.equal(run2.summary.evidencePreserved, 25);
      assert.equal(run2.summary.incidentsCreated, 0);
      assert.equal(run2.summary.incidentsUpdated, 0);
      assert.equal(run2.summary.incidentsPreserved, 9);
      assert.equal(run2.summary.incidentEvidenceLinksAdded, 0);
      assert.equal(run2.summary.incidentEvidenceLinksPreserved, 16);
      assert.equal(firstEvd.description, 'DEMO -- Manually edited description by presenter.');
      assert.equal(firstInc.title, 'DEMO -- Manually edited incident title by presenter.');
      assert.deepEqual(harness.batteryPacks.get(operationalPack.id), operationalPack);
      assert.equal(harness.auditRepository.entries.length, auditCountAfterRun1);
      assert.equal(harness.notificationRepository.notifications.size, notifCountAfterRun1);
    } finally {
      await harness.cleanup();
    }
  });

  it('enforces download authorization, incident RBAC, duplicate detection, tenant isolation, and analytics on seeded D3/D4/D5 data', async () => {
    const operationalOrgId = '6b225365-bcd5-4d33-bb97-8606e2a1e43d';
    const harness = await createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: DEFAULT_DEMO_ORGANIZATION_NAME,
          slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
          description:
            'Synthetic DEMO workspace for VoltWorks Battery Operations (battery refurbishment and recycling, Bengaluru, India). Contains synthetic demonstration records only.',
          status: 'ACTIVE',
          isDemo: true,
        },
        {
          id: operationalOrgId,
          name: 'My Workspace',
          slug: 'my-workspace',
          description: 'Operational workspace',
          status: 'ACTIVE',
          isDemo: false,
        },
      ],
    });

    try {
      await seedDemoEnvironment(harness.client, {
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        evidenceRepository: harness.evidenceRepository,
        incidentRepository: harness.incidentRepository,
        evidenceStorage: harness.evidenceStorage,
        auditRepository: harness.auditRepository,
        notificationService: harness.notificationService,
      });

      const authSecret = 'test-d5-api-verification-secret-at-least-32-chars';
      const expiresAt = new Date(Date.now() + 60_000);
      const supervisorSpec = DEMO_OPERATIONS_USERS.find((u) => u.key === 'SUPERVISOR')!;
      const safetySpec = DEMO_SAFETY_USERS.find((u) => u.key === 'SAFETY_OFFICER')!;
      const tech1Spec = DEMO_OPERATIONS_USERS.find((u) => u.key === 'TECH_1')!;
      const tech2Spec = DEMO_OPERATIONS_USERS.find((u) => u.key === 'TECH_2')!;

      const opAdmin = await harness.authRepository.createUserWithOrganizationMembership({
        email: 'op.admin@my-workspace.example',
        displayName: 'Operational Admin',
        passwordHash: DEMO_NON_LOGIN_PASSWORD_HASH,
        isPlatformAdmin: false,
        organizationId: operationalOrgId,
        roles: ['ADMINISTRATOR'],
      });

      const supToken = 'seed-d5-sup-token-000000000000001';
      const safetyToken = 'seed-d5-safety-token-000000000005';
      const tech1Token = 'seed-d5-tech1-token-0000000000002';
      const tech2Token = 'seed-d5-tech2-token-0000000000003';
      const opAdminToken = 'seed-d5-op-token-0000000000000004';

      for (const [uid, orgId, raw] of [
        [supervisorSpec.id, DEFAULT_DEMO_ORGANIZATION_ID, supToken],
        [safetySpec.id, DEFAULT_DEMO_ORGANIZATION_ID, safetyToken],
        [tech1Spec.id, DEFAULT_DEMO_ORGANIZATION_ID, tech1Token],
        [tech2Spec.id, DEFAULT_DEMO_ORGANIZATION_ID, tech2Token],
        [opAdmin.user.id, operationalOrgId, opAdminToken],
      ] as const) {
        await harness.authRepository.createSession({
          userId: uid,
          activeOrganizationId: orgId,
          tokenHash: hashSessionToken(raw, authSecret),
          expiresAt,
        });
      }

      const app = createApp({
        authRepository: harness.authRepository,
        organizationRepository: harness.organizationRepository,
        auditRepository: harness.auditRepository,
        batteryRepository: harness.batteryRepository,
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        incidentRepository: harness.incidentRepository,
        evidenceRepository: harness.evidenceRepository,
        evidenceStorage: harness.evidenceStorage,
        analyticsRepository: harness.analyticsRepository,
        notificationRepository: harness.notificationRepository,
        authSecret,
      });

      const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, () => resolve(s));
      });
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      try {
        // 1. Supervisor lists all 25 evidence items in voltworks-demo
        const supEvdRes = await fetch(`${baseUrl}/api/evidence`, {
          headers: { Cookie: `bti_session=${supToken}` },
        });
        assert.equal(supEvdRes.status, 200);
        const supEvd = (await supEvdRes.json()) as EvidenceListResponse;
        assert.equal(supEvd.total, 25);

        // 2. Authorized download with security headers & SHA-256 verification
        const pngEvd = supEvd.items.find((e) => e.evidenceCode === 'EVD-VW-001')!;
        const pngDl = await fetch(
          `${baseUrl}/api/evidence/${pngEvd.id}/download?disposition=inline`,
          {
            headers: { Cookie: `bti_session=${supToken}` },
          },
        );
        assert.equal(pngDl.status, 200);
        assert.equal(pngDl.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(pngDl.headers.get('content-security-policy'), "default-src 'none'; sandbox");
        assert.equal(pngDl.headers.get('cache-control'), 'private, no-store');
        assert.ok(pngDl.headers.get('content-disposition')?.startsWith('inline;'));
        const pngBytes = Buffer.from(await pngDl.arrayBuffer());
        assert.equal(crypto.createHash('sha256').update(pngBytes).digest('hex'), pngEvd.sha256Hash);

        // PDF must ALWAYS force attachment disposition even when inline requested
        const pdfEvd = supEvd.items.find((e) => e.evidenceCode === 'EVD-VW-012')!;
        const pdfDl = await fetch(
          `${baseUrl}/api/evidence/${pdfEvd.id}/download?disposition=inline`,
          {
            headers: { Cookie: `bti_session=${supToken}` },
          },
        );
        assert.equal(pdfDl.status, 200);
        assert.ok(pdfDl.headers.get('content-disposition')?.startsWith('attachment;'));

        // 3. Technician isolation: EVD-VW-007 belongs to Tech 2's SES-VW-002 only -> Tech 2 200, Tech 1 403
        const tech2OnlyEvd = supEvd.items.find((e) => e.evidenceCode === 'EVD-VW-007')!;
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${tech2OnlyEvd.id}/download`, {
              headers: { Cookie: `bti_session=${tech2Token}` },
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${tech2OnlyEvd.id}/download`, {
              headers: { Cookie: `bti_session=${tech1Token}` },
            })
          ).status,
          403,
        );

        // 4. Tenant isolation: my-workspace sees 0 evidence & gets 404 on voltworks-demo evidence
        const opEvdRes = await fetch(`${baseUrl}/api/evidence`, {
          headers: { Cookie: `bti_session=${opAdminToken}` },
        });
        assert.equal(opEvdRes.status, 200);
        assert.equal(((await opEvdRes.json()) as EvidenceListResponse).total, 0);
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${pngEvd.id}/download`, {
              headers: { Cookie: `bti_session=${opAdminToken}` },
            })
          ).status,
          404,
        );

        // 5. Fail-closed tamper detection: modify 1 byte on disk -> 500 INTEGRITY_CHECK_FAILED
        const storedPng = harness.evidenceRepository.records.get(pngEvd.id)!;
        const diskPath = harness.evidenceStorage.resolveSafePath(storedPng.storageKey);
        const orig = await fsp.readFile(diskPath);
        const tampered = Buffer.from(orig);
        tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;
        await fsp.writeFile(diskPath, tampered);

        const tamperRes = await fetch(`${baseUrl}/api/evidence/${pngEvd.id}/download`, {
          headers: { Cookie: `bti_session=${supToken}` },
        });
        assert.equal(tamperRes.status, 500);
        const tamperBody = (await tamperRes.json()) as { error: { code: string } };
        assert.equal(tamperBody.error.code, 'INTEGRITY_CHECK_FAILED');

        // 6. Archive & association removal behavior on seeded evidence
        const archiveTarget = supEvd.items.find((e) => e.evidenceCode === 'EVD-VW-025')!;
        const assocId = archiveTarget.associations[0]!.id;
        const removeAssocRes = await fetch(
          `${baseUrl}/api/evidence/${archiveTarget.id}/associations/${assocId}`,
          {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${supToken}` },
            body: JSON.stringify({ reason: 'Test association removal audit check' }),
          },
        );
        assert.equal(removeAssocRes.status, 200);

        const archiveRes = await fetch(`${baseUrl}/api/evidence/${archiveTarget.id}/archive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${supToken}` },
          body: JSON.stringify({ reason: 'Test archival preservation check' }),
        });
        assert.equal(archiveRes.status, 200);

        // 7. Verify D3 sessions & DEMO vs OPERATIONAL analytics remain accurate
        const supList = (await (
          await fetch(`${baseUrl}/api/sessions`, { headers: { Cookie: `bti_session=${supToken}` } })
        ).json()) as TeardownSessionListResponse;
        assert.equal(supList.total, 12);

        const opAnalytics = (await (
          await fetch(`${baseUrl}/api/analytics/sessions`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as SessionAnalyticsResponse;
        assert.equal(opAnalytics.totalSessions, 0);

        const demoAnalytics = (await (
          await fetch(`${baseUrl}/api/analytics/sessions?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as SessionAnalyticsResponse;
        assert.equal(demoAnalytics.totalSessions, 12);
        assert.equal(demoAnalytics.durationStats.averageMinutes, 67.5);

        const demoOps = (await (
          await fetch(`${baseUrl}/api/analytics/operators?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as OperatorAnalyticsResponse;
        // 3 assigned session technicians (TECH_1..3) + SUPERVISOR (reporter of INC-VW-005)
        assert.equal(demoOps.totalActiveOperators, 4);

        // 8. D5 Incident APIs: listing, filtering, duplicate override metadata, RBAC, evidence access, tenant isolation, analytics
        const supIncRes = await fetch(`${baseUrl}/api/incidents`, {
          headers: { Cookie: `bti_session=${supToken}` },
        });
        assert.equal(supIncRes.status, 200);
        const supInc = (await supIncRes.json()) as IncidentListResponse;
        assert.equal(supInc.total, 9);

        // Filter by classification, severity, status
        const safetyInc = (await (
          await fetch(`${baseUrl}/api/incidents?classification=SAFETY_CONCERN`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as IncidentListResponse;
        assert.equal(safetyInc.total, 2);

        const critInc = (await (
          await fetch(`${baseUrl}/api/incidents?severity=CRITICAL`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as IncidentListResponse;
        assert.equal(critInc.total, 1);
        assert.equal(critInc.items[0]!.incidentCode, 'INC-VW-005');

        // Verify INC-VW-005 justified duplicate override event + linked evidence
        const inc005 = critInc.items[0]!;
        const inc005Hist = (await (
          await fetch(`${baseUrl}/api/incidents/${inc005.id}/history`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as IncidentHistoryResponse;
        assert.equal(inc005Hist.events[0]!.eventType, 'CREATED_FROM_OBSERVATION');
        assert.equal(inc005Hist.events[0]!.metadata?.duplicateOverride, true);
        assert.ok(inc005Hist.events.some((e) => e.eventType === 'INVESTIGATOR_REASSIGNED'));

        // Verify INC-VW-006 reopened event history
        const inc006 = supInc.items.find((i) => i.incidentCode === 'INC-VW-006')!;
        const inc006Hist = (await (
          await fetch(`${baseUrl}/api/incidents/${inc006.id}/history`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as IncidentHistoryResponse;
        assert.ok(inc006Hist.events.some((e) => e.eventType === 'REOPENED'));

        // Duplicate detection: creating another incident on SES-VW-002 obs#0 without override -> 409
        const inc001 = supInc.items.find((i) => i.incidentCode === 'INC-VW-001')!;
        const dupReject = await fetch(`${baseUrl}/api/incidents/from-observation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${supToken}` },
          body: JSON.stringify({
            incidentCode: 'INC-VW-DUP-TEST',
            sessionId: inc001.teardownSessionId,
            observationId: inc001.sessionObservationId,
            title: 'DEMO duplicate test',
            description: 'Testing duplicate observation detection without override flag.',
            classification: 'ANOMALY',
            severity: 'LOW',
          }),
        });
        assert.equal(dupReject.status, 409);

        // Technician cannot override duplicate detection -> 403
        const techDupOverride = await fetch(`${baseUrl}/api/incidents/from-observation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${tech2Token}` },
          body: JSON.stringify({
            incidentCode: 'INC-VW-DUP-TECH',
            sessionId: inc001.teardownSessionId,
            observationId: inc001.sessionObservationId,
            title: 'DEMO technician duplicate override attempt',
            description: 'Technician attempting to override duplicate observation guard.',
            classification: 'ANOMALY',
            severity: 'LOW',
            allowDuplicate: true,
            duplicateJustification: 'Attempting override without incidents:manage permission.',
          }),
        });
        assert.equal(techDupOverride.status, 403);

        // SAFETY_CONCERN resolution blocked for SUPERVISOR (403 SAFETY_AUTHORIZATION_REQUIRED), allowed for SAFETY_OFFICER
        const supResolveSafety = await fetch(`${baseUrl}/api/incidents/${inc005.id}/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${supToken}` },
          body: JSON.stringify({
            resolutionSummary:
              'Supervisor attempting to resolve SAFETY_CONCERN without safety:manage.',
          }),
        });
        assert.equal(supResolveSafety.status, 403);
        const supSafetyErr = (await supResolveSafety.json()) as { error: { code: string } };
        assert.equal(supSafetyErr.error.code, 'SAFETY_AUTHORIZATION_REQUIRED');

        const safetyResolve = await fetch(`${baseUrl}/api/incidents/${inc005.id}/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${safetyToken}` },
          body: JSON.stringify({
            resolutionSummary:
              'DEMO Safety Officer verified supplier datasheet addendum and cleared quarantine hold.',
          }),
        });
        assert.equal(safetyResolve.status, 200);
        assert.equal(((await safetyResolve.json()) as IncidentDetail).status, 'RESOLVED');

        // SUPERVISOR still blocked from closing SAFETY_CONCERN (403), SAFETY_OFFICER succeeds (200)
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc005.id}/close`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${supToken}` },
              body: JSON.stringify({}),
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc005.id}/close`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${safetyToken}` },
              body: JSON.stringify({ notes: 'Safety Officer closure verified.' }),
            })
          ).status,
          200,
        );

        // Technician restrictions: Tech 1 sees only own incidents (INC-VW-006, INC-VW-007), 403 on Tech 2's INC-VW-001, 403 on manage actions
        const tech1Inc = (await (
          await fetch(`${baseUrl}/api/incidents`, {
            headers: { Cookie: `bti_session=${tech1Token}` },
          })
        ).json()) as IncidentListResponse;
        assert.deepEqual(tech1Inc.items.map((i) => i.incidentCode).sort(), [
          'INC-VW-006',
          'INC-VW-007',
        ]);
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc001.id}`, {
              headers: { Cookie: `bti_session=${tech1Token}` },
            })
          ).status,
          403,
        );
        const inc009 = supInc.items.find((i) => i.incidentCode === 'INC-VW-009')!;
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc009.id}/acknowledge`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Cookie: `bti_session=${tech1Token}` },
              body: JSON.stringify({}),
            })
          ).status,
          403,
        );

        // Evidence access via incident: EVD-VW-010 linked to Tech 2's SES-VW-005 & INC-VW-003 -> Tech 2 200, Tech 1 403
        const inc003Evd = (await (
          await fetch(`${baseUrl}/api/evidence?incidentId=${inc001.id}`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as EvidenceListResponse;
        assert.equal(inc003Evd.total, 2);

        const evd010 = supEvd.items.find((e) => e.evidenceCode === 'EVD-VW-010')!;
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${evd010.id}/download`, {
              headers: { Cookie: `bti_session=${tech2Token}` },
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/evidence/${evd010.id}/download`, {
              headers: { Cookie: `bti_session=${tech1Token}` },
            })
          ).status,
          403,
        );

        // Tenant isolation: my-workspace sees 0 incidents and 404 on VoltWorks incident ID
        const opInc = (await (
          await fetch(`${baseUrl}/api/incidents`, {
            headers: { Cookie: `bti_session=${opAdminToken}` },
          })
        ).json()) as IncidentListResponse;
        assert.equal(opInc.total, 0);
        assert.equal(
          (
            await fetch(`${baseUrl}/api/incidents/${inc001.id}`, {
              headers: { Cookie: `bti_session=${opAdminToken}` },
            })
          ).status,
          404,
        );

        // Incident analytics: OPERATIONAL excludes DEMO (0), DEMO includes all 9
        const opIncAnalytics = (await (
          await fetch(`${baseUrl}/api/analytics/incidents`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as IncidentAnalyticsResponse;
        assert.equal(opIncAnalytics.totalIncidents, 0);
        assert.equal(opIncAnalytics.resolutionTimeStats.sampleSize, 0);
        assert.equal(opIncAnalytics.observationCoverage.totalObservations, 0);

        const demoIncAnalytics = (await (
          await fetch(`${baseUrl}/api/analytics/incidents?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as IncidentAnalyticsResponse;
        assert.equal(demoIncAnalytics.totalIncidents, 9);
        assert.equal(demoIncAnalytics.linkedToSessionCount, 9);
        assert.equal(demoIncAnalytics.linkedToObservationCount, 8);
        assert.equal(demoIncAnalytics.unlinkedFromObservationCount, 1);
        assert.deepEqual(demoIncAnalytics.observationCoverage, {
          totalObservations: 20,
          linkedObservationCount: 7,
          unlinkedObservationCount: 13,
        });
        assert.ok(demoIncAnalytics.resolutionTimeStats.sampleSize >= 4);

        // 9. D6 Comprehensive Analytics: Overview, Batteries (pack config), Procedures, Evidence, TimeSeries, Scopes, Filters, RBAC & Tenant Isolation
        assert.equal(
          (
            await fetch(`${baseUrl}/api/analytics/evidence?dataScope=DEMO`, {
              headers: { Cookie: `bti_session=${tech1Token}` },
            })
          ).status,
          403,
        );

        const demoOverview = (await (
          await fetch(`${baseUrl}/api/analytics/overview?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as AnalyticsOverviewResponse;
        assert.equal(demoOverview.batteries.totalBatteryPacks, 8);
        assert.equal(demoOverview.sessions.totalSessions, 12);
        assert.equal(demoOverview.incidents.totalIncidents, 9);
        assert.equal(demoOverview.procedures.totalProcedures, 5);
        assert.equal(demoOverview.evidence.totalEvidence, 25);
        assert.equal(demoOverview.evidence.activeCount, 24); // EVD-VW-025 archived in step 6 above
        assert.equal(demoOverview.evidence.archivedCount, 1);

        const demoBats = (await (
          await fetch(`${baseUrl}/api/analytics/batteries?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as BatteryAnalyticsResponse;
        assert.ok(demoBats.byChemistry.some((c) => c.key === 'Unspecified' && c.count === 1));
        assert.ok(
          demoBats.byPackConfiguration.some((c) => c.key === 'Unspecified' && c.count === 1),
        );

        const demoProcs = (await (
          await fetch(`${baseUrl}/api/analytics/procedures?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as ProcedureAnalyticsResponse;
        assert.equal(demoProcs.totalProcedures, 5);
        assert.equal(demoProcs.totalVersions, 7);
        assert.equal(
          demoProcs.proceduresByLatestStatus.find((s) => s.status === 'APPROVED')?.count,
          2,
        );
        assert.equal(
          demoProcs.proceduresByLatestStatus.find((s) => s.status === 'IN_REVIEW')?.count,
          1,
        );
        assert.equal(
          demoProcs.proceduresByLatestStatus.find((s) => s.status === 'DRAFT')?.count,
          1,
        );
        assert.equal(
          demoProcs.proceduresByLatestStatus.find((s) => s.status === 'REJECTED')?.count,
          1,
        );

        const demoEvdAnalytics = (await (
          await fetch(`${baseUrl}/api/analytics/evidence?dataScope=DEMO`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as EvidenceAnalyticsResponse;
        assert.equal(demoEvdAnalytics.totalEvidence, 25);
        assert.equal(demoEvdAnalytics.recordCoverage.batteryPacks.total, 8);
        assert.equal(demoEvdAnalytics.recordCoverage.teardownSessions.total, 12);
        assert.equal(demoEvdAnalytics.recordCoverage.incidents.total, 9);
        assert.equal(demoEvdAnalytics.recordCoverage.procedures.total, 5);
        assert.equal(demoEvdAnalytics.recordCoverage.procedures.withEvidence, 4);
        assert.equal(demoEvdAnalytics.recordCoverage.procedures.withoutEvidence, 1);

        const opEvdAnalytics = (await (
          await fetch(`${baseUrl}/api/analytics/evidence`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as EvidenceAnalyticsResponse;
        assert.equal(opEvdAnalytics.totalEvidence, 0);
        assert.equal(opEvdAnalytics.totalActiveAssociations, 0);

        const demoTs = (await (
          await fetch(`${baseUrl}/api/analytics/timeseries?dataScope=DEMO&granularity=day`, {
            headers: { Cookie: `bti_session=${supToken}` },
          })
        ).json()) as TimeSeriesAnalyticsResponse;
        assert.equal(
          demoTs.sessionsOverTime.reduce((sum, p) => sum + p.total, 0),
          12,
        );
        assert.equal(
          demoTs.incidentsOverTime.reduce((sum, p) => sum + p.total, 0),
          9,
        );

        // Tenant isolation across analytics: my-workspace sees 0 even under dataScope=ALL
        const opOrgOverview = (await (
          await fetch(`${baseUrl}/api/analytics/overview?dataScope=ALL`, {
            headers: { Cookie: `bti_session=${opAdminToken}` },
          })
        ).json()) as AnalyticsOverviewResponse;
        assert.equal(opOrgOverview.batteries.totalBatteryPacks, 0);
        assert.equal(opOrgOverview.sessions.totalSessions, 0);
        assert.equal(opOrgOverview.incidents.totalIncidents, 0);
        assert.equal(opOrgOverview.procedures.totalProcedures, 0);
        assert.equal(opOrgOverview.evidence.totalEvidence, 0);
      } finally {
        await new Promise<void>((res, rej) => server.close((e) => (e ? rej(e) : res())));
      }
    } finally {
      await harness.cleanup();
    }
  });

  it('preserves manual edits to existing DEMO records by default and refuses to modify operational records', async () => {
    const editedPack: BatteryPackSeedRecord = {
      ...DEMO_BATTERY_PACKS[0]!,
      organizationId: DEFAULT_DEMO_ORGANIZATION_ID,
      sourceReference: 'DEMO -- Manually edited by presenter before demo.',
    };

    const harness = await createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: DEFAULT_DEMO_ORGANIZATION_NAME,
          slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
          description:
            'Synthetic DEMO workspace for VoltWorks Battery Operations (battery refurbishment and recycling, Bengaluru, India). Contains synthetic demonstration records only.',
          status: 'ACTIVE',
          isDemo: true,
        },
      ],
      batteryPacks: [editedPack],
    });

    const opHarness = await createMockSeedHarness({
      organizations: [
        {
          id: DEFAULT_DEMO_ORGANIZATION_ID,
          name: 'Real Customer Org',
          slug: 'real-customer',
          description: null,
          status: 'ACTIVE',
          isDemo: false,
        },
      ],
    });

    try {
      const preserveRun = await seedDemoEnvironment(harness.client, {
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        evidenceRepository: harness.evidenceRepository,
        incidentRepository: harness.incidentRepository,
        evidenceStorage: harness.evidenceStorage,
        auditRepository: harness.auditRepository,
      });
      assert.equal(preserveRun.batteryPacks[0]!.action, 'PRESERVED');
      assert.equal(
        harness.batteryPacks.get(editedPack.id)!.sourceReference,
        'DEMO -- Manually edited by presenter before demo.',
      );

      const syncRun = await seedDemoEnvironment(harness.client, {
        updateExistingDemo: true,
        procedureRepository: harness.procedureRepository,
        sessionRepository: harness.sessionRepository,
        evidenceRepository: harness.evidenceRepository,
        incidentRepository: harness.incidentRepository,
        evidenceStorage: harness.evidenceStorage,
        auditRepository: harness.auditRepository,
      });
      assert.equal(syncRun.batteryPacks[0]!.action, 'UPDATED');
      assert.equal(
        harness.batteryPacks.get(editedPack.id)!.sourceReference,
        DEMO_BATTERY_PACKS[0]!.sourceReference,
      );

      await assert.rejects(
        () =>
          seedDemoEnvironment(opHarness.client, {
            procedureRepository: opHarness.procedureRepository,
            sessionRepository: opHarness.sessionRepository,
            evidenceRepository: opHarness.evidenceRepository,
            incidentRepository: opHarness.incidentRepository,
            evidenceStorage: opHarness.evidenceStorage,
            auditRepository: opHarness.auditRepository,
          }),
        /OPERATIONAL/,
      );
    } finally {
      await harness.cleanup();
      await opHarness.cleanup();
    }
  });
});
