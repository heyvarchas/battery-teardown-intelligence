import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import type {
  AuthSessionResponse,
  BatteryPack,
  EvidenceDetail,
  EvidenceHistoryResponse,
  EvidenceListResponse,
  IncidentDetail,
  ProcedureDetail,
  SessionObservation,
  TeardownSessionDetail,
} from '@battery-teardown/shared';

import { createApp } from '../src/app.js';
import { InvalidStorageKeyError, LocalEvidenceStorage } from '../src/storage/evidenceStorage.js';
import { InMemoryEvidenceRepository } from './helpers/inMemoryEvidenceRepository.js';
import { InMemoryIncidentRepository } from './helpers/inMemoryIncidentRepository.js';
import { InMemoryNotificationRepository } from './helpers/inMemoryNotificationRepository.js';
import { InMemoryProcedureRepository } from './helpers/inMemoryProcedureRepository.js';
import { InMemorySessionRepository } from './helpers/inMemorySessionRepository.js';
import {
  extractSessionCookie,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryBatteryRepository,
  InMemoryOrganizationRepository,
} from './helpers/inMemoryStores.js';

// Valid minimal 1x1 PNG binary
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
);
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');

function buildMultipart(
  fields: Record<string, string>,
  file?: { filename: string; contentType: string; content: Buffer },
): { body: Buffer; contentType: string } {
  const boundary = `----BtiTestBoundary${crypto.randomBytes(8).toString('hex')}`;
  const chunks: Buffer[] = [];

  for (const [key, val] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${val}\r\n`,
        'utf8',
      ),
    );
  }

  if (file) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf8',
      ),
    );
    chunks.push(file.content);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('Evidence & Media Management: Streaming Storage, Signature Checks, Isolation, SHA-256 Integrity & Audit', () => {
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
  const notificationRepository = new InMemoryNotificationRepository(authRepository);

  let tempStorageDir = '';
  let storage!: LocalEvidenceStorage;
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  let adminCookie = '';
  let supervisorCookie = '';
  let authorCookie = '';
  let reviewerCookie = '';
  let tech1Cookie = '';
  let tech2Cookie = '';

  let tech1Id = '';
  let batteryId = '';
  let approvedProcId = '';
  let approvedV1Id = '';
  let draftV2Id = '';
  let sessionId = '';
  let observationId = '';
  let incidentId = '';

  before(async () => {
    tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bti-evidence-test-'));
    storage = new LocalEvidenceStorage(tempStorageDir);

    const app = createApp({
      batteryRepository,
      authRepository,
      organizationRepository,
      auditRepository,
      procedureRepository,
      sessionRepository,
      incidentRepository,
      evidenceRepository,
      notificationRepository,
      evidenceStorage: storage,
      maxEvidenceUploadBytes: 2048,
      authSecret: 'test-evidence-secret-at-least-32-characters-long',
    });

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

    async function register(email: string, displayName: string) {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, displayName, password: 'StrongPassword2026!' }),
      });
      assert.equal(res.status, 201);
      const cookie = extractSessionCookie(res.headers.get('set-cookie'));
      const body = (await res.json()) as AuthSessionResponse;
      return { cookie, userId: body.user.id };
    }

    const admin = await register('evd-admin@example.com', 'Evidence Admin');
    adminCookie = admin.cookie;
    const supervisor = await register('evd-sup@example.com', 'Evidence Supervisor');
    supervisorCookie = supervisor.cookie;
    const author = await register('evd-author@example.com', 'Evidence Author');
    authorCookie = author.cookie;
    const reviewer = await register('evd-rev@example.com', 'Evidence Reviewer');
    reviewerCookie = reviewer.cookie;
    const tech1 = await register('evd-tech1@example.com', 'Technician One');
    tech1Cookie = tech1.cookie;
    tech1Id = tech1.userId;
    const tech2 = await register('evd-tech2@example.com', 'Technician Two');
    tech2Cookie = tech2.cookie;

    for (const [uid, roles] of [
      [supervisor.userId, ['SUPERVISOR']],
      [author.userId, ['AUTHOR']],
      [reviewer.userId, ['REVIEWER']],
    ] as const) {
      assert.equal(
        (
          await fetch(`${baseUrl}/api/admin/users/${uid}/roles`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
            body: JSON.stringify({ roles }),
          })
        ).status,
        200,
      );
    }

    // Create DEMO battery pack, approved v1 + draft v2 procedure, active session + observation, and incident
    batteryId = (
      (await (
        await fetch(`${baseUrl}/api/batteries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
          body: JSON.stringify({
            manufacturer: 'DEMO Corp',
            modelName: 'DEMO-EVD-PACK',
            chemistry: 'LFP',
            isDemo: true,
          }),
        })
      ).json()) as BatteryPack
    ).id;

    const proc = (await (
      await fetch(`${baseUrl}/api/procedures`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
        body: JSON.stringify({
          code: 'DEMO-EVD-PROC',
          title: 'DEMO Evidence Procedure',
          batteryPackId: batteryId,
          isDemo: true,
          scope: 'DEMO scope.',
          steps: [
            { stepNumber: 1, title: 'DEMO Step', description: 'DEMO step.', safetyNote: null },
          ],
          sourceReferences: [{ title: 'DEMO Ref', citation: 'DEMO-EVD-1', url: null }],
          contentOrigin: 'DEMO_SYNTHETIC',
        }),
      })
    ).json()) as ProcedureDetail;
    approvedProcId = proc.id;
    approvedV1Id = proc.latestVersion!.id;

    await fetch(`${baseUrl}/api/procedures/${approvedProcId}/versions/${approvedV1Id}/submit`, {
      method: 'POST',
      headers: { Cookie: authorCookie },
    });
    await fetch(`${baseUrl}/api/procedures/${approvedProcId}/versions/${approvedV1Id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: reviewerCookie },
      body: JSON.stringify({ decision: 'APPROVED', comments: 'Approved v1.' }),
    });

    const procV2 = (await (
      await fetch(`${baseUrl}/api/procedures/${approvedProcId}/versions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
        body: JSON.stringify({
          scope: 'DEMO v2 draft scope.',
          steps: [
            { stepNumber: 1, title: 'DEMO v2', description: 'DEMO v2 step.', safetyNote: null },
          ],
          sourceReferences: [{ title: 'DEMO Ref v2', citation: 'DEMO-EVD-2', url: null }],
          contentOrigin: 'DEMO_SYNTHETIC',
        }),
      })
    ).json()) as ProcedureDetail;
    draftV2Id = procV2.latestVersion!.id;

    sessionId = (
      (await (
        await fetch(`${baseUrl}/api/sessions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
          body: JSON.stringify({
            sessionCode: 'DEMO-EVD-SES-1',
            batteryPackId: batteryId,
            procedureVersionId: approvedV1Id,
            assignedOperatorId: tech1Id,
            isDemo: true,
          }),
        })
      ).json()) as TeardownSessionDetail
    ).id;

    await fetch(`${baseUrl}/api/sessions/${sessionId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({}),
    });

    observationId = (
      (await (
        await fetch(`${baseUrl}/api/sessions/${sessionId}/observations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
          body: JSON.stringify({
            observationType: 'ANOMALY',
            description: 'DEMO intake photo observation.',
          }),
        })
      ).json()) as SessionObservation
    ).id;

    incidentId = (
      (await (
        await fetch(`${baseUrl}/api/incidents/from-observation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
          body: JSON.stringify({
            sessionId,
            observationId,
            incidentCode: 'DEMO-EVD-INC-1',
            title: 'DEMO Evidence Incident',
            classification: 'ANOMALY',
            severity: 'MEDIUM',
            isDemo: true,
          }),
        })
      ).json()) as IncidentDetail
    ).id;
  });

  after(async () => {
    await closeServer();
    if (tempStorageDir) {
      await fsp.rm(tempStorageDir, { recursive: true, force: true });
    }
  });

  it('blocks path traversal on storage keys and sanitizes untrusted upload filenames', () => {
    for (const badKey of [
      '../../etc/passwd',
      '2026/12/../../secret.txt',
      '..\\evil.png',
      '/etc/passwd',
      '2026/12/00000000-0000-4000-8000-000000000000.png\0.txt',
    ]) {
      assert.throws(() => storage.resolveSafePath(badKey), InvalidStorageKeyError);
    }
  });

  it('rejects unsupported MIME types, spoofed file signatures, script payloads, and oversized files', async () => {
    // 1. Unauthenticated upload rejected
    const mpValid = buildMultipart(
      { category: 'TEARDOWN_PHOTO', isDemo: 'true' },
      { filename: 'photo.png', contentType: 'image/png', content: VALID_PNG },
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence`, {
          method: 'POST',
          headers: { 'Content-Type': mpValid.contentType },
          body: mpValid.body,
        })
      ).status,
      401,
    );

    // 2. Pure Reviewer cannot upload evidence (403)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence`, {
          method: 'POST',
          headers: { 'Content-Type': mpValid.contentType, Cookie: reviewerCookie },
          body: mpValid.body,
        })
      ).status,
      403,
    );

    // 3. SVG rejected (415)
    const mpSvg = buildMultipart(
      { category: 'OTHER', isDemo: 'true' },
      {
        filename: 'xss.svg',
        contentType: 'image/svg+xml',
        content: Buffer.from('<svg onload="alert(1)"></svg>'),
      },
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence`, {
          method: 'POST',
          headers: { 'Content-Type': mpSvg.contentType, Cookie: supervisorCookie },
          body: mpSvg.body,
        })
      ).status,
      415,
    );

    // 4. HTML spoofed as image/png rejected by magic-byte check (415)
    const mpSpoofPng = buildMultipart(
      { category: 'BATTERY_PHOTO', isDemo: 'true' },
      {
        filename: 'fake.png',
        contentType: 'image/png',
        content: Buffer.from('<html><script>alert(1)</script></html>'),
      },
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence`, {
          method: 'POST',
          headers: { 'Content-Type': mpSpoofPng.contentType, Cookie: supervisorCookie },
          body: mpSpoofPng.body,
        })
      ).status,
      415,
    );

    // 5. ELF binary disguised as text/plain rejected (415)
    const mpElf = buildMultipart(
      { category: 'INSPECTION_DOCUMENT', isDemo: 'true' },
      {
        filename: 'report.txt',
        contentType: 'text/plain',
        content: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]),
      },
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence`, {
          method: 'POST',
          headers: { 'Content-Type': mpElf.contentType, Cookie: supervisorCookie },
          body: mpElf.body,
        })
      ).status,
      415,
    );

    // 6. Oversized upload (> 2048 bytes limit) rejected with 413
    const hugePng = Buffer.concat([VALID_PNG, Buffer.alloc(3000, 0x41)]);
    const mpTooBig = buildMultipart(
      { category: 'TEARDOWN_PHOTO', isDemo: 'true' },
      { filename: 'huge.png', contentType: 'image/png', content: hugePng },
    );
    const bigRes = await fetch(`${baseUrl}/api/evidence`, {
      method: 'POST',
      headers: { 'Content-Type': mpTooBig.contentType, Cookie: supervisorCookie },
      body: mpTooBig.body,
    });
    assert.equal(bigRes.status, 413);
  });

  it('supports streaming upload/download, cross-user isolation, relational associations, removal, archival, and fail-closed SHA-256 tamper detection', async () => {
    // 1. Tech 1 uploads a PNG with a malicious path-traversal filename linked to Tech 1's session
    const mp1 = buildMultipart(
      {
        evidenceCode: 'DEMO-EVD-001',
        category: 'TEARDOWN_PHOTO',
        description: 'DEMO intake photo for session 1',
        isDemo: 'true',
        targetType: 'TEARDOWN_SESSION',
        targetId: sessionId,
      },
      { filename: '../../../etc/passwd-intake.png', contentType: 'image/png', content: VALID_PNG },
    );
    const uploadRes = await fetch(`${baseUrl}/api/evidence`, {
      method: 'POST',
      headers: { 'Content-Type': mp1.contentType, Cookie: tech1Cookie },
      body: mp1.body,
    });
    assert.equal(uploadRes.status, 201);
    const uploadRaw = await uploadRes.text();
    assert.equal(uploadRaw.includes('storageKey'), false, 'Must never expose internal storageKey');
    assert.equal(uploadRaw.includes(tempStorageDir), false, 'Must never expose filesystem path');

    const evd = JSON.parse(uploadRaw) as EvidenceDetail;
    const expectedHash = crypto.createHash('sha256').update(VALID_PNG).digest('hex');
    assert.equal(evd.originalFilename, 'passwd-intake.png');
    assert.equal(evd.sha256Hash, expectedHash);
    assert.equal(evd.mimeType, 'image/png');
    assert.equal(evd.fileSizeBytes, VALID_PNG.length);
    assert.equal(evd.isPreviewableImage, true);
    assert.equal(evd.associations.length, 1);

    // 2. Cross-user isolation: Tech 2 CANNOT see, read, download, or inspect Tech 1's session evidence
    const tech2List = (await (
      await fetch(`${baseUrl}/api/evidence`, { headers: { Cookie: tech2Cookie } })
    ).json()) as EvidenceListResponse;
    assert.equal(
      tech2List.items.some((i) => i.id === evd.id),
      false,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/evidence/${evd.id}`, { headers: { Cookie: tech2Cookie } }))
        .status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${evd.id}/download`, {
          headers: { Cookie: tech2Cookie },
        })
      ).status,
      403,
    );

    // 3. Tech 1 downloads verified file (attachment by default; inline allowed for safe PNG)
    const dlRes = await fetch(`${baseUrl}/api/evidence/${evd.id}/download`, {
      headers: { Cookie: tech1Cookie },
    });
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get('content-disposition') ?? '', /^attachment;/);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(dlRes.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    assert.equal(dlBuf.equals(VALID_PNG), true);

    const inlineRes = await fetch(`${baseUrl}/api/evidence/${evd.id}/download?disposition=inline`, {
      headers: { Cookie: tech1Cookie },
    });
    assert.equal(inlineRes.status, 200);
    assert.match(inlineRes.headers.get('content-disposition') ?? '', /^inline;/);

    // 4. Tech 1 associates with Incident and Observation, but CANNOT associate with Battery Pack (needs batteries:write)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${evd.id}/associations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
          body: JSON.stringify({ targetType: 'BATTERY_PACK', targetId: batteryId }),
        })
      ).status,
      403,
    );

    const linkIncRes = await fetch(`${baseUrl}/api/evidence/${evd.id}/associations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
      body: JSON.stringify({ targetType: 'INCIDENT', targetId: incidentId }),
    });
    assert.equal(linkIncRes.status, 201);
    const linked = (await linkIncRes.json()) as EvidenceDetail;
    assert.equal(linked.associations.length, 2);

    // 5. Remove association WITHOUT deleting underlying evidence
    const incAssoc = linked.associations.find((a) => a.targetType === 'INCIDENT')!;
    const removeAssocRes = await fetch(
      `${baseUrl}/api/evidence/${evd.id}/associations/${incAssoc.id}`,
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
        body: JSON.stringify({ reason: 'Unlinked from incident; kept on session' }),
      },
    );
    assert.equal(removeAssocRes.status, 200);
    const afterRemove = (await removeAssocRes.json()) as EvidenceDetail;
    assert.equal(afterRemove.associations.length, 1);

    // Underlying file still exists and downloads cleanly!
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${evd.id}/download`, {
          headers: { Cookie: supervisorCookie },
        })
      ).status,
      200,
    );

    // 6. Procedure reference restrictions: Supervisor cannot attach to ProcedureVersion; Author cannot attach to APPROVED v1, CAN attach to DRAFT v2
    const mpPdf = buildMultipart(
      {
        evidenceCode: 'DEMO-EVD-PDF-1',
        category: 'PROCEDURE_REFERENCE',
        isDemo: 'true',
        targetType: 'PROCEDURE_VERSION',
        targetId: draftV2Id,
      },
      { filename: 'reference.pdf', contentType: 'application/pdf', content: VALID_PDF },
    );
    // Supervisor rejected on procedure_version upload (needs procedures:draft_write)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence`, {
          method: 'POST',
          headers: { 'Content-Type': mpPdf.contentType, Cookie: supervisorCookie },
          body: mpPdf.body,
        })
      ).status,
      403,
    );
    // Author succeeds on DRAFT v2
    const pdfRes = await fetch(`${baseUrl}/api/evidence`, {
      method: 'POST',
      headers: { 'Content-Type': mpPdf.contentType, Cookie: authorCookie },
      body: mpPdf.body,
    });
    assert.equal(pdfRes.status, 201);
    const pdfEvd = (await pdfRes.json()) as EvidenceDetail;
    // PDF ALWAYS uses attachment even if ?disposition=inline is requested
    const pdfDl = await fetch(`${baseUrl}/api/evidence/${pdfEvd.id}/download?disposition=inline`, {
      headers: { Cookie: authorCookie },
    });
    assert.equal(pdfDl.status, 200);
    assert.match(pdfDl.headers.get('content-disposition') ?? '', /^attachment;/);
    // Tech 1 cannot see evidence linked ONLY to a DRAFT procedure version (403)
    assert.equal(
      (await fetch(`${baseUrl}/api/evidence/${pdfEvd.id}`, { headers: { Cookie: tech1Cookie } }))
        .status,
      403,
    );
    // Author cannot attach to immutable APPROVED v1 (409)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${pdfEvd.id}/associations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
          body: JSON.stringify({ targetType: 'PROCEDURE_VERSION', targetId: approvedV1Id }),
        })
      ).status,
      409,
    );

    // 7. No DELETE /api/evidence/:id endpoint; Technician cannot archive; Supervisor archives cleanly
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${evd.id}`, {
          method: 'DELETE',
          headers: { Cookie: adminCookie },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${evd.id}/archive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: tech1Cookie },
          body: JSON.stringify({ reason: 'Technician attempting archive' }),
        })
      ).status,
      403,
    );
    const archRes = await fetch(`${baseUrl}/api/evidence/${evd.id}/archive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
      body: JSON.stringify({ reason: 'Archived after retention verification.' }),
    });
    assert.equal(archRes.status, 200);
    assert.equal(((await archRes.json()) as EvidenceDetail).storageStatus, 'ARCHIVED');

    // Archived evidence rejects new associations (409)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/evidence/${evd.id}/associations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: supervisorCookie },
          body: JSON.stringify({ targetType: 'BATTERY_PACK', targetId: batteryId }),
        })
      ).status,
      409,
    );

    // 8. Fail-closed SHA-256 tamper detection & missing file handling
    const storedRec = evidenceRepository.records.get(evd.id)!;
    const diskPath = storage.resolveSafePath(storedRec.storageKey);
    await fsp.writeFile(diskPath, Buffer.concat([VALID_PNG, Buffer.from('TAMPERED')]));

    const tamperedDl = await fetch(`${baseUrl}/api/evidence/${evd.id}/download`, {
      headers: { Cookie: supervisorCookie },
    });
    assert.equal(tamperedDl.status, 500);
    assert.equal(
      ((await tamperedDl.json()) as { error: { code: string } }).error.code,
      'INTEGRITY_CHECK_FAILED',
    );

    // Delete file from disk -> also fails closed with 500 INTEGRITY_CHECK_FAILED
    await fsp.unlink(diskPath);
    const missingDl = await fetch(`${baseUrl}/api/evidence/${evd.id}/download`, {
      headers: { Cookie: supervisorCookie },
    });
    assert.equal(missingDl.status, 500);

    // 9. History & AuditLog preserved all actions
    const hist = (await (
      await fetch(`${baseUrl}/api/evidence/${evd.id}/history`, {
        headers: { Cookie: supervisorCookie },
      })
    ).json()) as EvidenceHistoryResponse;
    assert.ok(hist.events.some((e) => e.eventType === 'UPLOADED'));
    assert.ok(hist.events.some((e) => e.eventType === 'DOWNLOADED'));
    assert.ok(hist.events.some((e) => e.eventType === 'ASSOCIATION_REMOVED'));
    assert.ok(hist.events.some((e) => e.eventType === 'ARCHIVED'));
    assert.ok(hist.events.some((e) => e.eventType === 'INTEGRITY_FAILURE'));
    assert.equal(hist.associations.length, 2); // Both active & removed preserved in history!

    const auditActions = new Set(auditRepository.entries.map((e) => e.action));
    for (const expected of [
      'evidence.uploaded',
      'evidence.downloaded',
      'evidence.associated',
      'evidence.association_removed',
      'evidence.archived',
      'evidence.integrity_failure',
    ]) {
      assert.ok(auditActions.has(expected), `Missing audit action ${expected}`);
    }
  });
});
