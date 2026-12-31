# Battery Operations Intelligence Platform -- Demo Guide

## 1. Product Overview

The **Battery Operations Intelligence Platform** is a multi-tenant operational workspace for structuring battery refurbishment and recycling records:

- **Battery Catalogue**: Organization-scoped pack specifications with explicit null-safe handling of missing metadata (`Unspecified`).
- **Procedure Governance**: Versioned administrative and documentation procedures with SHA-256 content hashing, strict separation of duties (authors cannot approve their own versions), and technician access restricted to approved versions only.
- **Teardown Sessions**: Lifecycle-tracked sessions (`PLANNED`, `IN_PROGRESS`, `PAUSED`, `COMPLETED`, `CANCELLED`) pinned to exact approved procedure versions, with operator assignment/reassignment and append-only observations.
- **Evidence & Media**: Authenticated file uploads stored outside the public web root under server-generated opaque keys with MIME/signature validation, server-side SHA-256 integrity checks on download, and relational associations across packs, sessions, observations, procedures, and incidents.
- **Incident Management**: Structured reporting (manual or observation-linked with duplicate detection and justified manager override), append-only investigation notes, immutable event history, and `safety:manage` authorization for resolving or closing `SAFETY_CONCERN` incidents.
- **Operational Analytics & Intelligence**: Live PostgreSQL aggregations with strict `OPERATIONAL` (default), `DEMO`, and `ALL` dataset scope separation.
- **Activity Center & Notifications**: Organization-scoped in-app notifications with deduplication, target access rechecks, and per-user preferences.

> **Important boundary**: All records in the demo organization are **synthetic DEMO data**. Procedures and records represent administrative documentation and operational governance templates only -- never physical battery dismantling instructions, OEM specifications, or safety certifications.

---

## 2. Demo Workspace Details

| Field                 | Value                                                          |
| :-------------------- | :------------------------------------------------------------- |
| **Organization Name** | `VoltWorks Battery Operations`                                 |
| **Workspace Slug**    | `voltworks-demo`                                               |
| **Organization ID**   | `00000000-0000-4000-8000-000000000001`                         |
| **Classification**    | `isDemo = true` (Synthetic DEMO environment only)              |
| **Fictional Profile** | Battery refurbishment & recycling operations, Bengaluru, India |

### Seeded Synthetic Dataset (D1–D5)

- **8** synthetic battery packs (6 fictional manufacturers, LFP/NMC/NCA/LTO + 1 partial-spec `Unspecified` pack).
- **5** governance procedures, **7** immutable versions (`2 APPROVED`, `1 IN_REVIEW`, `1 DRAFT`, `2 REJECTED`, `1 ARCHIVED`), **5** reviews.
- **12** teardown sessions (`3 PLANNED`, `3 IN_PROGRESS`, `2 PAUSED`, `4 COMPLETED`), **20** observations, **55** session events.
- **25** verified synthetic evidence files (`9 PDF`, `7 PNG`, `4 JPEG`, `3 CSV`, `2 TXT`) and **59** active relational associations (`17` battery pack, `16` incident, `13` session, `6` observation, `5` procedure, `2` draft procedure version).
- **9** incidents (`1 OPEN`, `2 ACKNOWLEDGED`, `2 UNDER_INVESTIGATION`, `2 RESOLVED`, `2 CLOSED`), **12** investigation notes, **53** incident events, **43** in-app notifications.

---

## 3. Starting the Application Locally

### Prerequisites

- Node.js 20+ and npm 10+
- Local PostgreSQL instance configured via `.env` (copy `.env.example` to `.env` and configure your own local `DATABASE_URL` and strong `AUTH_SECRET` -- never commit `.env`).

### Setup & Run

```bash
# 1. Install dependencies
npm install

# 2. Apply database migrations
npm run db:migrate

# 3. Seed VoltWorks Battery Operations (idempotent; preserves operational workspaces)
npm run db:seed

# 4. Start shared watcher, API (port 4000), and Web UI (port 5173)
npm run dev
```

Open `http://localhost:5173` in a desktop browser.

---

## 4. Provisioning Interactive Demo Accounts Safely

