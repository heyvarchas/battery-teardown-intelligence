import crypto from 'node:crypto';

import type {
  ContentOrigin,
  ProcedureDetail,
  ProcedureSourceReference,
  ProcedureStep,
  ProcedureVersion,
} from '@battery-teardown/shared';

export interface ProcedureHashPayload {
  procedureId: string;
  versionNumber: number;
  scope: string;
  steps: ProcedureStep[];
  sourceReferences: ProcedureSourceReference[];
  contentOrigin: ContentOrigin;
  isAiGenerated: boolean;
}

/**
 * Computes a deterministic SHA-256 hex digest over a procedure version's canonical payload.
 */
export function computeProcedureVersionHash(payload: ProcedureHashPayload): string {
  const canonical = JSON.stringify({
    procedureId: payload.procedureId,
    versionNumber: payload.versionNumber,
    scope: payload.scope,
    steps: payload.steps.map((s) => ({
      stepNumber: s.stepNumber,
      title: s.title,
      description: s.description,
      safetyNote: s.safetyNote ?? null,
    })),
    sourceReferences: payload.sourceReferences.map((r) => ({
      title: r.title,
      citation: r.citation,
      url: r.url ?? null,
    })),
    contentOrigin: payload.contentOrigin,
    isAiGenerated: payload.isAiGenerated,
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function hashesMatch(expectedHex: string, actualHex: string): boolean {
  if (expectedHex.length !== 64 || actualHex.length !== 64) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(actualHex, 'hex'));
  } catch {
    return false;
  }
}

export type IntegrityCheckResult = { ok: true } | { ok: false; reason: string };

/**
 * Verifies cryptographic and governance integrity of an approved procedure version.
 * Fails closed on any mismatch, missing approval identity, AI-generated flag, or archive status.
 */
export function verifyApprovedVersionIntegrity(
  procedure: Pick<ProcedureDetail, 'id' | 'isArchived'>,
  version: ProcedureVersion,
): IntegrityCheckResult {
  if (procedure.isArchived) {
    return { ok: false, reason: 'Procedure is archived.' };
  }

  if (version.status !== 'APPROVED') {
    return { ok: false, reason: `Version status is ${version.status}, expected APPROVED.` };
  }

  if (version.isAiGenerated || version.contentOrigin === 'AI_ASSISTED') {
    return { ok: false, reason: 'AI-generated content is prohibited in approved procedures.' };
  }

  if (!version.approvedAt || !version.approvedBy) {
    return { ok: false, reason: 'Approved version is missing approval timestamp or identity.' };
  }

  if (version.approvedBy.id === version.author.id) {
    return {
      ok: false,
      reason: 'Approval violates separation of duties (author matches approver).',
    };
  }

  if (version.submittedBy && version.approvedBy.id === version.submittedBy.id) {
    return {
      ok: false,
      reason: 'Approval violates separation of duties (submitter matches approver).',
    };
  }

  const expectedHash = computeProcedureVersionHash({
    procedureId: procedure.id,
    versionNumber: version.versionNumber,
    scope: version.scope,
    steps: version.steps,
    sourceReferences: version.sourceReferences,
    contentOrigin: version.contentOrigin,
    isAiGenerated: version.isAiGenerated,
  });

  if (!hashesMatch(expectedHash, version.contentHash)) {
    return { ok: false, reason: 'Stored content hash does not match computed SHA-256 digest.' };
  }

  const approvalReview = version.reviews.find((r) => r.decision === 'APPROVED');
  if (!approvalReview) {
    return { ok: false, reason: 'Approved version is missing a corresponding approval review.' };
  }

  if (!hashesMatch(expectedHash, approvalReview.verifiedContentHash)) {
    return {
      ok: false,
      reason: 'Approval review digest does not match current version content digest.',
    };
  }

  return { ok: true };
}

export function verifyVersionHashIntegrity(version: ProcedureVersion): boolean {
  const expectedHash = computeProcedureVersionHash({
    procedureId: version.procedureId,
    versionNumber: version.versionNumber,
    scope: version.scope,
    steps: version.steps,
    sourceReferences: version.sourceReferences,
    contentOrigin: version.contentOrigin,
    isAiGenerated: version.isAiGenerated,
  });
  return hashesMatch(expectedHash, version.contentHash);
}
