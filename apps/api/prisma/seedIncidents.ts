import {
  acknowledgeIncidentSchema,
  assignIncidentSchema,
  closeIncidentSchema,
  createIncidentFromObservationSchema,
  createIncidentNoteSchema,
  createIncidentSchema,
  hasPermission,
  isObservationEligibleForIncident,
  reopenIncidentSchema,
  resolveIncidentSchema,
  updateIncidentStatusSchema,
  type IncidentClassification,
  type IncidentNoteType,
  type IncidentSeverity,
  type IncidentStatus,
  type Role,
} from '@battery-teardown/shared';

import type { AuditRepository } from '../src/repositories/authRepository.js';
import type { EvidenceRepository } from '../src/repositories/evidenceRepository.js';
import type { IncidentRepository } from '../src/repositories/incidentRepository.js';
import type { SessionRepository } from '../src/repositories/sessionRepository.js';
import type { NotificationService } from '../src/services/notificationService.js';
import type { OperationsUserKey } from './seedSessions.js';

export type SafetyUserKey = 'SAFETY_OFFICER';
export type IncidentActorKey = OperationsUserKey | SafetyUserKey;
export type IncidentManagerKey = 'SUPERVISOR' | 'SAFETY_OFFICER';

export interface DemoSafetyUserSpec {
  key: SafetyUserKey;
  id: string;
  email: string;
  displayName: string;
  role: Extract<Role, 'SAFETY_OFFICER'>;
}

/**
 * Minimal non-privileged, login-disabled synthetic DEMO Safety Officer identity
 * scoped strictly to VoltWorks Battery Operations (voltworks-demo).
 *
 * Required because:
 * - Resolving and closing SAFETY_CONCERN incidents enforces the `safety:manage`
 *   permission, which SUPERVISOR and TECHNICIAN do not hold.
 * - Never modifies existing real users or creates platform administrators.
 */
export const DEMO_SAFETY_USERS: readonly DemoSafetyUserSpec[] = [
  {
    key: 'SAFETY_OFFICER',
    id: '22222222-2222-4222-8222-222222222207',
    email: 'demo.safety@voltworks-demo.example',
    displayName: 'DEMO Safety Officer -- VoltWorks Governance',
    role: 'SAFETY_OFFICER',
  },
];

const ACTOR_ROLES: Record<IncidentActorKey, Role[]> = {
  SUPERVISOR: ['SUPERVISOR'],
  SAFETY_OFFICER: ['SAFETY_OFFICER'],
  TECH_1: ['TECHNICIAN'],
  TECH_2: ['TECHNICIAN'],
  TECH_3: ['TECHNICIAN'],
};

export type IncidentTimelineAction =
  | {
      type: 'ACKNOWLEDGE';
      atIso: string;
      actor: IncidentManagerKey;
      notes: string | null;
    }
  | {
      type: 'ASSIGN';
      atIso: string;
      actor: IncidentManagerKey;
      investigator: IncidentManagerKey;
      notes: string | null;
    }
  | {
      type: 'START_INVESTIGATION';
      atIso: string;
      actor: IncidentManagerKey;
      notes: string | null;
    }
  | {
      type: 'NOTE';
      atIso: string;
      actor: IncidentManagerKey;
      noteType: IncidentNoteType;
      description: string;
      metadata: Record<string, unknown> | null;
    }
  | {
      type: 'RESOLVE';
      atIso: string;
      actor: IncidentManagerKey;
      resolutionSummary: string;
    }
  | {
      type: 'CLOSE';
      atIso: string;
      actor: IncidentManagerKey;
      notes: string | null;
    }
  | {
      type: 'REOPEN';
      atIso: string;
      actor: IncidentManagerKey;
      reason: string;
    };

export interface DemoIncidentSpec {
  incidentCode: string;
  title: string;
  description: string;
  classification: IncidentClassification;
  severity: IncidentSeverity;
  reporter: IncidentActorKey;
  createdAtIso: string;
  sessionCode: string | null;
  observationIndex: number | null;
  batteryPackId: string | null;
  duplicateOverride?: {
    allowDuplicate: true;
    duplicateJustification: string;
  };
  expectedFinalStatus: IncidentStatus;
  timeline: readonly IncidentTimelineAction[];
  evidenceLinks: readonly {
    evidenceCode: string;
    actor: IncidentManagerKey;
    atIso: string;
  }[];
}

/**
 * Nine synthetic DEMO incidents for VoltWorks Battery Operations (Phase D5):
 *
 * Classifications (all 6 covered):
 * - ANOMALY (2): INC-VW-001, INC-VW-006
 * - PROCESS_DEVIATION (2): INC-VW-002, INC-VW-008
 * - EQUIPMENT_FAILURE (1): INC-VW-003
 * - DATA_INTEGRITY (1): INC-VW-004
 * - SAFETY_CONCERN (2): INC-VW-005, INC-VW-007
 * - OTHER (1): INC-VW-009
 *
 * Severities (all 4 covered, realistic non-inflated distribution):
 * - LOW (2): INC-VW-001, INC-VW-009
 * - MEDIUM (4): INC-VW-002, INC-VW-003, INC-VW-006, INC-VW-008
 * - HIGH (2): INC-VW-004, INC-VW-007
 * - CRITICAL (1): INC-VW-005 (administrative documentation quarantine-hold escalation)
 *
 * Statuses (all 5 covered):
 * - OPEN (1): INC-VW-009
 * - ACKNOWLEDGED (2): INC-VW-004, INC-VW-008
 * - UNDER_INVESTIGATION (2): INC-VW-005 (duplicate override + reassignment), INC-VW-006 (reopened)
 * - RESOLVED (2): INC-VW-002, INC-VW-003
 * - CLOSED (2): INC-VW-001, INC-VW-007 (SAFETY_CONCERN resolved & closed by SAFETY_OFFICER)
 *
 * All descriptions are strictly synthetic administrative, documentation, traceability,
 * or workstation-equipment records. No physical battery failures, electrical hazards,
 * injuries, or safety conclusions are fabricated.
 */
