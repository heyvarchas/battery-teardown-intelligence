-- CreateEnum
CREATE TYPE "TeardownSessionStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SessionObservationType" AS ENUM ('GENERAL_OBSERVATION', 'ANOMALY', 'EQUIPMENT_ISSUE', 'PROCESS_DEVIATION', 'OTHER');

-- CreateTable
CREATE TABLE "teardown_sessions" (
    "id" UUID NOT NULL,
    "session_code" VARCHAR(60) NOT NULL,
    "battery_pack_id" UUID NOT NULL,
    "procedure_version_id" UUID NOT NULL,
    "status" "TeardownSessionStatus" NOT NULL DEFAULT 'PLANNED',
    "assigned_operator_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "started_by_id" UUID,
    "completed_by_id" UUID,
    "cancelled_by_id" UUID,
    "started_at" TIMESTAMPTZ(6),
    "paused_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "summary" TEXT,
    "cancellation_reason" TEXT,
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "teardown_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_observations" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "observation_type" "SessionObservationType" NOT NULL,
    "description" TEXT NOT NULL,
    "reference_metadata" JSONB,
    "recorded_by_id" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_events" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "event_type" VARCHAR(60) NOT NULL,
    "from_status" "TeardownSessionStatus",
    "to_status" "TeardownSessionStatus",
    "actor_user_id" UUID NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teardown_sessions_session_code_key" ON "teardown_sessions"("session_code");

-- CreateIndex
CREATE INDEX "teardown_sessions_status_idx" ON "teardown_sessions"("status");

-- CreateIndex
CREATE INDEX "teardown_sessions_assigned_operator_id_idx" ON "teardown_sessions"("assigned_operator_id");

-- CreateIndex
CREATE INDEX "teardown_sessions_battery_pack_id_idx" ON "teardown_sessions"("battery_pack_id");

-- CreateIndex
CREATE INDEX "teardown_sessions_procedure_version_id_idx" ON "teardown_sessions"("procedure_version_id");

-- CreateIndex
CREATE INDEX "session_observations_session_id_recorded_at_idx" ON "session_observations"("session_id", "recorded_at");

-- CreateIndex
CREATE INDEX "session_observations_recorded_by_id_idx" ON "session_observations"("recorded_by_id");

-- CreateIndex
CREATE INDEX "session_events_session_id_created_at_idx" ON "session_events"("session_id", "created_at");

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_battery_pack_id_fkey" FOREIGN KEY ("battery_pack_id") REFERENCES "battery_packs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_procedure_version_id_fkey" FOREIGN KEY ("procedure_version_id") REFERENCES "procedure_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_assigned_operator_id_fkey" FOREIGN KEY ("assigned_operator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_started_by_id_fkey" FOREIGN KEY ("started_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_completed_by_id_fkey" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teardown_sessions" ADD CONSTRAINT "teardown_sessions_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_observations" ADD CONSTRAINT "session_observations_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "teardown_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_observations" ADD CONSTRAINT "session_observations_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_events" ADD CONSTRAINT "session_events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "teardown_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_events" ADD CONSTRAINT "session_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

