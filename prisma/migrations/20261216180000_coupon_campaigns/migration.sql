-- Coupon campaigns: shared funding, seller agreements, budgets with alerts, the cart's coupon, and
-- the terms an order was placed with.
--
-- DRAFT: not applied to any database yet. Runs after 20261216120000_checkout and changes only
-- tables of that migration, plus two enum values for the homepage. No table, column or row is
-- removed. The manual part is at the end. New enum values are not used in this file: PostgreSQL
-- allows that only after the migration has been committed.

-- CreateEnum
CREATE TYPE "funder_type" AS ENUM ('PLATFORM', 'SELLER', 'BRAND', 'BANK');

-- CreateEnum
CREATE TYPE "coupon_agreement_status" AS ENUM ('INVITED', 'ACCEPTED', 'DECLINED', 'ENDED');

-- CreateEnum
CREATE TYPE "coupon_budget_kind" AS ENUM ('TOTAL', 'DAILY', 'FUNDER', 'SELLER');

-- AlterEnum
ALTER TYPE "home_section_type" ADD VALUE 'COUPON_STRIP';

-- AlterEnum
ALTER TYPE "home_action_type" ADD VALUE 'COUPON';

-- AlterEnum
ALTER TYPE "coupon_discount_type" ADD VALUE 'FREE_SHIPPING';

-- AlterEnum
ALTER TYPE "discount_funding" ADD VALUE 'SHARED';

-- AlterTable
ALTER TABLE "checkout_pricing_rules" ADD COLUMN     "auto_apply_coupons" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "bank_discount_reduces_tax" BOOLEAN,
ADD COLUMN     "brand_discount_reduces_tax" BOOLEAN;

-- AlterTable
ALTER TABLE "coupons" ADD COLUMN     "alert_percents" SMALLINT[] DEFAULT ARRAY[50, 75, 90, 100]::SMALLINT[],
ADD COLUMN     "daily_budget" DECIMAL(14,2),
ADD COLUMN     "max_discount_per_customer" DECIMAL(12,2),
ADD COLUMN     "restore_limit_per_customer" SMALLINT,
ADD COLUMN     "total_budget" DECIMAL(14,2),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "coupon_redemptions" ADD COLUMN     "budget_day" DATE,
ADD COLUMN     "coupon_version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "eligible_amount" DECIMAL(12,2),
ADD COLUMN     "released_from" "coupon_redemption_status",
ADD COLUMN     "restore_on_cancel" BOOLEAN,
ADD COLUMN     "reversed_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "shipping_discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "terms" JSONB;

