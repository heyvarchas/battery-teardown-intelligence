-- CreateEnum
CREATE TYPE "EvidenceCategory" AS ENUM ('BATTERY_PHOTO', 'TEARDOWN_PHOTO', 'INSPECTION_DOCUMENT', 'INCIDENT_EVIDENCE', 'PROCEDURE_REFERENCE', 'OTHER');

-- CreateEnum
CREATE TYPE "EvidenceStorageStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EvidenceTargetType" AS ENUM ('BATTERY_PACK', 'TEARDOWN_SESSION', 'SESSION_OBSERVATION', 'INCIDENT', 'PROCEDURE', 'PROCEDURE_VERSION');

-- CreateTable
CREATE TABLE "evidence" (
    "id" UUID NOT NULL,
    "evidence_code" VARCHAR(60) NOT NULL,
    "original_filename" VARCHAR(255) NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "sha256_hash" VARCHAR(64) NOT NULL,
    "category" "EvidenceCategory" NOT NULL,
    "description" TEXT,
    "storage_status" "EvidenceStorageStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_by_id" UUID NOT NULL,
    "archived_by_id" UUID,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(6),
    "archive_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_associations" (
    "id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "target_type" "EvidenceTargetType" NOT NULL,
    "battery_pack_id" UUID,
    "teardown_session_id" UUID,
    "session_observation_id" UUID,
    "incident_id" UUID,
    "procedure_id" UUID,
    "procedure_version_id" UUID,
    "associated_by_id" UUID NOT NULL,
    "associated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "removed_by_id" UUID,
    "removal_reason" TEXT,

    CONSTRAINT "evidence_associations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_events" (
    "id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "evidence_evidence_code_key" ON "evidence"("evidence_code");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_storage_key_key" ON "evidence"("storage_key");

-- CreateIndex
CREATE INDEX "evidence_category_idx" ON "evidence"("category");

-- CreateIndex
CREATE INDEX "evidence_storage_status_idx" ON "evidence"("storage_status");

-- CreateIndex
CREATE INDEX "evidence_is_demo_idx" ON "evidence"("is_demo");

-- CreateIndex
CREATE INDEX "evidence_uploaded_by_id_idx" ON "evidence"("uploaded_by_id");

-- CreateIndex
CREATE INDEX "evidence_uploaded_at_idx" ON "evidence"("uploaded_at");

-- CreateIndex
CREATE INDEX "evidence_associations_evidence_id_removed_at_idx" ON "evidence_associations"("evidence_id", "removed_at");

-- CreateIndex
CREATE INDEX "evidence_associations_battery_pack_id_idx" ON "evidence_associations"("battery_pack_id");

-- CreateIndex
CREATE INDEX "evidence_associations_teardown_session_id_idx" ON "evidence_associations"("teardown_session_id");

-- CreateIndex
CREATE INDEX "evidence_associations_session_observation_id_idx" ON "evidence_associations"("session_observation_id");

-- CreateIndex
CREATE INDEX "evidence_associations_incident_id_idx" ON "evidence_associations"("incident_id");

-- CreateIndex
CREATE INDEX "evidence_associations_procedure_id_idx" ON "evidence_associations"("procedure_id");

-- CreateIndex
CREATE INDEX "evidence_associations_procedure_version_id_idx" ON "evidence_associations"("procedure_version_id");

-- CreateIndex
CREATE INDEX "evidence_events_evidence_id_created_at_idx" ON "evidence_events"("evidence_id", "created_at");

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_archived_by_id_fkey" FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_battery_pack_id_fkey" FOREIGN KEY ("battery_pack_id") REFERENCES "battery_packs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_teardown_session_id_fkey" FOREIGN KEY ("teardown_session_id") REFERENCES "teardown_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_session_observation_id_fkey" FOREIGN KEY ("session_observation_id") REFERENCES "session_observations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_procedure_id_fkey" FOREIGN KEY ("procedure_id") REFERENCES "procedures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_procedure_version_id_fkey" FOREIGN KEY ("procedure_version_id") REFERENCES "procedure_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_associated_by_id_fkey" FOREIGN KEY ("associated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_associations" ADD CONSTRAINT "evidence_associations_removed_by_id_fkey" FOREIGN KEY ("removed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_events" ADD CONSTRAINT "evidence_events_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_events" ADD CONSTRAINT "evidence_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

