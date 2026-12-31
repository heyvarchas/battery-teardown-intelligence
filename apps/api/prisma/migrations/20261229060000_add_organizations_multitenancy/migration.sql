-- Multi-Tenant Organization & Workspace Management Migration
-- Safely preserves ALL existing users, roles, sessions, battery packs, procedures,
-- procedure versions, procedure reviews, teardown sessions, observations, events,
-- incidents, incident notes/events, evidence, evidence associations/events, and audit logs
-- by associating them with an initial DEMO workspace without modifying IDs or timestamps.

-- 1. Create new enums
CREATE TYPE "OrganizationStatus" AS ENUM ('ACTIVE', 'SUSPENDED');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED');

-- 2. Create organization, membership, role, and invitation tables
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "status" "OrganizationStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "suspended_at" TIMESTAMPTZ(6),
    "suspended_by_id" UUID,
    "suspension_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organization_memberships" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMPTZ(6),
    "invited_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organization_membership_roles" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by" UUID,

    CONSTRAINT "organization_membership_roles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "organization_invitations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "roles" "Role"[],
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by_id" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" UUID,
    "invited_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_invitations_pkey" PRIMARY KEY ("id")
);

-- 3. Add platform admin flag to users and active_organization_id to sessions
ALTER TABLE "users" ADD COLUMN "is_platform_admin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sessions" ADD COLUMN "active_organization_id" UUID;