export const DEMO_INCIDENTS: readonly DemoIncidentSpec[] = [
  // 1. INC-VW-001 -- ANOMALY | LOW | CLOSED (from SES-VW-002 obs#0)
  {
    incidentCode: 'INC-VW-001',
    title: 'DEMO -- Smudged exterior traceability barcode on Deccan Pack batch dossier',
    description:
      'DEMO incident record: Synthetic dossier unit VW-2W-014 arrived with a partially smudged exterior barcode tag (DEMO-VW-LBL-014) during SES-VW-002 visual inspection documentation. Serial string required manual dispatch-sheet cross-check and replacement tag issuance.',
    classification: 'ANOMALY',
    severity: 'LOW',
    reporter: 'TECH_2',
    createdAtIso: '2026-12-20T05:32:00.000Z',
    sessionCode: 'SES-VW-002',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111104',
    expectedFinalStatus: 'CLOSED',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-20T05:45:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO triage: Logged label legibility anomaly for traceability verification.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-20T05:48:00.000Z',
        actor: 'SUPERVISOR',
        investigator: 'SUPERVISOR',
        notes: 'DEMO self-assignment for low-severity label replacement review.',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-20T06:05:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO review: Comparing smudged label placard with lot dispatch sheet VW-LOT-204.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-20T06:30:00.000Z',
        actor: 'SUPERVISOR',
        noteType: 'EVIDENCE_REFERENCE',
        description:
          'DEMO note: Cross-referenced visual placard EVD-VW-007 and completed inspection record EVD-VW-016. Replacement synthetic tag verified against dispatch ledger.',
        metadata: { evidenceCodes: ['EVD-VW-007', 'EVD-VW-016'] },
      },
      {
        type: 'NOTE',
        atIso: '2026-12-20T07:00:00.000Z',
        actor: 'SUPERVISOR',
        noteType: 'OTHER',
        description:
          'DEMO administrative archive note: Added synthetic lot VW-LOT-204 tag reprint reference to monthly documentation audit binder.',
        metadata: null,
      },
      {
        type: 'RESOLVE',
        atIso: '2026-12-20T07:32:00.000Z',
        actor: 'SUPERVISOR',
        resolutionSummary:
          'DEMO resolution: Serial traceability string verified against printed dispatch register VW-LOT-204, replacement synthetic barcode affixed, and inspection record EVD-VW-016 finalized without further discrepancies.',
      },
      {
        type: 'CLOSE',
        atIso: '2026-12-20T08:15:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO closure: Documentation reconciliation complete and archived.',
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-007', actor: 'SUPERVISOR', atIso: '2026-12-20T06:28:00.000Z' },
      { evidenceCode: 'EVD-VW-016', actor: 'SUPERVISOR', atIso: '2026-12-20T06:29:00.000Z' },
    ],
  },

  // 2. INC-VW-002 -- PROCESS_DEVIATION | MEDIUM | RESOLVED (from SES-VW-003 obs#0)
  {
    incidentCode: 'INC-VW-002',
    title: 'DEMO -- Missing originating hub dispatch code on intake transfer slip',
    description:
      'DEMO incident record: Section 2 originating hub dispatch code was omitted on incoming synthetic transfer slip VW-CON-2026-109 during SES-VW-003 intake documentation for Northstar Pack-B, departing from PROC-VW-001 v2 completeness requirements.',
    classification: 'PROCESS_DEVIATION',
    severity: 'MEDIUM',
    reporter: 'TECH_3',
    createdAtIso: '2026-12-21T06:58:00.000Z',
    sessionCode: 'SES-VW-003',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111102',
    expectedFinalStatus: 'RESOLVED',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-21T07:10:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO triage: Confirmed missing hub code on transfer slip section 2.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-21T07:15:00.000Z',
        actor: 'SUPERVISOR',
        investigator: 'SAFETY_OFFICER',
        notes:
          'DEMO assignment: Assigning to Governance Safety Officer to audit dispatch-slip completeness across fleet hubs.',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-21T07:40:00.000Z',
        actor: 'SAFETY_OFFICER',
        notes:
          'DEMO investigation started: Reviewing hub VW-HUB-BLR-02 consignment transfer checklist.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-21T09:00:00.000Z',
        actor: 'SAFETY_OFFICER',
        noteType: 'COORDINATION',
        description:
          'DEMO coordination: Dispatch coordinator confirmed originating hub code VW-HUB-BLR-02 via consignment ledger and issued updated synthetic template reminder to intake clerks.',
        metadata: { hubCode: 'VW-HUB-BLR-02' },
      },
      {
        type: 'RESOLVE',
        atIso: '2026-12-21T10:58:00.000Z',
        actor: 'SAFETY_OFFICER',
        resolutionSummary:
          'DEMO resolution: Originating hub code VW-HUB-BLR-02 reconciled in exception record EVD-VW-013 and linked to dossier VW-CON-2026-109. Ready for final administrative closure sign-off.',
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-013', actor: 'SUPERVISOR', atIso: '2026-12-21T07:20:00.000Z' },
    ],
  },

  // 3. INC-VW-003 -- EQUIPMENT_FAILURE | MEDIUM | RESOLVED (from SES-VW-005 obs#0)
  {
    incidentCode: 'INC-VW-003',
    title: 'DEMO -- Bay Beta handheld barcode scanner Bluetooth sync failure',
    description:
      'DEMO incident record: Documentation workstation barcode scanner at Bay Beta repeatedly lost Bluetooth pairing with the intake tablet during SES-VW-005 (ticket DEMO-IT-BAYB-019), forcing manual verification of Cargo-3W dossier fields.',
    classification: 'EQUIPMENT_FAILURE',
    severity: 'MEDIUM',
    reporter: 'TECH_2',
    createdAtIso: '2026-12-26T04:48:00.000Z',
    sessionCode: 'SES-VW-005',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111105',
    expectedFinalStatus: 'RESOLVED',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-26T05:05:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO triage: Acknowledged workstation documentation peripheral sync issue.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-26T05:10:00.000Z',
        actor: 'SAFETY_OFFICER',
        investigator: 'SUPERVISOR',
        notes:
          'DEMO assignment: Assigning Bay Beta workstation scanner recovery to Operations Supervisor.',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-26T05:25:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO investigation: Inspecting scanner cradle firmware and tablet pairing log.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-26T06:45:00.000Z',
        actor: 'SUPERVISOR',
        noteType: 'INVESTIGATION_UPDATE',
        description:
          'DEMO update: Re-paired handheld barcode scanner with Bay Beta documentation tablet and verified 20 consecutive test scans against synthetic dossier labels with zero drops.',
        metadata: { ticketRef: 'DEMO-IT-BAYB-019' },
      },
      {
        type: 'NOTE',
        atIso: '2026-12-26T07:30:00.000Z',
        actor: 'SUPERVISOR',
        noteType: 'EVIDENCE_REFERENCE',
        description:
          'DEMO note: Linked workstation reference layout EVD-VW-010 and diagnostic text log EVD-VW-024 to incident record for IT maintenance history.',
        metadata: { evidenceCodes: ['EVD-VW-010', 'EVD-VW-024'] },
      },
      {
        type: 'RESOLVE',
        atIso: '2026-12-26T09:48:00.000Z',
        actor: 'SUPERVISOR',
        resolutionSummary:
          'DEMO resolution: Bay Beta documentation scanner cradle reset and Bluetooth firmware profile updated under DEMO-IT-BAYB-019. Manual entries recorded during SES-VW-005 were verified accurate.',
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-010', actor: 'SUPERVISOR', atIso: '2026-12-26T05:15:00.000Z' },
      { evidenceCode: 'EVD-VW-024', actor: 'SUPERVISOR', atIso: '2026-12-26T05:16:00.000Z' },
    ],
  },

  // 4. INC-VW-004 -- DATA_INTEGRITY | HIGH | ACKNOWLEDGED (from SES-VW-008 obs#0)
  {
    incidentCode: 'INC-VW-004',
    title: 'DEMO -- Incomplete supplier technical specification fields on Solaris Pack-C packet',
    description:
      'DEMO incident record: Supplier intake packet DEMO-VW-PARTIAL-103 for Solaris Industrial Pack-C omitted chemistry, pack configuration, nominal voltage, capacity, and energy fields during SES-VW-008. Fields were preserved as Unspecified per governance policy.',
    classification: 'DATA_INTEGRITY',
    severity: 'HIGH',
    reporter: 'TECH_2',
    createdAtIso: '2026-12-29T04:38:00.000Z',
    sessionCode: 'SES-VW-008',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111103',
    expectedFinalStatus: 'ACKNOWLEDGED',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-29T04:50:00.000Z',
        actor: 'SUPERVISOR',
        notes:
          'DEMO triage: Confirmed missing catalogue metadata fields on incoming dossier DEMO-VW-PARTIAL-103; session SES-VW-008 placed on hold.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-29T05:00:00.000Z',
        actor: 'SAFETY_OFFICER',
        investigator: 'SUPERVISOR',
        notes:
          'DEMO assignment: Assigning supplier datasheet reconciliation and catalogue metadata follow-up to Operations Supervisor.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-29T05:30:00.000Z',
        actor: 'SUPERVISOR',
        noteType: 'INVESTIGATION_UPDATE',
        description:
          'DEMO update: Written specification confirmation request sent to synthetic consignment dispatch desk; awaiting signed datasheet addendum before updating Pack-C catalogue record.',
        metadata: { packetRef: 'DEMO-VW-PARTIAL-103' },
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-015', actor: 'SUPERVISOR', atIso: '2026-12-29T04:55:00.000Z' },
      { evidenceCode: 'EVD-VW-023', actor: 'SUPERVISOR', atIso: '2026-12-29T04:56:00.000Z' },
    ],
  },

  // 5. INC-VW-005 -- SAFETY_CONCERN | CRITICAL | UNDER_INVESTIGATION (JUSTIFIED DUPLICATE OVERRIDE on SES-VW-008 obs#0 + REASSIGNMENT!)
  {
    incidentCode: 'INC-VW-005',
    title:
      'DEMO -- Administrative quarantine hold required for unspecified-chemistry intake dossier',
    description:
      'DEMO incident record: Escalated governance safety-hold review for partial-specification intake packet DEMO-VW-PARTIAL-103 (Solaris Pack-C). Under VoltWorks DEMO administrative policy, no downstream session may resume without verified chemistry documentation or written Safety Officer governance waiver.',
    classification: 'SAFETY_CONCERN',
    severity: 'CRITICAL',
    reporter: 'SUPERVISOR',
    createdAtIso: '2026-12-29T05:15:00.000Z',
    sessionCode: 'SES-VW-008',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111103',
    duplicateOverride: {
      allowDuplicate: true,
      duplicateJustification:
        'DEMO override justification: Primary record INC-VW-004 tracks catalogue data-integrity reconciliation; this separate SAFETY_CONCERN tracks mandatory Safety Officer quarantine-hold governance clearance required before scheduling any downstream session for unspecified-spec dossier DEMO-VW-PARTIAL-103.',
    },
    expectedFinalStatus: 'UNDER_INVESTIGATION',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-29T05:20:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO triage: Administrative documentation quarantine hold confirmed active.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-29T05:25:00.000Z',
        actor: 'SAFETY_OFFICER',
        investigator: 'SUPERVISOR',
        notes:
          'DEMO initial assignment: Supervisor to verify intake dossier isolation before Safety Officer sign-off.',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-29T05:35:00.000Z',
        actor: 'SUPERVISOR',
        notes:
          'DEMO investigation started: Verified SES-VW-008 remains paused and flagged in traceability ledger.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-29T05:50:00.000Z',
        actor: 'SUPERVISOR',
        investigator: 'SAFETY_OFFICER',
        notes:
          'DEMO escalation reassignment: Transferring Safety Concern investigation to Safety Officer for safety:manage governance assessment and closure authority.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-29T06:20:00.000Z',
        actor: 'SAFETY_OFFICER',
        noteType: 'SAFETY_ASSESSMENT',
        description:
          'DEMO governance assessment: Reviewed intake hold packet EVD-VW-015 and identification card EVD-VW-003. Administrative hold remains enforced pending verified supplier specification sheet; no physical handling conclusions are recorded.',
        metadata: { governanceHoldActive: true },
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-015', actor: 'SUPERVISOR', atIso: '2026-12-29T05:30:00.000Z' },
      { evidenceCode: 'EVD-VW-003', actor: 'SAFETY_OFFICER', atIso: '2026-12-29T06:15:00.000Z' },
    ],
  },

  // 6. INC-VW-006 -- ANOMALY | MEDIUM | UNDER_INVESTIGATION (from SES-VW-007 obs#0 -- demonstrates RESOLVED -> REOPENED -> UNDER_INVESTIGATION!)
  {
    incidentCode: 'INC-VW-006',
    title: 'DEMO -- Legacy 8-digit asset tag format mismatch on Solaris GridRack-ESS paperwork',
    description:
      'DEMO incident record: Stationary ESS module dossier VW-INS-2026-074 carried a legacy 8-digit asset tag reference (DEMO-VW-TAG-074) instead of VoltWorks 10-digit synthetic traceability code format during SES-VW-007.',
    classification: 'ANOMALY',
    severity: 'MEDIUM',
    reporter: 'TECH_1',
    createdAtIso: '2026-12-28T06:35:00.000Z',
    sessionCode: 'SES-VW-007',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111108',
    expectedFinalStatus: 'UNDER_INVESTIGATION',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-28T06:50:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO triage: Confirmed legacy 8-digit tag mismatch on ESS dossier.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-28T06:55:00.000Z',
        actor: 'SUPERVISOR',
        investigator: 'SAFETY_OFFICER',
        notes:
          'DEMO assignment: Assigning legacy tag crosswalk check to Governance Safety Officer.',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-28T07:10:00.000Z',
        actor: 'SAFETY_OFFICER',
        notes: 'DEMO investigation: Inspecting ESS tag placard EVD-VW-009 against intake records.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-28T08:00:00.000Z',
        actor: 'SAFETY_OFFICER',
        noteType: 'INVESTIGATION_UPDATE',
        description:
          'DEMO update: Initial tag crosswalk drafted mapping legacy code DEMO-VW-TAG-074 to synthetic 10-digit code DEMO-TAG-VW-ESS-108.',
        metadata: { legacyTag: 'DEMO-VW-TAG-074', mappedTag: 'DEMO-TAG-VW-ESS-108' },
      },
      {
        type: 'RESOLVE',
        atIso: '2026-12-28T09:35:00.000Z',
        actor: 'SAFETY_OFFICER',
        resolutionSummary:
          'DEMO initial resolution: Legacy 8-digit tag recorded in session crosswalk note pending ledger export confirmation.',
      },
      {
        type: 'REOPEN',
        atIso: '2026-12-28T11:00:00.000Z',
        actor: 'SUPERVISOR',
        reason:
          'DEMO audit reopen: Traceability ledger export EVD-VW-023 still displays TAG_FORMAT_MIGRATION status; reopening until ledger sign-off is verified.',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-28T11:20:00.000Z',
        actor: 'SAFETY_OFFICER',
        notes:
          'DEMO re-investigation: Resuming verification to close TAG_FORMAT_MIGRATION ledger entry.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-28T11:45:00.000Z',
        actor: 'SAFETY_OFFICER',
        noteType: 'COORDINATION',
        description:
          'DEMO coordination: Requested updated traceability CSV ledger verification from documentation author before re-resolving INC-VW-006.',
        metadata: { ledgerEvidenceCode: 'EVD-VW-023' },
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-009', actor: 'SUPERVISOR', atIso: '2026-12-28T07:05:00.000Z' },
      { evidenceCode: 'EVD-VW-023', actor: 'SUPERVISOR', atIso: '2026-12-28T11:05:00.000Z' },
    ],
  },

  // 7. INC-VW-007 -- SAFETY_CONCERN | HIGH | CLOSED (from SES-VW-004 obs#0 -- SAFETY_OFFICER resolves & closes!)
  {
    incidentCode: 'INC-VW-007',
    title: 'DEMO -- Model revision suffix mismatch on high-voltage Touring-HV manifest',
    description:
      'DEMO incident record: Supplier synthetic manifest listed model suffix -400A while VoltWorks dossier VW-INS-2026-042 listed -400V during SES-VW-004. Escalated as a documentation governance SAFETY_CONCERN to prevent pairing an incorrect documentation template with a high-voltage pack record.',
    classification: 'SAFETY_CONCERN',
    severity: 'HIGH',
    reporter: 'TECH_1',
    createdAtIso: '2026-12-22T07:45:00.000Z',
    sessionCode: 'SES-VW-004',
    observationIndex: 0,
    batteryPackId: '11111111-1111-4111-8111-111111111106',
    expectedFinalStatus: 'CLOSED',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-22T07:55:00.000Z',
        actor: 'SAFETY_OFFICER',
        notes:
          'DEMO triage: High-voltage dossier model-code mismatch acknowledged under Safety Officer review.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-22T08:00:00.000Z',
        actor: 'SUPERVISOR',
        investigator: 'SAFETY_OFFICER',
        notes:
          'DEMO assignment: Assigning model-code governance verification to Safety Officer (safety:manage required for closure).',
      },
      {
        type: 'START_INVESTIGATION',
        atIso: '2026-12-22T08:10:00.000Z',
        actor: 'SAFETY_OFFICER',
        notes:
          'DEMO investigation: Comparing supplier manifest sheet EVD-VW-014 against dispatch register amendment VW-AMD-042.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-22T09:00:00.000Z',
        actor: 'SAFETY_OFFICER',
        noteType: 'SAFETY_ASSESSMENT',
        description:
          'DEMO governance assessment: Verified amendment memo VW-AMD-042 confirms -400A was a clerical manifest typo for synthetic DEMO Touring-HV 400V profile. Dossier identity alignment confirmed.',
        metadata: { amendmentRef: 'VW-AMD-042' },
      },
      {
        type: 'NOTE',
        atIso: '2026-12-22T10:15:00.000Z',
        actor: 'SAFETY_OFFICER',
        noteType: 'EVIDENCE_REFERENCE',
        description:
          'DEMO note: Linked manifest comparison sheet EVD-VW-014 and visual placard EVD-VW-008 as immutable verification artifacts.',
        metadata: { evidenceCodes: ['EVD-VW-014', 'EVD-VW-008'] },
      },
      {
        type: 'RESOLVE',
        atIso: '2026-12-22T13:45:00.000Z',
        actor: 'SAFETY_OFFICER',
        resolutionSummary:
          'DEMO Safety Officer resolution: Dispatch amendment VW-AMD-042 verified clerical suffix typo and confirmed accurate mapping to DEMO Touring-HV 400V catalogue entry. Documentation governance hold cleared.',
      },
      {
        type: 'CLOSE',
        atIso: '2026-12-22T15:00:00.000Z',
        actor: 'SAFETY_OFFICER',
        notes:
          'DEMO Safety Officer closure: Resolution and linked evidence verified under safety:manage authority.',
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-014', actor: 'SAFETY_OFFICER', atIso: '2026-12-22T08:20:00.000Z' },
      { evidenceCode: 'EVD-VW-008', actor: 'SAFETY_OFFICER', atIso: '2026-12-22T08:21:00.000Z' },
    ],
  },

  // 8. INC-VW-008 -- PROCESS_DEVIATION | MEDIUM | ACKNOWLEDGED (from SES-VW-009 obs#1)
  {
    incidentCode: 'INC-VW-008',
    title: 'DEMO -- Missing shift-handover timestamp initials on paused Bay Gamma checklist',
    description:
      'DEMO incident record: During shift handover reassignment of paused session SES-VW-009 from Bay Gamma to Bay Beta, incoming operator noted the previous shift paper checklist was filed without timestamp initials.',
    classification: 'PROCESS_DEVIATION',
    severity: 'MEDIUM',
    reporter: 'TECH_2',
    createdAtIso: '2026-12-29T08:10:00.000Z',
    sessionCode: 'SES-VW-009',
    observationIndex: 1,
    batteryPackId: '11111111-1111-4111-8111-111111111104',
    expectedFinalStatus: 'ACKNOWLEDGED',
    timeline: [
      {
        type: 'ACKNOWLEDGE',
        atIso: '2026-12-29T08:25:00.000Z',
        actor: 'SUPERVISOR',
        notes: 'DEMO triage: Acknowledged missing shift-handover initials before session resume.',
      },
      {
        type: 'ASSIGN',
        atIso: '2026-12-29T08:30:00.000Z',
        actor: 'SAFETY_OFFICER',
        investigator: 'SUPERVISOR',
        notes:
          'DEMO assignment: Supervisor to collect outgoing shift sign-off initials and update handover log.',
      },
      {
        type: 'NOTE',
        atIso: '2026-12-29T08:45:00.000Z',
        actor: 'SUPERVISOR',
        noteType: 'COORDINATION',
        description:
          'DEMO coordination: Contacted Bay Gamma outgoing operator (TECH_3) to verify handover checklist timestamp before clearing SES-VW-009 to resume.',
        metadata: { sessionCode: 'SES-VW-009' },
      },
    ],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-025', actor: 'SUPERVISOR', atIso: '2026-12-29T08:35:00.000Z' },
      { evidenceCode: 'EVD-VW-011', actor: 'SUPERVISOR', atIso: '2026-12-29T08:36:00.000Z' },
    ],
  },

  // 9. INC-VW-009 -- OTHER | LOW | OPEN (manual report linked to SES-VW-006 + Pack 1107, no observation!)
  {
    incidentCode: 'INC-VW-009',
    title: 'DEMO -- Receiving gate docket sequence numbering gap for TransitBus-HV batch',
    description:
      'DEMO manual incident report: Pre-printed consignment docket DEMO-VW-CON-2026-118 for Sahyadri TransitBus-HV arrived out of sequence relative to the receiving gate register during SES-VW-006. Logged manually for administrative docket-book reconciliation.',
    classification: 'OTHER',
    severity: 'LOW',
    reporter: 'TECH_3',
    createdAtIso: '2026-12-29T09:15:00.000Z',
    sessionCode: 'SES-VW-006',
    observationIndex: null,
    batteryPackId: '11111111-1111-4111-8111-111111111107',
    expectedFinalStatus: 'OPEN',
    timeline: [],
    evidenceLinks: [
      { evidenceCode: 'EVD-VW-017', actor: 'SUPERVISOR', atIso: '2026-12-29T09:25:00.000Z' },
    ],
  },
];

