import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createBatteryPackSchema,
  createOrganizationSchema,
  createProcedureSchema,
  createProcedureVersionSchema,
  DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
  DEFAULT_DEMO_ORGANIZATION_ID,
  DEFAULT_DEMO_ORGANIZATION_NAME,
  DEFAULT_DEMO_ORGANIZATION_SLUG,
  LEGACY_DEMO_ORGANIZATION_SLUG,
  reviewProcedureVersionSchema,
  type ProcedureSourceReference,
  type ProcedureStatus,
  type ProcedureStep,
  type ReviewDecision,
  type Role,
} from '@battery-teardown/shared';

import { prisma as defaultPrisma } from '../src/db/prisma.js';
import { assertCanReviewProcedure } from '../src/middleware/auth.js';
import {
  verifyApprovedVersionIntegrity,
  verifyVersionHashIntegrity,
} from '../src/procedures/integrity.js';
import {
  defaultAuditRepository,
  type AuditRepository,
} from '../src/repositories/authRepository.js';
import {
  defaultEvidenceRepository,
  type EvidenceRepository,
} from '../src/repositories/evidenceRepository.js';
import {
  defaultIncidentRepository,
  type IncidentRepository,
} from '../src/repositories/incidentRepository.js';
import {
  defaultProcedureRepository,
  type ProcedureRepository,
} from '../src/repositories/procedureRepository.js';
import {
  defaultSessionRepository,
  type SessionRepository,
} from '../src/repositories/sessionRepository.js';
import {
  defaultNotificationService,
  type NotificationService,
} from '../src/services/notificationService.js';
import { defaultEvidenceStorage, type EvidenceStorage } from '../src/storage/evidenceStorage.js';
import {
  DEMO_EVIDENCE_ITEMS,
  seedDemoEvidence,
  validateD4EvidenceFixtures,
  type DemoEvidenceSpec,
  type SeedEvidenceResult,
} from './seedEvidence.js';
import {
  DEMO_INCIDENTS,
  DEMO_SAFETY_USERS,
  seedDemoIncidents,
  validateD5IncidentFixtures,
  type DemoIncidentSpec,
  type DemoSafetyUserSpec,
  type SafetyUserKey,
  type SeedIncidentResult,
} from './seedIncidents.js';
import {
  DEMO_OPERATIONS_USERS,
  DEMO_TEARDOWN_SESSIONS,
  seedDemoTeardownSessions,
  validateD3SessionFixtures,
  type DemoOperationsUserSpec,
  type DemoTeardownSessionSpec,
  type OperationsUserKey,
  type SeedTeardownSessionResult,
} from './seedSessions.js';

export {
  DEMO_EVIDENCE_ITEMS,
  DEMO_INCIDENTS,
  DEMO_OPERATIONS_USERS,
  DEMO_SAFETY_USERS,
  DEMO_TEARDOWN_SESSIONS,
  type DemoEvidenceSpec,
  type DemoIncidentSpec,
  type DemoOperationsUserSpec,
  type DemoSafetyUserSpec,
  type DemoTeardownSessionSpec,
  type OperationsUserKey,
  type SafetyUserKey,
  type SeedEvidenceResult,
  type SeedIncidentResult,
  type SeedTeardownSessionResult,
};

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, '../../../.env');

if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

/**
 * Non-Argon2 sentinel hash used for synthetic DEMO governance identities.
 * verifyPassword() fails closed (returns false) for any input against this value,
 * keeping seeded governance identities non-loginable in hosted DEMO environments.
 */
export const DEMO_NON_LOGIN_PASSWORD_HASH = '!DEMO_SEED_ACCOUNT_LOGIN_DISABLED!';

export const DEFAULT_DEMO_ORGANIZATION = {
  id: DEFAULT_DEMO_ORGANIZATION_ID,
  name: DEFAULT_DEMO_ORGANIZATION_NAME,
  slug: DEFAULT_DEMO_ORGANIZATION_SLUG,
  description: DEFAULT_DEMO_ORGANIZATION_DESCRIPTION,
  status: 'ACTIVE' as const,
  isDemo: true as const,
};

export interface DemoGovernanceUserSpec {
  id: string;
  email: string;
  displayName: string;
  role: Extract<Role, 'AUTHOR' | 'REVIEWER'>;
}

/**
 * Minimum non-privileged synthetic DEMO governance identities scoped strictly
 * to VoltWorks Battery Operations (voltworks-demo).
 *
 * Required because:
 * - ADMINISTRATOR does not hold procedures:draft_write or procedures:review.
 * - Separation of duties (assertCanReviewProcedure & verifyApprovedVersionIntegrity)
 *   prohibits any single user from approving a procedure version they authored or submitted.
 * - Both accounts have isPlatformAdmin = false and non-loginable password hashes.
 */
export const DEMO_GOVERNANCE_USERS: readonly DemoGovernanceUserSpec[] = [
  {
    id: '22222222-2222-4222-8222-222222222201',
    email: 'demo.author@voltworks-demo.example',
    displayName: 'DEMO Author -- VoltWorks Documentation',
    role: 'AUTHOR',
  },
  {
    id: '22222222-2222-4222-8222-222222222202',
    email: 'demo.reviewer@voltworks-demo.example',
    displayName: 'DEMO Reviewer -- VoltWorks Governance',
    role: 'REVIEWER',
  },
];

export interface DemoBatteryPackSpec {
  id: string;
  manufacturer: string;
  modelName: string;
  chemistry: string | null;
  packConfiguration: string | null;
  nominalVoltageV: number | null;
  capacityAh: number | null;
  energyCapacityKwh: number | null;
  sourceReference: string;
  isDemo: true;
}

/**
 * Coherent synthetic DEMO battery pack dataset for VoltWorks Battery Operations
 * (Bengaluru, India -- battery refurbishment and recycling).
 *
 * - Records ...1101 through ...1103 preserve the original 3 seeded synthetic packs
 *   without overwriting or deleting pre-existing DEMO records.
 * - Records ...1104 through ...1108 expand the catalogue to 8 diverse packs across
 *   chemistries (LFP, NMC, NCA, LTO, and unspecified intake), voltage tiers
 *   (51.2 V to 614.4 V), and fictional regional/industrial OEMs.
 * - All specifications are illustrative synthetic values only; never real OEM data.
 */
export const DEMO_BATTERY_PACKS: readonly DemoBatteryPackSpec[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    manufacturer: 'DEMO -- Meridian Mobility',
    modelName: 'DEMO Pack-A (Synthetic Example)',
    chemistry: 'LFP (DEMO)',
    packConfiguration: 'DEMO 100S1P',
    nominalVoltageV: 320,
    capacityAh: 150,
    energyCapacityKwh: 48,
    sourceReference:
      'DEMO -- Synthetic demonstration record for catalogue testing. Not a real manufacturer specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    manufacturer: 'DEMO -- Northstar Cells',
    modelName: 'DEMO Pack-B (Synthetic Example)',
    chemistry: 'NMC (DEMO)',
    packConfiguration: 'DEMO 96S2P',
    nominalVoltageV: 350,
    capacityAh: 200,
    energyCapacityKwh: 70,
    sourceReference:
      'DEMO -- Synthetic demonstration record for catalogue testing. Not a real manufacturer specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    manufacturer: 'DEMO -- Solaris Industrial',
    modelName: 'DEMO Pack-C (Partial Spec Example)',
    chemistry: null,
    packConfiguration: null,
    nominalVoltageV: null,
    capacityAh: null,
    energyCapacityKwh: null,
    sourceReference:
      'DEMO -- Synthetic partial-record example demonstrating nullable technical specification fields.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    manufacturer: 'DEMO -- Deccan E-Drive',
    modelName: 'DEMO Swappable-2W 51V (Synthetic)',
    chemistry: 'LFP (DEMO)',
    packConfiguration: 'DEMO 16S2P',
    nominalVoltageV: 51.2,
    capacityAh: 60,
    energyCapacityKwh: 3.07,
    sourceReference:
      'DEMO -- Synthetic VoltWorks intake profile for removable two-wheeler refurbishment packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    manufacturer: 'DEMO -- Kaveri Fleet Systems',
    modelName: 'DEMO Cargo-3W 72V (Synthetic)',
    chemistry: 'NMC (DEMO)',
    packConfiguration: 'DEMO 20S4P',
    nominalVoltageV: 72,
    capacityAh: 120,
    energyCapacityKwh: 8.64,
    sourceReference:
      'DEMO -- Synthetic VoltWorks intake profile for light commercial three-wheeler fleet packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    manufacturer: 'DEMO -- Meridian Mobility',
    modelName: 'DEMO Touring-HV 400V (Synthetic)',
    chemistry: 'NCA (DEMO)',
    packConfiguration: 'DEMO 110S3P',
    nominalVoltageV: 396,
    capacityAh: 185,
    energyCapacityKwh: 73.26,
    sourceReference:
      'DEMO -- Synthetic VoltWorks intake profile for high-voltage passenger EV traction packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111107',
    manufacturer: 'DEMO -- Sahyadri Transit Power',
    modelName: 'DEMO TransitBus-HV 614V (Synthetic)',
    chemistry: 'LTO (DEMO)',
    packConfiguration: 'DEMO 256S2P',
    nominalVoltageV: 614.4,
    capacityAh: 160,
    energyCapacityKwh: 98.3,
    sourceReference:
      'DEMO -- Synthetic VoltWorks intake profile for heavy-duty transit bus fast-charge packs. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111108',
    manufacturer: 'DEMO -- Solaris Industrial',
    modelName: 'DEMO GridRack-ESS 51V (Synthetic)',
    chemistry: 'LFP (DEMO)',
    packConfiguration: 'DEMO 16S1P',
    nominalVoltageV: 51.2,
    capacityAh: 280,
    energyCapacityKwh: 14.34,
    sourceReference:
      'DEMO -- Synthetic VoltWorks intake profile for stationary telecom and energy-storage rack modules. Plausible illustrative values only; not a verified OEM specification.',
    isDemo: true,
  },
];

