-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "battery_packs" (
    "id" UUID NOT NULL,
    "manufacturer" VARCHAR(120) NOT NULL,
    "model_name" VARCHAR(160) NOT NULL,
    "chemistry" VARCHAR(80),
    "pack_configuration" VARCHAR(120),
    "nominal_voltage_v" DOUBLE PRECISION,
    "capacity_ah" DOUBLE PRECISION,
    "energy_capacity_kwh" DOUBLE PRECISION,
    "source_reference" TEXT,
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "battery_packs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "battery_packs_manufacturer_idx" ON "battery_packs"("manufacturer");

-- CreateIndex
CREATE INDEX "battery_packs_model_name_idx" ON "battery_packs"("model_name");

