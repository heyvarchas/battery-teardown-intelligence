-- CreateEnum
CREATE TYPE "ProcedureLifecycleStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ContentOrigin" AS ENUM ('HUMAN_AUTHORED', 'DEMO_SYNTHETIC', 'AI_ASSISTED');

-- CreateTable
CREATE TABLE "procedures" (
    "id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "summary" TEXT,
    "battery_pack_id" UUID,
    "battery_model_label" VARCHAR(180),
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMPTZ(6),
    "archived_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "procedures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procedure_versions" (
    "id" UUID NOT NULL,
    "procedure_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "status" "ProcedureLifecycleStatus" NOT NULL DEFAULT 'DRAFT',
    "scope" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "source_references" JSONB NOT NULL,
    "change_summary" TEXT,
    "content_origin" "ContentOrigin" NOT NULL DEFAULT 'HUMAN_AUTHORED',
    "is_ai_generated" BOOLEAN NOT NULL DEFAULT false,
    "content_hash" VARCHAR(64) NOT NULL,
    "author_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6),
    "submitted_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "rejected_at" TIMESTAMPTZ(6),
    "rejected_by_id" UUID,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "procedure_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procedure_reviews" (
    "id" UUID NOT NULL,
    "procedure_version_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "comments" TEXT NOT NULL,
    "verified_content_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "procedure_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "procedures_code_key" ON "procedures"("code");

-- CreateIndex
CREATE INDEX "procedures_battery_pack_id_idx" ON "procedures"("battery_pack_id");

-- CreateIndex
CREATE INDEX "procedures_is_archived_idx" ON "procedures"("is_archived");

-- CreateIndex
CREATE INDEX "procedure_versions_procedure_id_status_idx" ON "procedure_versions"("procedure_id", "status");

-- CreateIndex
CREATE INDEX "procedure_versions_status_idx" ON "procedure_versions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "procedure_versions_procedure_id_version_number_key" ON "procedure_versions"("procedure_id", "version_number");

-- CreateIndex
CREATE INDEX "procedure_reviews_procedure_version_id_idx" ON "procedure_reviews"("procedure_version_id");

-- CreateIndex
CREATE INDEX "procedure_reviews_reviewer_id_idx" ON "procedure_reviews"("reviewer_id");

-- AddForeignKey
ALTER TABLE "procedures" ADD CONSTRAINT "procedures_battery_pack_id_fkey" FOREIGN KEY ("battery_pack_id") REFERENCES "battery_packs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedures" ADD CONSTRAINT "procedures_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedures" ADD CONSTRAINT "procedures_archived_by_id_fkey" FOREIGN KEY ("archived_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_procedure_id_fkey" FOREIGN KEY ("procedure_id") REFERENCES "procedures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_versions" ADD CONSTRAINT "procedure_versions_rejected_by_id_fkey" FOREIGN KEY ("rejected_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_reviews" ADD CONSTRAINT "procedure_reviews_procedure_version_id_fkey" FOREIGN KEY ("procedure_version_id") REFERENCES "procedure_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_reviews" ADD CONSTRAINT "procedure_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

