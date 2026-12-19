-- Additive seller workflow. Existing admin campaigns have no owner or review.
ALTER TYPE coupon_discount_type ADD VALUE 'BUY_X_GET_Y';
CREATE TYPE coupon_review AS ENUM ('DRAFT','PENDING_REVIEW','REJECTED','APPROVED','CANCELLED','ARCHIVED');
ALTER TABLE coupons
  ADD COLUMN owner_seller_id uuid REFERENCES sellers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN review coupon_review,
  ADD COLUMN review_reason varchar(500),
  ADD COLUMN suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN buy_quantity integer,
  ADD COLUMN reward_quantity integer,
  ADD COLUMN repeat_limit integer,
  ADD CONSTRAINT coupon_owner_check CHECK (
    (owner_seller_id IS NULL AND review IS NULL AND NOT suspended)
    OR (owner_seller_id IS NOT NULL AND funded_by='SELLER' AND total_budget IS NOT NULL AND review IS NOT NULL
        AND (NOT is_active OR (review='APPROVED' AND NOT suspended)))),
  ADD CONSTRAINT coupon_reward_check CHECK (
    (discount_type::text = 'BUY_X_GET_Y' AND buy_quantity IS NOT NULL AND reward_quantity IS NOT NULL
      AND buy_quantity > 0 AND reward_quantity > 0 AND (repeat_limit IS NULL OR repeat_limit > 0))
    OR (discount_type::text <> 'BUY_X_GET_Y' AND num_nonnulls(buy_quantity,reward_quantity,repeat_limit) = 0));
CREATE INDEX coupons_owner_seller_id_review_idx ON coupons(owner_seller_id,review);

CREATE TABLE coupon_events (
  id uuid PRIMARY KEY,
  coupon_id uuid NOT NULL REFERENCES coupons(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  version integer NOT NULL,
  actor_id uuid NOT NULL,
  action varchar(40) NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX coupon_events_coupon_id_version_idx ON coupon_events(coupon_id,version);

ALTER TABLE coupon_targets
  ADD COLUMN product_id uuid REFERENCES catalog_products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN variant_id uuid REFERENCES product_variants(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN listing_id uuid REFERENCES seller_listings(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN collection_id uuid REFERENCES collections(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN excluded_product_id uuid REFERENCES catalog_products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN excluded_listing_id uuid REFERENCES seller_listings(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  DROP CONSTRAINT coupon_targets_one_check,
  ADD CONSTRAINT coupon_targets_single_reference CHECK
    (num_nonnulls(seller_id,brand_id,category_id,product_id,variant_id,listing_id,collection_id,excluded_product_id,excluded_listing_id) = 1);
CREATE UNIQUE INDEX coupon_targets_coupon_id_product_id_key ON coupon_targets(coupon_id,product_id);
CREATE INDEX coupon_targets_product_id_idx ON coupon_targets(product_id);
CREATE UNIQUE INDEX coupon_targets_coupon_id_variant_id_key ON coupon_targets(coupon_id,variant_id);
CREATE INDEX coupon_targets_variant_id_idx ON coupon_targets(variant_id);
CREATE UNIQUE INDEX coupon_targets_coupon_id_listing_id_key ON coupon_targets(coupon_id,listing_id);
CREATE INDEX coupon_targets_listing_id_idx ON coupon_targets(listing_id);
CREATE UNIQUE INDEX coupon_targets_coupon_id_collection_id_key ON coupon_targets(coupon_id,collection_id);
CREATE INDEX coupon_targets_collection_id_idx ON coupon_targets(collection_id);
CREATE UNIQUE INDEX coupon_targets_coupon_id_excluded_product_id_key ON coupon_targets(coupon_id,excluded_product_id);
CREATE INDEX coupon_targets_excluded_product_id_idx ON coupon_targets(excluded_product_id);
CREATE UNIQUE INDEX coupon_targets_coupon_id_excluded_listing_id_key ON coupon_targets(coupon_id,excluded_listing_id);
CREATE INDEX coupon_targets_excluded_listing_id_idx ON coupon_targets(excluded_listing_id);
