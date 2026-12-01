-- Merge of features/reena_work onto the baseline schema:
-- customer profile fields, seller store settings, standard size groups, courier pincode directory.
-- zone_mapping uses IF NOT EXISTS because some databases already hold an imported copy.

-- AlterEnum
ALTER TYPE "onboarding_event_type" ADD VALUE 'DOCUMENT_REMOVED' AFTER 'DOCUMENT_UPLOADED';

-- CreateEnum
CREATE TYPE "customer_gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "alternate_phone" VARCHAR(15);

-- A shopper's gender was typed as the product Gender enum; convert existing values instead of dropping them.
ALTER TABLE "customers" ALTER COLUMN "gender" TYPE "customer_gender" USING (
  CASE "gender"::text
    WHEN 'MEN' THEN 'MALE'
    WHEN 'BOYS' THEN 'MALE'
    WHEN 'WOMEN' THEN 'FEMALE'
    WHEN 'GIRLS' THEN 'FEMALE'
    WHEN 'UNISEX' THEN 'OTHER'
  END
)::"customer_gender";

-- CreateTable
CREATE TABLE "seller_settings" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "new_order_alerts" BOOLEAN NOT NULL DEFAULT true,
    "dispatch_sla_reminders" BOOLEAN NOT NULL DEFAULT true,
    "settlement_payout_confirmations" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "size_groups" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "size_chart_config" JSONB,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "size_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sizes" (
    "id" BIGSERIAL NOT NULL,
    "size_group_id" BIGINT NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(20) NOT NULL,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "sizes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_size_groups" (
    "id" BIGSERIAL NOT NULL,
    "category_id" BIGINT NOT NULL,
    "size_group_id" BIGINT NOT NULL,
    "gender" "gender",
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "size_chart_config" JSONB,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "category_size_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "zone_mapping" (
    "id" SERIAL NOT NULL,
    "partner_id" INTEGER,
    "courier_partner" VARCHAR,
    "city" VARCHAR,
    "state" VARCHAR,
    "has_cod" VARCHAR,
    "has_dg" VARCHAR,
    "has_prepaid" VARCHAR,
    "has_reverse" VARCHAR,
    "picker_zone" VARCHAR,
    "pincode" VARCHAR,
    "routing_code" VARCHAR,
    "cod_limit" VARCHAR,

    CONSTRAINT "zone_mapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "seller_settings_seller_id_key" ON "seller_settings"("seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "size_groups_code_key" ON "size_groups"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sizes_size_group_id_code_key" ON "sizes"("size_group_id", "code");

-- CreateIndex
CREATE INDEX "category_size_groups_size_group_id_idx" ON "category_size_groups"("size_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_size_groups_category_id_size_group_id_gender_key" ON "category_size_groups"("category_id", "size_group_id", "gender");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "zone_mapping_pincode_idx" ON "zone_mapping"("pincode");

-- AddForeignKey
ALTER TABLE "seller_settings" ADD CONSTRAINT "seller_settings_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sizes" ADD CONSTRAINT "sizes_size_group_id_fkey" FOREIGN KEY ("size_group_id") REFERENCES "size_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_size_groups" ADD CONSTRAINT "category_size_groups_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_size_groups" ADD CONSTRAINT "category_size_groups_size_group_id_fkey" FOREIGN KEY ("size_group_id") REFERENCES "size_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma cannot express these (NULLs are distinct in a plain unique index):
-- one row per (article type, size group) when the row applies to all genders.
CREATE UNIQUE INDEX "category_size_groups_all_genders_key" ON "category_size_groups"("category_id", "size_group_id") WHERE "gender" IS NULL;
-- at most one default size group per (article type, gender), and one among the all-gender rows.
CREATE UNIQUE INDEX "category_size_groups_one_default_key" ON "category_size_groups"("category_id", "gender") WHERE "is_default" AND "gender" IS NOT NULL;
CREATE UNIQUE INDEX "category_size_groups_one_default_all_genders_key" ON "category_size_groups"("category_id") WHERE "is_default" AND "gender" IS NULL;
