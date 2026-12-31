import { Readable } from 'node:stream';

import {
  createEvidenceAssociationSchema,
  uploadEvidenceMetadataSchema,
  type AllowedEvidenceMimeType,
  type EvidenceCategory,
  type EvidenceTargetType,
} from '@battery-teardown/shared';

import { env } from '../src/config/env.js';
import type { AuditRepository } from '../src/repositories/authRepository.js';
import type { EvidenceRepository } from '../src/repositories/evidenceRepository.js';
import type { ProcedureRepository } from '../src/repositories/procedureRepository.js';
import type { SessionRepository } from '../src/repositories/sessionRepository.js';
import {
  sanitizeOriginalFilename,
  validateFileSignature,
  type EvidenceStorage,
} from '../src/storage/evidenceStorage.js';
import {
  generateSyntheticDemoCsv,
  generateSyntheticDemoJpeg,
  generateSyntheticDemoPdf,
  generateSyntheticDemoPng,
  generateSyntheticDemoText,
} from './seedEvidenceFiles.js';
import type { OperationsUserKey } from './seedSessions.js';

export type EvidenceActorKey = OperationsUserKey | 'AUTHOR';

export type EvidenceAssociationTargetSpec =
  | { targetType: 'BATTERY_PACK'; batteryPackId: string; actor: EvidenceActorKey }
  | { targetType: 'TEARDOWN_SESSION'; sessionCode: string; actor: EvidenceActorKey }
  | {
      targetType: 'SESSION_OBSERVATION';
      sessionCode: string;
      observationIndex: number;
      actor: EvidenceActorKey;
    }
  | { targetType: 'PROCEDURE'; procedureCode: string; actor: EvidenceActorKey }
  | {
      targetType: 'PROCEDURE_VERSION';
      procedureCode: 'PROC-VW-004';
      versionNumber: 1;
      actor: 'AUTHOR';
    };

export interface DemoEvidenceSpec {
  evidenceCode: string;
  originalFilename: string;
  mimeType: AllowedEvidenceMimeType;
  category: EvidenceCategory;
  description: string;
  uploadedBy: EvidenceActorKey;
  uploadedAtIso: string;
  associations: readonly EvidenceAssociationTargetSpec[];
  generateContent: () => Buffer;
}

/**
 * Twenty-five synthetic DEMO evidence files for VoltWorks Battery Operations (Phase D4):
 * - 9 application/pdf (intake manifests, visual inspection records, governance templates)
 * - 7 image/png (illustrative battery silhouettes & documentation workstation diagrams)
 * - 4 image/jpeg (illustrative visual inspection placards & workstation references)
 * - 3 text/csv (intake register, evidence indexing checklist, asset traceability ledger)
 * - 2 text/plain (workstation diagnostic note, shift handover administrative log)
 *
 * Every file is generated as valid, readable, openable binary/text content clearly
 * labelled DEMO / SYNTHETIC, stored via EvidenceStorage with server-generated opaque keys
 * and verified SHA-256 checksums.
 */