The 7 synthetic identities created by `npm run db:seed` (`22222222-2222-4222-8222-222222222201` through `...2207`) are intentionally **login-disabled** (`!DEMO_SEED_ACCOUNT_LOGIN_DISABLED!`) so seeded data remains safe by default.

To demonstrate multiple roles interactively on a local or dedicated demo host, you have two supported options:

### Option A: Standard Organization Invitation Workflow (Recommended for ad-hoc users)

Sign in as a VoltWorks `ADMINISTRATOR`, open **Settings → Invitations**, issue role-scoped invitations for `voltworks-demo`, and accept them from registered accounts.

### Option B: Controlled Opt-In Demo Identity Bootstrap (All 6 Roles)

The CLI script `npm run demo:bootstrap-users` is **disabled by default** and enforces strict safety guards:

- Requires `DEMO_BOOTSTRAP_ENABLED=true`.
- Refuses to run when `NODE_ENV=production` unless `DEMO_ENVIRONMENT_MODE=true` is explicitly set.
- Scopes accounts **exclusively** to `voltworks-demo` (`isDemo = true`), grants `isPlatformAdmin = false`, and assigns exactly one role per account.
- Requires 6 **independent, strong** passwords (>= 12 characters with uppercase, lowercase, digit, and symbol; no weak/reused passwords) supplied only via environment variables at invocation time.
- Never prints or logs credentials and preserves the 7 login-disabled seed identities untouched.

```bash
# Supply 6 unique strong passwords in your shell environment (never commit them)
DEMO_BOOTSTRAP_ENABLED=true \
DEMO_ADMIN_PASSWORD='<strong-unique-password-1>' \
DEMO_SUPERVISOR_PASSWORD='<strong-unique-password-2>' \
DEMO_AUTHOR_PASSWORD='<strong-unique-password-3>' \
DEMO_REVIEWER_PASSWORD='<strong-unique-password-4>' \
DEMO_TECHNICIAN_PASSWORD='<strong-unique-password-5>' \
DEMO_SAFETY_OFFICER_PASSWORD='<strong-unique-password-6>' \
npm run demo:bootstrap-users
```

### Disabling Interactive Demo Accounts After a Demo

To deactivate all 6 interactive demo logins and revoke any active sessions without deleting audit logs or seeded data:

```bash
DEMO_BOOTSTRAP_ENABLED=true \
DEMO_BOOTSTRAP_DISABLE=true \
npm run demo:bootstrap-users
```

---

## 5. Role Descriptions & Interactive Demo Identities

| Role               | Interactive Email (when provisioned)            | Key Capabilities & Restrictions                                                                                                                                                                                                                                 |
| :----------------- | :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Administrator**  | `interactive.admin@voltworks-demo.example`      | Workspace settings, member management, batteries, procedures (read/archive), sessions, evidence, incidents (including `safety:manage`), analytics, audit log. Not a Platform Administrator.                                                                     |
| **Supervisor**     | `interactive.supervisor@voltworks-demo.example` | Plans/assigns/reassigns teardown sessions, manages non-safety incidents, accesses analytics and evidence. Cannot resolve/close `SAFETY_CONCERN` incidents or manage workspace members.                                                                          |
| **Author**         | `interactive.author@voltworks-demo.example`     | Creates and edits procedure drafts (`DRAFT`), submits versions for review (`IN_REVIEW`). Cannot approve or reject procedures (separation of duties) and cannot access org-wide analytics.                                                                       |
| **Reviewer**       | `interactive.reviewer@voltworks-demo.example`   | Reviews submitted procedures in the Review Queue (`APPROVED` / `REJECTED`). Cannot approve self-authored versions and cannot access org-wide analytics.                                                                                                         |
| **Technician**     | `interactive.technician@voltworks-demo.example` | Views only assigned teardown sessions, reads approved procedures only (`PROC-VW-001 v2`, `PROC-VW-002 v2`), executes assigned sessions, records observations, accesses authorized evidence only. Cannot view other technicians' sessions/evidence or analytics. |
| **Safety Officer** | `interactive.safety@voltworks-demo.example`     | Holds `safety:manage` + `incidents:manage` + `analytics:read`; inspects safety-related incidents, accesses linked evidence, and resolves/closes `SAFETY_CONCERN` incidents.                                                                                     |

---

