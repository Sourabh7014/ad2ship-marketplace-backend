-- Homepages of the app and the website: versions, sections, items, banners, collections,
-- campaigns, tabs, delivery texts and the "trending" scores. Adds tables and one column;
-- nothing is dropped. The manual part is at the end.

-- CreateEnum
CREATE TYPE "home_platform" AS ENUM ('APP', 'WEB');

-- CreateEnum
CREATE TYPE "home_version_status" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "home_section_type" AS ENUM ('CATEGORY_NAV', 'BANNER_SLIDER', 'BUDGET_GRID', 'PROMO_STRIP', 'CATEGORY_GRID', 'PRODUCT_CAROUSEL', 'HERO_WITH_SIDE_BANNERS', 'TRUST_STRIP', 'CATEGORY_DEAL_GRID', 'COLLECTION_GROUPS', 'DEPARTMENT_BANNERS', 'TRENDING_CATEGORIES', 'OCCASION_GRID', 'COLLECTION_GRID', 'FULL_WIDTH_BANNER', 'LOOK_COLLECTION', 'FEATURED_BRANDS', 'FEATURED_SELLERS');

-- CreateEnum
CREATE TYPE "home_content_source" AS ENUM ('MANUAL', 'COLLECTION', 'CAMPAIGN', 'NEW_ARRIVALS', 'TRENDING_PRODUCTS', 'TRENDING_CATEGORIES', 'HYBRID');

-- CreateEnum
CREATE TYPE "home_slot" AS ENUM ('MAIN', 'TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_LEFT', 'BOTTOM_RIGHT', 'SIDE');

-- CreateEnum
CREATE TYPE "home_action_type" AS ENUM ('PRODUCT', 'CATEGORY', 'COLLECTION', 'BRAND', 'SELLER', 'SEARCH', 'HOME_SECTION', 'EXTERNAL_URL');

-- CreateEnum
CREATE TYPE "collection_type" AS ENUM ('MANUAL', 'RULE', 'HYBRID');