export interface DemoProcedureVersionSpec {
  scope: string;
  steps: ProcedureStep[];
  sourceReferences: ProcedureSourceReference[];
  changeSummary: string;
  submitForReview: boolean;
  review?: {
    decision: ReviewDecision;
    comments: string;
  };
}

export interface DemoProcedureSpec {
  code: string;
  title: string;
  summary: string;
  batteryPackId: string;
  batteryModelLabel: string;
  isDemo: true;
  expectedLatestStatus: ProcedureStatus;
  versions: readonly DemoProcedureVersionSpec[];
}

/**
 * Five synthetic governance & administrative documentation procedures for
 * VoltWorks Battery Operations (Phase D2).
 *
 * - Strictly administrative and documentation templates -- NOT physical battery
 *   disassembly or dismantling instructions.
 * - Explicitly marked isDemo = true, contentOrigin = 'DEMO_SYNTHETIC', isAiGenerated = false.
 * - Lifecycle distribution across the 5 procedures:
 *   - 2 APPROVED (PROC-VW-001 with v1 ARCHIVED -> v2 APPROVED supersession;
 *                 PROC-VW-002 with v1 REJECTED -> v2 APPROVED revision cycle)
 *   - 1 IN_REVIEW (PROC-VW-003 v1 awaiting independent review)
 *   - 1 DRAFT     (PROC-VW-004 v1 under authoring)
 *   - 1 REJECTED  (PROC-VW-005 v1 rejected pending v2 revision)
 */
export const DEMO_PROCEDURES: readonly DemoProcedureSpec[] = [
  {
    code: 'PROC-VW-001',
    title: 'DEMO -- Battery Intake Documentation',
    summary:
      'Synthetic DEMO administrative template for recording consignment receipt, intake metadata, and custody handover forms at VoltWorks Battery Operations.',
    batteryPackId: '11111111-1111-4111-8111-111111111101',
    batteryModelLabel: 'DEMO -- Meridian Mobility / DEMO Pack-A (Synthetic Example)',
    isDemo: true,
    expectedLatestStatus: 'APPROVED',
    versions: [
      {
        scope:
          'DEMO administrative intake record-keeping for received battery packs prior to storage staging. Covers consignment logging and paperwork verification only.',
        changeSummary: 'Initial synthetic DEMO draft for intake consignment documentation.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Log Consignment Receipt',
            description:
              'Record the consignment reference number, receipt timestamp, originating dispatch code, and pack count in the VoltWorks intake register.',
            safetyNote:
              'DEMO governance note: Administrative documentation template only; follow organization-approved site protocols for physical receiving.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Verify Intake Paperwork Completeness',
            description:
              'Confirm the shipping manifest and chain-of-custody transfer slip match the catalogue entry before assigning a VoltWorks intake dossier ID.',
            safetyNote: null,
          },
          {
            stepNumber: 3,
            title: 'DEMO Step 3 -- Update Intake Record Status',
            description:
              'Set the intake dossier status to Logged and notify the scheduling supervisor that administrative documentation is ready for review.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Intake Register Template',
            citation: 'DEMO-VW-DOC-001 Rev 1.0 (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: true,
        review: {
          decision: 'APPROVED',
          comments:
            'DEMO governance approval: Intake logging sequence and consignment verification fields satisfy VoltWorks synthetic documentation standards for v1 release.',
        },
      },
      {
        scope:
          'DEMO administrative intake record-keeping for received battery packs prior to storage staging. Includes mandatory exception logging for incomplete consignment paperwork.',
        changeSummary:
          'Added documentation exception-flagging step and completeness sign-off for incomplete consignment packets.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Log Consignment Receipt',
            description:
              'Record the consignment reference number, receipt timestamp, originating dispatch code, and pack count in the VoltWorks intake register.',
            safetyNote:
              'DEMO governance note: Administrative documentation template only; follow organization-approved site protocols for physical receiving.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Verify Intake Paperwork Completeness',
            description:
              'Confirm the shipping manifest and chain-of-custody transfer slip match the catalogue entry before assigning a VoltWorks intake dossier ID.',
            safetyNote: null,
          },
          {
            stepNumber: 3,
            title: 'DEMO Step 3 -- Flag Documentation Exceptions',
            description:
              'If any required consignment identifier or reference document is absent, record a documentation exception note and route the dossier for supervisor review before scheduling.',
            safetyNote: null,
          },
          {
            stepNumber: 4,
            title: 'DEMO Step 4 -- Finalize Intake Dossier Sign-Off',
            description:
              'Confirm all mandatory intake register fields are complete, record operator initials and timestamp, and release the dossier for downstream scheduling.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Intake Register Template',
            citation: 'DEMO-VW-DOC-001 Rev 2.0 (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: true,
        review: {
          decision: 'APPROVED',
          comments:
            'DEMO governance approval: Revision v2 adds clear exception-flagging and sign-off controls while preserving audit traceability; approved to supersede v1.',
        },
      },
    ],
  },
  {
    code: 'PROC-VW-002',
    title: 'DEMO -- Visual Inspection Record',
    summary:
      'Synthetic DEMO template for completing standardized non-intrusive visual inspection records and condition-code classifications for received battery packs.',
    batteryPackId: '11111111-1111-4111-8111-111111111104',
    batteryModelLabel: 'DEMO -- Deccan E-Drive / DEMO Swappable-2W 51V (Synthetic)',
    isDemo: true,
    expectedLatestStatus: 'APPROVED',
    versions: [
      {
        scope:
          'DEMO documentation template for recording non-intrusive visual inspection notes on received battery enclosures.',
        changeSummary: 'Initial synthetic DEMO draft for visual inspection record-keeping.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Open Visual Inspection Record',
            description:
              'Create a dated inspection record linked to the battery pack intake dossier ID.',
            safetyNote:
              'DEMO governance note: Non-intrusive administrative record template only; not a physical inspection or handling instruction.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Enter Free-Text Visual Notes',
            description:
              'Summarize general observations regarding exterior label visibility and housing condition.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Visual Inspection Log Standard',
            citation: 'DEMO-VW-DOC-002 Rev 0.9 (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: true,
        review: {
          decision: 'REJECTED',
          comments:
            'DEMO governance rejection: Free-text visual notes alone are insufficient for audit consistency. Revise in v2 to require standardized condition codes and explicit record completeness sign-off.',
        },
      },
      {
        scope:
          'DEMO documentation template for recording standardized non-intrusive visual inspection observations, condition codes, and completeness sign-off entries.',
        changeSummary:
          'Addressed v1 rejection comments by adding standardized condition-code classification and mandatory form completeness sign-off.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Open Visual Inspection Record',
            description:
              'Create a dated visual inspection record linked to the battery pack intake dossier ID and VoltWorks catalogue entry.',
            safetyNote:
              'DEMO governance note: Non-intrusive administrative record template only; not a physical inspection or handling instruction.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Record Standardized Condition Codes',
            description:
              'Log exterior label legibility, enclosure condition summary, and documentation alignment using VoltWorks synthetic condition codes (Pass, Flagged, Escalate).',
            safetyNote: null,
          },
          {
            stepNumber: 3,
            title: 'DEMO Step 3 -- Complete Record Sign-Off',
            description:
              'Verify every mandatory checklist field is populated, reference any escalation ticket if flagged, and save the timestamped visual inspection record.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Visual Inspection Log Standard',
            citation: 'DEMO-VW-DOC-002 Rev 1.0 (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: true,
        review: {
          decision: 'APPROVED',
          comments:
            'DEMO governance approval: Revision v2 addresses v1 rejection feedback with structured condition codes and mandatory sign-off; approved for technician access.',
        },
      },
    ],
  },
  {
    code: 'PROC-VW-003',
    title: 'DEMO -- Battery Identification and Traceability',
    summary:
      'Synthetic DEMO administrative procedure for assigning internal traceability codes and documenting partial-specification battery pack records without guessing missing values.',
    batteryPackId: '11111111-1111-4111-8111-111111111103',
    batteryModelLabel: 'DEMO -- Solaris Industrial / DEMO Pack-C (Partial Spec Example)',
    isDemo: true,
    expectedLatestStatus: 'IN_REVIEW',
    versions: [
      {
        scope:
          'DEMO governance workflow for assigning internal VoltWorks asset tags, reconciling catalogue metadata, and explicitly recording unspecified technical fields.',
        changeSummary:
          'Submitted v1 for independent governance review covering partial-spec traceability.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Transcribe Existing Label Identifiers',
            description:
              'Check whether accompanying paperwork or pack markings include a supplier batch code or serial reference and record it verbatim in the traceability register.',
            safetyNote:
              'DEMO governance note: Administrative traceability template only; never infer or fabricate missing manufacturer specifications.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Reconcile Catalogue Specifications',
            description:
              'Link the dossier to the corresponding VoltWorks catalogue record and leave unverified technical fields explicitly null or marked Unspecified.',
            safetyNote: null,
          },
          {
            stepNumber: 3,
            title: 'DEMO Step 3 -- Issue Internal Traceability ID',
            description:
              'Assign a unique VoltWorks synthetic tracking identifier and record the cross-reference across the intake dossier for downstream audit continuity.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Traceability Ledger Specification',
            citation: 'DEMO-VW-DOC-003 Rev 1.0-RC (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: true,
      },
    ],
  },
  {
    code: 'PROC-VW-004',
    title: 'DEMO -- Inspection Evidence Capture',
    summary:
      'Synthetic DEMO draft standard defining file naming conventions, metadata indexing, and relational evidence association for inspection records.',
    batteryPackId: '11111111-1111-4111-8111-111111111105',
    batteryModelLabel: 'DEMO -- Kaveri Fleet Systems / DEMO Cargo-3W 72V (Synthetic)',
    isDemo: true,
    expectedLatestStatus: 'DRAFT',
    versions: [
      {
        scope:
          'DEMO administrative standard for naming, categorizing, and linking inspection images and PDF documents within the Evidence module. Currently in draft authoring.',
        changeSummary: 'Initial working draft for evidence capture metadata conventions.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Prepare Evidence Metadata',
            description:
              'Record the evidence category, capture date, and target battery pack or session identifier prior to uploading files.',
            safetyNote:
              'DEMO governance note: Digital record indexing and evidence management template only.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Apply Standardized Naming Format',
            description:
              'Name digital inspection attachments using the synthetic pattern VW-DEMO-<PACK>-<YYYYMMDD>-<SEQ> to maintain consistent audit sorting.',
            safetyNote: null,
          },
          {
            stepNumber: 3,
            title: 'DEMO Step 3 -- Associate Evidence Record',
            description:
              'Link the uploaded file to the target battery pack, observation, or incident entry and confirm SHA-256 checksum persistence.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Evidence Indexing Guide',
            citation: 'DEMO-VW-DOC-004 Draft 0.1 (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: false,
      },
    ],
  },
  {
    code: 'PROC-VW-005',
    title: 'DEMO -- Teardown Session Documentation',
    summary:
      'Synthetic DEMO administrative logbook template for recording session start/pause/completion timestamps, operator handovers, and observation cross-references.',
    batteryPackId: '11111111-1111-4111-8111-111111111107',
    batteryModelLabel: 'DEMO -- Sahyadri Transit Power / DEMO TransitBus-HV 614V (Synthetic)',
    isDemo: true,
    expectedLatestStatus: 'REJECTED',
    versions: [
      {
        scope:
          'DEMO administrative session logbook workflow for documenting operator assignments, lifecycle status entries, and closure notes. Contains no physical dismantling instructions.',
        changeSummary: 'Initial v1 draft submitted for session logbook governance review.',
        steps: [
          {
            stepNumber: 1,
            title: 'DEMO Step 1 -- Initialize Session Logbook',
            description:
              'Verify session code, linked synthetic battery pack, and pinned approved documentation reference before logging session commencement.',
            safetyNote:
              'DEMO governance note: Administrative session logbook template only; does not provide physical battery disassembly instructions.',
          },
          {
            stepNumber: 2,
            title: 'DEMO Step 2 -- Record Structured Session Observations',
            description:
              'Capture dated observation notes using platform categories whenever documentation anomalies or process deviations are identified.',
            safetyNote: null,
          },
          {
            stepNumber: 3,
            title: 'DEMO Step 3 -- Complete Session Closure Entry',
            description:
              'Enter an administrative completion or cancellation summary before finalizing the session record.',
            safetyNote: null,
          },
        ],
        sourceReferences: [
          {
            title: 'DEMO VoltWorks Session Logbook Policy',
            citation: 'DEMO-VW-DOC-005 Rev 0.1 (Synthetic Governance Reference)',
            url: null,
          },
        ],
        submitForReview: true,
        review: {
          decision: 'REJECTED',
          comments:
            'DEMO governance rejection: Session documentation for high-voltage transit fleet records requires an explicit shift-handover sign-off block and mandatory incident-escalation cross-reference check before approval. Prepare a revised v2 draft.',
        },
      },
    ],
  },
];

