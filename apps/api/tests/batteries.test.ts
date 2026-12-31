import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import type { AuthSessionResponse, BatteryPack } from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

describe('Battery Catalogue API (/api/batteries) with Auth & RBAC', () => {
  const authRepository = new InMemoryAuthRepository();
  const organizationRepository = new InMemoryOrganizationRepository(authRepository);
  const auditRepository = new InMemoryAuditRepository(authRepository);
  const batteryRepository = new InMemoryBatteryRepository();
  const app = createApp({
    batteryRepository,
    authRepository,
    organizationRepository,
    auditRepository,
    authSecret: 'test-battery-suite-secret-at-least-32-characters',
  });

  let baseUrl = '';
  let closeServer: () => Promise<void>;
  let adminCookie = '';
  let adminUserId = '';
  let technicianCookie = '';

  before(async () => {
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

    // First user bootstraps as ADMINISTRATOR (has batteries:read + batteries:write)
    const adminReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@example.com',
        displayName: 'Lead Admin',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(adminReg.status, 201);
    adminCookie = extractSessionCookie(adminReg.headers.get('set-cookie'));
    const adminBody = (await adminReg.json()) as AuthSessionResponse;
    adminUserId = adminBody.user.id;

    // Second user registers as TECHNICIAN (has batteries:read only)
    const techReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'tech@example.com',
        displayName: 'Lab Technician',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(techReg.status, 201);
    technicianCookie = extractSessionCookie(techReg.headers.get('set-cookie'));
  });

  after(async () => {
    await closeServer();
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${baseUrl}/api/batteries`);
    assert.equal(res.status, 401);
  });

  it('allows technicians to read batteries but blocks writes with 403', async () => {
    const listRes = await fetch(`${baseUrl}/api/batteries`, {
      headers: { Cookie: technicianCookie },
    });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as { items: BatteryPack[]; total: number };
    assert.deepEqual(listBody, { items: [], total: 0 });

    const createAttempt = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: technicianCookie,
      },
      body: JSON.stringify({
        manufacturer: 'DEMO -- Unauthorized',
        modelName: 'DEMO Pack',
        isDemo: true,
      }),
    });
    assert.equal(createAttempt.status, 403);
  });

  it('validates POST payloads and returns field-level Zod errors', async () => {
    const res = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        manufacturer: '   ',
        modelName: 'Pack-1',
        nominalVoltageV: -10,
      }),
    });

    assert.equal(res.status, 400);
    const body = (await res.json()) as {
      error: { code: string; details?: { field?: string; message: string }[] };
    };
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(body.error.details?.some((d) => d.field === 'manufacturer'));
    assert.ok(body.error.details?.some((d) => d.field === 'nominalVoltageV'));
  });

  it('supports full CRUD with acting-user tracking and audit logs', async () => {
    const createRes = await fetch(`${baseUrl}/api/batteries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        manufacturer: 'DEMO -- Meridian Mobility',
        modelName: 'DEMO Pack-A',
        chemistry: 'LFP (DEMO)',
        packConfiguration: 'DEMO 100S1P',
        nominalVoltageV: 320,
        capacityAh: 150,
        energyCapacityKwh: 48,
        sourceReference: 'DEMO -- Synthetic test record',
        isDemo: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as BatteryPack;
    assert.equal(created.createdById, adminUserId);
    assert.equal(created.updatedById, adminUserId);

    const searchRes = await fetch(`${baseUrl}/api/batteries?search=meridian`, {
      headers: { Cookie: technicianCookie },
    });
    assert.equal(searchRes.status, 200);
    const searchBody = (await searchRes.json()) as { items: BatteryPack[]; total: number };
    assert.equal(searchBody.total, 1);

    const patchRes = await fetch(`${baseUrl}/api/batteries/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ nominalVoltageV: 335.5, packConfiguration: null }),
    });
    assert.equal(patchRes.status, 200);
    const updated = (await patchRes.json()) as BatteryPack;
    assert.equal(updated.nominalVoltageV, 335.5);
    assert.equal(updated.packConfiguration, null);

    const deleteRes = await fetch(`${baseUrl}/api/batteries/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(deleteRes.status, 204);

    const afterDeleteRes = await fetch(`${baseUrl}/api/batteries/${created.id}`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(afterDeleteRes.status, 404);

    // Verify audit logs recorded acting user for create, update, and delete
    const batteryActions = auditRepository.entries
      .filter((e) => e.resourceType === 'battery_pack' && e.actorUserId === adminUserId)
      .map((e) => e.action);
    assert.ok(batteryActions.includes('battery.created'));
    assert.ok(batteryActions.includes('battery.updated'));
    assert.ok(batteryActions.includes('battery.deleted'));
  });
});