export interface SeedIncidentResult {
  id: string;
  incidentCode: string;
  title: string;
  classification: IncidentClassification;
  severity: IncidentSeverity;
  status: IncidentStatus;
  sessionCode: string | null;
  linkedToObservation: boolean;
  duplicateOverride: boolean;
  assignedInvestigatorEmail: string | null;
  noteCount: number;
  eventCount: number;
  evidenceLinksAdded: number;
  evidenceLinksPreserved: number;
  action: 'CREATED' | 'UPDATED' | 'PRESERVED';
  details: string;
}

export function validateD5IncidentFixtures(
  knownBatteryPackIds: ReadonlySet<string>,
  knownSessionCodes: ReadonlySet<string>,
  knownEvidenceCodes: ReadonlySet<string>,
): void {
  const seenCodes = new Set<string>();
  const seenObservationKeys = new Set<string>();
  const dummyUuid = '00000000-0000-4000-8000-000000000099';

  for (const spec of DEMO_INCIDENTS) {
    if (seenCodes.has(spec.incidentCode)) {
      throw new Error(`Seed guard failed: duplicate incident code "${spec.incidentCode}".`);
    }
    seenCodes.add(spec.incidentCode);

    if (spec.batteryPackId && !knownBatteryPackIds.has(spec.batteryPackId)) {
      throw new Error(
        `Seed guard failed: incident "${spec.incidentCode}" references unknown battery pack "${spec.batteryPackId}".`,
      );
    }

    if (spec.sessionCode && !knownSessionCodes.has(spec.sessionCode)) {
      throw new Error(
        `Seed guard failed: incident "${spec.incidentCode}" references unknown session "${spec.sessionCode}".`,
      );
    }

    if (spec.observationIndex !== null) {
      if (!spec.sessionCode) {
        throw new Error(
          `Seed guard failed: incident "${spec.incidentCode}" specifies observationIndex without sessionCode.`,
        );
      }

      const obsKey = `${spec.sessionCode}#${spec.observationIndex}`;
      if (seenObservationKeys.has(obsKey)) {
        if (!spec.duplicateOverride?.allowDuplicate) {
          throw new Error(
            `Seed guard failed: incident "${spec.incidentCode}" duplicates observation ${obsKey} without duplicateOverride.`,
          );
        }
        if (!hasPermission(ACTOR_ROLES[spec.reporter], 'incidents:manage')) {
          throw new Error(
            `Seed guard failed: duplicate override reporter "${spec.reporter}" on "${spec.incidentCode}" lacks incidents:manage.`,
          );
        }
      }
      seenObservationKeys.add(obsKey);

      createIncidentFromObservationSchema.parse({
        incidentCode: spec.incidentCode,
        sessionId: dummyUuid,
        observationId: dummyUuid,
        title: spec.title,
        description: spec.description,
        classification: spec.classification,
        severity: spec.severity,
        allowDuplicate: spec.duplicateOverride?.allowDuplicate ?? false,
        duplicateJustification: spec.duplicateOverride?.duplicateJustification,
      });
    } else {
      createIncidentSchema.parse({
        incidentCode: spec.incidentCode,
        title: spec.title,
        description: spec.description,
        classification: spec.classification,
        severity: spec.severity,
        teardownSessionId: spec.sessionCode ? dummyUuid : null,
        batteryPackId: spec.batteryPackId,
        isDemo: true,
      });
    }

    let prevMs = Date.parse(spec.createdAtIso);
    if (Number.isNaN(prevMs)) {
      throw new Error(`Seed guard failed: invalid createdAtIso on "${spec.incidentCode}".`);
    }

    let simulatedStatus: IncidentStatus = 'OPEN';
    for (const action of spec.timeline) {
      const tsMs = Date.parse(action.atIso);
      if (Number.isNaN(tsMs) || tsMs <= prevMs) {
        throw new Error(
          `Seed guard failed: non-monotonic timestamp "${action.atIso}" on "${spec.incidentCode}".`,
        );
      }
      prevMs = tsMs;

      if (!hasPermission(ACTOR_ROLES[action.actor], 'incidents:manage')) {
        throw new Error(
          `Seed guard failed: actor "${action.actor}" on "${spec.incidentCode}" lacks incidents:manage.`,
        );
      }

      if (action.type === 'ACKNOWLEDGE') {
        if (simulatedStatus !== 'OPEN') {
          throw new Error(
            `Seed guard failed: cannot ACKNOWLEDGE "${spec.incidentCode}" from ${simulatedStatus}.`,
          );
        }
        acknowledgeIncidentSchema.parse({ notes: action.notes });
        simulatedStatus = 'ACKNOWLEDGED';
      } else if (action.type === 'ASSIGN') {
        if (simulatedStatus === 'RESOLVED' || simulatedStatus === 'CLOSED') {
          throw new Error(
            `Seed guard failed: cannot ASSIGN investigator on "${spec.incidentCode}" in status ${simulatedStatus}.`,
          );
        }
        assignIncidentSchema.parse({ investigatorId: dummyUuid, notes: action.notes });
      } else if (action.type === 'START_INVESTIGATION') {
        if (simulatedStatus !== 'OPEN' && simulatedStatus !== 'ACKNOWLEDGED') {
          throw new Error(
            `Seed guard failed: cannot start investigation on "${spec.incidentCode}" from ${simulatedStatus}.`,
          );
        }
        updateIncidentStatusSchema.parse({
          status: 'UNDER_INVESTIGATION',
          notes: action.notes,
        });
        simulatedStatus = 'UNDER_INVESTIGATION';
      } else if (action.type === 'NOTE') {
        if (simulatedStatus === 'CLOSED') {
          throw new Error(
            `Seed guard failed: cannot add note to CLOSED incident "${spec.incidentCode}".`,
          );
        }
        createIncidentNoteSchema.parse({
          noteType: action.noteType,
          description: action.description,
          metadata: action.metadata,
        });
      } else if (action.type === 'RESOLVE') {
        if (simulatedStatus !== 'ACKNOWLEDGED' && simulatedStatus !== 'UNDER_INVESTIGATION') {
          throw new Error(
            `Seed guard failed: cannot RESOLVE "${spec.incidentCode}" from ${simulatedStatus}.`,
          );
        }
        if (
          spec.classification === 'SAFETY_CONCERN' &&
          !hasPermission(ACTOR_ROLES[action.actor], 'safety:manage')
        ) {
          throw new Error(
            `Seed guard failed: SAFETY_CONCERN "${spec.incidentCode}" cannot be resolved by "${action.actor}" without safety:manage.`,
          );
        }
        resolveIncidentSchema.parse({ resolutionSummary: action.resolutionSummary });
        simulatedStatus = 'RESOLVED';
      } else if (action.type === 'CLOSE') {
        if (simulatedStatus !== 'RESOLVED') {
          throw new Error(
            `Seed guard failed: cannot CLOSE "${spec.incidentCode}" from ${simulatedStatus}.`,
          );
        }
        if (
          spec.classification === 'SAFETY_CONCERN' &&
          !hasPermission(ACTOR_ROLES[action.actor], 'safety:manage')
        ) {
          throw new Error(
            `Seed guard failed: SAFETY_CONCERN "${spec.incidentCode}" cannot be closed by "${action.actor}" without safety:manage.`,
          );
        }
        closeIncidentSchema.parse({ notes: action.notes });
        simulatedStatus = 'CLOSED';
      } else if (action.type === 'REOPEN') {
        if (simulatedStatus !== 'RESOLVED' && simulatedStatus !== 'CLOSED') {
          throw new Error(
            `Seed guard failed: cannot REOPEN "${spec.incidentCode}" from ${simulatedStatus}.`,
          );
        }
        reopenIncidentSchema.parse({ reason: action.reason });
        simulatedStatus = 'OPEN';
      }
    }

    if (simulatedStatus !== spec.expectedFinalStatus) {
      throw new Error(
        `Seed guard failed: incident "${spec.incidentCode}" simulated final status ${simulatedStatus} != expected ${spec.expectedFinalStatus}.`,
      );
    }

    const seenEvCodes = new Set<string>();
    for (const link of spec.evidenceLinks) {
      if (!knownEvidenceCodes.has(link.evidenceCode)) {
        throw new Error(
          `Seed guard failed: incident "${spec.incidentCode}" references unknown evidence "${link.evidenceCode}".`,
        );
      }
      if (seenEvCodes.has(link.evidenceCode)) {
        throw new Error(
          `Seed guard failed: incident "${spec.incidentCode}" has duplicate evidence link "${link.evidenceCode}".`,
        );
      }
      seenEvCodes.add(link.evidenceCode);
    }
  }
}

