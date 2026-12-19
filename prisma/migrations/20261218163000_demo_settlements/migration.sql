-- Sandbox only. Never mix simulated earnings with seller_ledger_entries or payouts.
CREATE TABLE "demo_settlement_policy" (
  "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
  "commission_percent" DECIMAL(5,2) NOT NULL CHECK ("commission_percent" BETWEEN 0 AND 100),
  "fixed_fee" DECIMAL(10,2) NOT NULL CHECK ("fixed_fee" >= 0),
  "fee_tax_percent" DECIMAL(5,2) NOT NULL CHECK ("fee_tax_percent" BETWEEN 0 AND 100),
  "hold_days" INTEGER NOT NULL CHECK ("hold_days" BETWEEN 0 AND 365),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "demo_settlement_entries" (
  "id" UUID PRIMARY KEY,
  "key" VARCHAR(100) NOT NULL UNIQUE,
  "seller_id" UUID NOT NULL REFERENCES "sellers"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "order_item_id" UUID REFERENCES "order_items"("id") ON UPDATE CASCADE ON DELETE SET NULL,
  "kind" VARCHAR(12) NOT NULL CHECK ("kind" IN ('SALE','RETURN','RELEASE','PAYOUT')),
  "amount" BIGINT NOT NULL CHECK ("amount" >= 0),
  "gross" BIGINT NOT NULL DEFAULT 0,
  "commission" BIGINT NOT NULL DEFAULT 0,
  "fee" BIGINT NOT NULL DEFAULT 0,
  "fee_tax" BIGINT NOT NULL DEFAULT 0,
  "tcs" BIGINT NOT NULL DEFAULT 0,
  "tds" BIGINT NOT NULL DEFAULT 0,
  "unit_net" BIGINT[] DEFAULT ARRAY[]::BIGINT[],
  "units" INTEGER NOT NULL DEFAULT 0,
  "eligible_at" TIMESTAMP(3),
  "note" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "demo_settlement_entries_seller_id_created_at_idx" ON "demo_settlement_entries"("seller_id","created_at");
CREATE INDEX "demo_settlement_entries_order_item_id_idx" ON "demo_settlement_entries"("order_item_id");