-- AlterTable
ALTER TABLE "order_discount_allocations" ADD COLUMN     "fulfillment_order_id" UUID,
ADD COLUMN     "reversed_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "reversed_units" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN     "unit_amounts" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ALTER COLUMN "order_item_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "coupon_funders" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "type" "funder_type" NOT NULL,
    "share_percent" DECIMAL(5,2) NOT NULL,
    "budget" DECIMAL(14,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_funders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_agreements" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "status" "coupon_agreement_status" NOT NULL DEFAULT 'INVITED',
    "coupon_version" INTEGER NOT NULL,
    "share_percent" DECIMAL(5,2) NOT NULL,
    "terms" JSONB NOT NULL,
    "terms_hash" CHAR(64) NOT NULL,
    "max_commitment" DECIMAL(14,2),
    "responded_by_id" UUID,
    "responded_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "reason" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_budgets" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "kind" "coupon_budget_kind" NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "limit_amount" DECIMAL(14,2),
    "reserved" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "confirmed" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reversed" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_budget_alerts" (
    "id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "percent" SMALLINT NOT NULL,
    "used_amount" DECIMAL(14,2) NOT NULL,
    "limit_amount" DECIMAL(14,2) NOT NULL,
    "seen_at" TIMESTAMP(3),
    "seen_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_budget_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_discount_contributions" (
    "id" UUID NOT NULL,
    "allocation_id" UUID NOT NULL,
    "funder_type" "funder_type" NOT NULL,
    "seller_id" UUID,
    "agreement_id" UUID,
    "reduces_tax" BOOLEAN NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "unit_amounts" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "reversed_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_discount_contributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_coupons" (
    "cart_id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_coupons_pkey" PRIMARY KEY ("cart_id")
);

-- CreateTable
CREATE TABLE "coupon_attempts" (
    "user_id" UUID NOT NULL,
    "failures" SMALLINT NOT NULL DEFAULT 0,
    "window_start" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coupon_attempts_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coupon_funders_coupon_id_type_key" ON "coupon_funders"("coupon_id", "type");

-- CreateIndex
CREATE INDEX "coupon_agreements_coupon_id_status_idx" ON "coupon_agreements"("coupon_id", "status");

-- CreateIndex
CREATE INDEX "coupon_agreements_seller_id_status_created_at_idx" ON "coupon_agreements"("seller_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "coupon_agreements_responded_by_id_idx" ON "coupon_agreements"("responded_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_budgets_coupon_id_key_key" ON "coupon_budgets"("coupon_id", "key");

-- CreateIndex
CREATE INDEX "coupon_budget_alerts_seen_at_created_at_idx" ON "coupon_budget_alerts"("seen_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_budget_alerts_budget_id_percent_key" ON "coupon_budget_alerts"("budget_id", "percent");

-- CreateIndex
CREATE INDEX "order_discount_contributions_seller_id_created_at_idx" ON "order_discount_contributions"("seller_id", "created_at");

-- CreateIndex
CREATE INDEX "order_discount_contributions_agreement_id_idx" ON "order_discount_contributions"("agreement_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_discount_contributions_allocation_id_funder_type_key" ON "order_discount_contributions"("allocation_id", "funder_type");

-- CreateIndex
CREATE INDEX "cart_coupons_coupon_id_idx" ON "cart_coupons"("coupon_id");

-- CreateIndex
CREATE INDEX "coupon_redemptions_created_at_idx" ON "coupon_redemptions"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_discount_allocations_fulfillment_order_id_coupon_id_key" ON "order_discount_allocations"("fulfillment_order_id", "coupon_id");

-- AddForeignKey
ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_fulfillment_order_id_fkey" FOREIGN KEY ("fulfillment_order_id") REFERENCES "fulfillment_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_funders" ADD CONSTRAINT "coupon_funders_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_agreements" ADD CONSTRAINT "coupon_agreements_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_agreements" ADD CONSTRAINT "coupon_agreements_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_agreements" ADD CONSTRAINT "coupon_agreements_responded_by_id_fkey" FOREIGN KEY ("responded_by_id") REFERENCES "seller_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_budgets" ADD CONSTRAINT "coupon_budgets_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_budget_alerts" ADD CONSTRAINT "coupon_budget_alerts_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "coupon_budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_discount_contributions" ADD CONSTRAINT "order_discount_contributions_allocation_id_fkey" FOREIGN KEY ("allocation_id") REFERENCES "order_discount_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_discount_contributions" ADD CONSTRAINT "order_discount_contributions_agreement_id_fkey" FOREIGN KEY ("agreement_id") REFERENCES "coupon_agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_coupons" ADD CONSTRAINT "cart_coupons_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_coupons" ADD CONSTRAINT "cart_coupons_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_attempts" ADD CONSTRAINT "coupon_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------- manual part

ALTER TABLE "coupons" ADD CONSTRAINT "coupons_budget_check"
  CHECK (COALESCE("total_budget", 1) > 0 AND COALESCE("daily_budget", 1) > 0
     AND COALESCE("max_discount_per_customer", 1) > 0 AND COALESCE("restore_limit_per_customer", 0) >= 0
     AND "version" > 0);
ALTER TABLE "coupon_funders" ADD CONSTRAINT "coupon_funders_share_check"
  CHECK ("share_percent" > 0 AND "share_percent" <= 100 AND COALESCE("budget", 1) > 0);

-- Consent: an accepted agreement says who accepted it, when, and up to how much.
ALTER TABLE "coupon_agreements" ADD CONSTRAINT "coupon_agreements_consent_check"
  CHECK ("status" <> 'ACCEPTED' OR ("max_commitment" > 0 AND "responded_at" IS NOT NULL));
CREATE UNIQUE INDEX "coupon_agreements_one_open"
  ON "coupon_agreements"("coupon_id", "seller_id") WHERE "status" IN ('INVITED', 'ACCEPTED');

-- The last line of defence against spending more than a limit. A limit may be lowered below what
-- was spent, so only writes that keep or lower the limit's room are checked by the UPDATE itself.
ALTER TABLE "coupon_budgets" ADD CONSTRAINT "coupon_budgets_amounts_check"
  CHECK ("reserved" >= 0 AND "confirmed" >= 0 AND "reversed" >= 0 AND "reversed" <= "confirmed"
     AND ("limit_amount" IS NULL OR "limit_amount" > 0));

ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_target_check"
  CHECK (num_nonnulls("order_item_id", "fulfillment_order_id") = 1);
ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_reversed_check"
  CHECK ("reversed_units" >= 0 AND "reversed_amount" BETWEEN 0 AND "amount");

-- A seller only pays under a recorded agreement, and nobody else's part names a seller.
ALTER TABLE "order_discount_contributions" ADD CONSTRAINT "order_discount_contributions_consent_check"
  CHECK (("funder_type" = 'SELLER') = ("seller_id" IS NOT NULL AND "agreement_id" IS NOT NULL));
ALTER TABLE "order_discount_contributions" ADD CONSTRAINT "order_discount_contributions_amount_check"
  CHECK ("amount" > 0 AND "reversed_amount" BETWEEN 0 AND "amount");

ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_amounts_check"
  CHECK ("discount_amount" >= 0 AND "shipping_discount" BETWEEN 0 AND "discount_amount"
     AND "reversed_amount" BETWEEN 0 AND "discount_amount");

-- Coupons written before this migration get the funder their funded_by names.
INSERT INTO "coupon_funders" ("id", "coupon_id", "type", "share_percent")
SELECT gen_random_uuid(), c."id", c."funded_by"::text::"funder_type", 100 FROM "coupons" c;