## 6. Recommended 12-Step Demo Walkthrough

Sign in as a VoltWorks **Administrator** (or switch roles at steps 5, 9, and 12 to showcase RBAC):

1. **Workspace Overview (`#/overview`)**: Confirm the active workspace switcher shows **VoltWorks Battery Operations** with the `DEMO` badge. Inspect the live Workspace Summary KPIs (`8` packs, `5` procedures, `12` sessions, `25` evidence records, `9` incidents) and Workspace Status tab.
2. **Battery Catalogue (`#/battery-catalogue`)**: Browse the 8 synthetic packs across 6 manufacturers. Highlight **DEMO -- Solaris Industrial / DEMO Pack-C (Partial Spec Example)** demonstrating transparent `Not specified` fields alongside fully specified packs like **DEMO Swappable-2W 51V**.
3. **Battery Evidence Trail**: Inside **DEMO Pack-C**, scroll to **Linked evidence & media** and inspect `EVD-VW-003` (synthetic intake placard PNG preview) and `EVD-VW-015` (`DEMO-VW-PARTIAL-103-intake-packet.pdf`), or click **Download** to verify authenticated SHA-256 download. Click **View sessions**.
4. **Teardown Sessions (`#/teardown-sessions`)**: Open **`SES-VW-008`** (`PAUSED` -- Solaris Pack-C) or **`SES-VW-002`** (`COMPLETED` -- Deccan Swappable-2W, 75 min wall-clock including pause).
5. **Pinned Approved Procedure**: Inspect the session header showing the exact immutable pinned procedure (`PROC-VW-001 v2` or `PROC-VW-002 v2`, `APPROVED`, with SHA-256 content hash). Click **View procedures** (`#/procedures`) to show the 5 governance procedures across `APPROVED`, `IN_REVIEW` (`PROC-VW-003`), `DRAFT` (`PROC-VW-004`), and `REJECTED` (`PROC-VW-005`) states, and switch to **Approved (Technician view)** to confirm only the 2 approved versions are exposed.
6. **Session Observations & Event History**: Return to `SES-VW-008` (or `SES-VW-002`) to review its append-only observations (`ANOMALY` `DEMO-VW-PARTIAL-103` and `PROCESS_DEVIATION`) and chronological session lifecycle events (`CREATED` → `STARTED` → `OBSERVATION_RECORDED` → `PAUSED`).
7. **Related Incidents (`#/incidents`)**: Click **View incidents**. Filter by `SAFETY_CONCERN` or open **`INC-VW-004`** (`DATA_INTEGRITY`, `HIGH`, `ACKNOWLEDGED`) and **`INC-VW-005`** (`SAFETY_CONCERN`, `CRITICAL`, `UNDER_INVESTIGATION` -- escalated from the same `SES-VW-008` observation via a justified manager duplicate override).
8. **Investigation Notes & Evidence**: On `INC-VW-005` (or `INC-VW-007`, `CLOSED` by Safety Officer), inspect the immutable source observation card, append-only investigation notes (`SAFETY_ASSESSMENT`, `EVIDENCE_REFERENCE`), and **Linked evidence & media** (`EVD-VW-003`, `EVD-VW-015`).
9. **Incident Lifecycle & Audit Trail**: Inspect the chronological event history on **`INC-VW-005`** (showing `CREATED_FROM_OBSERVATION` with duplicate override metadata and `INVESTIGATOR_REASSIGNED` from Supervisor to Safety Officer) and **`INC-VW-006`** (showing `RESOLVED` → `REOPENED` → `INVESTIGATION_STARTED`). Optional role-switch demo: sign in as `Supervisor` to show `SAFETY_CONCERN` resolution is blocked (`403`), then as `Safety Officer` to resolve/close.
10. **Operational Analytics (`#/analytics`)**: Open the Analytics module. Note the Active Scope & Filter Context Bar at the top.
11. **DEMO vs. OPERATIONAL Scope Switching**:
    - By default, **Dataset scope** is `Operational only (default)`, which returns **0** records in VoltWorks so synthetic data is never confused with production metrics.
    - Click **Switch to DEMO dataset** (or select `DEMO records only` in the Dataset scope dropdown) to inspect all 6 tabs: **Overview**, **Sessions** (44.4% completion rate, 67.5 min avg wall-clock), **Incidents** (9 incidents, 4.25 hr avg resolution, 7/20 linked observations), **Procedures** (60% review approval rate), **Evidence** (25 files, 59 active associations, record coverage table), and **Operators**.
    - Test filtering by `Chemistry = Unspecified` or date range `2026-12-20` to `2026-12-22`.