export type SeedAction = 'CREATED' | 'UPDATED' | 'PRESERVED';

export interface OrganizationSeedRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  isDemo: boolean;
}

export interface BatteryPackSeedRecord {
  id: string;
  organizationId: string;
  manufacturer: string;
  modelName: string;
  chemistry: string | null;
  packConfiguration: string | null;
  nominalVoltageV: number | null;
  capacityAh: number | null;
  energyCapacityKwh: number | null;
  sourceReference: string | null;
  isDemo: boolean;
}

export interface UserSeedRecord {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  memberships?: Array<{
    id: string;
    organizationId: string;
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
    organization: { isDemo: boolean };
    roles: Array<{ role: Role }>;
  }>;
}

export interface SeedPrismaClient {
  organization: {
    findUnique(args: {
      where: { id: string } | { slug: string };
    }): Promise<OrganizationSeedRecord | null>;
    create(args: {
      data: {
        id: string;
        name: string;
        slug: string;
        description: string | null;
        status: 'ACTIVE';
        isDemo: boolean;
      };
    }): Promise<OrganizationSeedRecord>;
    update(args: {
      where: { id: string };
      data: {
        name?: string;
        slug?: string;
        description?: string | null;
      };
    }): Promise<OrganizationSeedRecord>;
    count(args: { where: { isDemo: boolean } }): Promise<number>;
  };
  user: {
    findUnique(args: {
      where: { id: string } | { email: string };
      include: {
        memberships: {
          include: {
            organization: { select: { isDemo: true } };
            roles: { select: { role: true } };
          };
        };
      };
    }): Promise<UserSeedRecord | null>;
    create(args: {
      data: {
        id: string;
        email: string;
        displayName: string;
        passwordHash: string;
        isActive: boolean;
        isPlatformAdmin: boolean;
        memberships: {
          create: {
            organizationId: string;
            status: 'ACTIVE';
            joinedAt: Date;
            roles: {
              create: { role: Role };
            };
          };
        };
      };
    }): Promise<{ id: string; email: string; displayName: string }>;
  };
  organizationMembership: {
    create(args: {
      data: {
        organizationId: string;
        userId: string;
        status: 'ACTIVE';
        joinedAt: Date;
        roles: {
          create: { role: Role };
        };
      };
    }): Promise<{ id: string }>;
  };
  organizationMembershipRole: {
    create(args: {
      data: {
        membershipId: string;
        role: Role;
      };
    }): Promise<{ id: string }>;
  };
  batteryPack: {
    findUnique(args: { where: { id: string } }): Promise<BatteryPackSeedRecord | null>;
    findFirst(args: {
      where: { organizationId: string; manufacturer: string; modelName: string };
    }): Promise<BatteryPackSeedRecord | null>;
    create(args: {
      data: {
        id: string;
        organizationId: string;
        manufacturer: string;
        modelName: string;
        chemistry: string | null;
        packConfiguration: string | null;
        nominalVoltageV: number | null;
        capacityAh: number | null;
        energyCapacityKwh: number | null;
        sourceReference: string | null;
        isDemo: boolean;
      };
    }): Promise<BatteryPackSeedRecord>;
    update(args: {
      where: { id_organizationId: { id: string; organizationId: string } };
      data: {
        manufacturer: string;
        modelName: string;
        chemistry: string | null;
        packConfiguration: string | null;
        nominalVoltageV: number | null;
        capacityAh: number | null;
        energyCapacityKwh: number | null;
        sourceReference: string | null;
        isDemo: boolean;
      };
    }): Promise<BatteryPackSeedRecord>;
    count(args: {
      where: {
        organizationId?: string | { not: string };
        isDemo?: boolean;
        id?: { notIn: string[] };
      };
    }): Promise<number>;
  };
  procedure: {
    count(args: {
      where: {
        organizationId?: string | { not: string };
        isDemo?: boolean;
        code?: { notIn: string[] };
      };
    }): Promise<number>;
  };
  teardownSession: {
    count(args: {
      where: {
        organizationId?: string | { not: string };
        isDemo?: boolean;
        sessionCode?: { notIn: string[] };
      };
    }): Promise<number>;
  };
  evidence: {
    count(args: {
      where: {
        organizationId?: string | { not: string };
        isDemo?: boolean;
        evidenceCode?: { notIn: string[] };
      };
    }): Promise<number>;
  };
  incident: {
    count(args: {
      where: {
        organizationId?: string | { not: string };
        isDemo?: boolean;
        incidentCode?: { notIn: string[] };
      };
    }): Promise<number>;
  };
}

export interface SeedOptions {
  /**
   * When false (default), pre-existing DEMO battery packs matching a seed ID or natural key
   * are preserved without overwriting manual edits.
   * When true, differing fields on matching DEMO battery seed records in the demo organization are synced.
   */
  updateExistingDemo?: boolean;
  procedureRepository?: ProcedureRepository;
  sessionRepository?: SessionRepository;
  evidenceRepository?: EvidenceRepository;
  incidentRepository?: IncidentRepository;
  evidenceStorage?: EvidenceStorage;
  auditRepository?: AuditRepository;
  notificationService?: NotificationService;
}

export interface SeedGovernanceUserResult {
  id: string;
  email: string;
  displayName: string;
  role: Extract<Role, 'AUTHOR' | 'REVIEWER' | 'SUPERVISOR' | 'SAFETY_OFFICER' | 'TECHNICIAN'>;
  action: SeedAction;
  details: string;
}

export interface SeedBatteryPackResult {
  id: string;
  manufacturer: string;
  modelName: string;
  chemistry: string | null;
  action: SeedAction;
  details: string;
}

export interface SeedProcedureResult {
  id: string;
  code: string;
  title: string;
  batteryPackId: string | null;
  action: SeedAction;
  versionCount: number;
  latestStatus: ProcedureStatus | null;
  activeApprovedVersionNumber: number | null;
  versionHistory: string[];
  reviewCount: number;
  details: string;
}