export const DEMO_EVIDENCE_ITEMS: readonly DemoEvidenceSpec[] = [
  // =========================================================================
  // Battery Identification & Reference Diagrams (6 PNGs)
  // =========================================================================
  {
    evidenceCode: 'EVD-VW-001',
    originalFilename: 'DEMO-VW-PACK-A-reference-diagram.png',
    mimeType: 'image/png',
    category: 'BATTERY_PHOTO',
    description:
      'DEMO synthetic battery-pack identification diagram for Meridian Mobility Pack-A (illustrative silhouette only; not an OEM photograph).',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-19T04:05:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111101',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'PACK_SILHOUETTE',
        evidenceCode: 'EVD-VW-001',
        title: 'MERIDIAN PACK-A REF DIAGRAM',
        subtitle: 'ILLUSTRATIVE BATTERY IDENTIFICATION RECORD',
        tagLine: 'DEMO-TAG-VW-PACK-A-101',
        specLines: [
          'OEM: DEMO - MERIDIAN MOBILITY',
          'MODEL: DEMO PACK-A (SYNTHETIC)',
          'CHEMISTRY: LFP (DEMO)',
          'CONFIG: DEMO 100S1P',
          'RATING: 320 V | 150 AH | 48 KWH',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-002',
    originalFilename: 'DEMO-VW-PACK-B-reference-diagram.png',
    mimeType: 'image/png',
    category: 'BATTERY_PHOTO',
    description:
      'DEMO synthetic battery-pack identification diagram for Northstar Cells Pack-B (illustrative silhouette only; not an OEM photograph).',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-19T04:20:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111102',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'PACK_SILHOUETTE',
        evidenceCode: 'EVD-VW-002',
        title: 'NORTHSTAR PACK-B REF DIAGRAM',
        subtitle: 'ILLUSTRATIVE BATTERY IDENTIFICATION RECORD',
        tagLine: 'DEMO-TAG-VW-PACK-B-102',
        specLines: [
          'OEM: DEMO - NORTHSTAR CELLS',
          'MODEL: DEMO PACK-B (SYNTHETIC)',
          'CHEMISTRY: NMC (DEMO)',
          'CONFIG: DEMO 96S2P',
          'RATING: 350 V | 200 AH | 70 KWH',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
        accentColor: [15, 118, 110],
      }),
  },
  {
    evidenceCode: 'EVD-VW-003',
    originalFilename: 'DEMO-VW-PACK-C-partial-intake-card.png',
    mimeType: 'image/png',
    category: 'BATTERY_PHOTO',
    description:
      'DEMO synthetic intake identification placard for Solaris Industrial Pack-C demonstrating partial/unspecified technical metadata.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-19T04:35:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111103',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'PACK_SILHOUETTE',
        evidenceCode: 'EVD-VW-003',
        title: 'SOLARIS PACK-C INTAKE ID CARD',
        subtitle: 'PARTIAL-SPECIFICATION INTAKE RECORD',
        tagLine: 'DEMO-TAG-VW-PARTIAL-103',
        specLines: [
          'OEM: DEMO - SOLARIS INDUSTRIAL',
          'MODEL: DEMO PACK-C (PARTIAL SPEC)',
          'CHEMISTRY: UNSPECIFIED (PENDING)',
          'CONFIG: UNSPECIFIED (PENDING)',
          'RATING: NOT VERIFIED AT INTAKE',
          'POLICY: NEVER ESTIMATE MISSING SPECS',
        ],
        accentColor: [100, 116, 139],
      }),
  },
  {
    evidenceCode: 'EVD-VW-004',
    originalFilename: 'DEMO-VW-DECCAN-2W-reference-diagram.png',
    mimeType: 'image/png',
    category: 'BATTERY_PHOTO',
    description:
      'DEMO synthetic reference diagram for Deccan E-Drive Swappable-2W 51V pack silhouette and synthetic tag placement.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-20T04:45:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111104',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'PACK_SILHOUETTE',
        evidenceCode: 'EVD-VW-004',
        title: 'DECCAN SWAPPABLE-2W REF DIAGRAM',
        subtitle: 'LIGHT URBAN MOBILITY SYNTHETIC PROFILE',
        tagLine: 'DEMO-TAG-VW-2W-104',
        specLines: [
          'OEM: DEMO - DECCAN E-DRIVE',
          'MODEL: DEMO SWAPPABLE-2W 51V',
          'CHEMISTRY: LFP (DEMO)',
          'CONFIG: DEMO 16S2P',
          'RATING: 51.2 V | 60 AH | 3.07 KWH',
          'LOCATION: BENGALURU DEMO LAB',
        ],
        accentColor: [37, 99, 235],
      }),
  },
  {
    evidenceCode: 'EVD-VW-005',
    originalFilename: 'DEMO-VW-KAVERI-3W-reference-diagram.png',
    mimeType: 'image/png',
    category: 'BATTERY_PHOTO',
    description:
      'DEMO synthetic reference diagram for Kaveri Fleet Systems Cargo-3W 72V fleet pack silhouette.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-20T05:00:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111105',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'PACK_SILHOUETTE',
        evidenceCode: 'EVD-VW-005',
        title: 'KAVERI CARGO-3W REF DIAGRAM',
        subtitle: 'COMMERCIAL 3W FLEET SYNTHETIC PROFILE',
        tagLine: 'DEMO-TAG-VW-3W-105',
        specLines: [
          'OEM: DEMO - KAVERI FLEET SYSTEMS',
          'MODEL: DEMO CARGO-3W 72V',
          'CHEMISTRY: NMC (DEMO)',
          'CONFIG: DEMO 20S4P',
          'RATING: 72 V | 120 AH | 8.64 KWH',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
        accentColor: [124, 58, 237],
      }),
  },
  {
    evidenceCode: 'EVD-VW-006',
    originalFilename: 'DEMO-VW-SAHYADRI-BUS-reference-diagram.png',
    mimeType: 'image/png',
    category: 'BATTERY_PHOTO',
    description:
      'DEMO synthetic reference diagram for Sahyadri Transit Power TransitBus-HV 614V heavy transit pack.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-21T05:15:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111107',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'PACK_SILHOUETTE',
        evidenceCode: 'EVD-VW-006',
        title: 'SAHYADRI TRANSITBUS REF DIAGRAM',
        subtitle: 'HEAVY TRANSIT SYNTHETIC PROFILE',
        tagLine: 'DEMO-TAG-VW-BUS-107',
        specLines: [
          'OEM: DEMO - SAHYADRI TRANSIT POWER',
          'MODEL: DEMO TRANSITBUS-HV 614V',
          'CHEMISTRY: LTO (DEMO)',
          'CONFIG: DEMO 256S2P',
          'RATING: 614.4 V | 160 AH | 98.3 KWH',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
        accentColor: [180, 83, 9],
      }),
  },

  // =========================================================================
  // Visual Inspection & Workstation Reference Images (4 JPEGs + 1 PNG)
  // =========================================================================
  {
    evidenceCode: 'EVD-VW-007',
    originalFilename: 'DEMO-SES-VW-002-label-placard.jpg',
    mimeType: 'image/jpeg',
    category: 'TEARDOWN_PHOTO',
    description:
      'DEMO synthetic visual inspection placard illustrating the partially smudged barcode note (DEMO-VW-LBL-014) recorded in SES-VW-002.',
    uploadedBy: 'TECH_2',
    uploadedAtIso: '2026-12-20T05:28:00.000Z',
    // Session & observation only (no BATTERY_PACK link) so Technician 1 cannot download Technician 2's session evidence
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-002', actor: 'TECH_2' },
      {
        targetType: 'SESSION_OBSERVATION',
        sessionCode: 'SES-VW-002',
        observationIndex: 0,
        actor: 'TECH_2',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoJpeg({
        variant: 'INSPECTION_CARD',
        evidenceCode: 'EVD-VW-007',
        title: 'SES-VW-002 LABEL INSPECTION',
        subtitle: 'SYNTHETIC VISUAL RECORD - BAY BETA',
        tagLine: 'DEMO-VW-LBL-014 (FLAGGED)',
        specLines: [
          'SESSION: SES-VW-002 (COMPLETED)',
          'PROCEDURE: PROC-VW-002 V2',
          'OPERATOR: DEMO TECHNICIAN 2',
          'CONDITION CODE: FLAGGED - LABEL',
          'REF ID: DEMO-VW-LBL-014',
          'NOTE: SERIAL VERIFIED VIA MANIFEST',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-008',
    originalFilename: 'DEMO-SES-VW-004-visual-placard.jpg',
    mimeType: 'image/jpeg',
    category: 'TEARDOWN_PHOTO',
    description:
      'DEMO synthetic visual inspection placard recorded during SES-VW-004 for Meridian Touring-HV dossier VW-INS-2026-042.',
    uploadedBy: 'TECH_1',
    uploadedAtIso: '2026-12-22T07:40:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-004', actor: 'TECH_1' },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111106',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoJpeg({
        variant: 'INSPECTION_CARD',
        evidenceCode: 'EVD-VW-008',
        title: 'SES-VW-004 VISUAL PLACARD',
        subtitle: 'TOURING-HV SYNTHETIC INSPECTION CARD',
        tagLine: 'DEMO-VW-INS-2026-042',
        specLines: [
          'SESSION: SES-VW-004 (COMPLETED)',
          'PACK: DEMO TOURING-HV 400V (NCA)',
          'OPERATOR: DEMO TECHNICIAN 1',
          'CONDITION CODE: PASS AFTER MEMO',
          'AMENDMENT: VW-AMD-042 LOGGED',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
        accentColor: [15, 118, 110],
      }),
  },
  {
    evidenceCode: 'EVD-VW-009',
    originalFilename: 'DEMO-SES-VW-007-ess-tag-placard.jpg',
    mimeType: 'image/jpeg',
    category: 'TEARDOWN_PHOTO',
    description:
      'DEMO synthetic visual inspection card showing legacy 8-digit rack asset tag comparison for Solaris GridRack-ESS in SES-VW-007.',
    uploadedBy: 'TECH_1',
    uploadedAtIso: '2026-12-28T06:30:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-007', actor: 'TECH_1' },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111108',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoJpeg({
        variant: 'INSPECTION_CARD',
        evidenceCode: 'EVD-VW-009',
        title: 'SES-VW-007 ESS TAG PLACARD',
        subtitle: 'SOLARIS GRIDRACK-ESS ASSET TAG CHECK',
        tagLine: 'DEMO-VW-TAG-074 (8-DIGIT)',
        specLines: [
          'SESSION: SES-VW-007 (IN PROGRESS)',
          'PACK: DEMO GRIDRACK-ESS 51V (LFP)',
          'OPERATOR: DEMO TECHNICIAN 1',
          'FINDING: LEGACY 8-DIGIT TAG FORMAT',
          'STATUS: FLAGGED FOR TRACEABILITY',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
        accentColor: [37, 99, 235],
      }),
  },
  {
    evidenceCode: 'EVD-VW-010',
    originalFilename: 'DEMO-BAY-BETA-workstation-ref.jpg',
    mimeType: 'image/jpeg',
    category: 'TEARDOWN_PHOTO',
    description:
      'DEMO synthetic documentation workstation reference schematic for Bay Beta (tablet, scanner, and label printer layout linked to SES-VW-005).',
    uploadedBy: 'TECH_2',
    uploadedAtIso: '2026-12-26T04:40:00.000Z',
    // Session & observation only (demonstrates technician isolation)
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-005', actor: 'TECH_2' },
      {
        targetType: 'SESSION_OBSERVATION',
        sessionCode: 'SES-VW-005',
        observationIndex: 0,
        actor: 'TECH_2',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoJpeg({
        variant: 'WORKSTATION_REF',
        evidenceCode: 'EVD-VW-010',
        title: 'BAY BETA WORKSTATION REF',
        subtitle: 'DOCUMENTATION DESK EQUIPMENT SCHEMATIC',
        tagLine: 'DEMO-IT-BAYB-019 (SCANNER)',
        specLines: [
          'STATION: BAY BETA DOCUMENTATION DESK',
          'SESSION: SES-VW-005 (IN PROGRESS)',
          'OPERATOR: DEMO TECHNICIAN 2',
          'ISSUE: HANDHELD SCANNER BT SYNC LAG',
          'WORKAROUND: MANUAL ENTRY VERIFIED',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-011',
    originalFilename: 'DEMO-BAY-GAMMA-handover-desk.png',
    mimeType: 'image/png',
    category: 'TEARDOWN_PHOTO',
    description:
      'DEMO synthetic Bay Gamma documentation desk schematic referencing tablet autosave check during paused session SES-VW-009.',
    uploadedBy: 'TECH_2',
    uploadedAtIso: '2026-12-29T08:05:00.000Z',
    // Session only (demonstrates technician isolation)
    associations: [{ targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-009', actor: 'TECH_2' }],
    generateContent: () =>
      generateSyntheticDemoPng({
        variant: 'WORKSTATION_REF',
        evidenceCode: 'EVD-VW-011',
        title: 'BAY GAMMA HANDOVER DESK REF',
        subtitle: 'SHIFT HANDOVER WORKSTATION SCHEMATIC',
        tagLine: 'DEMO-DESK-BAYG-HANDOVER',
        specLines: [
          'STATION: BAY GAMMA / BAY BETA HANDOVER',
          'SESSION: SES-VW-009 (PAUSED)',
          'REASSIGNED TO: DEMO TECHNICIAN 2',
          'NOTE: TABLET AUTOSAVE CHECKED OK',
          'PENDING: SHIFT SIGN-OFF CONFIRMATION',
          'CLASSIFICATION: SYNTHETIC DEMO',
        ],
        accentColor: [124, 58, 237],
      }),
  },

  // =========================================================================
  // Intake, Inspection & Session Documentation (6 PDFs + 1 CSV)
  // =========================================================================
  {
    evidenceCode: 'EVD-VW-012',
    originalFilename: 'DEMO-VW-MAN-101-consignment-manifest.pdf',
    mimeType: 'application/pdf',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic consignment intake manifest (DEMO-VW-MAN-101) verified during completed session SES-VW-001 for Meridian Pack-A.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-19T04:32:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-001', actor: 'SUPERVISOR' },
      {
        targetType: 'SESSION_OBSERVATION',
        sessionCode: 'SES-VW-001',
        observationIndex: 0,
        actor: 'SUPERVISOR',
      },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111101',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-012',
        title: 'DEMO Consignment Intake Manifest (VW-MAN-101)',
        subtitle: 'Synthetic Intake Documentation Packet',
        metadataRows: [
          ['Consignment Ref', 'DEMO-VW-CON-2026-101'],
          ['Manifest ID', 'DEMO-VW-MAN-101'],
          ['Session Code', 'SES-VW-001 (COMPLETED)'],
          ['Pinned Procedure', 'PROC-VW-001 v2 (APPROVED)'],
          ['Catalogue Pack', 'DEMO - Meridian Mobility / DEMO Pack-A (LFP, 48 kWh synthetic)'],
          ['Facility', 'VoltWorks Battery Operations - Bengaluru (Synthetic DEMO)'],
        ],
        bodyLines: [
          '1. Consignment receipt logged with matching transfer slip and synthetic docket code.',
          '2. Catalogue metadata cross-check confirmed zero discrepancies on intake fields.',
          '3. Chain-of-custody signature block verified by DEMO Supervisor and DEMO Technician 1.',
          '4. Administrative notice: Illustrative DEMO document only; contains no OEM claims.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-013',
    originalFilename: 'DEMO-VW-EXC-109-intake-exception-log.pdf',
    mimeType: 'application/pdf',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic intake paperwork exception record (DEMO-VW-EXC-109) documenting resolved dispatch-hub code omission in SES-VW-003.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-21T06:55:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-003', actor: 'SUPERVISOR' },
      {
        targetType: 'SESSION_OBSERVATION',
        sessionCode: 'SES-VW-003',
        observationIndex: 0,
        actor: 'SUPERVISOR',
      },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111102',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-013',
        title: 'DEMO Intake Exception Record (VW-EXC-109)',
        subtitle: 'Synthetic Paperwork Deviation Resolution',
        metadataRows: [
          ['Exception ID', 'DEMO-VW-EXC-109'],
          ['Session Code', 'SES-VW-003 (COMPLETED)'],
          ['Reassigned Operator', 'DEMO Technician 3 - Bay Gamma'],
          ['Catalogue Pack', 'DEMO - Northstar Cells / DEMO Pack-B (NMC, 70 kWh synthetic)'],
          ['Deviation Type', 'PROCESS_DEVIATION (Missing dispatch hub code on slip)'],
          ['Resolution Status', 'Closed via dispatch ledger reconciliation'],
        ],
        bodyLines: [
          '1. Section 2 originating hub code was blank on the incoming synthetic transfer slip.',
          '2. Operator logged exception per PROC-VW-001 v2 Step 3 (Flag Documentation Exceptions).',
          '3. Dispatch register verified hub code VW-HUB-BLR-02; amendment attached to dossier.',
          '4. Administrative record only; no physical handling or safety conclusions implied.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-014',
    originalFilename: 'DEMO-VW-CMP-042-manifest-comparison.pdf',
    mimeType: 'application/pdf',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic manifest comparison & amendment memo (DEMO-VW-CMP-042) explaining the model suffix typo resolved in SES-VW-004.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-22T08:10:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-004', actor: 'SUPERVISOR' },
      {
        targetType: 'SESSION_OBSERVATION',
        sessionCode: 'SES-VW-004',
        observationIndex: 0,
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-014',
        title: 'DEMO Manifest Comparison Sheet (VW-CMP-042)',
        subtitle: 'Synthetic Administrative Reconciliation Memo',
        metadataRows: [
          ['Comparison Ref', 'DEMO-VW-CMP-042 / Amendment VW-AMD-042'],
          ['Session Code', 'SES-VW-004 (COMPLETED)'],
          ['Catalogue Pack', 'DEMO - Meridian Mobility / DEMO Touring-HV 400V (NCA)'],
          ['Finding Category', 'ANOMALY (Documentation suffix mismatch)'],
          ['Reviewed By', 'DEMO Supervisor - VoltWorks Operations'],
        ],
        bodyLines: [
          '1. Supplier synthetic manifest listed suffix -400A while intake dossier listed -400V.',
          '2. Session paused briefly (07:50 to 08:15 UTC) pending administrative verification.',
          '3. Dispatch amendment VW-AMD-042 confirmed clerical typo; visual record resumed and completed.',
          '4. Synthetic DEMO document generated for platform evidence workflow demonstration.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-015',
    originalFilename: 'DEMO-VW-PARTIAL-103-intake-packet.pdf',
    mimeType: 'application/pdf',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic partial-specification intake packet (DEMO-VW-PARTIAL-103) documenting missing chemistry/voltage fields held in paused SES-VW-008.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-29T04:35:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-008', actor: 'SUPERVISOR' },
      {
        targetType: 'SESSION_OBSERVATION',
        sessionCode: 'SES-VW-008',
        observationIndex: 0,
        actor: 'SUPERVISOR',
      },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111103',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-015',
        title: 'DEMO Partial Intake Packet (VW-PARTIAL-103)',
        subtitle: 'Synthetic Exception Hold Documentation',
        metadataRows: [
          ['Packet Ref', 'DEMO-VW-PARTIAL-103'],
          ['Session Code', 'SES-VW-008 (PAUSED)'],
          ['Catalogue Pack', 'DEMO - Solaris Industrial / DEMO Pack-C (Partial Spec)'],
          ['Missing Fields', 'Chemistry, Configuration, Voltage, Capacity, Energy'],
          ['Hold Reason', 'Awaiting written specification confirmation or supervisor waiver'],
        ],
        bodyLines: [
          '1. Incoming synthetic dossier lacked verified electrochemical specification sheet.',
          '2. Per VoltWorks DEMO governance policy, unknown fields remain null (Unspecified).',
          '3. Session SES-VW-008 was transitioned to PAUSED with exception notification sent.',
          '4. Synthetic DEMO document only; demonstrates null-safe governance handling.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-016',
    originalFilename: 'DEMO-SES-VW-002-visual-inspection-record.pdf',
    mimeType: 'application/pdf',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic completed visual inspection record PDF signed off against approved PROC-VW-002 v2 for SES-VW-002.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-20T06:26:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-002', actor: 'SUPERVISOR' },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111104',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-016',
        title: 'DEMO Visual Inspection Record (SES-VW-002)',
        subtitle: 'Completed Condition-Code Documentation Summary',
        metadataRows: [
          ['Session Code', 'SES-VW-002 (COMPLETED - 75 min elapsed)'],
          ['Pinned Procedure', 'PROC-VW-002 v2 (APPROVED)'],
          ['Catalogue Pack', 'DEMO - Deccan E-Drive / DEMO Swappable-2W 51V'],
          ['Assigned Operator', 'DEMO Technician 2 - Bay Beta'],
          ['Condition Summary', 'Enclosure: PASS | Label: FLAGGED (reprinted) | Docs: PASS'],
        ],
        bodyLines: [
          '1. Standardized visual inspection checklist completed using VoltWorks synthetic codes.',
          '2. Smudged barcode reference DEMO-VW-LBL-014 verified against dispatch sheet and re-tagged.',
          '3. Pause interval (05:40 to 06:00 UTC) recorded for documentation desk printer ribbon swap.',
          '4. Illustrative DEMO PDF only; does not certify physical battery condition.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-017',
    originalFilename: 'DEMO-SES-VW-006-transit-intake-dossier.pdf',
    mimeType: 'application/pdf',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic session documentation dossier for in-progress Sahyadri TransitBus-HV intake session SES-VW-006.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-27T06:35:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-006', actor: 'SUPERVISOR' },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111107',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-017',
        title: 'DEMO Session Dossier - Transit Fleet Intake (SES-VW-006)',
        subtitle: 'In-Progress Administrative Dossier Snapshot',
        metadataRows: [
          ['Session Code', 'SES-VW-006 (IN_PROGRESS)'],
          ['Pinned Procedure', 'PROC-VW-001 v2 (APPROVED)'],
          ['Catalogue Pack', 'DEMO - Sahyadri Transit Power / DEMO TransitBus-HV 614V'],
          ['Assigned Operator', 'DEMO Technician 3 - Bay Gamma'],
          ['Docket Reference', 'DEMO-VW-CON-2026-118'],
        ],
        bodyLines: [
          '1. Out-of-sequence gate log docket number cross-referenced in VoltWorks intake register.',
          '2. Midday shift handover pause (05:45 to 06:15 UTC) documented with resume confirmation.',
          '3. Chain-of-custody transfer signatures verified; final sign-off pending completion.',
          '4. Synthetic DEMO documentation artifact only.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-018',
    originalFilename: 'DEMO-VW-2026-12-consignment-register.csv',
    mimeType: 'text/csv',
    category: 'INSPECTION_DOCUMENT',
    description:
      'DEMO synthetic CSV export of VoltWorks December 2026 consignment intake register rows covering Meridian and Kaveri fleet batches.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-26T05:10:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111101',
        actor: 'SUPERVISOR',
      },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111105',
        actor: 'SUPERVISOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoCsv(
        'EVD-VW-018',
        'December 2026 Consignment Intake Register',
        ['docket_code', 'session_code', 'synthetic_oem', 'synthetic_model', 'intake_status'],
        [
          [
            'DEMO-VW-CON-101',
            'SES-VW-001',
            'DEMO - Meridian Mobility',
            'DEMO Pack-A (Synthetic Example)',
            'LOGGED_COMPLETE',
          ],
          [
            'DEMO-VW-CON-109',
            'SES-VW-003',
            'DEMO - Northstar Cells',
            'DEMO Pack-B (Synthetic Example)',
            'LOGGED_WITH_MEMO',
          ],
          [
            'DEMO-VW-INS-061',
            'SES-VW-005',
            'DEMO - Kaveri Fleet Systems',
            'DEMO Cargo-3W 72V (Synthetic)',
            'IN_PROGRESS',
          ],
          [
            'DEMO-VW-CON-125',
            'SES-VW-010',
            'DEMO - Meridian Mobility',
            'DEMO Pack-A (Synthetic Example)',
            'SCHEDULED',
          ],
        ],
      ),
  },

  // =========================================================================
  // Procedure Governance Reference Documents (3 PDFs + 1 CSV)
  // =========================================================================
  {
    evidenceCode: 'EVD-VW-019',
    originalFilename: 'DEMO-VW-DOC-001-Rev2-intake-template.pdf',
    mimeType: 'application/pdf',
    category: 'PROCEDURE_REFERENCE',
    description:
      'DEMO synthetic governance reference template (DEMO-VW-DOC-001 Rev 2.0) supporting approved procedure PROC-VW-001.',
    uploadedBy: 'AUTHOR',
    uploadedAtIso: '2026-12-18T08:00:00.000Z',
    associations: [{ targetType: 'PROCEDURE', procedureCode: 'PROC-VW-001', actor: 'AUTHOR' }],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-019',
        title: 'DEMO Governance Template: Battery Intake Register',
        subtitle: 'Citation DEMO-VW-DOC-001 Rev 2.0',
        metadataRows: [
          ['Linked Procedure', 'PROC-VW-001 - DEMO Battery Intake Documentation'],
          ['Document Revision', 'Rev 2.0 (Synthetic Governance Reference)'],
          ['Author Identity', 'DEMO Author - VoltWorks Documentation'],
          ['Scope', 'Administrative consignment receipt & exception logging only'],
        ],
        bodyLines: [
          'Required Register Columns: Consignment ID, Receipt UTC, Origin Hub, Pack Count, Status.',
          'Exception Rule: Missing manifests or specs must be logged before downstream scheduling.',
          'Audit Boundary: Administrative template only; contains no physical disassembly guidance.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-020',
    originalFilename: 'DEMO-VW-DOC-002-Rev1-condition-codes.pdf',
    mimeType: 'application/pdf',
    category: 'PROCEDURE_REFERENCE',
    description:
      'DEMO synthetic condition-code reference guide (DEMO-VW-DOC-002 Rev 1.0) supporting approved procedure PROC-VW-002.',
    uploadedBy: 'AUTHOR',
    uploadedAtIso: '2026-12-18T08:30:00.000Z',
    associations: [{ targetType: 'PROCEDURE', procedureCode: 'PROC-VW-002', actor: 'AUTHOR' }],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-020',
        title: 'DEMO Governance Guide: Visual Condition Codes',
        subtitle: 'Citation DEMO-VW-DOC-002 Rev 1.0',
        metadataRows: [
          ['Linked Procedure', 'PROC-VW-002 - DEMO Visual Inspection Record'],
          ['Document Revision', 'Rev 1.0 (Synthetic Governance Reference)'],
          ['Author Identity', 'DEMO Author - VoltWorks Documentation'],
          ['Condition Taxonomy', 'PASS | FLAGGED | ESCALATE (Administrative codes only)'],
        ],
        bodyLines: [
          'PASS: Exterior labels legible and documentation matches VoltWorks catalogue metadata.',
          'FLAGGED: Minor label smudge, legacy tag format, or clerical discrepancy logged for review.',
          'ESCALATE: Administrative hold requiring supervisor follow-up before next workflow stage.',
          'Boundary: Non-intrusive visual record standard only; not physical handling guidance.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-021',
    originalFilename: 'DEMO-VW-DOC-004-Draft01-evidence-guide.pdf',
    mimeType: 'application/pdf',
    category: 'PROCEDURE_REFERENCE',
    description:
      'DEMO synthetic draft evidence naming and indexing guide linked to PROC-VW-004 and its editable DRAFT version v1.',
    uploadedBy: 'AUTHOR',
    uploadedAtIso: '2026-12-18T09:00:00.000Z',
    // Links to PROCEDURE and DRAFT PROCEDURE_VERSION (PROC-VW-004 v1 is DRAFT, honoring IMMUTABLE_VERSION!)
    associations: [
      { targetType: 'PROCEDURE', procedureCode: 'PROC-VW-004', actor: 'AUTHOR' },
      {
        targetType: 'PROCEDURE_VERSION',
        procedureCode: 'PROC-VW-004',
        versionNumber: 1,
        actor: 'AUTHOR',
      },
    ],
    generateContent: () =>
      generateSyntheticDemoPdf({
        evidenceCode: 'EVD-VW-021',
        title: 'DEMO Draft Guide: Inspection Evidence Naming & Indexing',
        subtitle: 'Citation DEMO-VW-DOC-004 Draft 0.1',
        metadataRows: [
          ['Linked Procedure', 'PROC-VW-004 - DEMO Inspection Evidence Capture'],
          ['Linked Version', 'PROC-VW-004 v1 (DRAFT - Editable)'],
          ['Naming Pattern', 'VW-DEMO-<PACK>-<YYYYMMDD>-<SEQ>.<ext>'],
          ['Allowed Formats', 'PNG, JPEG, WEBP, PDF, TXT, CSV (SHA-256 verified)'],
        ],
        bodyLines: [
          '1. Every uploaded file receives an opaque server storage key and SHA-256 checksum.',
          '2. Link each evidence file only to its relevant VoltWorks pack, session, or observation.',
          '3. Draft status note: Attached to editable DRAFT v1 prior to governance submission.',
        ],
      }),
  },
  {
    evidenceCode: 'EVD-VW-022',
    originalFilename: 'DEMO-VW-DOC-004-indexing-checklist.csv',
    mimeType: 'text/csv',
    category: 'PROCEDURE_REFERENCE',
    description:
      'DEMO synthetic CSV checklist mapping evidence categories to required metadata fields, linked to DRAFT PROC-VW-004 v1 and PROC-VW-003.',
    uploadedBy: 'AUTHOR',
    uploadedAtIso: '2026-12-18T09:15:00.000Z',
    associations: [
      {
        targetType: 'PROCEDURE_VERSION',
        procedureCode: 'PROC-VW-004',
        versionNumber: 1,
        actor: 'AUTHOR',
      },
      { targetType: 'PROCEDURE', procedureCode: 'PROC-VW-003', actor: 'AUTHOR' },
    ],
    generateContent: () =>
      generateSyntheticDemoCsv(
        'EVD-VW-022',
        'Evidence Indexing Metadata Checklist',
        ['category', 'allowed_formats', 'primary_link_type', 'demo_label_required'],
        [
          ['BATTERY_PHOTO', 'image/png; image/jpeg', 'BATTERY_PACK', 'YES'],
          ['TEARDOWN_PHOTO', 'image/png; image/jpeg', 'TEARDOWN_SESSION', 'YES'],
          ['INSPECTION_DOCUMENT', 'application/pdf; text/csv', 'TEARDOWN_SESSION', 'YES'],
          ['PROCEDURE_REFERENCE', 'application/pdf; text/csv', 'PROCEDURE', 'YES'],
          ['OTHER', 'text/plain; text/csv', 'TEARDOWN_SESSION', 'YES'],
        ],
      ),
  },

  // =========================================================================
  // Administrative Traceability & Workstation Logs (1 CSV + 2 TXT)
  // =========================================================================
  {
    evidenceCode: 'EVD-VW-023',
    originalFilename: 'DEMO-VW-traceability-ledger-export.csv',
    mimeType: 'text/csv',
    category: 'OTHER',
    description:
      'DEMO synthetic asset traceability ledger CSV cross-referencing internal VoltWorks synthetic tags for partial-spec and ESS packs.',
    uploadedBy: 'AUTHOR',
    uploadedAtIso: '2026-12-28T07:00:00.000Z',
    associations: [
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111103',
        actor: 'AUTHOR',
      },
      {
        targetType: 'BATTERY_PACK',
        batteryPackId: '11111111-1111-4111-8111-111111111108',
        actor: 'AUTHOR',
      },
      { targetType: 'PROCEDURE', procedureCode: 'PROC-VW-003', actor: 'AUTHOR' },
    ],
    generateContent: () =>
      generateSyntheticDemoCsv(
        'EVD-VW-023',
        'VoltWorks Synthetic Asset Traceability Ledger',
        ['internal_demo_tag', 'catalogue_pack_id', 'chemistry_status', 'traceability_state'],
        [
          [
            'DEMO-TAG-VW-PACK-A-101',
            '11111111-1111-4111-8111-111111111101',
            'LFP (DEMO)',
            'VERIFIED_DEMO',
          ],
          [
            'DEMO-TAG-VW-PARTIAL-103',
            '11111111-1111-4111-8111-111111111103',
            'UNSPECIFIED',
            'HOLD_PENDING_SPEC',
          ],
          [
            'DEMO-TAG-VW-ESS-108',
            '11111111-1111-4111-8111-111111111108',
            'LFP (DEMO)',
            'TAG_FORMAT_MIGRATION',
          ],
        ],
      ),
  },
  {
    evidenceCode: 'EVD-VW-024',
    originalFilename: 'DEMO-IT-BAYB-019-scanner-note.txt',
    mimeType: 'text/plain',
    category: 'OTHER',
    description:
      'DEMO synthetic workstation IT note (DEMO-IT-BAYB-019) documenting Bay Beta handheld barcode scanner Bluetooth sync reset during SES-VW-005.',
    uploadedBy: 'TECH_2',
    uploadedAtIso: '2026-12-26T04:45:00.000Z',
    // Session only (demonstrates technician download isolation)
    associations: [{ targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-005', actor: 'TECH_2' }],
    generateContent: () =>
      generateSyntheticDemoText('EVD-VW-024', 'Bay Beta Scanner Sync Diagnostic Note', [
        'Ticket Reference: DEMO-IT-BAYB-019',
        'Session Reference: SES-VW-005 (IN_PROGRESS)',
        'Logged By: DEMO Technician 2 - Bay Beta',
        'Timestamp (UTC): 2026-12-26T04:45:00.000Z',
        '',
        'Summary:',
        '- Handheld barcode scanner briefly lost Bluetooth pairing with documentation tablet.',
        '- Re-paired scanner cradle and double-checked dossier entry manually.',
        '- No data corruption occurred; session continued normally.',
      ]),
  },
  {
    evidenceCode: 'EVD-VW-025',
    originalFilename: 'DEMO-SES-VW-009-shift-handover-log.txt',
    mimeType: 'text/plain',
    category: 'OTHER',
    description:
      'DEMO synthetic shift handover administrative log documenting pause and operator reassignment from Bay Gamma to Bay Beta on SES-VW-009.',
    uploadedBy: 'SUPERVISOR',
    uploadedAtIso: '2026-12-29T07:55:00.000Z',
    associations: [
      { targetType: 'TEARDOWN_SESSION', sessionCode: 'SES-VW-009', actor: 'SUPERVISOR' },
    ],
    generateContent: () =>
      generateSyntheticDemoText('EVD-VW-025', 'Shift Handover Administrative Log (SES-VW-009)', [
        'Session Reference: SES-VW-009 (PAUSED)',
        'Previous Operator: DEMO Technician 3 - Bay Gamma',
        'Incoming Operator: DEMO Technician 2 - Bay Beta',
        'Reassigned By: DEMO Supervisor - VoltWorks Operations',
        'Timestamp (UTC): 2026-12-29T07:55:00.000Z',
        '',
        'Handover Notes:',
        '- Session paused cleanly at 07:40 UTC for shift changeover.',
        '- Paper checklist timestamp initials requested prior to resuming visual record.',
        '- Administrative handover log only; no physical instructions included.',
      ]),
  },
];

export interface SeedEvidenceResult {
  id: string;
  evidenceCode: string;
  originalFilename: string;
  mimeType: string;
  category: EvidenceCategory;
  fileSizeBytes: number;
  sha256Hash: string;
  storageKey: string;
  associationCount: number;
  action: 'CREATED' | 'UPDATED' | 'PRESERVED';
  details: string;
}

export function validateD4EvidenceFixtures(
  knownBatteryPackIds: ReadonlySet<string>,
  knownProcedureCodes: ReadonlySet<string>,
  knownSessionCodes: ReadonlySet<string>,
): void {
  const seenCodes = new Set<string>();
  const dummyUuid = '00000000-0000-4000-8000-000000000099';

  for (const spec of DEMO_EVIDENCE_ITEMS) {
    if (seenCodes.has(spec.evidenceCode)) {
      throw new Error(`Seed guard failed: duplicate evidence code "${spec.evidenceCode}".`);
    }
    seenCodes.add(spec.evidenceCode);

    if (spec.associations.length === 0) {
      throw new Error(
        `Seed guard failed: evidence "${spec.evidenceCode}" must specify at least one association.`,
      );
    }

    uploadEvidenceMetadataSchema.parse({
      evidenceCode: spec.evidenceCode,
      category: spec.category,
      description: spec.description,
      isDemo: true,
      targetType: spec.associations[0]!.targetType,
      targetId: dummyUuid,
    });

    for (const assoc of spec.associations) {
      createEvidenceAssociationSchema.parse({
        targetType: assoc.targetType,
        targetId: dummyUuid,
      });

      if (assoc.targetType === 'BATTERY_PACK' && !knownBatteryPackIds.has(assoc.batteryPackId)) {
        throw new Error(
          `Seed guard failed: evidence "${spec.evidenceCode}" references unknown battery pack "${assoc.batteryPackId}".`,
        );
      }
      if (assoc.targetType === 'PROCEDURE' && !knownProcedureCodes.has(assoc.procedureCode)) {
        throw new Error(
          `Seed guard failed: evidence "${spec.evidenceCode}" references unknown procedure "${assoc.procedureCode}".`,
        );
      }
      if (
        (assoc.targetType === 'TEARDOWN_SESSION' || assoc.targetType === 'SESSION_OBSERVATION') &&
        !knownSessionCodes.has(assoc.sessionCode)
      ) {
        throw new Error(
          `Seed guard failed: evidence "${spec.evidenceCode}" references unknown session "${assoc.sessionCode}".`,
        );
      }
    }

    const content = spec.generateContent();
    const sig = validateFileSignature(spec.mimeType, content.subarray(0, 4096), content.length);
    if (!sig.ok) {
      throw new Error(
        `Seed guard failed: generated synthetic file for "${spec.evidenceCode}" failed signature check: ${sig.reason}`,
      );
    }
  }
}

async function resolveTargetId(params: {
  organizationId: string;
  spec: EvidenceAssociationTargetSpec;
  procedureRepository: ProcedureRepository;
  sessionRepository: SessionRepository;
}): Promise<{ targetType: EvidenceTargetType; targetId: string }> {
  const { organizationId, spec, procedureRepository, sessionRepository } = params;

  if (spec.targetType === 'BATTERY_PACK') {
    return { targetType: 'BATTERY_PACK', targetId: spec.batteryPackId };
  }

  if (spec.targetType === 'PROCEDURE') {
    const proc = await procedureRepository.findByCode(organizationId, spec.procedureCode);
    if (!proc) {
      throw new Error(
        `Seed guard aborted: procedure "${spec.procedureCode}" not found in organization ${organizationId}.`,
      );
    }
    return { targetType: 'PROCEDURE', targetId: proc.id };
  }

  if (spec.targetType === 'PROCEDURE_VERSION') {
    const procRef = await procedureRepository.findByCode(organizationId, spec.procedureCode);
    if (!procRef) {
      throw new Error(
        `Seed guard aborted: procedure "${spec.procedureCode}" not found in organization ${organizationId}.`,
      );
    }
    const detail = await procedureRepository.findById(organizationId, procRef.id);
    const version = detail?.versions.find((v) => v.versionNumber === spec.versionNumber);
    if (!version) {
      throw new Error(
        `Seed guard aborted: version v${spec.versionNumber} of "${spec.procedureCode}" not found.`,
      );
    }
    if (version.status !== 'DRAFT') {
      throw new Error(
        `Seed guard aborted: PROCEDURE_VERSION evidence can only be associated with DRAFT versions ("${spec.procedureCode}" v${version.versionNumber} is ${version.status}).`,
      );
    }
    return { targetType: 'PROCEDURE_VERSION', targetId: version.id };
  }

  const sessionRef = await sessionRepository.findByCode(organizationId, spec.sessionCode);
  if (!sessionRef) {
    throw new Error(
      `Seed guard aborted: teardown session "${spec.sessionCode}" not found in organization ${organizationId}.`,
    );
  }

  if (spec.targetType === 'TEARDOWN_SESSION') {
    return { targetType: 'TEARDOWN_SESSION', targetId: sessionRef.id };
  }

  const session = await sessionRepository.findById(organizationId, sessionRef.id);
  const obs = session?.observations[spec.observationIndex];
  if (!obs) {
    throw new Error(
      `Seed guard aborted: observation index ${spec.observationIndex} not found on session "${spec.sessionCode}".`,
    );
  }
  return { targetType: 'SESSION_OBSERVATION', targetId: obs.id };
}

export async function seedDemoEvidence(params: {
  organizationId: string;
  actorIds: Record<EvidenceActorKey, string>;
  procedureRepository: ProcedureRepository;
  sessionRepository: SessionRepository;
  evidenceRepository: EvidenceRepository;
  evidenceStorage: EvidenceStorage;
  auditRepository: AuditRepository;
  maxUploadBytes?: number;
}): Promise<SeedEvidenceResult[]> {
  const {
    organizationId,
    actorIds,
    procedureRepository,
    sessionRepository,
    evidenceRepository,
    evidenceStorage,
    auditRepository,
    maxUploadBytes = env.evidenceMaxFileSizeBytes,
  } = params;

  const results: SeedEvidenceResult[] = [];

  for (const spec of DEMO_EVIDENCE_ITEMS) {
    const existingRef = await evidenceRepository.findByCode(organizationId, spec.evidenceCode);

    if (existingRef) {
      const existing = await evidenceRepository.findById(organizationId, existingRef.id);
      if (!existing) {
        throw new Error(
          `Seed guard aborted: evidence code "${spec.evidenceCode}" resolved to missing ID ${existingRef.id}.`,
        );
      }
      if (!existing.detail.isDemo) {
        throw new Error(
          `Seed guard aborted: evidence "${spec.evidenceCode}" (${existing.detail.id}) is OPERATIONAL (isDemo = false) and must not be modified.`,
        );
      }

      // Verify existing file still exists on storage and matches stored SHA-256 (fail closed)
      const verified = await evidenceStorage.verifyAndOpenReadStream(
        existing.storageKey,
        existing.detail.sha256Hash,
      );
      if (!verified.ok) {
        throw new Error(
          `Seed integrity check failed: existing DEMO evidence "${spec.evidenceCode}" (${existing.storageKey}) failed storage verification (${verified.reason}).`,
        );
      }
      verified.stream.destroy();

      results.push({
        id: existing.detail.id,
        evidenceCode: existing.detail.evidenceCode,
        originalFilename: existing.detail.originalFilename,
        mimeType: existing.detail.mimeType,
        category: existing.detail.category,
        fileSizeBytes: existing.detail.fileSizeBytes,
        sha256Hash: existing.detail.sha256Hash,
        storageKey: existing.storageKey,
        associationCount: existing.detail.associationCount,
        action: 'PRESERVED',
        details: 'Existing DEMO evidence record, associations, and verified file preserved.',
      });
      continue;
    }

    const content = spec.generateContent();
    const sig = validateFileSignature(spec.mimeType, content.subarray(0, 4096), content.length);
    if (!sig.ok) {
      throw new Error(
        `Seed guard failed: file signature check failed for "${spec.evidenceCode}": ${sig.reason}`,
      );
    }

    const uploadedAt = new Date(spec.uploadedAtIso);
    const saved = await evidenceStorage.saveFromStream(Readable.from([content]), {
      extension: sig.extension,
      maxBytes: maxUploadBytes,
      now: uploadedAt,
    });

    try {
      // Resolve and verify all association targets strictly within voltworks-demo
      const resolvedTargets: Array<{
        targetType: EvidenceTargetType;
        targetId: string;
        targetLabel: string;
        actorUserId: string;
      }> = [];

      for (const assocSpec of spec.associations) {
        const resolved = await resolveTargetId({
          organizationId,
          spec: assocSpec,
          procedureRepository,
          sessionRepository,
        });
        const lookup = await evidenceRepository.lookupTarget(
          organizationId,
          resolved.targetType,
          resolved.targetId,
        );
        if (!lookup) {
          throw new Error(
            `Seed guard aborted: association target ${resolved.targetType} (${resolved.targetId}) for "${spec.evidenceCode}" was not found in organization ${organizationId}.`,
          );
        }
        resolvedTargets.push({
          targetType: lookup.targetType,
          targetId: lookup.targetId,
          targetLabel: lookup.targetLabel,
          actorUserId: actorIds[assocSpec.actor],
        });
      }

      const primary = resolvedTargets[0]!;
      const safeFilename = sanitizeOriginalFilename(spec.originalFilename, sig.extension);
      const uploaderId = actorIds[spec.uploadedBy];

      let record = await evidenceRepository.create({
        organizationId,
        evidenceCode: spec.evidenceCode,
        originalFilename: safeFilename,
        storageKey: saved.storageKey,
        mimeType: sig.canonicalMime,
        fileSizeBytes: saved.sizeBytes,
        sha256Hash: saved.sha256Hash,
        category: spec.category,
        description: spec.description,
        isDemo: true,
        uploadedById: uploaderId,
        uploadedAt,
        initialAssociation: {
          targetType: primary.targetType,
          targetId: primary.targetId,
          targetLabel: primary.targetLabel,
        },
      });

      await auditRepository.record({
        organizationId,
        actorUserId: uploaderId,
        action: 'evidence.uploaded',
        resourceType: 'evidence',
        resourceId: record.detail.id,
        metadata: {
          evidenceCode: record.detail.evidenceCode,
          mimeType: record.detail.mimeType,
          fileSizeBytes: record.detail.fileSizeBytes,
          sha256Hash: record.detail.sha256Hash,
          category: record.detail.category,
          isDemo: true,
          initialTargetType: primary.targetType,
          initialTargetId: primary.targetId,
          seededBy: 'phase-d4-seed',
        },
      });

      for (let i = 1; i < resolvedTargets.length; i += 1) {
        const extra = resolvedTargets[i]!;
        const assocTimestamp = new Date(uploadedAt.getTime() + i * 1000);
        const updated = await evidenceRepository.addAssociation({
          organizationId,
          evidenceId: record.detail.id,
          targetType: extra.targetType,
          targetId: extra.targetId,
          targetLabel: extra.targetLabel,
          actorUserId: extra.actorUserId,
          timestamp: assocTimestamp,
        });
        if (!updated) {
          throw new Error(
            `Seed failed: could not add association ${extra.targetType} (${extra.targetId}) to "${spec.evidenceCode}".`,
          );
        }
        record = updated;

        await auditRepository.record({
          organizationId,
          actorUserId: extra.actorUserId,
          action: 'evidence.associated',
          resourceType: 'evidence',
          resourceId: record.detail.id,
          metadata: {
            targetType: extra.targetType,
            targetId: extra.targetId,
            seededBy: 'phase-d4-seed',
          },
        });
      }

      // Immediate post-write storage integrity verification
      const verified = await evidenceStorage.verifyAndOpenReadStream(
        record.storageKey,
        record.detail.sha256Hash,
      );
      if (!verified.ok) {
        throw new Error(
          `Seed verification failed: newly stored evidence "${spec.evidenceCode}" failed read-back integrity (${verified.reason}).`,
        );
      }
      verified.stream.destroy();

      results.push({
        id: record.detail.id,
        evidenceCode: record.detail.evidenceCode,
        originalFilename: record.detail.originalFilename,
        mimeType: record.detail.mimeType,
        category: record.detail.category,
        fileSizeBytes: record.detail.fileSizeBytes,
        sha256Hash: record.detail.sha256Hash,
        storageKey: record.storageKey,
        associationCount: record.detail.associationCount,
        action: 'CREATED',
        details: `Stored (${record.detail.fileSizeBytes} B, ${record.detail.associationCount} association${record.detail.associationCount === 1 ? '' : 's'}, SHA-256 verified).`,
      });
    } catch (error) {
      await evidenceStorage.deleteTemporaryObject(saved.storageKey);
      throw error;
    }
  }

  return results;
}
