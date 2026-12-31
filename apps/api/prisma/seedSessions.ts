import {
  completeSessionSchema,
  createSessionObservationSchema,
  createTeardownSessionSchema,
  reassignSessionOperatorSchema,
  sessionTransitionNotesSchema,
  type ObservationReferenceMetadata,
  type Role,
  type SessionObservationType,
  type TeardownSessionStatus,
} from '@battery-teardown/shared';

import { verifyApprovedVersionIntegrity } from '../src/procedures/integrity.js';
import type { AuditRepository } from '../src/repositories/authRepository.js';
import type { ProcedureRepository } from '../src/repositories/procedureRepository.js';
import type { SessionRepository } from '../src/repositories/sessionRepository.js';
import type { NotificationService } from '../src/services/notificationService.js';

export type OperationsUserKey = 'SUPERVISOR' | 'TECH_1' | 'TECH_2' | 'TECH_3';

export interface DemoOperationsUserSpec {
  key: OperationsUserKey;
  id: string;
  email: string;
  displayName: string;
  role: Extract<Role, 'SUPERVISOR' | 'TECHNICIAN'>;
}

/**
 * Minimal non-privileged, login-disabled synthetic DEMO operational identities
 * scoped strictly to VoltWorks Battery Operations (voltworks-demo).
 *
 * - Never modifies existing real accounts or creates platform administrators.
 * - Provides 1 SUPERVISOR (sessions:manage) and 3 TECHNICIANs (sessions:execute)
 *   to demonstrate operator assignment, reassignment, technician isolation, and
 *   multi-operator analytics.
 */
export const DEMO_OPERATIONS_USERS: readonly DemoOperationsUserSpec[] = [
  {
    key: 'SUPERVISOR',
    id: '22222222-2222-4222-8222-222222222203',
    email: 'demo.supervisor@voltworks-demo.example',
    displayName: 'DEMO Supervisor -- VoltWorks Operations',
    role: 'SUPERVISOR',
  },
  {
    key: 'TECH_1',
    id: '22222222-2222-4222-8222-222222222204',
    email: 'demo.tech1@voltworks-demo.example',
    displayName: 'DEMO Technician 1 -- Bay Alpha',
    role: 'TECHNICIAN',
  },
  {
    key: 'TECH_2',
    id: '22222222-2222-4222-8222-222222222205',
    email: 'demo.tech2@voltworks-demo.example',
    displayName: 'DEMO Technician 2 -- Bay Beta',
    role: 'TECHNICIAN',
  },
  {
    key: 'TECH_3',
    id: '22222222-2222-4222-8222-222222222206',
    email: 'demo.tech3@voltworks-demo.example',
    displayName: 'DEMO Technician 3 -- Bay Gamma',
    role: 'TECHNICIAN',
  },
];

export type SessionTimelineAction =
  | {
      type: 'REASSIGN';
      atIso: string;
      toOperator: Exclude<OperationsUserKey, 'SUPERVISOR'>;
      notes: string;
    }
  | {
      type: 'START';
      atIso: string;
      notes: string;
    }
  | {
      type: 'PAUSE';
      atIso: string;
      notes: string;
    }
  | {
      type: 'RESUME';
      atIso: string;
      notes: string;
    }
  | {
      type: 'COMPLETE';
      atIso: string;
      summary: string;
    }
  | {
      type: 'OBSERVATION';
      atIso: string;
      observationType: SessionObservationType;
      description: string;
      referenceMetadata: ObservationReferenceMetadata | null;
    };

export interface DemoTeardownSessionSpec {
  sessionCode: string;
  batteryPackId: string;
  procedureCode: 'PROC-VW-001' | 'PROC-VW-002';
  initialOperator: Exclude<OperationsUserKey, 'SUPERVISOR'>;
  createdAtIso: string;
  initialSummary: string;
  expectedFinalStatus: TeardownSessionStatus;
  timeline: readonly SessionTimelineAction[];
}

/**
 * Twelve synthetic DEMO teardown sessions for VoltWorks Battery Operations (Phase D3):
 * - 4 COMPLETED (SES-VW-001 .. SES-VW-004)
 * - 3 IN_PROGRESS (SES-VW-005 .. SES-VW-007)
 * - 2 PAUSED (SES-VW-008 .. SES-VW-009)
 * - 3 PLANNED (SES-VW-010 .. SES-VW-012)
 *
 * All sessions pin ONLY approved v2 procedure versions (PROC-VW-001 or PROC-VW-002)
 * and contain strictly administrative/documentation/traceability observations
 * (no physical battery dismantling or hazardous-material handling guidance).
 */