export interface SeedReport {
  organization: {
    id: string;
    name: string;
    slug: string;
    isDemo: boolean;
    action: SeedAction;
    changedFields: string[];
  };
  governanceUsers: SeedGovernanceUserResult[];
  operationsUsers: SeedGovernanceUserResult[];
  safetyUsers: SeedGovernanceUserResult[];
  batteryPacks: SeedBatteryPackResult[];
  procedures: SeedProcedureResult[];
  teardownSessions: SeedTeardownSessionResult[];
  evidence: SeedEvidenceResult[];
  incidents: SeedIncidentResult[];
  summary: {
    governanceUsersCreated: number;
    governanceUsersUpdated: number;
    governanceUsersPreserved: number;
    operationsUsersCreated: number;
    operationsUsersUpdated: number;
    operationsUsersPreserved: number;
    safetyUsersCreated: number;
    safetyUsersUpdated: number;
    safetyUsersPreserved: number;
    packsCreated: number;
    packsUpdated: number;
    packsPreserved: number;
    totalManagedDemoPacks: number;
    proceduresCreated: number;
    proceduresUpdated: number;
    proceduresPreserved: number;
    totalManagedDemoProcedures: number;
    sessionsCreated: number;
    sessionsUpdated: number;
    sessionsPreserved: number;
    totalManagedDemoSessions: number;
    evidenceCreated: number;
    evidenceUpdated: number;
    evidencePreserved: number;
    totalManagedDemoEvidence: number;
    incidentsCreated: number;
    incidentsUpdated: number;
    incidentsPreserved: number;
    totalManagedDemoIncidents: number;
    incidentEvidenceLinksAdded: number;
    incidentEvidenceLinksPreserved: number;
    additionalDemoPacksPreserved: number;
    operationalPacksInDemoOrgPreserved: number;
    additionalDemoProceduresPreserved: number;
    operationalProceduresInDemoOrgPreserved: number;
    additionalDemoSessionsPreserved: number;
    operationalSessionsInDemoOrgPreserved: number;
    additionalDemoEvidencePreserved: number;
    operationalEvidenceInDemoOrgPreserved: number;
    additionalDemoIncidentsPreserved: number;
    operationalIncidentsInDemoOrgPreserved: number;
    operationalOrganizationsUntouched: number;
    operationalPacksOutsideDemoOrgUntouched: number;
    operationalProceduresOutsideDemoOrgUntouched: number;
    operationalSessionsOutsideDemoOrgUntouched: number;
    operationalEvidenceOutsideDemoOrgUntouched: number;
    operationalIncidentsOutsideDemoOrgUntouched: number;
  };
}

function findDifferingPackFields(
  existing: BatteryPackSeedRecord,
  target: DemoBatteryPackSpec,
): string[] {
  const diffs: string[] = [];
  if (existing.manufacturer !== target.manufacturer) diffs.push('manufacturer');
  if (existing.modelName !== target.modelName) diffs.push('modelName');
  if (existing.chemistry !== target.chemistry) diffs.push('chemistry');
  if (existing.packConfiguration !== target.packConfiguration) diffs.push('packConfiguration');
  if (existing.nominalVoltageV !== target.nominalVoltageV) diffs.push('nominalVoltageV');
  if (existing.capacityAh !== target.capacityAh) diffs.push('capacityAh');
  if (existing.energyCapacityKwh !== target.energyCapacityKwh) diffs.push('energyCapacityKwh');
  if (existing.sourceReference !== target.sourceReference) diffs.push('sourceReference');
  if (existing.isDemo !== target.isDemo) diffs.push('isDemo');
  return diffs;
}