12. **Activity Center & Notifications (`#/activity`)**: Open the notification bell menu or Activity Center. To demonstrate live notifications interactively, reassign `PLANNED` session **`SES-VW-010`** to `interactive.technician@voltworks-demo.example` as Supervisor, then sign in as the interactive Technician to see the real-time `Session reassigned` notification, scoped single-session view, and approved-only procedure access.

---

## 7. Key Seeded Records Reference

| Record                      | ID / Code                 | Highlights                                                                          |
| :-------------------------- | :------------------------ | :---------------------------------------------------------------------------------- |
| Partial-Spec Battery        | `DEMO Pack-C` (`...1103`) | Demonstrates `Unspecified` chemistry/configuration/ratings                          |
| Completed Session           | `SES-VW-002`              | `COMPLETED`, pause/resume, `PROC-VW-002 v2`, linked to `INC-VW-001` & `EVD-VW-007`  |
| Paused Hold Session         | `SES-VW-008`              | `PAUSED` on Pack-C, `PROC-VW-001 v2`, linked to `INC-VW-004` & `INC-VW-005`         |
| Planned Session             | `SES-VW-010`              | `PLANNED`, ready to reassign to interactive Technician during live walkthrough      |
| Duplicate Override Incident | `INC-VW-005`              | `SAFETY_CONCERN` / `CRITICAL` / `UNDER_INVESTIGATION`, reassigned to Safety Officer |
| Reopened Incident           | `INC-VW-006`              | `ANOMALY` / `MEDIUM` / `UNDER_INVESTIGATION`, demonstrates `RESOLVED → REOPENED`    |
| Closed Safety Incident      | `INC-VW-007`              | `SAFETY_CONCERN` / `HIGH` / `CLOSED` under `safety:manage` authority                |
| Review Queue Procedure      | `PROC-VW-003`             | `IN_REVIEW` v1, visible to Reviewers in Review Queue                                |
| Draft Procedure             | `PROC-VW-004`             | `DRAFT` v1 with attached draft evidence `EVD-VW-021` & `EVD-VW-022`                 |

---

## 8. Known Limitations

- **Local filesystem evidence storage**: Uploaded and seeded evidence files are stored on the local filesystem (`EVIDENCE_STORAGE_DIR`, default `./storage/evidence`). This backend is appropriate for single-node local demos only and is **not production-ready** for ephemeral containers or multi-replica cloud hosting; cloud object storage (e.g., S3 or GCS) is required before multi-replica deployment.
- **In-app notifications only**: Notifications are delivered in-app via the Activity Center and bell menu; email and push notifications are not implemented.
- **Session duration metric definition**: Completed-session duration measures wall-clock elapsed time (`completedAt − startedAt`) including paused intervals, matching the documented M6 metric definition.
- **Synthetic scope**: No AI-generated safety conclusions, predictive recommendations, billing, or cloud deployment infrastructure are included in this demo build.

---

## 9. Resetting or Restoring the Demo Environment Safely

- **Idempotent re-seed (non-destructive)**: Re-running `npm run db:seed` safely verifies all D1–D5 VoltWorks records and evidence file SHA-256 hashes without overwriting manual edits or touching operational workspaces (such as `my-workspace`).
- **Syncing edited DEMO battery pack fixtures**: Pass `SEED_UPDATE_EXISTING_DEMO=true npm run db:seed` to sync differing fields on VoltWorks battery pack fixtures only (never modifies operational records).
- **Database backup / restore**: For full clean-slate restores before a major presentation, use the existing database backup/restore scripts ([scripts/backup.sh](file:///home/ultron/Desktop/battery-teardown-intelligence/scripts/backup.sh) and [scripts/restore.sh](file:///home/ultron/Desktop/battery-teardown-intelligence/scripts/restore.sh)) alongside a backup of `./storage/evidence`. Never run destructive resets against databases containing live operational tenant data.