-- AlterTable
ALTER TABLE "catalog_products" ADD COLUMN     "first_published_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "home_page_versions" (
    "id" UUID NOT NULL,
    "platform" "home_platform" NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "home_version_status" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "publish_at" TIMESTAMP(3),
    "note" VARCHAR(500),
    "source_version_id" UUID,
    "created_by_id" UUID,
    "published_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "home_page_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_sections" (
    "id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "type" "home_section_type" NOT NULL,
    "source" "home_content_source" NOT NULL DEFAULT 'MANUAL',
    "fill_source" "home_content_source",
    "title" VARCHAR(120),
    "subtitle" VARCHAR(200),
    "tab_id" UUID,
    "delivery_type" "delivery_type",
    "collection_id" UUID,
    "campaign_id" UUID,
    "item_limit" SMALLINT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "home_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_section_items" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "parent_id" UUID,
    "slot" "home_slot",
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "title" VARCHAR(120),
    "subtitle" VARCHAR(200),
    "icon" VARCHAR(20),
    "theme" VARCHAR(20),
    "min_price" INTEGER,
    "max_price" INTEGER,
    "image_id" UUID,
    "banner_id" UUID,
    "product_id" UUID,
    "category_id" UUID,
    "brand_id" UUID,
    "seller_id" UUID,
    "collection_id" UUID,
    "action_type" "home_action_type",
    "action_target_id" UUID,
    "action_value" VARCHAR(500),
    "action_filters" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "home_section_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_tabs" (
    "id" UUID NOT NULL,
    "key" VARCHAR(30) NOT NULL,
    "label" VARCHAR(40) NOT NULL,
    "genders" "gender"[] DEFAULT ARRAY[]::"gender"[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "home_tabs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "home_tab_categories" (
    "tab_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,

    CONSTRAINT "home_tab_categories_pkey" PRIMARY KEY ("tab_id","category_id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "file_key" TEXT NOT NULL,
    "mime_type" VARCHAR(40) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "banners" (
    "id" UUID NOT NULL,
    "platform" "home_platform" NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "tag" VARCHAR(40),
    "offer_prefix" VARCHAR(20),
    "title" VARCHAR(120),
    "highlight" VARCHAR(40),
    "subtitle" VARCHAR(200),
    "cta_label" VARCHAR(40),
    "theme" VARCHAR(20),
    "alt_text" VARCHAR(200),
    "image_id" UUID NOT NULL,
    "mobile_image_id" UUID,
    "campaign_id" UUID,
    "action_type" "home_action_type",
    "action_target_id" UUID,
    "action_value" VARCHAR(500),
    "action_filters" JSONB,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "banners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "subtitle" VARCHAR(200),
    "type" "collection_type" NOT NULL,
    "rule" JSONB,
    "sort" VARCHAR(20) NOT NULL DEFAULT 'NEWEST',
    "image_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_items" (
    "collection_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "collection_items_pkey" PRIMARY KEY ("collection_id","product_id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "collection_id" UUID NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "delivery_types" "delivery_type"[] DEFAULT ARRAY[]::"delivery_type"[],
    "min_discount_percent" SMALLINT,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_settings" (
    "delivery_type" "delivery_type" NOT NULL,
    "min_order_value" DECIMAL(12,2),
    "free_delivery_above" DECIMAL(12,2),
    "message" VARCHAR(120),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_settings_pkey" PRIMARY KEY ("delivery_type")
);

-- CreateTable
CREATE TABLE "product_popularity" (
    "product_id" UUID NOT NULL,
    "wishlist_adds" INTEGER NOT NULL DEFAULT 0,
    "cart_adds" INTEGER NOT NULL DEFAULT 0,
    "buyers" INTEGER NOT NULL DEFAULT 0,
    "delivered_to" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_popularity_pkey" PRIMARY KEY ("product_id")
);

-- CreateIndex
CREATE INDEX "home_page_versions_platform_status_publish_at_idx" ON "home_page_versions"("platform", "status", "publish_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "home_page_versions_platform_number_key" ON "home_page_versions"("platform", "number");

-- CreateIndex
CREATE INDEX "home_sections_version_id_sort_order_idx" ON "home_sections"("version_id", "sort_order");

-- CreateIndex
CREATE INDEX "home_sections_tab_id_idx" ON "home_sections"("tab_id");

-- CreateIndex
CREATE INDEX "home_sections_collection_id_idx" ON "home_sections"("collection_id");

-- CreateIndex
CREATE INDEX "home_sections_campaign_id_idx" ON "home_sections"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "home_sections_version_id_key_key" ON "home_sections"("version_id", "key");

-- CreateIndex
CREATE INDEX "home_section_items_section_id_sort_order_idx" ON "home_section_items"("section_id", "sort_order");

-- CreateIndex
CREATE INDEX "home_section_items_parent_id_idx" ON "home_section_items"("parent_id");

-- CreateIndex
CREATE INDEX "home_section_items_image_id_idx" ON "home_section_items"("image_id");

-- CreateIndex
CREATE INDEX "home_section_items_banner_id_idx" ON "home_section_items"("banner_id");

-- CreateIndex
CREATE INDEX "home_section_items_product_id_idx" ON "home_section_items"("product_id");

-- CreateIndex
CREATE INDEX "home_section_items_category_id_idx" ON "home_section_items"("category_id");

-- CreateIndex
CREATE INDEX "home_section_items_brand_id_idx" ON "home_section_items"("brand_id");

-- CreateIndex
CREATE INDEX "home_section_items_seller_id_idx" ON "home_section_items"("seller_id");

-- CreateIndex
CREATE INDEX "home_section_items_collection_id_idx" ON "home_section_items"("collection_id");

-- CreateIndex
CREATE UNIQUE INDEX "home_tabs_key_key" ON "home_tabs"("key");

-- CreateIndex
CREATE INDEX "home_tab_categories_category_id_idx" ON "home_tab_categories"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_file_key_key" ON "media_assets"("file_key");

-- CreateIndex
CREATE INDEX "banners_platform_is_active_idx" ON "banners"("platform", "is_active");

-- CreateIndex
CREATE INDEX "banners_image_id_idx" ON "banners"("image_id");

-- CreateIndex
CREATE INDEX "banners_mobile_image_id_idx" ON "banners"("mobile_image_id");

-- CreateIndex
CREATE INDEX "banners_campaign_id_idx" ON "banners"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_slug_key" ON "collections"("slug");

-- CreateIndex
CREATE INDEX "collections_image_id_idx" ON "collections"("image_id");

-- CreateIndex
CREATE INDEX "collection_items_product_id_idx" ON "collection_items"("product_id");

-- CreateIndex
CREATE INDEX "campaigns_is_active_starts_at_ends_at_idx" ON "campaigns"("is_active", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "campaigns_collection_id_idx" ON "campaigns"("collection_id");

-- CreateIndex
CREATE INDEX "product_popularity_score_idx" ON "product_popularity"("score" DESC);

-- CreateIndex
CREATE INDEX "catalog_products_catalog_status_first_published_at_idx" ON "catalog_products"("catalog_status", "first_published_at" DESC);

-- AddForeignKey
ALTER TABLE "home_sections" ADD CONSTRAINT "home_sections_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "home_page_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_sections" ADD CONSTRAINT "home_sections_tab_id_fkey" FOREIGN KEY ("tab_id") REFERENCES "home_tabs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_sections" ADD CONSTRAINT "home_sections_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_sections" ADD CONSTRAINT "home_sections_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "home_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "home_section_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_banner_id_fkey" FOREIGN KEY ("banner_id") REFERENCES "banners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "catalog_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_tab_categories" ADD CONSTRAINT "home_tab_categories_tab_id_fkey" FOREIGN KEY ("tab_id") REFERENCES "home_tabs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "home_tab_categories" ADD CONSTRAINT "home_tab_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banners" ADD CONSTRAINT "banners_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banners" ADD CONSTRAINT "banners_mobile_image_id_fkey" FOREIGN KEY ("mobile_image_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "banners" ADD CONSTRAINT "banners_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_popularity" ADD CONSTRAINT "product_popularity_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =====================================================================
-- Manual part (Prisma cannot express these)
-- =====================================================================

-- One draft and one waiting schedule per platform.
CREATE UNIQUE INDEX "home_page_versions_one_draft" ON "home_page_versions"("platform") WHERE "status" = 'DRAFT';
CREATE UNIQUE INDEX "home_page_versions_one_schedule" ON "home_page_versions"("platform") WHERE "status" = 'SCHEDULED';

ALTER TABLE "home_page_versions" ADD CONSTRAINT "home_page_versions_publish_at_check"
  CHECK ("status" = 'DRAFT' OR "publish_at" IS NOT NULL);
ALTER TABLE "home_section_items" ADD CONSTRAINT "home_section_items_price_check"
  CHECK ("min_price" IS NULL OR "max_price" IS NULL OR "min_price" <= "max_price");
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_dates_check" CHECK ("ends_at" > "starts_at");
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_min_discount_check"
  CHECK ("min_discount_percent" IS NULL OR "min_discount_percent" BETWEEN 1 AND 99);

-- First publication was never recorded. For products that are live, or that had a listing go live
-- before, the creation date is the closest known date. updated_at is left alone.
UPDATE "catalog_products" p
SET "first_published_at" = p."created_at"
WHERE p."first_published_at" IS NULL
  AND (
    p."catalog_status" = 'ACTIVE'
    OR EXISTS (
      SELECT 1
      FROM "product_variants" v
      JOIN "seller_listings" l ON l."product_variant_id" = v."id"
      WHERE v."catalog_product_id" = p."id" AND l."listing_status" IN ('ACTIVE', 'PAUSED', 'BLOCKED')
    )
  );

-- The app's tabs. Home has no department yet, so it starts off; admins change all of this later.
INSERT INTO "home_tabs" ("id", "key", "label", "genders", "sort_order", "is_active") VALUES
  (gen_random_uuid(), 'ALL',    'All',    '{}',                 0, true),
  (gen_random_uuid(), 'WOMEN',  'Women',  '{WOMEN,UNISEX}',     1, true),
  (gen_random_uuid(), 'MEN',    'Men',    '{MEN,UNISEX}',       2, true),
  (gen_random_uuid(), 'KIDS',   'Kids',   '{BOYS,GIRLS}',       3, true),
  (gen_random_uuid(), 'BEAUTY', 'Beauty', '{}',                 4, true),
  (gen_random_uuid(), 'HOME',   'Home',   '{}',                 5, false)
ON CONFLICT ("key") DO NOTHING;

-- On a new database the categories are seeded later: prisma/seeders/seed_homepage.ts does this then.
INSERT INTO "home_tab_categories" ("tab_id", "category_id")
SELECT t."id", c."id" FROM "home_tabs" t JOIN "categories" c ON c."slug" = 'personal-care'
WHERE t."key" = 'BEAUTY'
ON CONFLICT DO NOTHING;
