-- Checkout: pricing rules, coupons, order idempotency, same-day slots and who pays for a discount.
--
-- DRAFT: not applied to any database yet. It only adds: 7 tables, 4 enums and nullable columns on
-- orders, fulfillment_orders and node_service_areas. No row is changed and nothing is dropped.
-- The manual part (rules Prisma cannot write) is at the end; its preflight queries are in
-- docs/checkout.md.

-- CreateEnum
CREATE TYPE "checkout_source" AS ENUM ('CART', 'BUY_NOW');

-- CreateEnum
CREATE TYPE "coupon_discount_type" AS ENUM ('FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "discount_funding" AS ENUM ('PLATFORM', 'SELLER');

-- CreateEnum
CREATE TYPE "coupon_redemption_status" AS ENUM ('RESERVED', 'REDEEMED', 'RELEASED');

-- AlterTable
ALTER TABLE "node_service_areas" ADD COLUMN     "fulfillment_cost" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "checkout_source" "checkout_source",
ADD COLUMN     "checkout_token_id" UUID,
ADD COLUMN     "coupon_code" VARCHAR(40),
ADD COLUMN     "mrp_total" DECIMAL(12,2),
ADD COLUMN     "payable_total" DECIMAL(12,2),
ADD COLUMN     "pricing_snapshot" JSONB,
ADD COLUMN     "reservation_expires_at" TIMESTAMP(3),
ADD COLUMN     "tax_total" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "fulfillment_orders" ADD COLUMN     "cod_fee" DECIMAL(12,2),
ADD COLUMN     "items_total" DECIMAL(12,2),
ADD COLUMN     "payable_total" DECIMAL(12,2),
ADD COLUMN     "shipping_fee" DECIMAL(12,2),
ADD COLUMN     "snapshot" JSONB;

-- CreateTable
CREATE TABLE "checkout_pricing_rules" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "standard_delivery_fee" DECIMAL(12,2),
    "same_day_delivery_fee" DECIMAL(12,2),
    "fee_gst_percent" DECIMAL(5,2) NOT NULL,
    "prices_include_gst" BOOLEAN NOT NULL,
    "seller_discount_reduces_tax" BOOLEAN NOT NULL,
    "platform_discount_reduces_tax" BOOLEAN NOT NULL,
    "allow_non_gst_sellers" BOOLEAN NOT NULL,
    "limits_after_coupon" BOOLEAN NOT NULL,
    "cod_enabled" BOOLEAN NOT NULL,
    "cod_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "cod_min_order_value" DECIMAL(12,2),
    "cod_max_order_value" DECIMAL(12,2),
    "prepaid_enabled" BOOLEAN NOT NULL,
    "reservation_minutes" INTEGER NOT NULL,
    "refund_fees_on_partial_cancel" BOOLEAN NOT NULL,
    "note" VARCHAR(500),
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkout_pricing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "discount_type" "coupon_discount_type" NOT NULL,
    "discount_value" DECIMAL(12,2) NOT NULL,
    "max_discount" DECIMAL(12,2),
    "min_order_value" DECIMAL(12,2),
    "funded_by" "discount_funding" NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "usage_limit" INTEGER,
    "usage_limit_per_customer" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "first_order_only" BOOLEAN NOT NULL DEFAULT false,
    "payment_methods" "payment_method"[] DEFAULT ARRAY[]::"payment_method"[],
    "delivery_types" "delivery_type"[] DEFAULT ARRAY[]::"delivery_type"[],
    "restore_on_cancel" BOOLEAN NOT NULL,
    "is_listed" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_targets" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "seller_id" UUID,
    "brand_id" UUID,
    "category_id" UUID,

    CONSTRAINT "coupon_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_redemptions" (
    "id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "discount_amount" DECIMAL(12,2) NOT NULL,
    "status" "coupon_redemption_status" NOT NULL,
    "released_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_discount_allocations" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "coupon_id" UUID NOT NULL,
    "funded_by" "discount_funding" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_discount_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fulfillment_capacity_reservations" (
    "id" UUID NOT NULL,
    "fulfillment_order_id" UUID NOT NULL,
    "node_capacity_id" UUID NOT NULL,
    "released_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fulfillment_capacity_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_idempotency_keys" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "order_id" UUID,
    "response" JSONB,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "checkout_pricing_rules_effective_from_idx" ON "checkout_pricing_rules"("effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_is_active_is_listed_starts_at_idx" ON "coupons"("is_active", "is_listed", "starts_at");

-- CreateIndex
CREATE INDEX "coupon_targets_seller_id_idx" ON "coupon_targets"("seller_id");

-- CreateIndex
CREATE INDEX "coupon_targets_brand_id_idx" ON "coupon_targets"("brand_id");

-- CreateIndex
CREATE INDEX "coupon_targets_category_id_idx" ON "coupon_targets"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_targets_coupon_id_seller_id_key" ON "coupon_targets"("coupon_id", "seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_targets_coupon_id_brand_id_key" ON "coupon_targets"("coupon_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_targets_coupon_id_category_id_key" ON "coupon_targets"("coupon_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_redemptions_order_id_key" ON "coupon_redemptions"("order_id");

-- CreateIndex
CREATE INDEX "coupon_redemptions_coupon_id_user_id_status_idx" ON "coupon_redemptions"("coupon_id", "user_id", "status");

-- CreateIndex
CREATE INDEX "coupon_redemptions_coupon_id_created_at_idx" ON "coupon_redemptions"("coupon_id", "created_at");

-- CreateIndex
CREATE INDEX "coupon_redemptions_user_id_idx" ON "coupon_redemptions"("user_id");

-- CreateIndex
CREATE INDEX "order_discount_allocations_order_id_idx" ON "order_discount_allocations"("order_id");

-- CreateIndex
CREATE INDEX "order_discount_allocations_coupon_id_idx" ON "order_discount_allocations"("coupon_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_discount_allocations_order_item_id_coupon_id_key" ON "order_discount_allocations"("order_item_id", "coupon_id");

-- CreateIndex
CREATE UNIQUE INDEX "fulfillment_capacity_reservations_fulfillment_order_id_key" ON "fulfillment_capacity_reservations"("fulfillment_order_id");

-- CreateIndex
CREATE INDEX "fulfillment_capacity_reservations_node_capacity_id_idx" ON "fulfillment_capacity_reservations"("node_capacity_id");

-- CreateIndex
CREATE INDEX "order_idempotency_keys_order_id_idx" ON "order_idempotency_keys"("order_id");

-- CreateIndex
CREATE INDEX "order_idempotency_keys_expires_at_idx" ON "order_idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_idempotency_keys_user_id_key_key" ON "order_idempotency_keys"("user_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "orders_checkout_token_id_key" ON "orders"("checkout_token_id");

-- CreateIndex
CREATE INDEX "orders_status_reservation_expires_at_idx" ON "orders"("status", "reservation_expires_at");

-- AddForeignKey
ALTER TABLE "coupon_targets" ADD CONSTRAINT "coupon_targets_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_targets" ADD CONSTRAINT "coupon_targets_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_targets" ADD CONSTRAINT "coupon_targets_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_targets" ADD CONSTRAINT "coupon_targets_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fulfillment_capacity_reservations" ADD CONSTRAINT "fulfillment_capacity_reservations_fulfillment_order_id_fkey" FOREIGN KEY ("fulfillment_order_id") REFERENCES "fulfillment_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fulfillment_capacity_reservations" ADD CONSTRAINT "fulfillment_capacity_reservations_node_capacity_id_fkey" FOREIGN KEY ("node_capacity_id") REFERENCES "node_capacity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_idempotency_keys" ADD CONSTRAINT "order_idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_idempotency_keys" ADD CONSTRAINT "order_idempotency_keys_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------- manual part

-- One checkout pricing rule at a time. A rule that was called off before it started has an empty
-- period (effective_to = effective_from) and collides with nothing.
ALTER TABLE "checkout_pricing_rules" ADD CONSTRAINT "checkout_pricing_rules_no_overlap"
  EXCLUDE USING gist (tsrange("effective_from", "effective_to", '[)') WITH &&);
ALTER TABLE "checkout_pricing_rules" ADD CONSTRAINT "checkout_pricing_rules_period_check"
  CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");
ALTER TABLE "checkout_pricing_rules" ADD CONSTRAINT "checkout_pricing_rules_amounts_check"
  CHECK (COALESCE("standard_delivery_fee", 0) >= 0
     AND COALESCE("same_day_delivery_fee", 0) >= 0
     AND "fee_gst_percent" BETWEEN 0 AND 100
     AND "cod_fee" >= 0
     AND COALESCE("cod_min_order_value", 0) >= 0
     AND ("cod_max_order_value" IS NULL OR "cod_max_order_value" >= COALESCE("cod_min_order_value", 0))
     AND "reservation_minutes" BETWEEN 1 AND 1440);

ALTER TABLE "coupons" ADD CONSTRAINT "coupons_code_check" CHECK ("code" = upper("code") AND "code" <> '');
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_discount_check"
  CHECK ("discount_value" > 0
     AND ("discount_type" = 'FIXED' OR "discount_value" <= 100)
     AND ("max_discount" IS NULL OR "max_discount" > 0)
     AND ("min_order_value" IS NULL OR "min_order_value" >= 0));
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_dates_check" CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at");
-- The last line of defence against using a coupon more often than allowed.
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_usage_check"
  CHECK ("used_count" >= 0
     AND ("usage_limit" IS NULL OR ("usage_limit" > 0 AND "used_count" <= "usage_limit"))
     AND ("usage_limit_per_customer" IS NULL OR "usage_limit_per_customer" > 0));
ALTER TABLE "coupon_targets" ADD CONSTRAINT "coupon_targets_one_check"
  CHECK (num_nonnulls("seller_id", "brand_id", "category_id") = 1);
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_released_check"
  CHECK (("status" = 'RELEASED') = ("released_at" IS NOT NULL));
ALTER TABLE "order_discount_allocations" ADD CONSTRAINT "order_discount_allocations_amount_check"
  CHECK ("amount" > 0);

-- Existing tables: NOT VALID checks new writes only, so a bad old row cannot stop this migration.
-- Once the preflight shows no such row: ALTER TABLE … VALIDATE CONSTRAINT …
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_units_check"
  CHECK ("on_hand" >= 0 AND "damaged" >= 0 AND "safety_stock" >= 0
     AND "reserved" >= 0 AND "reserved" <= "on_hand") NOT VALID;
ALTER TABLE "node_capacity" ADD CONSTRAINT "node_capacity_booked_check"
  CHECK ("booked_orders" >= 0 AND "max_orders" >= 0) NOT VALID;
ALTER TABLE "node_service_areas" ADD CONSTRAINT "node_service_areas_cost_check"
  CHECK ("fulfillment_cost" IS NULL OR "fulfillment_cost" >= 0);
ALTER TABLE "orders" ADD CONSTRAINT "orders_payable_check"
  CHECK ("payable_total" IS NULL OR ("payable_total" >= 0 AND "payable_total" <= "grand_total"));

-- An order line reserves stock in a warehouse once, and gives it back once.
CREATE UNIQUE INDEX "inventory_movements_order_reserved_once"
  ON "inventory_movements"("order_item_id", "inventory_balance_id") WHERE "movement_type" = 'ORDER_RESERVED';
CREATE UNIQUE INDEX "inventory_movements_order_released_once"
  ON "inventory_movements"("order_item_id", "inventory_balance_id") WHERE "movement_type" = 'ORDER_RELEASED';
