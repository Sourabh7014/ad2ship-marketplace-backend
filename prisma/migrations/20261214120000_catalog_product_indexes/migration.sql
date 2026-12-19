-- Shared catalog routes (/products, /products/mine): indexes for the seller's own list and the
-- live product list. Indexes only, no data change.

-- DropIndex (replaced by the composite below, which starts with the same column)
DROP INDEX "catalog_products_created_by_seller_id_idx";

-- CreateIndex
CREATE INDEX "catalog_products_created_by_seller_id_updated_at_idx" ON "catalog_products"("created_by_seller_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "catalog_products_catalog_status_created_at_idx" ON "catalog_products"("catalog_status", "created_at" DESC);