-- 4. Insert initial DEMO organization for existing single-org data preservation
INSERT INTO "organizations" (
    "id",
    "name",
    "slug",
    "description",
    "status",
    "is_demo",
    "created_at",
    "updated_at"
) VALUES (
    '00000000-0000-4000-8000-000000000001',
    'DEMO -- Default Workspace',
    'demo-workspace',
    'Initial synthetic demonstration workspace created during multi-tenant migration to preserve existing records.',
    'ACTIVE',
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;

-- Promote existing ADMINISTRATOR users to platform administrators to preserve platform administration continuity
UPDATE "users" u
SET "is_platform_admin" = true
WHERE EXISTS (
    SELECT 1 FROM "user_roles" ur
    WHERE ur."user_id" = u."id" AND ur."role" = 'ADMINISTRATOR'
);

-- Backfill ACTIVE organization memberships for all existing users
INSERT INTO "organization_memberships" (
    "id",
    "organization_id",
    "user_id",
    "status",
    "joined_at",
    "created_at",
    "updated_at"
)
SELECT
    u."id",
    '00000000-0000-4000-8000-000000000001'::uuid,
    u."id",
    CASE WHEN u."is_active" THEN 'ACTIVE'::"MembershipStatus" ELSE 'SUSPENDED'::"MembershipStatus" END,
    u."created_at",
    u."created_at",
    u."updated_at"
FROM "users" u;

-- Migrate all existing global user_roles into organization_membership_roles (preserving role, assigned_at, assigned_by)
INSERT INTO "organization_membership_roles" (
    "id",
    "membership_id",
    "role",
    "assigned_at",
    "assigned_by"
)
SELECT
    ur."id",
    om."id",
    ur."role",
    ur."assigned_at",
    ur."assigned_by"
FROM "user_roles" ur
INNER JOIN "organization_memberships" om
    ON om."user_id" = ur."user_id"
   AND om."organization_id" = '00000000-0000-4000-8000-000000000001'::uuid;

-- Set active_organization_id on all existing sessions
UPDATE "sessions"
SET "active_organization_id" = '00000000-0000-4000-8000-000000000001'::uuid
WHERE "active_organization_id" IS NULL;

-- 5. Add nullable organization_id to all operational tables + audit_logs
ALTER TABLE "audit_logs" ADD COLUMN "organization_id" UUID;
ALTER TABLE "battery_packs" ADD COLUMN "organization_id" UUID;
ALTER TABLE "procedures" ADD COLUMN "organization_id" UUID;
ALTER TABLE "procedure_versions" ADD COLUMN "organization_id" UUID;
ALTER TABLE "procedure_reviews" ADD COLUMN "organization_id" UUID;
ALTER TABLE "teardown_sessions" ADD COLUMN "organization_id" UUID;
ALTER TABLE "session_observations" ADD COLUMN "organization_id" UUID;
ALTER TABLE "session_events" ADD COLUMN "organization_id" UUID;
ALTER TABLE "incidents" ADD COLUMN "organization_id" UUID;
ALTER TABLE "incident_notes" ADD COLUMN "organization_id" UUID;
ALTER TABLE "incident_events" ADD COLUMN "organization_id" UUID;
ALTER TABLE "evidence" ADD COLUMN "organization_id" UUID;
ALTER TABLE "evidence_associations" ADD COLUMN "organization_id" UUID;
ALTER TABLE "evidence_events" ADD COLUMN "organization_id" UUID;

-- 6. Backfill all existing operational records and audit logs with the initial DEMO organization
UPDATE "audit_logs" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "battery_packs" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "procedures" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "procedure_versions" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "procedure_reviews" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "teardown_sessions" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "session_observations" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "session_events" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "incidents" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "incident_notes" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "incident_events" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "evidence" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "evidence_associations" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;
UPDATE "evidence_events" SET "organization_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "organization_id" IS NULL;

-- 7. Enforce NOT NULL on all operational tables (audit_logs stays nullable for platform-level events)
ALTER TABLE "battery_packs" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "procedures" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "procedure_versions" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "procedure_reviews" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "teardown_sessions" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "session_observations" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "session_events" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "incidents" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "incident_notes" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "incident_events" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "evidence" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "evidence_associations" ALTER COLUMN "organization_id" SET NOT NULL;
ALTER TABLE "evidence_events" ALTER COLUMN "organization_id" SET NOT NULL;

-- 8. Replace global unique code indexes with tenant-scoped (organization_id, code) unique indexes
DROP INDEX IF EXISTS "procedures_code_key";
DROP INDEX IF EXISTS "teardown_sessions_session_code_key";
DROP INDEX IF EXISTS "incidents_incident_code_key";
DROP INDEX IF EXISTS "evidence_evidence_code_key";

CREATE UNIQUE INDEX "procedures_organization_id_code_key" ON "procedures"("organization_id", "code");
CREATE UNIQUE INDEX "teardown_sessions_organization_id_session_code_key" ON "teardown_sessions"("organization_id", "session_code");
CREATE UNIQUE INDEX "incidents_organization_id_incident_code_key" ON "incidents"("organization_id", "incident_code");
CREATE UNIQUE INDEX "evidence_organization_id_evidence_code_key" ON "evidence"("organization_id", "evidence_code");

-- 9. Create composite (id, organization_id) unique keys for tenant-safe composite foreign keys
CREATE UNIQUE INDEX "battery_packs_id_organization_id_key" ON "battery_packs"("id", "organization_id");
CREATE UNIQUE INDEX "procedures_id_organization_id_key" ON "procedures"("id", "organization_id");
CREATE UNIQUE INDEX "procedure_versions_id_organization_id_key" ON "procedure_versions"("id", "organization_id");
CREATE UNIQUE INDEX "teardown_sessions_id_organization_id_key" ON "teardown_sessions"("id", "organization_id");
CREATE UNIQUE INDEX "session_observations_id_organization_id_key" ON "session_observations"("id", "organization_id");
CREATE UNIQUE INDEX "incidents_id_organization_id_key" ON "incidents"("id", "organization_id");
CREATE UNIQUE INDEX "evidence_id_organization_id_key" ON "evidence"("id", "organization_id");

-- 10. Create indexes on new tables & organization_id columns
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");
CREATE INDEX "organizations_status_idx" ON "organizations"("status");

CREATE UNIQUE INDEX "organization_memberships_organization_id_user_id_key" ON "organization_memberships"("organization_id", "user_id");
CREATE INDEX "organization_memberships_user_id_idx" ON "organization_memberships"("user_id");
CREATE INDEX "organization_memberships_organization_id_status_idx" ON "organization_memberships"("organization_id", "status");

CREATE UNIQUE INDEX "organization_membership_roles_membership_id_role_key" ON "organization_membership_roles"("membership_id", "role");
CREATE INDEX "organization_membership_roles_membership_id_idx" ON "organization_membership_roles"("membership_id");

CREATE UNIQUE INDEX "organization_invitations_token_hash_key" ON "organization_invitations"("token_hash");
CREATE INDEX "organization_invitations_organization_id_email_idx" ON "organization_invitations"("organization_id", "email");
CREATE INDEX "organization_invitations_expires_at_idx" ON "organization_invitations"("expires_at");

CREATE INDEX "sessions_active_organization_id_idx" ON "sessions"("active_organization_id");
CREATE INDEX "audit_logs_organization_id_created_at_idx" ON "audit_logs"("organization_id", "created_at");
CREATE INDEX "battery_packs_organization_id_idx" ON "battery_packs"("organization_id");
CREATE INDEX "procedures_organization_id_idx" ON "procedures"("organization_id");
CREATE INDEX "procedure_versions_organization_id_idx" ON "procedure_versions"("organization_id");
CREATE INDEX "procedure_reviews_organization_id_idx" ON "procedure_reviews"("organization_id");
CREATE INDEX "teardown_sessions_organization_id_idx" ON "teardown_sessions"("organization_id");
CREATE INDEX "session_observations_organization_id_idx" ON "session_observations"("organization_id");
CREATE INDEX "session_events_organization_id_idx" ON "session_events"("organization_id");
CREATE INDEX "incidents_organization_id_idx" ON "incidents"("organization_id");
CREATE INDEX "incident_notes_organization_id_idx" ON "incident_notes"("organization_id");
CREATE INDEX "incident_events_organization_id_idx" ON "incident_events"("organization_id");
CREATE INDEX "evidence_organization_id_idx" ON "evidence"("organization_id");
CREATE INDEX "evidence_associations_organization_id_idx" ON "evidence_associations"("organization_id");
CREATE INDEX "evidence_events_organization_id_idx" ON "evidence_events"("organization_id");

-- 11. Upgrade child-to-parent foreign keys to composite (parent_id, organization_id) constraints
ALTER TABLE "procedure_versions" DROP CONSTRAINT "procedure_versions_procedure_id_fkey";
ALTER TABLE "procedure_reviews" DROP CONSTRAINT "procedure_reviews_procedure_version_id_fkey";
ALTER TABLE "teardown_sessions" DROP CONSTRAINT "teardown_sessions_battery_pack_id_fkey";
ALTER TABLE "teardown_sessions" DROP CONSTRAINT "teardown_sessions_procedure_version_id_fkey";
ALTER TABLE "session_observations" DROP CONSTRAINT "session_observations_session_id_fkey";
ALTER TABLE "session_events" DROP CONSTRAINT "session_events_session_id_fkey";
ALTER TABLE "incident_notes" DROP CONSTRAINT "incident_notes_incident_id_fkey";
ALTER TABLE "incident_events" DROP CONSTRAINT "incident_events_incident_id_fkey";
ALTER TABLE "evidence_associations" DROP CONSTRAINT "evidence_associations_evidence_id_fkey";
ALTER TABLE "evidence_events" DROP CONSTRAINT "evidence_events_evidence_id_fkey";

ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_procedure_id_organization_id_fkey"
    FOREIGN KEY ("procedure_id", "organization_id") REFERENCES "procedures"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "procedure_reviews" ADD CONSTRAINT "procedure_reviews_procedure_version_id_organization_id_fkey"
    FOREIGN KEY ("procedure_version_id", "organization_id") REFERENCES "procedure_versions"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_battery_pack_id_organization_id_fkey"
    FOREIGN KEY ("battery_pack_id", "organization_id") REFERENCES "battery_packs"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_procedure_version_id_organization_id_fkey"
    FOREIGN KEY ("procedure_version_id", "organization_id") REFERENCES "procedure_versions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_observations" ADD CONSTRAINT "session_observations_session_id_organization_id_fkey"
    FOREIGN KEY ("session_id", "organization_id") REFERENCES "teardown_sessions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_events" ADD CONSTRAINT "session_events_session_id_organization_id_fkey"
    FOREIGN KEY ("session_id", "organization_id") REFERENCES "teardown_sessions"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_notes" ADD CONSTRAINT "incident_notes_incident_id_organization_id_fkey"
    FOREIGN KEY ("incident_id", "organization_id") REFERENCES "incidents"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_incident_id_organization_id_fkey"
    FOREIGN KEY ("incident_id", "organization_id") REFERENCES "incidents"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_evidence_id_organization_id_fkey"
    FOREIGN KEY ("evidence_id", "organization_id") REFERENCES "evidence"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence_events" ADD CONSTRAINT "evidence_events_evidence_id_organization_id_fkey"
    FOREIGN KEY ("evidence_id", "organization_id") REFERENCES "evidence"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 12. Add foreign keys to organizations & new membership/invitation tables
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_suspended_by_id_fkey" FOREIGN KEY ("suspended_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organization_membership_roles" ADD CONSTRAINT "organization_membership_roles_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "organization_memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_accepted_by_id_fkey" FOREIGN KEY ("accepted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_active_organization_id_fkey" FOREIGN KEY ("active_organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "battery_packs" ADD CONSTRAINT "battery_packs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "procedures" ADD CONSTRAINT "procedures_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "procedure_reviews" ADD CONSTRAINT "procedure_reviews_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_observations" ADD CONSTRAINT "session_observations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_events" ADD CONSTRAINT "session_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_notes" ADD CONSTRAINT "incident_notes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence_events" ADD CONSTRAINT "evidence_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 13. Drop legacy global user_roles table after all rows have been migrated into organization_membership_roles
DROP TABLE "user_roles";