export const DEMO_TEARDOWN_SESSIONS: readonly DemoTeardownSessionSpec[] = [
  // 1. COMPLETED (45 min) -- PROC-VW-001 v2 -- Pack 1101 -- Tech 1
  {
    sessionCode: 'SES-VW-001',
    batteryPackId: '11111111-1111-4111-8111-111111111101',
    procedureCode: 'PROC-VW-001',
    initialOperator: 'TECH_1',
    createdAtIso: '2026-12-19T04:00:00.000Z',
    initialSummary:
      'DEMO intake documentation session for Meridian Pack-A consignment VW-CON-2026-101.',
    expectedFinalStatus: 'COMPLETED',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-19T04:15:00.000Z',
        notes: 'DEMO intake register opened and consignment dossier retrieved.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-19T04:30:00.000Z',
        observationType: 'GENERAL_OBSERVATION',
        description:
          'DEMO record: Shipping manifest VW-MAN-101 matched catalogue entry DEMO Pack-A across all required consignment metadata fields.',
        referenceMetadata: {
          label: 'DEMO Consignment Manifest',
          referenceId: 'DEMO-VW-MAN-101',
          mimeType: 'application/pdf',
          uri: null,
        },
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-19T04:48:00.000Z',
        observationType: 'OTHER',
        description:
          'DEMO record: Archived duplicate stamped custody transfer slip under intake folder VW-2026-12-19 for quarterly audit indexing.',
        referenceMetadata: null,
      },
      {
        type: 'COMPLETE',
        atIso: '2026-12-19T05:00:00.000Z',
        summary:
          'DEMO completion: Intake documentation dossier finalized with zero open paperwork exceptions (45 min elapsed).',
      },
    ],
  },

  // 2. COMPLETED (75 min with PAUSE/RESUME) -- PROC-VW-002 v2 -- Pack 1104 -- Tech 2
  {
    sessionCode: 'SES-VW-002',
    batteryPackId: '11111111-1111-4111-8111-111111111104',
    procedureCode: 'PROC-VW-002',
    initialOperator: 'TECH_2',
    createdAtIso: '2026-12-20T05:00:00.000Z',
    initialSummary:
      'DEMO visual inspection record session for Deccan Swappable-2W batch VW-LOT-204.',
    expectedFinalStatus: 'COMPLETED',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-20T05:10:00.000Z',
        notes: 'DEMO inspection log opened for swappable two-wheeler batch dossier.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-20T05:25:00.000Z',
        observationType: 'ANOMALY',
        description:
          'DEMO record: Exterior barcode label on synthetic dossier unit VW-2W-014 was partially smudged; serial string verified against printed dispatch sheet.',
        referenceMetadata: {
          label: 'DEMO Label Discrepancy Note',
          referenceId: 'DEMO-VW-LBL-014',
          mimeType: null,
          uri: null,
        },
      },
      {
        type: 'PAUSE',
        atIso: '2026-12-20T05:40:00.000Z',
        notes: 'DEMO pause: Awaiting replacement label roll for the documentation desk printer.',
      },
      {
        type: 'RESUME',
        atIso: '2026-12-20T06:00:00.000Z',
        notes:
          'DEMO resume: Documentation desk label printer restored; resuming condition-code entry.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-20T06:10:00.000Z',
        observationType: 'EQUIPMENT_ISSUE',
        description:
          'DEMO record: Thermal label printer at documentation desk Bay Beta experienced ribbon misalignment; recalibrated print alignment before issuing traceability tag.',
        referenceMetadata: null,
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-20T06:20:00.000Z',
        observationType: 'GENERAL_OBSERVATION',
        description:
          'DEMO record: All standardized visual condition codes (Pass/Flagged) recorded and cross-checked with dossier sign-off checklist.',
        referenceMetadata: null,
      },
      {
        type: 'COMPLETE',
        atIso: '2026-12-20T06:25:00.000Z',
        summary:
          'DEMO completion: Standardized visual inspection record signed off and linked to dossier VW-LOT-204 (75 min wall-clock including 20 min pause).',
      },
    ],
  },

  // 3. COMPLETED (60 min with REASSIGN before START) -- PROC-VW-001 v2 -- Pack 1102 -- Tech 1 -> Tech 3
  {
    sessionCode: 'SES-VW-003',
    batteryPackId: '11111111-1111-4111-8111-111111111102',
    procedureCode: 'PROC-VW-001',
    initialOperator: 'TECH_1',
    createdAtIso: '2026-12-21T06:00:00.000Z',
    initialSummary:
      'DEMO intake documentation session for Northstar Pack-B fleet return dossier VW-CON-2026-109.',
    expectedFinalStatus: 'COMPLETED',
    timeline: [
      {
        type: 'REASSIGN',
        atIso: '2026-12-21T06:15:00.000Z',
        toOperator: 'TECH_3',
        notes: 'DEMO shift load balancing across Bay Alpha and Bay Gamma intake desks.',
      },
      {
        type: 'START',
        atIso: '2026-12-21T06:30:00.000Z',
        notes: 'DEMO intake session started by reassigned operator at Bay Gamma.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-21T06:50:00.000Z',
        observationType: 'PROCESS_DEVIATION',
        description:
          'DEMO record: Originating hub dispatch code was omitted from section 2 of the intake transfer slip; confirmed hub code via dispatch ledger and documented exception.',
        referenceMetadata: {
          label: 'DEMO Exception Log Entry',
          referenceId: 'DEMO-VW-EXC-109',
          mimeType: null,
          uri: null,
        },
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-21T07:15:00.000Z',
        observationType: 'GENERAL_OBSERVATION',
        description:
          'DEMO record: Consignment dossier reconciled and updated to Logged status with supervisor notification.',
        referenceMetadata: null,
      },
      {
        type: 'COMPLETE',
        atIso: '2026-12-21T07:30:00.000Z',
        summary:
          'DEMO completion: Intake documentation completed with one resolved dispatch-code paperwork exception (60 min elapsed).',
      },
    ],
  },

  // 4. COMPLETED (90 min with PAUSE + obs during PAUSE + RESUME) -- PROC-VW-002 v2 -- Pack 1106 -- Tech 1
  {
    sessionCode: 'SES-VW-004',
    batteryPackId: '11111111-1111-4111-8111-111111111106',
    procedureCode: 'PROC-VW-002',
    initialOperator: 'TECH_1',
    createdAtIso: '2026-12-22T07:00:00.000Z',
    initialSummary:
      'DEMO visual inspection record session for Meridian Touring-HV intake dossier VW-INS-2026-042.',
    expectedFinalStatus: 'COMPLETED',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-22T07:15:00.000Z',
        notes: 'DEMO visual inspection template initiated for dossier VW-INS-2026-042.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-22T07:35:00.000Z',
        observationType: 'ANOMALY',
        description:
          'DEMO record: Model revision suffix on supplier manifest differed by one letter from dossier header; flagged as documentation anomaly pending confirmation.',
        referenceMetadata: {
          label: 'DEMO Manifest Comparison Sheet',
          referenceId: 'DEMO-VW-CMP-042',
          mimeType: 'application/pdf',
          uri: null,
        },
      },
      {
        type: 'PAUSE',
        atIso: '2026-12-22T07:50:00.000Z',
        notes: 'DEMO pause: Waiting for supervisor confirmation on manifest suffix discrepancy.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-22T08:05:00.000Z',
        observationType: 'OTHER',
        description:
          'DEMO record: Supervisor confirmed manifest revision suffix typo via dispatch register amendment memo VW-AMD-042.',
        referenceMetadata: null,
      },
      {
        type: 'RESUME',
        atIso: '2026-12-22T08:15:00.000Z',
        notes: 'DEMO resume: Amendment memo logged; completing remaining condition-code entries.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-22T08:35:00.000Z',
        observationType: 'GENERAL_OBSERVATION',
        description:
          'DEMO record: Final condition-code table populated and completeness sign-off recorded against approved PROC-VW-002 v2.',
        referenceMetadata: null,
      },
      {
        type: 'COMPLETE',
        atIso: '2026-12-22T08:45:00.000Z',
        summary:
          'DEMO completion: Visual inspection record finalized with manifest amendment cross-reference (90 min elapsed).',
      },
    ],
  },

  // 5. IN_PROGRESS -- PROC-VW-002 v2 -- Pack 1105 -- Tech 2
  {
    sessionCode: 'SES-VW-005',
    batteryPackId: '11111111-1111-4111-8111-111111111105',
    procedureCode: 'PROC-VW-002',
    initialOperator: 'TECH_2',
    createdAtIso: '2026-12-26T04:00:00.000Z',
    initialSummary:
      'DEMO visual inspection record in progress for Kaveri Cargo-3W fleet pack dossier VW-INS-2026-061.',
    expectedFinalStatus: 'IN_PROGRESS',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-26T04:20:00.000Z',
        notes: 'DEMO session started for Cargo-3W visual record completion.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-26T04:35:00.000Z',
        observationType: 'EQUIPMENT_ISSUE',
        description:
          'DEMO record: Handheld barcode scanner at Bay Beta intermittently dropped Bluetooth sync with the documentation tablet; switched to manual entry verification.',
        referenceMetadata: {
          label: 'DEMO Workstation Ticket',
          referenceId: 'DEMO-IT-BAYB-019',
          mimeType: null,
          uri: null,
        },
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-26T04:55:00.000Z',
        observationType: 'GENERAL_OBSERVATION',
        description:
          'DEMO record: Exterior label legibility and dossier header verified; awaiting final sign-off review step.',
        referenceMetadata: null,
      },
    ],
  },

  // 6. IN_PROGRESS (with PAUSE/RESUME) -- PROC-VW-001 v2 -- Pack 1107 -- Tech 3
  {
    sessionCode: 'SES-VW-006',
    batteryPackId: '11111111-1111-4111-8111-111111111107',
    procedureCode: 'PROC-VW-001',
    initialOperator: 'TECH_3',
    createdAtIso: '2026-12-27T05:00:00.000Z',
    initialSummary:
      'DEMO intake documentation session in progress for Sahyadri TransitBus-HV dossier VW-CON-2026-118.',
    expectedFinalStatus: 'IN_PROGRESS',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-27T05:15:00.000Z',
        notes: 'DEMO transit fleet intake packet opened at Bay Gamma.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-27T05:30:00.000Z',
        observationType: 'PROCESS_DEVIATION',
        description:
          'DEMO record: Consignment docket arrived with pre-printed sequence number out of order relative to receiving gate log; annotated cross-reference in intake register.',
        referenceMetadata: null,
      },
      {
        type: 'PAUSE',
        atIso: '2026-12-27T05:45:00.000Z',
        notes: 'DEMO pause: Brief pause during scheduled midday shift handover review.',
      },
      {
        type: 'RESUME',
        atIso: '2026-12-27T06:15:00.000Z',
        notes: 'DEMO resume: Shift handover logged; continuing intake documentation verification.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-27T06:30:00.000Z',
        observationType: 'GENERAL_OBSERVATION',
        description:
          'DEMO record: Chain-of-custody transfer signatures matched dispatch roster; exception-flagging checklist in progress.',
        referenceMetadata: null,
      },
    ],
  },

  // 7. IN_PROGRESS -- PROC-VW-002 v2 -- Pack 1108 -- Tech 1
  {
    sessionCode: 'SES-VW-007',
    batteryPackId: '11111111-1111-4111-8111-111111111108',
    procedureCode: 'PROC-VW-002',
    initialOperator: 'TECH_1',
    createdAtIso: '2026-12-28T06:00:00.000Z',
    initialSummary:
      'DEMO visual inspection record in progress for Solaris GridRack-ESS module dossier VW-INS-2026-074.',
    expectedFinalStatus: 'IN_PROGRESS',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-28T06:10:00.000Z',
        notes: 'DEMO inspection log opened for stationary rack module dossier.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-28T06:25:00.000Z',
        observationType: 'ANOMALY',
        description:
          'DEMO record: Rack asset tag format on paperwork used legacy 8-digit code instead of 10-digit VoltWorks synthetic code; logged under Flagged condition code for traceability follow-up.',
        referenceMetadata: {
          label: 'DEMO Asset Tag Reference',
          referenceId: 'DEMO-VW-TAG-074',
          mimeType: null,
          uri: null,
        },
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-28T06:40:00.000Z',
        observationType: 'EQUIPMENT_ISSUE',
        description:
          'DEMO record: Documentation workstation camera dock required USB reconnect before capturing reference paperwork scan.',
        referenceMetadata: null,
      },
    ],
  },

  // 8. PAUSED -- PROC-VW-001 v2 -- Pack 1103 (Partial Spec!) -- Tech 2
  {
    sessionCode: 'SES-VW-008',
    batteryPackId: '11111111-1111-4111-8111-111111111103',
    procedureCode: 'PROC-VW-001',
    initialOperator: 'TECH_2',
    createdAtIso: '2026-12-29T04:00:00.000Z',
    initialSummary:
      'DEMO intake documentation session paused pending missing supplier spec sheet for Solaris Pack-C (partial spec).',
    expectedFinalStatus: 'PAUSED',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-29T04:15:00.000Z',
        notes: 'DEMO intake session started for partial-specification industrial pack dossier.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-29T04:30:00.000Z',
        observationType: 'ANOMALY',
        description:
          'DEMO record: Chemistry, configuration, and nominal rating fields are absent on supplier intake packet; preserved as Unspecified per governance policy rather than estimating.',
        referenceMetadata: {
          label: 'DEMO Partial Intake Packet',
          referenceId: 'DEMO-VW-PARTIAL-103',
          mimeType: 'application/pdf',
          uri: null,
        },
      },
      {
        type: 'PAUSE',
        atIso: '2026-12-29T04:45:00.000Z',
        notes:
          'DEMO pause: Session paused pending supervisor documentation exception review for missing supplier datasheet.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-29T04:55:00.000Z',
        observationType: 'PROCESS_DEVIATION',
        description:
          'DEMO record: Intake exception notice sent to dispatch coordinator; dossier held in paused state until written specification confirmation or waiver is attached.',
        referenceMetadata: null,
      },
    ],
  },

  // 9. PAUSED (with REASSIGN while PAUSED) -- PROC-VW-002 v2 -- Pack 1104 -- Tech 3 -> Tech 2
  {
    sessionCode: 'SES-VW-009',
    batteryPackId: '11111111-1111-4111-8111-111111111104',
    procedureCode: 'PROC-VW-002',
    initialOperator: 'TECH_3',
    createdAtIso: '2026-12-29T07:00:00.000Z',
    initialSummary:
      'DEMO visual inspection record paused across shift handover for Deccan Swappable-2W dossier VW-INS-2026-082.',
    expectedFinalStatus: 'PAUSED',
    timeline: [
      {
        type: 'START',
        atIso: '2026-12-29T07:10:00.000Z',
        notes: 'DEMO inspection log initiated at Bay Gamma.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-29T07:25:00.000Z',
        observationType: 'EQUIPMENT_ISSUE',
        description:
          'DEMO record: Bay Gamma documentation tablet stalled on form autosave due to local Wi-Fi roam; verified no data loss and logged IT support note.',
        referenceMetadata: null,
      },
      {
        type: 'PAUSE',
        atIso: '2026-12-29T07:40:00.000Z',
        notes: 'DEMO pause: Paused for end-of-shift handover to incoming Bay Beta technician.',
      },
      {
        type: 'REASSIGN',
        atIso: '2026-12-29T07:50:00.000Z',
        toOperator: 'TECH_2',
        notes: 'DEMO handover reassignment from Bay Gamma to Bay Beta for continuation.',
      },
      {
        type: 'OBSERVATION',
        atIso: '2026-12-29T08:00:00.000Z',
        observationType: 'PROCESS_DEVIATION',
        description:
          'DEMO record: Incoming operator noted previous shift paper checklist was filed without timestamp initials; requested supervisor sign-off before resuming.',
        referenceMetadata: null,
      },
    ],
  },

  // 10. PLANNED -- PROC-VW-001 v2 -- Pack 1101 -- Tech 1
  {
    sessionCode: 'SES-VW-010',
    batteryPackId: '11111111-1111-4111-8111-111111111101',
    procedureCode: 'PROC-VW-001',
    initialOperator: 'TECH_1',
    createdAtIso: '2026-12-30T04:00:00.000Z',
    initialSummary:
      'DEMO planned intake documentation session for Meridian Pack-A incoming consignment VW-CON-2026-125.',
    expectedFinalStatus: 'PLANNED',
    timeline: [],
  },

  // 11. PLANNED -- PROC-VW-002 v2 -- Pack 1107 -- Tech 3
  {
    sessionCode: 'SES-VW-011',
    batteryPackId: '11111111-1111-4111-8111-111111111107',
    procedureCode: 'PROC-VW-002',
    initialOperator: 'TECH_3',
    createdAtIso: '2026-12-30T05:30:00.000Z',
    initialSummary:
      'DEMO planned visual inspection record session for Sahyadri TransitBus-HV fleet dossier VW-INS-2026-091.',
    expectedFinalStatus: 'PLANNED',
    timeline: [],
  },

  // 12. PLANNED -- PROC-VW-001 v2 -- Pack 1106 -- Tech 3
  {
    sessionCode: 'SES-VW-012',
    batteryPackId: '11111111-1111-4111-8111-111111111106',
    procedureCode: 'PROC-VW-001',
    initialOperator: 'TECH_3',
    createdAtIso: '2026-12-30T07:00:00.000Z',
    initialSummary:
      'DEMO planned intake documentation session for Meridian Touring-HV consignment VW-CON-2026-128.',
    expectedFinalStatus: 'PLANNED',
    timeline: [],
  },
];

