-- Product page views: "Recently viewed", recommendations and part of the "Trending" score.
-- One row per shopper and product, so a page opened ten times is still one row. The shopper is a
-- customer (user_id) or a guest's device (visitor_id), never both.
CREATE TABLE "product_views" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "visitor_id" UUID,
    "product_id" UUID NOT NULL,
    "view_count" INTEGER NOT NULL DEFAULT 1,
    "first_viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_views_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_views_one_viewer" CHECK (("user_id" IS NULL) <> ("visitor_id" IS NULL))
);

-- CreateIndex
CREATE UNIQUE INDEX "product_views_user_id_product_id_key" ON "product_views"("user_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_views_visitor_id_product_id_key" ON "product_views"("visitor_id", "product_id");

-- CreateIndex
CREATE INDEX "product_views_product_id_idx" ON "product_views"("product_id");

-- CreateIndex
CREATE INDEX "product_views_last_viewed_at_idx" ON "product_views"("last_viewed_at");

-- AddForeignKey
ALTER TABLE "product_views" ADD CONSTRAINT "product_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_views" ADD CONSTRAINT "product_views_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- How many shoppers opened the product page, next to the other signals of the score.
ALTER TABLE "product_popularity" ADD COLUMN "viewers" INTEGER NOT NULL DEFAULT 0;