async function ensureIncidentEvidenceLinks(params: {
  organizationId: string;
  incidentId: string;
  incidentCode: string;
  links: DemoIncidentSpec['evidenceLinks'];
  actorIds: Record<IncidentActorKey, string>;
  evidenceRepository: EvidenceRepository;
  auditRepository: AuditRepository;
}): Promise<{ added: number; preserved: number }> {
  const {
    organizationId,
    incidentId,
    incidentCode,
    links,
    actorIds,
    evidenceRepository,
    auditRepository,
  } = params;

  let added = 0;
  let preserved = 0;

  if (links.length === 0) {
    return { added, preserved };
  }

  const incidentTarget = await evidenceRepository.lookupTarget(
    organizationId,
    'INCIDENT',
    incidentId,
  );
  if (!incidentTarget) {
    throw new Error(
      `Seed guard aborted: incident "${incidentCode}" (${incidentId}) could not be resolved as an evidence target in organization ${organizationId}.`,
    );
  }

  for (const link of links) {
    const evRef = await evidenceRepository.findByCode(organizationId, link.evidenceCode);
    if (!evRef) {
      throw new Error(
        `Seed guard aborted: evidence "${link.evidenceCode}" for incident "${incidentCode}" was not found in organization ${organizationId}.`,
      );
    }
    const evRecord = await evidenceRepository.findById(organizationId, evRef.id);
    if (!evRecord) {
      throw new Error(
        `Seed guard aborted: evidence "${link.evidenceCode}" (${evRef.id}) could not be loaded.`,
      );
    }
    if (!evRecord.detail.isDemo) {
      throw new Error(
        `Seed guard aborted: evidence "${link.evidenceCode}" is OPERATIONAL (isDemo = false) and must not be modified by DEMO seed.`,
      );
    }

    const alreadyLinked = evRecord.detail.associations.some(
      (a) => a.targetType === 'INCIDENT' && a.targetId === incidentId && a.removedAt === null,
    );
    if (alreadyLinked) {
      preserved += 1;
      continue;
    }

    const actorUserId = actorIds[link.actor];
    const updated = await evidenceRepository.addAssociation({
      organizationId,
      evidenceId: evRecord.detail.id,
      targetType: 'INCIDENT',
      targetId: incidentTarget.targetId,
      targetLabel: incidentTarget.targetLabel,
      actorUserId,
      timestamp: new Date(link.atIso),
    });

    if (!updated) {
      throw new Error(
        `Seed failed: could not associate evidence "${link.evidenceCode}" with incident "${incidentCode}".`,
      );
    }

    await auditRepository.record({
      organizationId,
      actorUserId,
      action: 'evidence.associated',
      resourceType: 'evidence',
      resourceId: evRecord.detail.id,
      metadata: {
        targetType: 'INCIDENT',
        targetId: incidentId,
        incidentCode,
        seededBy: 'phase-d5-seed',
      },
    });

    added += 1;
  }

  return { added, preserved };
}