export interface SeedTeardownSessionResult {
  id: string;
  sessionCode: string;
  batteryPackId: string;
  procedureCode: string;
  procedureVersionId: string;
  procedureVersionNumber: number;
  assignedOperatorEmail: string;
  status: TeardownSessionStatus;
  observationCount: number;
  eventCount: number;
  action: 'CREATED' | 'UPDATED' | 'PRESERVED';
  details: string;
}

export function validateD3SessionFixtures(knownBatteryPackIds: ReadonlySet<string>): void {
  const seenCodes = new Set<string>();
  const dummyUuid = '00000000-0000-4000-8000-000000000099';

  for (const spec of DEMO_TEARDOWN_SESSIONS) {
    if (seenCodes.has(spec.sessionCode)) {
      throw new Error(`Seed guard failed: duplicate session code "${spec.sessionCode}".`);
    }
    seenCodes.add(spec.sessionCode);

    if (!knownBatteryPackIds.has(spec.batteryPackId)) {
      throw new Error(
        `Seed guard failed: session "${spec.sessionCode}" references unknown seed battery pack "${spec.batteryPackId}".`,
      );
    }

    createTeardownSessionSchema.parse({
      sessionCode: spec.sessionCode,
      batteryPackId: spec.batteryPackId,
      procedureVersionId: dummyUuid,
      assignedOperatorId: dummyUuid,
      summary: spec.initialSummary,
      isDemo: true,
    });

    let prevMs = Date.parse(spec.createdAtIso);
    if (Number.isNaN(prevMs)) {
      throw new Error(`Seed guard failed: invalid createdAtIso on "${spec.sessionCode}".`);
    }

    let simulatedStatus: TeardownSessionStatus = 'PLANNED';
    for (const action of spec.timeline) {
      const tsMs = Date.parse(action.atIso);
      if (Number.isNaN(tsMs) || tsMs <= prevMs) {
        throw new Error(
          `Seed guard failed: non-monotonic timestamp "${action.atIso}" on "${spec.sessionCode}".`,
        );
      }
      prevMs = tsMs;

      if (action.type === 'REASSIGN') {
        if (simulatedStatus === 'COMPLETED' || simulatedStatus === 'CANCELLED') {
          throw new Error(
            `Seed guard failed: cannot reassign session "${spec.sessionCode}" in status ${simulatedStatus}.`,
          );
        }
        reassignSessionOperatorSchema.parse({ operatorId: dummyUuid, notes: action.notes });
      } else if (action.type === 'START') {
        if (simulatedStatus !== 'PLANNED') {
          throw new Error(
            `Seed guard failed: cannot START session "${spec.sessionCode}" from ${simulatedStatus}.`,
          );
        }
        sessionTransitionNotesSchema.parse({ notes: action.notes });
        simulatedStatus = 'IN_PROGRESS';
      } else if (action.type === 'PAUSE') {
        if (simulatedStatus !== 'IN_PROGRESS') {
          throw new Error(
            `Seed guard failed: cannot PAUSE session "${spec.sessionCode}" from ${simulatedStatus}.`,
          );
        }
        sessionTransitionNotesSchema.parse({ notes: action.notes });
        simulatedStatus = 'PAUSED';
      } else if (action.type === 'RESUME') {
        if (simulatedStatus !== 'PAUSED') {
          throw new Error(
            `Seed guard failed: cannot RESUME session "${spec.sessionCode}" from ${simulatedStatus}.`,
          );
        }
        sessionTransitionNotesSchema.parse({ notes: action.notes });
        simulatedStatus = 'IN_PROGRESS';
      } else if (action.type === 'COMPLETE') {
        if (simulatedStatus !== 'IN_PROGRESS') {
          throw new Error(
            `Seed guard failed: cannot COMPLETE session "${spec.sessionCode}" from ${simulatedStatus}.`,
          );
        }
        completeSessionSchema.parse({ summary: action.summary });
        simulatedStatus = 'COMPLETED';
      } else if (action.type === 'OBSERVATION') {
        if (simulatedStatus !== 'IN_PROGRESS' && simulatedStatus !== 'PAUSED') {
          throw new Error(
            `Seed guard failed: cannot record observation on "${spec.sessionCode}" in status ${simulatedStatus}.`,
          );
        }
        createSessionObservationSchema.parse({
          observationType: action.observationType,
          description: action.description,
          referenceMetadata: action.referenceMetadata,
        });
      }
    }

    if (simulatedStatus !== spec.expectedFinalStatus) {
      throw new Error(
        `Seed guard failed: session "${spec.sessionCode}" simulated final status ${simulatedStatus} != expected ${spec.expectedFinalStatus}.`,
      );
    }
  }
}