function validateSeedFixtures(): void {
  const validatedOrg = createOrganizationSchema.parse({
    name: DEFAULT_DEMO_ORGANIZATION.name,
    slug: DEFAULT_DEMO_ORGANIZATION.slug,
    description: DEFAULT_DEMO_ORGANIZATION.description,
    isDemo: DEFAULT_DEMO_ORGANIZATION.isDemo,
  });

  if (!validatedOrg.isDemo) {
    throw new Error('Seed guard failed: demo organization fixture must have isDemo = true.');
  }

  const seenPackIds = new Set<string>();
  const seenPackKeys = new Set<string>();

  for (const pack of DEMO_BATTERY_PACKS) {
    if (seenPackIds.has(pack.id)) {
      throw new Error(`Seed guard failed: duplicate battery pack ID "${pack.id}".`);
    }
    seenPackIds.add(pack.id);

    const naturalKey = `${pack.manufacturer.toLowerCase()}::${pack.modelName.toLowerCase()}`;
    if (seenPackKeys.has(naturalKey)) {
      throw new Error(
        `Seed guard failed: duplicate manufacturer/model "${pack.manufacturer} / ${pack.modelName}".`,
      );
    }
    seenPackKeys.add(naturalKey);

    const validatedPack = createBatteryPackSchema.parse({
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

    if (!validatedPack.isDemo) {
      throw new Error(
        `Seed guard failed: battery pack "${pack.modelName}" must have isDemo = true.`,
      );
    }
  }

  const seenProcCodes = new Set<string>();
  for (const proc of DEMO_PROCEDURES) {
    if (seenProcCodes.has(proc.code)) {
      throw new Error(`Seed guard failed: duplicate procedure code "${proc.code}".`);
    }
    seenProcCodes.add(proc.code);

    if (!seenPackIds.has(proc.batteryPackId)) {
      throw new Error(
        `Seed guard failed: procedure "${proc.code}" references unknown seed battery pack "${proc.batteryPackId}".`,
      );
    }

    if (proc.versions.length === 0) {
      throw new Error(
        `Seed guard failed: procedure "${proc.code}" must define at least 1 version.`,
      );
    }

    const v1 = proc.versions[0]!;
    const parsedCreate = createProcedureSchema.parse({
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

    if (!parsedCreate.isDemo || parsedCreate.isAiGenerated) {
      throw new Error(
        `Seed guard failed: procedure "${proc.code}" must be non-AI synthetic DEMO content.`,
      );
    }

    for (let i = 0; i < proc.versions.length; i += 1) {
      const ver = proc.versions[i]!;
      if (i > 0) {
        createProcedureVersionSchema.parse({
          scope: ver.scope,
          steps: ver.steps,
          sourceReferences: ver.sourceReferences,
          changeSummary: ver.changeSummary,
          contentOrigin: 'DEMO_SYNTHETIC',
          isAiGenerated: false,
        });
      }
      if (ver.review) {
        if (!ver.submitForReview) {
          throw new Error(
            `Seed guard failed: procedure "${proc.code}" v${i + 1} cannot be reviewed without submitForReview = true.`,
          );
        }
        reviewProcedureVersionSchema.parse(ver.review);
      }
    }
  }

  const sessionCodes = new Set(DEMO_TEARDOWN_SESSIONS.map((s) => s.sessionCode));
  const evidenceCodes = new Set(DEMO_EVIDENCE_ITEMS.map((e) => e.evidenceCode));
  validateD3SessionFixtures(seenPackIds);
  validateD4EvidenceFixtures(seenPackIds, seenProcCodes, sessionCodes);
  validateD5IncidentFixtures(seenPackIds, sessionCodes, evidenceCodes);
}

async function resolveAndSyncDemoOrganization(
  client: SeedPrismaClient,
): Promise<SeedReport['organization']> {
  const byId = await client.organization.findUnique({
    where: { id: DEFAULT_DEMO_ORGANIZATION.id },
  });
  const byTargetSlug = await client.organization.findUnique({
    where: { slug: DEFAULT_DEMO_ORGANIZATION.slug },
  });
  const byLegacySlug = await client.organization.findUnique({
    where: { slug: LEGACY_DEMO_ORGANIZATION_SLUG },
  });

  const existing = byId ?? byTargetSlug ?? byLegacySlug;

  if (!existing) {
    const created = await client.organization.create({
      data: {
        id: DEFAULT_DEMO_ORGANIZATION.id,
        name: DEFAULT_DEMO_ORGANIZATION.name,
        slug: DEFAULT_DEMO_ORGANIZATION.slug,
        description: DEFAULT_DEMO_ORGANIZATION.description,
        status: DEFAULT_DEMO_ORGANIZATION.status,
        isDemo: true,
      },
    });
    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      isDemo: created.isDemo,
      action: 'CREATED',
      changedFields: ['id', 'name', 'slug', 'description', 'isDemo'],
    };
  }

  if (!existing.isDemo) {
    throw new Error(
      `Seed guard aborted: existing organization "${existing.slug}" (${existing.id}) is OPERATIONAL (isDemo = false) and will not be modified.`,
    );
  }

  if (byTargetSlug && byTargetSlug.id !== existing.id) {
    throw new Error(
      `Seed guard aborted: target slug "${DEFAULT_DEMO_ORGANIZATION.slug}" is already occupied by a different organization (${byTargetSlug.id}). Resolve the conflict manually before seeding.`,
    );
  }

  const updateData: { name?: string; slug?: string; description?: string | null } = {};
  const changedFields: string[] = [];

  if (existing.name !== DEFAULT_DEMO_ORGANIZATION.name) {
    updateData.name = DEFAULT_DEMO_ORGANIZATION.name;
    changedFields.push(`name: "${existing.name}" -> "${DEFAULT_DEMO_ORGANIZATION.name}"`);
  }
  if (existing.slug !== DEFAULT_DEMO_ORGANIZATION.slug) {
    updateData.slug = DEFAULT_DEMO_ORGANIZATION.slug;
    changedFields.push(`slug: "${existing.slug}" -> "${DEFAULT_DEMO_ORGANIZATION.slug}"`);
  }
  if (existing.description !== DEFAULT_DEMO_ORGANIZATION.description) {
    updateData.description = DEFAULT_DEMO_ORGANIZATION.description;
    changedFields.push('description');
  }

  if (changedFields.length === 0) {
    return {
      id: existing.id,
      name: existing.name,
      slug: existing.slug,
      isDemo: existing.isDemo,
      action: 'PRESERVED',
      changedFields: [],
    };
  }

  const updated = await client.organization.update({
    where: { id: existing.id },
    data: updateData,
  });

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    isDemo: updated.isDemo,
    action: 'UPDATED',
    changedFields,
  };
}

async function resolveScopedDemoUsers<
  TSpec extends {
    id: string;
    email: string;
    displayName: string;
    role: Extract<Role, 'AUTHOR' | 'REVIEWER' | 'SUPERVISOR' | 'SAFETY_OFFICER' | 'TECHNICIAN'>;
  },
>(
  client: SeedPrismaClient,
  organizationId: string,
  specs: readonly TSpec[],
): Promise<{
  resolvedBySpecId: Map<string, string>;
  results: SeedGovernanceUserResult[];
}> {
  const results: SeedGovernanceUserResult[] = [];
  const resolvedBySpecId = new Map<string, string>();

  const userInclude = {
    memberships: {
      include: {
        organization: { select: { isDemo: true as const } },
        roles: { select: { role: true as const } },
      },
    },
  };

  for (const spec of specs) {
    const byId = await client.user.findUnique({ where: { id: spec.id }, include: userInclude });
    const byEmail = byId
      ? null
      : await client.user.findUnique({ where: { email: spec.email }, include: userInclude });
    const existing = byId ?? byEmail;

    if (!existing) {
      const now = new Date();
      const created = await client.user.create({
        data: {
          id: spec.id,
          email: spec.email,
          displayName: spec.displayName,
          passwordHash: DEMO_NON_LOGIN_PASSWORD_HASH,
          isActive: true,
          isPlatformAdmin: false,
          memberships: {
            create: {
              organizationId,
              status: 'ACTIVE',
              joinedAt: now,
              roles: {
                create: { role: spec.role },
              },
            },
          },
        },
      });

      resolvedBySpecId.set(spec.id, created.id);
      results.push({
        id: created.id,
        email: created.email,
        displayName: created.displayName,
        role: spec.role,
        action: 'CREATED',
        details: `Created non-privileged, login-disabled synthetic DEMO ${spec.role} identity scoped strictly to ${DEFAULT_DEMO_ORGANIZATION.slug}.`,
      });
      continue;
    }

    if (existing.isPlatformAdmin) {
      throw new Error(
        `Seed guard aborted: user "${existing.email}" (${existing.id}) is a Platform Administrator and will not be modified or reused as a synthetic DEMO identity.`,
      );
    }

    const memberships = existing.memberships ?? [];
    if (memberships.some((m) => !m.organization.isDemo)) {
      throw new Error(
        `Seed guard aborted: user "${existing.email}" (${existing.id}) belongs to an OPERATIONAL organization and will not be modified.`,
      );
    }

    const demoMembership = memberships.find((m) => m.organizationId === organizationId);
    if (!demoMembership) {
      await client.organizationMembership.create({
        data: {
          organizationId,
          userId: existing.id,
          status: 'ACTIVE',
          joinedAt: new Date(),
          roles: {
            create: { role: spec.role },
          },
        },
      });

      resolvedBySpecId.set(spec.id, existing.id);
      results.push({
        id: existing.id,
        email: existing.email,
        displayName: existing.displayName,
        role: spec.role,
        action: 'UPDATED',
        details: `Attached existing synthetic DEMO identity to ${DEFAULT_DEMO_ORGANIZATION.slug} with role ${spec.role}.`,
      });
      continue;
    }

    const hasTargetRole = demoMembership.roles.some((r) => r.role === spec.role);
    if (!hasTargetRole) {
      await client.organizationMembershipRole.create({
        data: {
          membershipId: demoMembership.id,
          role: spec.role,
        },
      });

      resolvedBySpecId.set(spec.id, existing.id);
      results.push({
        id: existing.id,
        email: existing.email,
        displayName: existing.displayName,
        role: spec.role,
        action: 'UPDATED',
        details: `Granted missing ${spec.role} role to existing synthetic DEMO identity in ${DEFAULT_DEMO_ORGANIZATION.slug}.`,
      });
      continue;
    }

    resolvedBySpecId.set(spec.id, existing.id);
    results.push({
      id: existing.id,
      email: existing.email,
      displayName: existing.displayName,
      role: spec.role,
      action: 'PRESERVED',
      details: `Existing synthetic DEMO ${spec.role} identity preserved; no write performed.`,
    });
  }

  return { resolvedBySpecId, results };
}

async function resolveDemoGovernanceUsers(
  client: SeedPrismaClient,
  organizationId: string,
): Promise<{
  authorUserId: string;
  reviewerUserId: string;
  results: SeedGovernanceUserResult[];
}> {
  const { resolvedBySpecId, results } = await resolveScopedDemoUsers(
    client,
    organizationId,
    DEMO_GOVERNANCE_USERS,
  );
  const authorSpec = DEMO_GOVERNANCE_USERS.find((u) => u.role === 'AUTHOR')!;
  const reviewerSpec = DEMO_GOVERNANCE_USERS.find((u) => u.role === 'REVIEWER')!;
  const authorUserId = resolvedBySpecId.get(authorSpec.id)!;
  const reviewerUserId = resolvedBySpecId.get(reviewerSpec.id)!;

  // Enforce separation of duties before seeding any procedure lifecycle transition
  assertCanReviewProcedure({
    actingUserId: reviewerUserId,
    actingRoles: ['REVIEWER'],
    authorUserId,
  });

  return { authorUserId, reviewerUserId, results };
}

async function resolveDemoOperationsUsers(
  client: SeedPrismaClient,
  organizationId: string,
): Promise<{
  operatorIds: Record<OperationsUserKey, string>;
  results: SeedGovernanceUserResult[];
}> {
  const { resolvedBySpecId, results } = await resolveScopedDemoUsers(
    client,
    organizationId,
    DEMO_OPERATIONS_USERS,
  );

  const operatorIds = {} as Record<OperationsUserKey, string>;
  for (const spec of DEMO_OPERATIONS_USERS) {
    operatorIds[spec.key] = resolvedBySpecId.get(spec.id)!;
  }

  return { operatorIds, results };
}

async function resolveDemoSafetyUsers(
  client: SeedPrismaClient,
  organizationId: string,
): Promise<{
  safetyIds: Record<SafetyUserKey, string>;
  results: SeedGovernanceUserResult[];
}> {
  const { resolvedBySpecId, results } = await resolveScopedDemoUsers(
    client,
    organizationId,
    DEMO_SAFETY_USERS,
  );

  const safetyIds = {} as Record<SafetyUserKey, string>;
  for (const spec of DEMO_SAFETY_USERS) {
    safetyIds[spec.key] = resolvedBySpecId.get(spec.id)!;
  }

  return { safetyIds, results };
}

async function seedDemoProcedures(params: {
  organizationId: string;
  authorUserId: string;
  reviewerUserId: string;
  procedureRepository: ProcedureRepository;
  auditRepository: AuditRepository;
}): Promise<SeedProcedureResult[]> {
  const { organizationId, authorUserId, reviewerUserId, procedureRepository, auditRepository } =
    params;

  const results: SeedProcedureResult[] = [];

  for (const spec of DEMO_PROCEDURES) {
    const existingRef = await procedureRepository.findByCode(organizationId, spec.code);

    if (existingRef) {
      const existing = await procedureRepository.findById(organizationId, existingRef.id);
      if (!existing) {
        throw new Error(
          `Seed guard aborted: procedure code "${spec.code}" resolved to missing ID ${existingRef.id}.`,
        );
      }
      if (!existing.isDemo) {
        throw new Error(
          `Seed guard aborted: procedure "${spec.code}" (${existing.id}) is OPERATIONAL (isDemo = false) and must not be modified.`,
        );
      }

      if (existing.activeApprovedVersion) {
        const check = verifyApprovedVersionIntegrity(existing, existing.activeApprovedVersion);
        if (!check.ok) {
          throw new Error(
            `Seed guard warning: existing approved DEMO procedure "${spec.code}" failed integrity check: ${check.reason}`,
          );
        }
      }

      const orderedVersions = [...existing.versions].sort(
        (a, b) => a.versionNumber - b.versionNumber,
      );
      const reviewCount = orderedVersions.reduce((acc, v) => acc + v.reviews.length, 0);

      results.push({
        id: existing.id,
        code: existing.code,
        title: existing.title,
        batteryPackId: existing.batteryPackId,
        action: 'PRESERVED',
        versionCount: orderedVersions.length,
        latestStatus: existing.latestVersion?.status ?? null,
        activeApprovedVersionNumber: existing.activeApprovedVersion?.versionNumber ?? null,
        versionHistory: orderedVersions.map((v) => `v${v.versionNumber}:${v.status}`),
        reviewCount,
        details: 'Existing DEMO procedure and immutable version/review history preserved.',
      });
      continue;
    }

    const batteryExists = await procedureRepository.batteryPackExists(
      organizationId,
      spec.batteryPackId,
    );
    if (!batteryExists) {
      throw new Error(
        `Seed guard aborted: referenced DEMO battery pack ${spec.batteryPackId} for procedure "${spec.code}" does not exist in organization ${organizationId}.`,
      );
    }

    // Create v1 via the official repository path (always starts in DRAFT with computed SHA-256 hash)
    const v1Spec = spec.versions[0]!;
    const createPayload = createProcedureSchema.parse({
      code: spec.code,
      title: spec.title,
      summary: spec.summary,
      batteryPackId: spec.batteryPackId,
      batteryModelLabel: spec.batteryModelLabel,
      isDemo: true,
      scope: v1Spec.scope,
      steps: v1Spec.steps,
      sourceReferences: v1Spec.sourceReferences,
      changeSummary: v1Spec.changeSummary,
      contentOrigin: 'DEMO_SYNTHETIC',
      isAiGenerated: false,
    });

    let current = await procedureRepository.createProcedure(
      organizationId,
      createPayload,
      authorUserId,
    );

    await auditRepository.record({
      organizationId,
      actorUserId: authorUserId,
      action: 'procedure.created',
      resourceType: 'procedure',
      resourceId: current.id,
      metadata: {
        code: current.code,
        versionNumber: 1,
        isDemo: true,
        contentOrigin: 'DEMO_SYNTHETIC',
        isAiGenerated: false,
        seededBy: 'phase-d2-seed',
      },
    });

    // Execute every version lifecycle step strictly through official repository transitions
    for (let index = 0; index < spec.versions.length; index += 1) {
      const versionSpec = spec.versions[index]!;
      const expectedVersionNumber = index + 1;

      if (index > 0) {
        const versionPayload = createProcedureVersionSchema.parse({
          scope: versionSpec.scope,
          steps: versionSpec.steps,
          sourceReferences: versionSpec.sourceReferences,
          changeSummary: versionSpec.changeSummary,
          contentOrigin: 'DEMO_SYNTHETIC',
          isAiGenerated: false,
        });

        const withNewVersion = await procedureRepository.createNewVersion(
          organizationId,
          current.id,
          versionPayload,
          authorUserId,
        );
        if (!withNewVersion) {
          throw new Error(
            `Seed failed: could not create v${expectedVersionNumber} for procedure "${spec.code}".`,
          );
        }
        current = withNewVersion;

        await auditRepository.record({
          organizationId,
          actorUserId: authorUserId,
          action: 'procedure.version_created',
          resourceType: 'procedure_version',
          resourceId: current.latestVersion?.id ?? null,
          metadata: {
            procedureId: current.id,
            versionNumber: expectedVersionNumber,
            contentOrigin: 'DEMO_SYNTHETIC',
            isAiGenerated: false,
            seededBy: 'phase-d2-seed',
          },
        });
      }

      let activeVersion = current.versions.find((v) => v.versionNumber === expectedVersionNumber);
      if (!activeVersion) {
        throw new Error(
          `Seed failed: version v${expectedVersionNumber} missing for procedure "${spec.code}".`,
        );
      }

      if (!verifyVersionHashIntegrity(activeVersion)) {
        throw new Error(
          `Seed guard failed: computed hash mismatch on "${spec.code}" v${expectedVersionNumber}.`,
        );
      }

      if (versionSpec.submitForReview) {
        const submittedAt = new Date();
        const submitted = await procedureRepository.submitVersion(
          organizationId,
          current.id,
          activeVersion.id,
          authorUserId,
          submittedAt,
        );
        if (!submitted) {
          throw new Error(
            `Seed failed: could not submit "${spec.code}" v${expectedVersionNumber} for review.`,
          );
        }
        current = submitted;

        await auditRepository.record({
          organizationId,
          actorUserId: authorUserId,
          action: 'procedure.version_submitted',
          resourceType: 'procedure_version',
          resourceId: activeVersion.id,
          metadata: {
            procedureId: current.id,
            versionNumber: expectedVersionNumber,
            seededBy: 'phase-d2-seed',
          },
        });

        activeVersion = current.versions.find((v) => v.versionNumber === expectedVersionNumber)!;
      }

      if (versionSpec.review) {
        const validatedReview = reviewProcedureVersionSchema.parse(versionSpec.review);

        // Enforce separation of duties (author !== reviewer && submitter !== reviewer)
        assertCanReviewProcedure({
          actingUserId: reviewerUserId,
          actingRoles: ['REVIEWER'],
          authorUserId: activeVersion.author.id,
        });
        if (activeVersion.submittedBy && activeVersion.submittedBy.id === reviewerUserId) {
          throw new Error(
            `Seed guard failed: submitter cannot review "${spec.code}" v${expectedVersionNumber}.`,
          );
        }
        if (!verifyVersionHashIntegrity(activeVersion)) {
          throw new Error(
            `Seed guard failed: version hash verification failed prior to review on "${spec.code}" v${expectedVersionNumber}.`,
          );
        }

        const reviewedAt = new Date();
        const reviewed = await procedureRepository.reviewVersion({
          organizationId,
          procedureId: current.id,
          versionId: activeVersion.id,
          reviewerId: reviewerUserId,
          decision: validatedReview.decision,
          comments: validatedReview.comments,
          verifiedContentHash: activeVersion.contentHash,
          reviewedAt,
        });
        if (!reviewed) {
          throw new Error(
            `Seed failed: could not record review decision on "${spec.code}" v${expectedVersionNumber}.`,
          );
        }
        current = reviewed;

        await auditRepository.record({
          organizationId,
          actorUserId: reviewerUserId,
          action:
            validatedReview.decision === 'APPROVED'
              ? 'procedure.version_approved'
              : 'procedure.version_rejected',
          resourceType: 'procedure_version',
          resourceId: activeVersion.id,
          metadata: {
            procedureId: current.id,
            versionNumber: expectedVersionNumber,
            decision: validatedReview.decision,
            verifiedContentHash: activeVersion.contentHash,
            seededBy: 'phase-d2-seed',
          },
        });
      }
    }

    if (current.latestVersion?.status !== spec.expectedLatestStatus) {
      throw new Error(
        `Seed verification failed: procedure "${spec.code}" ended in status ${current.latestVersion?.status}, expected ${spec.expectedLatestStatus}.`,
      );
    }

    if (current.activeApprovedVersion) {
      const integrity = verifyApprovedVersionIntegrity(current, current.activeApprovedVersion);
      if (!integrity.ok) {
        throw new Error(
          `Seed verification failed: approved procedure "${spec.code}" failed fail-closed integrity verification: ${integrity.reason}`,
        );
      }
    }

    const orderedVersions = [...current.versions].sort((a, b) => a.versionNumber - b.versionNumber);
    const reviewCount = orderedVersions.reduce((acc, v) => acc + v.reviews.length, 0);

    results.push({
      id: current.id,
      code: current.code,
      title: current.title,
      batteryPackId: current.batteryPackId,
      action: 'CREATED',
      versionCount: orderedVersions.length,
      latestStatus: current.latestVersion?.status ?? null,
      activeApprovedVersionNumber: current.activeApprovedVersion?.versionNumber ?? null,
      versionHistory: orderedVersions.map((v) => `v${v.versionNumber}:${v.status}`),
      reviewCount,
      details: `Created via lifecycle transitions (${orderedVersions.map((v) => `v${v.versionNumber}:${v.status}`).join(' -> ')}).`,
    });
  }

  return results;
}

export async function seedDemoEnvironment(
  client: SeedPrismaClient,
  options: SeedOptions = {},
): Promise<SeedReport> {
  validateSeedFixtures();

  const updateExistingDemo = options.updateExistingDemo ?? false;
  const procedureRepository = options.procedureRepository ?? defaultProcedureRepository;
  const sessionRepository = options.sessionRepository ?? defaultSessionRepository;
  const evidenceRepository = options.evidenceRepository ?? defaultEvidenceRepository;
  const incidentRepository = options.incidentRepository ?? defaultIncidentRepository;
  const evidenceStorage = options.evidenceStorage ?? defaultEvidenceStorage;
  const auditRepository = options.auditRepository ?? defaultAuditRepository;
  const notificationService = options.notificationService;

  const organization = await resolveAndSyncDemoOrganization(client);

  const batteryPacks: SeedBatteryPackResult[] = [];
  let packsCreated = 0;
  let packsUpdated = 0;
  let packsPreserved = 0;

  for (const spec of DEMO_BATTERY_PACKS) {
    const existingById = await client.batteryPack.findUnique({ where: { id: spec.id } });

    if (existingById) {
      if (!existingById.isDemo) {
        throw new Error(
          `Seed guard aborted: battery pack ${existingById.id} is marked OPERATIONAL (isDemo = false) and must not be modified.`,
        );
      }
      if (existingById.organizationId !== organization.id) {
        throw new Error(
          `Seed guard aborted: battery pack ${existingById.id} belongs to organization ${existingById.organizationId}, not demo organization ${organization.id}. Refusing silent cross-tenant migration.`,
        );
      }

      const diffs = findDifferingPackFields(existingById, spec);
      if (diffs.length === 0) {
        packsPreserved += 1;
        batteryPacks.push({
          id: existingById.id,
          manufacturer: existingById.manufacturer,
          modelName: existingById.modelName,
          chemistry: existingById.chemistry,
          action: 'PRESERVED',
          details: 'Already up to date; no write performed.',
        });
        continue;
      }

      if (!updateExistingDemo) {
        packsPreserved += 1;
        batteryPacks.push({
          id: existingById.id,
          manufacturer: existingById.manufacturer,
          modelName: existingById.modelName,
          chemistry: existingById.chemistry,
          action: 'PRESERVED',
          details: `Existing DEMO record preserved without overwrite (differs on: ${diffs.join(', ')}; pass SEED_UPDATE_EXISTING_DEMO=true to sync).`,
        });
        continue;
      }

      const updated = await client.batteryPack.update({
        where: { id_organizationId: { id: existingById.id, organizationId: organization.id } },
        data: {
          manufacturer: spec.manufacturer,
          modelName: spec.modelName,
          chemistry: spec.chemistry,
          packConfiguration: spec.packConfiguration,
          nominalVoltageV: spec.nominalVoltageV,
          capacityAh: spec.capacityAh,
          energyCapacityKwh: spec.energyCapacityKwh,
          sourceReference: spec.sourceReference,
          isDemo: true,
        },
      });
      packsUpdated += 1;
      batteryPacks.push({
        id: updated.id,
        manufacturer: updated.manufacturer,
        modelName: updated.modelName,
        chemistry: updated.chemistry,
        action: 'UPDATED',
        details: `Synced fields: ${diffs.join(', ')}.`,
      });
      continue;
    }

    // Prevent duplicates when a matching manufacturer + model already exists in the demo organization
    const existingByNaturalKey = await client.batteryPack.findFirst({
      where: {
        organizationId: organization.id,
        manufacturer: spec.manufacturer,
        modelName: spec.modelName,
      },
    });

    if (existingByNaturalKey) {
      if (!existingByNaturalKey.isDemo) {
        throw new Error(
          `Seed guard aborted: operational battery pack "${existingByNaturalKey.manufacturer} / ${existingByNaturalKey.modelName}" (${existingByNaturalKey.id}) conflicts with demo seed fixture.`,
        );
      }
      packsPreserved += 1;
      batteryPacks.push({
        id: existingByNaturalKey.id,
        manufacturer: existingByNaturalKey.manufacturer,
        modelName: existingByNaturalKey.modelName,
        chemistry: existingByNaturalKey.chemistry,
        action: 'PRESERVED',
        details: `Existing DEMO pack with identical manufacturer/model already present under ID ${existingByNaturalKey.id}; skipped creation to prevent duplicates.`,
      });
      continue;
    }

    const created = await client.batteryPack.create({
      data: {
        id: spec.id,
        organizationId: organization.id,
        manufacturer: spec.manufacturer,
        modelName: spec.modelName,
        chemistry: spec.chemistry,
        packConfiguration: spec.packConfiguration,
        nominalVoltageV: spec.nominalVoltageV,
        capacityAh: spec.capacityAh,
        energyCapacityKwh: spec.energyCapacityKwh,
        sourceReference: spec.sourceReference,
        isDemo: true,
      },
    });
    packsCreated += 1;
    batteryPacks.push({
      id: created.id,
      manufacturer: created.manufacturer,
      modelName: created.modelName,
      chemistry: created.chemistry,
      action: 'CREATED',
      details: 'Created synthetic DEMO battery pack record.',
    });
  }

  // Phase D2: Resolve non-privileged synthetic DEMO governance identities & seed procedures
  const governance = await resolveDemoGovernanceUsers(client, organization.id);
  const procedures = await seedDemoProcedures({
    organizationId: organization.id,
    authorUserId: governance.authorUserId,
    reviewerUserId: governance.reviewerUserId,
    procedureRepository,
    auditRepository,
  });

  // Phase D3: Resolve non-privileged synthetic DEMO operations identities & seed teardown sessions
  const operations = await resolveDemoOperationsUsers(client, organization.id);
  const teardownSessions = await seedDemoTeardownSessions({
    organizationId: organization.id,
    operatorIds: operations.operatorIds,
    procedureRepository,
    sessionRepository,
    auditRepository,
    notificationService,
  });

  // Phase D4: Seed synthetic DEMO evidence files & tenant-scoped relational associations
  const evidence = await seedDemoEvidence({
    organizationId: organization.id,
    actorIds: {
      ...operations.operatorIds,
      AUTHOR: governance.authorUserId,
    },
    procedureRepository,
    sessionRepository,
    evidenceRepository,
    evidenceStorage,
    auditRepository,
  });

  // Phase D5: Resolve non-privileged synthetic DEMO safety identity & seed incidents
  const safety = await resolveDemoSafetyUsers(client, organization.id);
  const incidents = await seedDemoIncidents({
    organizationId: organization.id,
    actorIds: {
      ...operations.operatorIds,
      ...safety.safetyIds,
    },
    sessionRepository,
    incidentRepository,
    evidenceRepository,
    auditRepository,
    notificationService,
  });

  const governanceUsersCreated = governance.results.filter((u) => u.action === 'CREATED').length;
  const governanceUsersUpdated = governance.results.filter((u) => u.action === 'UPDATED').length;
  const governanceUsersPreserved = governance.results.filter(
    (u) => u.action === 'PRESERVED',
  ).length;

  const operationsUsersCreated = operations.results.filter((u) => u.action === 'CREATED').length;
  const operationsUsersUpdated = operations.results.filter((u) => u.action === 'UPDATED').length;
  const operationsUsersPreserved = operations.results.filter(
    (u) => u.action === 'PRESERVED',
  ).length;

  const safetyUsersCreated = safety.results.filter((u) => u.action === 'CREATED').length;
  const safetyUsersUpdated = safety.results.filter((u) => u.action === 'UPDATED').length;
  const safetyUsersPreserved = safety.results.filter((u) => u.action === 'PRESERVED').length;

  const proceduresCreated = procedures.filter((p) => p.action === 'CREATED').length;
  const proceduresUpdated = procedures.filter((p) => p.action === 'UPDATED').length;
  const proceduresPreserved = procedures.filter((p) => p.action === 'PRESERVED').length;

  const sessionsCreated = teardownSessions.filter((s) => s.action === 'CREATED').length;
  const sessionsUpdated = teardownSessions.filter((s) => s.action === 'UPDATED').length;
  const sessionsPreserved = teardownSessions.filter((s) => s.action === 'PRESERVED').length;

  const evidenceCreated = evidence.filter((e) => e.action === 'CREATED').length;
  const evidenceUpdated = evidence.filter((e) => e.action === 'UPDATED').length;
  const evidencePreserved = evidence.filter((e) => e.action === 'PRESERVED').length;

  const incidentsCreated = incidents.filter((i) => i.action === 'CREATED').length;
  const incidentsUpdated = incidents.filter((i) => i.action === 'UPDATED').length;
  const incidentsPreserved = incidents.filter((i) => i.action === 'PRESERVED').length;
  const incidentEvidenceLinksAdded = incidents.reduce((acc, i) => acc + i.evidenceLinksAdded, 0);
  const incidentEvidenceLinksPreserved = incidents.reduce(
    (acc, i) => acc + i.evidenceLinksPreserved,
    0,
  );

  const managedPackIds = batteryPacks.map((p) => p.id);
  const managedProcedureCodes = DEMO_PROCEDURES.map((p) => p.code);
  const managedSessionCodes = DEMO_TEARDOWN_SESSIONS.map((s) => s.sessionCode);
  const managedEvidenceCodes = DEMO_EVIDENCE_ITEMS.map((e) => e.evidenceCode);
  const managedIncidentCodes = DEMO_INCIDENTS.map((i) => i.incidentCode);

  const [
    additionalDemoPacksPreserved,
    operationalPacksInDemoOrgPreserved,
    additionalDemoProceduresPreserved,
    operationalProceduresInDemoOrgPreserved,
    additionalDemoSessionsPreserved,
    operationalSessionsInDemoOrgPreserved,
    additionalDemoEvidencePreserved,
    operationalEvidenceInDemoOrgPreserved,
    additionalDemoIncidentsPreserved,
    operationalIncidentsInDemoOrgPreserved,
    operationalOrganizationsUntouched,
    operationalPacksOutsideDemoOrgUntouched,
    operationalProceduresOutsideDemoOrgUntouched,
    operationalSessionsOutsideDemoOrgUntouched,
    operationalEvidenceOutsideDemoOrgUntouched,
    operationalIncidentsOutsideDemoOrgUntouched,
  ] = await Promise.all([
    client.batteryPack.count({
      where: {
        organizationId: organization.id,
        isDemo: true,
        id: { notIn: managedPackIds },
      },
    }),
    client.batteryPack.count({
      where: {
        organizationId: organization.id,
        isDemo: false,
      },
    }),
    client.procedure.count({
      where: {
        organizationId: organization.id,
        isDemo: true,
        code: { notIn: managedProcedureCodes },
      },
    }),
    client.procedure.count({
      where: {
        organizationId: organization.id,
        isDemo: false,
      },
    }),
    client.teardownSession.count({
      where: {
        organizationId: organization.id,
        isDemo: true,
        sessionCode: { notIn: managedSessionCodes },
      },
    }),
    client.teardownSession.count({
      where: {
        organizationId: organization.id,
        isDemo: false,
      },
    }),
    client.evidence.count({
      where: {
        organizationId: organization.id,
        isDemo: true,
        evidenceCode: { notIn: managedEvidenceCodes },
      },
    }),
    client.evidence.count({
      where: {
        organizationId: organization.id,
        isDemo: false,
      },
    }),
    client.incident.count({
      where: {
        organizationId: organization.id,
        isDemo: true,
        incidentCode: { notIn: managedIncidentCodes },
      },
    }),
    client.incident.count({
      where: {
        organizationId: organization.id,
        isDemo: false,
      },
    }),
    client.organization.count({
      where: { isDemo: false },
    }),
    client.batteryPack.count({
      where: {
        organizationId: { not: organization.id },
        isDemo: false,
      },
    }),
    client.procedure.count({
      where: {
        organizationId: { not: organization.id },
        isDemo: false,
      },
    }),
    client.teardownSession.count({
      where: {
        organizationId: { not: organization.id },
        isDemo: false,
      },
    }),
    client.evidence.count({
      where: {
        organizationId: { not: organization.id },
        isDemo: false,
      },
    }),
    client.incident.count({
      where: {
        organizationId: { not: organization.id },
        isDemo: false,
      },
    }),
  ]);

  return {
    organization,
    governanceUsers: governance.results,
    operationsUsers: operations.results,
    safetyUsers: safety.results,
    batteryPacks,
    procedures,
    teardownSessions,
    evidence,
    incidents,
    summary: {
      governanceUsersCreated,
      governanceUsersUpdated,
      governanceUsersPreserved,
      operationsUsersCreated,
      operationsUsersUpdated,
      operationsUsersPreserved,
      safetyUsersCreated,
      safetyUsersUpdated,
      safetyUsersPreserved,
      packsCreated,
      packsUpdated,
      packsPreserved,
      totalManagedDemoPacks: DEMO_BATTERY_PACKS.length,
      proceduresCreated,
      proceduresUpdated,
      proceduresPreserved,
      totalManagedDemoProcedures: DEMO_PROCEDURES.length,
      sessionsCreated,
      sessionsUpdated,
      sessionsPreserved,
      totalManagedDemoSessions: DEMO_TEARDOWN_SESSIONS.length,
      evidenceCreated,
      evidenceUpdated,
      evidencePreserved,
      totalManagedDemoEvidence: DEMO_EVIDENCE_ITEMS.length,
      incidentsCreated,
      incidentsUpdated,
      incidentsPreserved,
      totalManagedDemoIncidents: DEMO_INCIDENTS.length,
      incidentEvidenceLinksAdded,
      incidentEvidenceLinksPreserved,
      additionalDemoPacksPreserved,
      operationalPacksInDemoOrgPreserved,
      additionalDemoProceduresPreserved,
      operationalProceduresInDemoOrgPreserved,
      additionalDemoSessionsPreserved,
      operationalSessionsInDemoOrgPreserved,
      additionalDemoEvidencePreserved,
      operationalEvidenceInDemoOrgPreserved,
      additionalDemoIncidentsPreserved,
      operationalIncidentsInDemoOrgPreserved,
      operationalOrganizationsUntouched,
      operationalPacksOutsideDemoOrgUntouched,
      operationalProceduresOutsideDemoOrgUntouched,
      operationalSessionsOutsideDemoOrgUntouched,
      operationalEvidenceOutsideDemoOrgUntouched,
      operationalIncidentsOutsideDemoOrgUntouched,
    },
  };
}

export function formatSeedReport(report: SeedReport): string {
  const lines: string[] = [];
  lines.push('[seed] Demo Environment Seeding Report (Phases D1 + D2 + D3 + D4 + D5)');
  lines.push(
    `[seed] Organization: ${report.organization.action} -- "${report.organization.name}" (slug: ${report.organization.slug}, id: ${report.organization.id}, isDemo: ${report.organization.isDemo})`,
  );
  if (report.organization.changedFields.length > 0) {
    lines.push(`[seed]   Changes: ${report.organization.changedFields.join('; ')}`);
  }

  lines.push('[seed] Synthetic DEMO Governance Identities:');
  for (const user of report.governanceUsers) {
    lines.push(
      `[seed]   [${user.action}] ${user.id} | ${user.displayName} <${user.email}> (${user.role}) | ${user.details}`,
    );
  }

  lines.push('[seed] Synthetic DEMO Operations Identities:');
  for (const user of report.operationsUsers) {
    lines.push(
      `[seed]   [${user.action}] ${user.id} | ${user.displayName} <${user.email}> (${user.role}) | ${user.details}`,
    );
  }

  lines.push('[seed] Synthetic DEMO Safety Identities:');
  for (const user of report.safetyUsers) {
    lines.push(
      `[seed]   [${user.action}] ${user.id} | ${user.displayName} <${user.email}> (${user.role}) | ${user.details}`,
    );
  }

  lines.push('[seed] Battery Packs:');
  for (const pack of report.batteryPacks) {
    lines.push(
      `[seed]   [${pack.action}] ${pack.id} | ${pack.manufacturer} -- ${pack.modelName} (${pack.chemistry ?? 'Unspecified'}) | ${pack.details}`,
    );
  }

  lines.push('[seed] Governance Procedures:');
  for (const proc of report.procedures) {
    lines.push(
      `[seed]   [${proc.action}] ${proc.code} (${proc.id}) | ${proc.title} | versions=${proc.versionCount} [${proc.versionHistory.join(' -> ')}] | reviews=${proc.reviewCount} | ${proc.details}`,
    );
  }

  lines.push('[seed] Teardown Sessions:');
  for (const session of report.teardownSessions) {
    lines.push(
      `[seed]   [${session.action}] ${session.sessionCode} (${session.id}) | status=${session.status} | pinned=${session.procedureCode}@v${session.procedureVersionNumber} | operator=${session.assignedOperatorEmail} | obs=${session.observationCount} | events=${session.eventCount} | ${session.details}`,
    );
  }

  lines.push('[seed] Evidence & Media Artifacts:');
  for (const item of report.evidence) {
    lines.push(
      `[seed]   [${item.action}] ${item.evidenceCode} (${item.id}) | ${item.originalFilename} (${item.mimeType}, ${item.fileSizeBytes} B) | key=${item.storageKey} | links=${item.associationCount} | ${item.details}`,
    );
  }

  lines.push('[seed] Incident Management Records:');
  for (const inc of report.incidents) {
    lines.push(
      `[seed]   [${inc.action}] ${inc.incidentCode} (${inc.id}) | ${inc.classification}/${inc.severity} | status=${inc.status} | session=${inc.sessionCode ?? 'none'} | obs=${inc.linkedToObservation ? 'yes' : 'no'} | inv=${inc.assignedInvestigatorEmail ?? 'unassigned'} | notes=${inc.noteCount} | events=${inc.eventCount} | evLinks=+${inc.evidenceLinksAdded}/=${inc.evidenceLinksPreserved} | ${inc.details}`,
    );
  }

  const s = report.summary;
  lines.push(
    `[seed] Summary (Users): governance(created=${s.governanceUsersCreated}, updated=${s.governanceUsersUpdated}, preserved=${s.governanceUsersPreserved}), operations(created=${s.operationsUsersCreated}, updated=${s.operationsUsersUpdated}, preserved=${s.operationsUsersPreserved}), safety(created=${s.safetyUsersCreated}, updated=${s.safetyUsersUpdated}, preserved=${s.safetyUsersPreserved})`,
  );
  lines.push(
    `[seed] Summary (Batteries): created=${s.packsCreated}, updated=${s.packsUpdated}, preserved=${s.packsPreserved} (managed=${s.totalManagedDemoPacks})`,
  );
  lines.push(
    `[seed] Summary (Procedures): created=${s.proceduresCreated}, updated=${s.proceduresUpdated}, preserved=${s.proceduresPreserved} (managed=${s.totalManagedDemoProcedures})`,
  );
  lines.push(
    `[seed] Summary (Sessions): created=${s.sessionsCreated}, updated=${s.sessionsUpdated}, preserved=${s.sessionsPreserved} (managed=${s.totalManagedDemoSessions})`,
  );
  lines.push(
    `[seed] Summary (Evidence): created=${s.evidenceCreated}, updated=${s.evidenceUpdated}, preserved=${s.evidencePreserved} (managed=${s.totalManagedDemoEvidence})`,
  );
  lines.push(
    `[seed] Summary (Incidents): created=${s.incidentsCreated}, updated=${s.incidentsUpdated}, preserved=${s.incidentsPreserved} (managed=${s.totalManagedDemoIncidents}, evidenceLinksAdded=${s.incidentEvidenceLinksAdded}, evidenceLinksPreserved=${s.incidentEvidenceLinksPreserved})`,
  );
  lines.push(
    `[seed] Safeguards: additionalDemoPacksPreserved=${s.additionalDemoPacksPreserved}, operationalPacksInDemoOrgPreserved=${s.operationalPacksInDemoOrgPreserved}, additionalDemoProceduresPreserved=${s.additionalDemoProceduresPreserved}, operationalProceduresInDemoOrgPreserved=${s.operationalProceduresInDemoOrgPreserved}, additionalDemoSessionsPreserved=${s.additionalDemoSessionsPreserved}, operationalSessionsInDemoOrgPreserved=${s.operationalSessionsInDemoOrgPreserved}, additionalDemoEvidencePreserved=${s.additionalDemoEvidencePreserved}, operationalEvidenceInDemoOrgPreserved=${s.operationalEvidenceInDemoOrgPreserved}, additionalDemoIncidentsPreserved=${s.additionalDemoIncidentsPreserved}, operationalIncidentsInDemoOrgPreserved=${s.operationalIncidentsInDemoOrgPreserved}, operationalOrganizationsUntouched=${s.operationalOrganizationsUntouched}, operationalPacksOutsideDemoOrgUntouched=${s.operationalPacksOutsideDemoOrgUntouched}, operationalProceduresOutsideDemoOrgUntouched=${s.operationalProceduresOutsideDemoOrgUntouched}, operationalSessionsOutsideDemoOrgUntouched=${s.operationalSessionsOutsideDemoOrgUntouched}, operationalEvidenceOutsideDemoOrgUntouched=${s.operationalEvidenceOutsideDemoOrgUntouched}, operationalIncidentsOutsideDemoOrgUntouched=${s.operationalIncidentsOutsideDemoOrgUntouched}`,
  );
  return lines.join('\n');
}

async function main() {
  const updateExistingDemo = process.env.SEED_UPDATE_EXISTING_DEMO === 'true';

  try {
    const report = await seedDemoEnvironment(defaultPrisma as unknown as SeedPrismaClient, {
      updateExistingDemo,
      procedureRepository: defaultProcedureRepository,
      sessionRepository: defaultSessionRepository,
      evidenceRepository: defaultEvidenceRepository,
      incidentRepository: defaultIncidentRepository,
      evidenceStorage: defaultEvidenceStorage,
      auditRepository: defaultAuditRepository,
      notificationService: defaultNotificationService,
    });
    console.log(formatSeedReport(report));
  } finally {
    await defaultPrisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((error) => {
    console.error('[seed] Failed to seed demo environment:', error);
    process.exitCode = 1;
  });
}