export async function seedDemoIncidents(params: {
  organizationId: string;
  actorIds: Record<IncidentActorKey, string>;
  sessionRepository: SessionRepository;
  incidentRepository: IncidentRepository;
  evidenceRepository: EvidenceRepository;
  auditRepository: AuditRepository;
  notificationService?: NotificationService;
}): Promise<SeedIncidentResult[]> {
  const {
    organizationId,
    actorIds,
    sessionRepository,
    incidentRepository,
    evidenceRepository,
    auditRepository,
    notificationService,
  } = params;

  // Verify synthetic managers are eligible investigators in voltworks-demo
  for (const key of ['SUPERVISOR', 'SAFETY_OFFICER'] as const) {
    const eligible = await incidentRepository.isEligibleInvestigator(organizationId, actorIds[key]);
    if (!eligible) {
      throw new Error(
        `Seed guard aborted: synthetic manager ${key} (${actorIds[key]}) is not an eligible investigator in organization ${organizationId}.`,
      );
    }
  }

  const results: SeedIncidentResult[] = [];

  for (const spec of DEMO_INCIDENTS) {
    const existingRef = await incidentRepository.findByCode(organizationId, spec.incidentCode);

    if (existingRef) {
      const existing = await incidentRepository.findById(organizationId, existingRef.id);
      if (!existing) {
        throw new Error(
          `Seed guard aborted: incident code "${spec.incidentCode}" resolved to missing ID ${existingRef.id}.`,
        );
      }
      if (!existing.isDemo) {
        throw new Error(
          `Seed guard aborted: incident "${spec.incidentCode}" (${existing.id}) is OPERATIONAL (isDemo = false) and must not be modified.`,
        );
      }

      // Ensure expected D4 evidence associations exist idempotently (never duplicates or overwrites)
      const linkSummary = await ensureIncidentEvidenceLinks({
        organizationId,
        incidentId: existing.id,
        incidentCode: existing.incidentCode,
        links: spec.evidenceLinks,
        actorIds,
        evidenceRepository,
        auditRepository,
      });

      const history = await incidentRepository.getHistory(organizationId, existing.id);
      results.push({
        id: existing.id,
        incidentCode: existing.incidentCode,
        title: existing.title,
        classification: existing.classification,
        severity: existing.severity,
        status: existing.status,
        sessionCode: existing.teardownSession?.sessionCode ?? null,
        linkedToObservation: Boolean(existing.sessionObservationId),
        duplicateOverride: Boolean(spec.duplicateOverride?.allowDuplicate),
        assignedInvestigatorEmail: existing.assignedInvestigator?.email ?? null,
        noteCount: existing.noteCount,
        eventCount: history?.events.length ?? 0,
        evidenceLinksAdded: linkSummary.added,
        evidenceLinksPreserved: linkSummary.preserved,
        action: 'PRESERVED',
        details:
          linkSummary.added > 0
            ? `Existing DEMO incident preserved; added ${linkSummary.added} missing evidence association(s).`
            : 'Existing DEMO incident, notes, events, and evidence associations preserved.',
      });
      continue;
    }

    const reporterId = actorIds[spec.reporter];
    const createdAt = new Date(spec.createdAtIso);

    let teardownSessionId: string | null = null;
    let sessionObservationId: string | null = null;
    let batteryPackId: string | null = spec.batteryPackId;
    let eventType: 'CREATED' | 'CREATED_FROM_OBSERVATION' = 'CREATED';
    let eventDescription = `Incident ${spec.incidentCode} created (${spec.classification}, ${spec.severity}).`;
    let eventMetadata: Record<string, unknown> | null = null;
    let auditAction = 'incident.created';

    if (spec.sessionCode) {
      const sessionRef = await sessionRepository.findByCode(organizationId, spec.sessionCode);
      if (!sessionRef) {
        throw new Error(
          `Seed guard aborted: session "${spec.sessionCode}" for incident "${spec.incidentCode}" was not found in organization ${organizationId}.`,
        );
      }
      const sessionDetail = await sessionRepository.findById(organizationId, sessionRef.id);
      if (!sessionDetail) {
        throw new Error(
          `Seed guard aborted: session "${spec.sessionCode}" (${sessionRef.id}) could not be loaded.`,
        );
      }

      const sessionTarget = await incidentRepository.findSessionForLink(
        organizationId,
        sessionDetail.id,
      );
      if (!sessionTarget) {
        throw new Error(
          `Seed guard aborted: session "${spec.sessionCode}" is not linkable within organization ${organizationId}.`,
        );
      }

      // Enforce reporter ownership rule for non-manager technicians
      if (
        !hasPermission(ACTOR_ROLES[spec.reporter], 'incidents:manage') &&
        sessionTarget.assignedOperatorId !== reporterId
      ) {
        throw new Error(
          `Seed guard aborted: technician reporter "${spec.reporter}" cannot report incident "${spec.incidentCode}" on session "${spec.sessionCode}" assigned to another operator.`,
        );
      }

      teardownSessionId = sessionTarget.id;
      batteryPackId = batteryPackId ?? sessionTarget.batteryPackId;

      if (spec.observationIndex !== null) {
        const obs = sessionDetail.observations[spec.observationIndex];
        if (!obs) {
          throw new Error(
            `Seed guard aborted: observation index ${spec.observationIndex} on "${spec.sessionCode}" was not found for incident "${spec.incidentCode}".`,
          );
        }

        const obsTarget = await incidentRepository.findObservationForLink(
          organizationId,
          sessionTarget.id,
          obs.id,
        );
        if (!obsTarget) {
          throw new Error(
            `Seed guard aborted: observation ${obs.id} on "${spec.sessionCode}" could not be verified within organization ${organizationId}.`,
          );
        }

        if (!isObservationEligibleForIncident(obsTarget.observationType)) {
          throw new Error(
            `Seed guard aborted: observation type ${obsTarget.observationType} on "${spec.sessionCode}" is not eligible for incident escalation.`,
          );
        }

        const existingCount = await incidentRepository.countByObservationId(
          organizationId,
          obsTarget.id,
        );
        if (existingCount > 0) {
          if (!spec.duplicateOverride?.allowDuplicate) {
            throw new Error(
              `Seed guard aborted: duplicate incident detected for observation ${obsTarget.id} without allowDuplicate override.`,
            );
          }
          if (!hasPermission(ACTOR_ROLES[spec.reporter], 'incidents:manage')) {
            throw new Error(
              `Seed guard aborted: reporter "${spec.reporter}" lacks incidents:manage required for duplicate override on "${spec.incidentCode}".`,
            );
          }
        }

        sessionObservationId = obsTarget.id;
        batteryPackId = obsTarget.session.batteryPackId;
        eventType = 'CREATED_FROM_OBSERVATION';
        auditAction = 'incident.created_from_observation';
        eventDescription =
          existingCount > 0
            ? `Incident ${spec.incidentCode} created from observation (${obsTarget.observationType}) with explicit duplicate override.`
            : `Incident ${spec.incidentCode} created from ${obsTarget.observationType} observation in session ${obsTarget.session.sessionCode}.`;
        eventMetadata = {
          teardownSessionId: obsTarget.sessionId,
          sessionObservationId: obsTarget.id,
          observationType: obsTarget.observationType,
          ...(existingCount > 0
            ? {
                duplicateOverride: true,
                duplicateJustification: spec.duplicateOverride?.duplicateJustification,
              }
            : {}),
        };
      }
    }

    if (batteryPackId) {
      const exists = await incidentRepository.batteryPackExists(organizationId, batteryPackId);
      if (!exists) {
        throw new Error(
          `Seed guard aborted: battery pack ${batteryPackId} for incident "${spec.incidentCode}" does not exist in organization ${organizationId}.`,
        );
      }
    }

    let current = await incidentRepository.create({
      organizationId,
      incidentCode: spec.incidentCode,
      title: spec.title,
      description: spec.description,
      classification: spec.classification,
      severity: spec.severity,
      teardownSessionId,
      sessionObservationId,
      batteryPackId,
      reporterId,
      isDemo: true,
      createdAt,
      eventType,
      eventDescription,
      eventMetadata,
    });

    await auditRepository.record({
      organizationId,
      actorUserId: reporterId,
      action: auditAction,
      resourceType: 'incident',
      resourceId: current.id,
      metadata: {
        incidentCode: current.incidentCode,
        classification: current.classification,
        severity: current.severity,
        teardownSessionId: current.teardownSessionId,
        sessionObservationId: current.sessionObservationId,
        batteryPackId: current.batteryPackId,
        isDemo: true,
        ...(spec.duplicateOverride?.allowDuplicate
          ? {
              duplicateOverride: true,
              duplicateJustification: spec.duplicateOverride.duplicateJustification,
            }
          : {}),
        seededBy: 'phase-d5-seed',
      },
    });

    // Advance through legitimate lifecycle transitions and append-only notes
    for (const action of spec.timeline) {
      const timestamp = new Date(action.atIso);
      const actorUserId = actorIds[action.actor];

      if (action.type === 'ACKNOWLEDGE') {
        const updated = await incidentRepository.transitionStatus({
          organizationId,
          incidentId: current.id,
          expectedFrom: ['OPEN'],
          toStatus: 'ACKNOWLEDGED',
          eventType: 'ACKNOWLEDGED',
          description: action.notes
            ? `Incident acknowledged: ${action.notes}`
            : 'Incident acknowledged for triage and investigation.',
          actorUserId,
          timestamp,
        });
        if (!updated) {
          throw new Error(`Seed failed: could not acknowledge incident "${spec.incidentCode}".`);
        }
        current = updated;
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.acknowledged',
          resourceType: 'incident',
          resourceId: current.id,
          metadata: { seededBy: 'phase-d5-seed' },
        });
      } else if (action.type === 'ASSIGN') {
        const investigatorId = actorIds[action.investigator];
        const updated = await incidentRepository.assignInvestigator({
          organizationId,
          incidentId: current.id,
          investigatorId,
          actorUserId,
          timestamp,
          notes: action.notes,
          onBeforeCommit: notificationService
            ? async (tx, payload) => {
                await notificationService.notifyIncidentAssigned({
                  organizationId,
                  incident: payload.incident,
                  previousInvestigatorId: payload.previousInvestigatorId,
                  actorUserId,
                  eventId: payload.eventId,
                  timestamp,
                  tx,
                });
              }
            : undefined,
        });
        if (!updated) {
          throw new Error(
            `Seed failed: could not assign investigator on incident "${spec.incidentCode}".`,
          );
        }
        current = updated;
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.assigned',
          resourceType: 'incident',
          resourceId: current.id,
          metadata: {
            assignedInvestigatorId: investigatorId,
            seededBy: 'phase-d5-seed',
          },
        });
      } else if (action.type === 'START_INVESTIGATION') {
        const previousStatus = current.status;
        const updated = await incidentRepository.transitionStatus({
          organizationId,
          incidentId: current.id,
          expectedFrom: ['OPEN', 'ACKNOWLEDGED'],
          toStatus: 'UNDER_INVESTIGATION',
          eventType: 'INVESTIGATION_STARTED',
          description: action.notes
            ? `Status updated to UNDER_INVESTIGATION: ${action.notes}`
            : `Status updated from ${previousStatus} to UNDER_INVESTIGATION.`,
          actorUserId,
          timestamp,
        });
        if (!updated) {
          throw new Error(
            `Seed failed: could not start investigation on incident "${spec.incidentCode}".`,
          );
        }
        current = updated;
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.status_updated',
          resourceType: 'incident',
          resourceId: current.id,
          metadata: {
            fromStatus: previousStatus,
            toStatus: 'UNDER_INVESTIGATION',
            seededBy: 'phase-d5-seed',
          },
        });
      } else if (action.type === 'NOTE') {
        const note = await incidentRepository.addNote({
          organizationId,
          incidentId: current.id,
          data: {
            noteType: action.noteType,
            description: action.description,
            metadata: action.metadata,
          },
          authorId: actorUserId,
          createdAt: timestamp,
        });
        if (!note) {
          throw new Error(`Seed failed: could not append note to incident "${spec.incidentCode}".`);
        }
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.note_added',
          resourceType: 'incident_note',
          resourceId: note.id,
          metadata: {
            incidentId: current.id,
            noteType: note.noteType,
            seededBy: 'phase-d5-seed',
          },
        });
      } else if (action.type === 'RESOLVE') {
        if (
          current.classification === 'SAFETY_CONCERN' &&
          !hasPermission(ACTOR_ROLES[action.actor], 'safety:manage')
        ) {
          throw new Error(
            `Seed guard aborted: SAFETY_CONCERN "${spec.incidentCode}" requires safety:manage to resolve.`,
          );
        }
        const updated = await incidentRepository.transitionStatus({
          organizationId,
          incidentId: current.id,
          expectedFrom: ['ACKNOWLEDGED', 'UNDER_INVESTIGATION'],
          toStatus: 'RESOLVED',
          eventType: 'RESOLVED',
          description: `Incident resolved: ${action.resolutionSummary}`,
          actorUserId,
          timestamp,
          resolutionSummary: action.resolutionSummary,
        });
        if (!updated) {
          throw new Error(`Seed failed: could not resolve incident "${spec.incidentCode}".`);
        }
        current = updated;
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.resolved',
          resourceType: 'incident',
          resourceId: current.id,
          metadata: {
            classification: current.classification,
            severity: current.severity,
            seededBy: 'phase-d5-seed',
          },
        });
      } else if (action.type === 'CLOSE') {
        if (
          current.classification === 'SAFETY_CONCERN' &&
          !hasPermission(ACTOR_ROLES[action.actor], 'safety:manage')
        ) {
          throw new Error(
            `Seed guard aborted: SAFETY_CONCERN "${spec.incidentCode}" requires safety:manage to close.`,
          );
        }
        const updated = await incidentRepository.transitionStatus({
          organizationId,
          incidentId: current.id,
          expectedFrom: ['RESOLVED'],
          toStatus: 'CLOSED',
          eventType: 'CLOSED',
          description: action.notes
            ? `Incident closed: ${action.notes}`
            : 'Resolved incident verified and closed.',
          actorUserId,
          timestamp,
        });
        if (!updated) {
          throw new Error(`Seed failed: could not close incident "${spec.incidentCode}".`);
        }
        current = updated;
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.closed',
          resourceType: 'incident',
          resourceId: current.id,
          metadata: { seededBy: 'phase-d5-seed' },
        });
      } else if (action.type === 'REOPEN') {
        const previousStatus = current.status;
        const updated = await incidentRepository.transitionStatus({
          organizationId,
          incidentId: current.id,
          expectedFrom: ['RESOLVED', 'CLOSED'],
          toStatus: 'OPEN',
          eventType: 'REOPENED',
          description: `Incident reopened: ${action.reason}`,
          actorUserId,
          timestamp,
          reopenReason: action.reason,
          metadata: { previousStatus },
        });
        if (!updated) {
          throw new Error(`Seed failed: could not reopen incident "${spec.incidentCode}".`);
        }
        current = updated;
        await auditRepository.record({
          organizationId,
          actorUserId,
          action: 'incident.reopened',
          resourceType: 'incident',
          resourceId: current.id,
          metadata: {
            previousStatus,
            reason: action.reason,
            seededBy: 'phase-d5-seed',
          },
        });
      }
    }

    // Link existing D4 evidence records via M7 EvidenceAssociation (never duplicates files)
    const linkSummary = await ensureIncidentEvidenceLinks({
      organizationId,
      incidentId: current.id,
      incidentCode: current.incidentCode,
      links: spec.evidenceLinks,
      actorIds,
      evidenceRepository,
      auditRepository,
    });

    const refreshed = await incidentRepository.findById(organizationId, current.id);
    if (!refreshed) {
      throw new Error(
        `Seed verification failed: incident "${spec.incidentCode}" could not be reloaded.`,
      );
    }

    if (refreshed.status !== spec.expectedFinalStatus) {
      throw new Error(
        `Seed verification failed: incident "${spec.incidentCode}" ended in status ${refreshed.status}, expected ${spec.expectedFinalStatus}.`,
      );
    }

    const history = await incidentRepository.getHistory(organizationId, refreshed.id);
    results.push({
      id: refreshed.id,
      incidentCode: refreshed.incidentCode,
      title: refreshed.title,
      classification: refreshed.classification,
      severity: refreshed.severity,
      status: refreshed.status,
      sessionCode: refreshed.teardownSession?.sessionCode ?? null,
      linkedToObservation: Boolean(refreshed.sessionObservationId),
      duplicateOverride: Boolean(spec.duplicateOverride?.allowDuplicate),
      assignedInvestigatorEmail: refreshed.assignedInvestigator?.email ?? null,
      noteCount: refreshed.noteCount,
      eventCount: history?.events.length ?? 0,
      evidenceLinksAdded: linkSummary.added,
      evidenceLinksPreserved: linkSummary.preserved,
      action: 'CREATED',
      details: `Created (${refreshed.classification}/${refreshed.severity} -> ${refreshed.status}, ${refreshed.noteCount} note(s), ${history?.events.length ?? 0} event(s), ${linkSummary.added} evidence link(s)${spec.duplicateOverride?.allowDuplicate ? ', justified duplicate override' : ''}).`,
    });
  }

  return results;
}