export async function seedDemoTeardownSessions(params: {
  organizationId: string;
  operatorIds: Record<OperationsUserKey, string>;
  procedureRepository: ProcedureRepository;
  sessionRepository: SessionRepository;
  auditRepository: AuditRepository;
  notificationService?: NotificationService;
}): Promise<SeedTeardownSessionResult[]> {
  const {
    organizationId,
    operatorIds,
    procedureRepository,
    sessionRepository,
    auditRepository,
    notificationService,
  } = params;

  const supervisorId = operatorIds.SUPERVISOR;

  // Verify every operator is eligible to execute sessions in voltworks-demo
  for (const key of ['TECH_1', 'TECH_2', 'TECH_3'] as const) {
    const eligible = await sessionRepository.isEligibleOperator(organizationId, operatorIds[key]);
    if (!eligible) {
      throw new Error(
        `Seed guard aborted: synthetic operator ${key} (${operatorIds[key]}) is not eligible to execute teardown sessions in organization ${organizationId}.`,
      );
    }
  }

  // Resolve and cryptographically verify the exact approved ProcedureVersion IDs from D2
  const approvedVersionsByCode = new Map<
    'PROC-VW-001' | 'PROC-VW-002',
    { versionId: string; versionNumber: number }
  >();

  for (const code of ['PROC-VW-001', 'PROC-VW-002'] as const) {
    const procRef = await procedureRepository.findByCode(organizationId, code);
    if (!procRef) {
      throw new Error(
        `Seed guard aborted: required approved D2 procedure "${code}" was not found in organization ${organizationId}.`,
      );
    }
    const detail = await procedureRepository.findById(organizationId, procRef.id);
    if (!detail || !detail.activeApprovedVersion) {
      throw new Error(
        `Seed guard aborted: required D2 procedure "${code}" has no active APPROVED version.`,
      );
    }
    const target = await sessionRepository.findProcedureVersionForEligibility(
      organizationId,
      detail.activeApprovedVersion.id,
    );
    if (!target) {
      throw new Error(
        `Seed guard aborted: active approved version for "${code}" could not be loaded for eligibility verification.`,
      );
    }
    const integrity = verifyApprovedVersionIntegrity(target.procedure, target.version);
    if (!integrity.ok) {
      throw new Error(
        `Seed guard aborted: procedure "${code}" v${target.version.versionNumber} failed fail-closed integrity verification: ${integrity.reason}`,
      );
    }
    approvedVersionsByCode.set(code, {
      versionId: target.version.id,
      versionNumber: target.version.versionNumber,
    });
  }

  const results: SeedTeardownSessionResult[] = [];

  for (const spec of DEMO_TEARDOWN_SESSIONS) {
    const existingRef = await sessionRepository.findByCode(organizationId, spec.sessionCode);

    if (existingRef) {
      const existing = await sessionRepository.findById(organizationId, existingRef.id);
      if (!existing) {
        throw new Error(
          `Seed guard aborted: session code "${spec.sessionCode}" resolved to missing ID ${existingRef.id}.`,
        );
      }
      if (!existing.isDemo) {
        throw new Error(
          `Seed guard aborted: session "${spec.sessionCode}" (${existing.id}) is OPERATIONAL (isDemo = false) and must not be modified.`,
        );
      }
      const history = await sessionRepository.getHistory(organizationId, existing.id);
      results.push({
        id: existing.id,
        sessionCode: existing.sessionCode,
        batteryPackId: existing.batteryPackId,
        procedureCode: existing.procedureVersion.procedureCode,
        procedureVersionId: existing.procedureVersionId,
        procedureVersionNumber: existing.procedureVersion.versionNumber,
        assignedOperatorEmail: existing.assignedOperator.email,
        status: existing.status,
        observationCount: existing.observationCount,
        eventCount: history?.events.length ?? 0,
        action: 'PRESERVED',
        details: 'Existing DEMO teardown session, observations, and event history preserved.',
      });
      continue;
    }

    const batteryExists = await sessionRepository.batteryPackExists(
      organizationId,
      spec.batteryPackId,
    );
    if (!batteryExists) {
      throw new Error(
        `Seed guard aborted: battery pack ${spec.batteryPackId} for session "${spec.sessionCode}" does not exist in organization ${organizationId}.`,
      );
    }

    const approvedProc = approvedVersionsByCode.get(spec.procedureCode)!;
    let currentOperatorId = operatorIds[spec.initialOperator];

    const createPayload = createTeardownSessionSchema.parse({
      sessionCode: spec.sessionCode,
      batteryPackId: spec.batteryPackId,
      procedureVersionId: approvedProc.versionId,
      assignedOperatorId: currentOperatorId,
      summary: spec.initialSummary,
      isDemo: true,
    });

    const createdAt = new Date(spec.createdAtIso);
    let current = await sessionRepository.create(
      organizationId,
      createPayload,
      supervisorId,
      createdAt,
      notificationService
        ? async (tx, session) => {
            await notificationService.notifySessionAssigned({
              organizationId,
              session,
              actorUserId: supervisorId,
              isReassignment: false,
              eventId: session.id,
              timestamp: createdAt,
              tx,
            });
          }
        : undefined,
    );

    await auditRepository.record({
      organizationId,
      actorUserId: supervisorId,
      action: 'session.created',
      resourceType: 'teardown_session',
      resourceId: current.id,
      metadata: {
        sessionCode: current.sessionCode,
        batteryPackId: current.batteryPackId,
        procedureVersionId: current.procedureVersionId,
        assignedOperatorId: current.assignedOperator.id,
        isDemo: true,
        seededBy: 'phase-d3-seed',
      },
    });

    for (const action of spec.timeline) {
      const ts = new Date(action.atIso);

      if (action.type === 'REASSIGN') {
        const nextOperatorId = operatorIds[action.toOperator];
        const parsedReassign = reassignSessionOperatorSchema.parse({
          operatorId: nextOperatorId,
          notes: action.notes,
        });
        const previousOperatorId = currentOperatorId;
        const reassigned = await sessionRepository.reassignOperator({
          organizationId,
          sessionId: current.id,
          operatorId: parsedReassign.operatorId,
          actorUserId: supervisorId,
          timestamp: ts,
          notes: parsedReassign.notes ?? null,
          onBeforeCommit: notificationService
            ? async (tx, payload) => {
                await notificationService.notifySessionAssigned({
                  organizationId,
                  session: payload.session,
                  actorUserId: supervisorId,
                  isReassignment: true,
                  eventId: payload.eventId,
                  timestamp: ts,
                  tx,
                });
              }
            : undefined,
        });
        if (!reassigned) {
          throw new Error(`Seed failed: could not reassign session "${spec.sessionCode}".`);
        }
        current = reassigned;
        currentOperatorId = nextOperatorId;

        await auditRepository.record({
          organizationId,
          actorUserId: supervisorId,
          action: 'session.reassigned',
          resourceType: 'teardown_session',
          resourceId: current.id,
          metadata: {
            previousOperatorId,
            assignedOperatorId: nextOperatorId,
            seededBy: 'phase-d3-seed',
          },
        });
      } else if (action.type === 'START') {
        const parsedNotes = sessionTransitionNotesSchema.parse({ notes: action.notes });
        // Re-check approved procedure eligibility before start, matching POST /api/sessions/:id/start
        const target = await sessionRepository.findProcedureVersionForEligibility(
          organizationId,
          current.procedureVersionId,
        );
        if (!target || !verifyApprovedVersionIntegrity(target.procedure, target.version).ok) {
          throw new Error(
            `Seed guard aborted: pinned procedure version for "${spec.sessionCode}" is not eligible at start.`,
          );
        }

        const started = await sessionRepository.transitionStatus({
          organizationId,
          sessionId: current.id,
          expectedFrom: ['PLANNED'],
          toStatus: 'IN_PROGRESS',
          eventType: 'STARTED',
          actorUserId: currentOperatorId,
          timestamp: ts,
          notes: parsedNotes.notes ?? null,
          onBeforeCommit: notificationService
            ? async (tx, payload) => {
                await notificationService.notifySessionStatusChanged({
                  organizationId,
                  session: payload.session,
                  fromStatus: payload.fromStatus,
                  toStatus: 'IN_PROGRESS',
                  actorUserId: currentOperatorId,
                  eventId: payload.eventId,
                  timestamp: ts,
                  tx,
                });
              }
            : undefined,
        });
        if (!started) {
          throw new Error(`Seed failed: could not start session "${spec.sessionCode}".`);
        }
        current = started;

        await auditRepository.record({
          organizationId,
          actorUserId: currentOperatorId,
          action: 'session.started',
          resourceType: 'teardown_session',
          resourceId: current.id,
          metadata: {
            procedureVersionId: current.procedureVersionId,
            seededBy: 'phase-d3-seed',
          },
        });
      } else if (action.type === 'PAUSE') {
        const parsedNotes = sessionTransitionNotesSchema.parse({ notes: action.notes });
        const paused = await sessionRepository.transitionStatus({
          organizationId,
          sessionId: current.id,
          expectedFrom: ['IN_PROGRESS'],
          toStatus: 'PAUSED',
          eventType: 'PAUSED',
          actorUserId: currentOperatorId,
          timestamp: ts,
          notes: parsedNotes.notes ?? null,
          onBeforeCommit: notificationService
            ? async (tx, payload) => {
                await notificationService.notifySessionStatusChanged({
                  organizationId,
                  session: payload.session,
                  fromStatus: payload.fromStatus,
                  toStatus: 'PAUSED',
                  actorUserId: currentOperatorId,
                  eventId: payload.eventId,
                  timestamp: ts,
                  tx,
                });
              }
            : undefined,
        });
        if (!paused) {
          throw new Error(`Seed failed: could not pause session "${spec.sessionCode}".`);
        }
        current = paused;

        await auditRepository.record({
          organizationId,
          actorUserId: currentOperatorId,
          action: 'session.paused',
          resourceType: 'teardown_session',
          resourceId: current.id,
          metadata: { seededBy: 'phase-d3-seed' },
        });
      } else if (action.type === 'RESUME') {
        const parsedNotes = sessionTransitionNotesSchema.parse({ notes: action.notes });
        const resumed = await sessionRepository.transitionStatus({
          organizationId,
          sessionId: current.id,
          expectedFrom: ['PAUSED'],
          toStatus: 'IN_PROGRESS',
          eventType: 'RESUMED',
          actorUserId: currentOperatorId,
          timestamp: ts,
          notes: parsedNotes.notes ?? null,
          onBeforeCommit: notificationService
            ? async (tx, payload) => {
                await notificationService.notifySessionStatusChanged({
                  organizationId,
                  session: payload.session,
                  fromStatus: payload.fromStatus,
                  toStatus: 'IN_PROGRESS',
                  actorUserId: currentOperatorId,
                  eventId: payload.eventId,
                  timestamp: ts,
                  tx,
                });
              }
            : undefined,
        });
        if (!resumed) {
          throw new Error(`Seed failed: could not resume session "${spec.sessionCode}".`);
        }
        current = resumed;

        await auditRepository.record({
          organizationId,
          actorUserId: currentOperatorId,
          action: 'session.resumed',
          resourceType: 'teardown_session',
          resourceId: current.id,
          metadata: { seededBy: 'phase-d3-seed' },
        });
      } else if (action.type === 'COMPLETE') {
        const parsedComplete = completeSessionSchema.parse({ summary: action.summary });
        const completed = await sessionRepository.transitionStatus({
          organizationId,
          sessionId: current.id,
          expectedFrom: ['IN_PROGRESS'],
          toStatus: 'COMPLETED',
          eventType: 'COMPLETED',
          actorUserId: currentOperatorId,
          timestamp: ts,
          summary: parsedComplete.summary,
          onBeforeCommit: notificationService
            ? async (tx, payload) => {
                await notificationService.notifySessionStatusChanged({
                  organizationId,
                  session: payload.session,
                  fromStatus: payload.fromStatus,
                  toStatus: 'COMPLETED',
                  actorUserId: currentOperatorId,
                  eventId: payload.eventId,
                  timestamp: ts,
                  tx,
                });
              }
            : undefined,
        });
        if (!completed) {
          throw new Error(`Seed failed: could not complete session "${spec.sessionCode}".`);
        }
        current = completed;

        await auditRepository.record({
          organizationId,
          actorUserId: currentOperatorId,
          action: 'session.completed',
          resourceType: 'teardown_session',
          resourceId: current.id,
          metadata: {
            procedureVersionId: current.procedureVersionId,
            observationCount: current.observationCount,
            seededBy: 'phase-d3-seed',
          },
        });
      } else if (action.type === 'OBSERVATION') {
        const parsedObs = createSessionObservationSchema.parse({
          observationType: action.observationType,
          description: action.description,
          referenceMetadata: action.referenceMetadata,
        });
        const obs = await sessionRepository.addObservation({
          organizationId,
          sessionId: current.id,
          data: parsedObs,
          recordedById: currentOperatorId,
          recordedAt: ts,
        });
        if (!obs) {
          throw new Error(
            `Seed failed: could not record observation on session "${spec.sessionCode}".`,
          );
        }

        await auditRepository.record({
          organizationId,
          actorUserId: currentOperatorId,
          action: 'session.observation_recorded',
          resourceType: 'session_observation',
          resourceId: obs.id,
          metadata: {
            sessionId: current.id,
            observationType: obs.observationType,
            seededBy: 'phase-d3-seed',
          },
        });
      }
    }

    const finalSession = await sessionRepository.findById(organizationId, current.id);
    const history = await sessionRepository.getHistory(organizationId, current.id);
    if (!finalSession || finalSession.status !== spec.expectedFinalStatus) {
      throw new Error(
        `Seed verification failed: session "${spec.sessionCode}" ended in status ${finalSession?.status}, expected ${spec.expectedFinalStatus}.`,
      );
    }

    results.push({
      id: finalSession.id,
      sessionCode: finalSession.sessionCode,
      batteryPackId: finalSession.batteryPackId,
      procedureCode: finalSession.procedureVersion.procedureCode,
      procedureVersionId: finalSession.procedureVersionId,
      procedureVersionNumber: finalSession.procedureVersion.versionNumber,
      assignedOperatorEmail: finalSession.assignedOperator.email,
      status: finalSession.status,
      observationCount: finalSession.observationCount,
      eventCount: history?.events.length ?? 0,
      action: 'CREATED',
      details: `Created via lifecycle transitions (${finalSession.status}, ${finalSession.observationCount} observations, ${history?.events.length ?? 0} events).`,
    });
  }

  return results;
}
