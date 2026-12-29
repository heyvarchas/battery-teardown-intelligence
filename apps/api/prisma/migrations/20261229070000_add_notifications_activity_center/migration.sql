-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('INCIDENT', 'PROCEDURE', 'TEARDOWN_SESSION', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "NotificationEventType" AS ENUM (
    'INCIDENT_ASSIGNED',
    'INCIDENT_REASSIGNED',
    'PROCEDURE_SUBMITTED',
    'PROCEDURE_APPROVED',
    'PROCEDURE_REJECTED',
    'SESSION_ASSIGNED',
    'SESSION_REASSIGNED',
    'SESSION_STATUS_CHANGED',
    'ORGANIZATION_INVITATION_RECEIVED'
);

-- CreateEnum
CREATE TYPE "NotificationResourceType" AS ENUM (
    'INCIDENT',
    'PROCEDURE',
    'PROCEDURE_VERSION',
    'TEARDOWN_SESSION',
    'ORGANIZATION_INVITATION'
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_user_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "category" "NotificationCategory" NOT NULL,
    "event_type" "NotificationEventType" NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "resource_type" "NotificationResourceType",
    "resource_id" UUID,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "dismissed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "incident_assigned" BOOLEAN NOT NULL DEFAULT true,
    "procedure_submitted" BOOLEAN NOT NULL DEFAULT true,
    "procedure_reviewed" BOOLEAN NOT NULL DEFAULT true,
    "session_assigned" BOOLEAN NOT NULL DEFAULT true,
    "session_status_changed" BOOLEAN NOT NULL DEFAULT true,
    "organization_invitation" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_organization_id_recipient_user_id_dedupe_key_key"
    ON "notifications"("organization_id", "recipient_user_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_id_organization_id_key"
    ON "notifications"("id", "organization_id");

-- CreateIndex
CREATE INDEX "notifications_organization_id_recipient_user_id_created_at_idx"
    ON "notifications"("organization_id", "recipient_user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_organization_id_recipient_user_id_read_at_dis_idx"
    ON "notifications"("organization_id", "recipient_user_id", "read_at", "dismissed_at");

-- CreateIndex
CREATE INDEX "notifications_recipient_user_id_event_type_dismissed_at_idx"
    ON "notifications"("recipient_user_id", "event_type", "dismissed_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_organization_id_user_id_key"
    ON "notification_preferences"("organization_id", "user_id");

-- CreateIndex
CREATE INDEX "notification_preferences_organization_id_idx"
    ON "notification_preferences"("organization_id");

-- AddForeignKey
ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_recipient_user_id_fkey"
    FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences"
    ADD CONSTRAINT "notification_preferences_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences"
    ADD CONSTRAINT "notification_preferences_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences"
    ADD CONSTRAINT "notification_preferences_organization_id_user_id_fkey"
    FOREIGN KEY ("organization_id", "user_id") REFERENCES "organization_memberships"("organization_id", "user_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
