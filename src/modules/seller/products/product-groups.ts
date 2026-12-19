import { CatalogStatus, Gender, Prisma } from '@prisma/client';
import type { PaginationMeta } from '@/common/utils/response-builder';
import { DRAFT_STATUSES, STYLE_GROUP_REGEX } from './catalog-rules';
import type { ProductStatus } from './dto/product.dto';

/**
 * Product groups: the colours of one design, so a list can show one row per design.
 *
 * A product (one colour) joins a group only through a style group code that passes the rules
 * the product form enforces today (see ProductsService.assertStyleGroup and STYLE_GROUP_REGEX):
 * the same seller, the same brand and the same article type, and a code in the current format.
 * Every other product (no code, an old-format code, no seller) is a group of its own, keyed by
 * its id. So different sellers' products never share a group, and titles play no part.
 *
 * Nothing here writes: groups are worked out at read time, records stay as they are.
 */

/** Same pattern as STYLE_GROUP_REGEX, written for PostgreSQL's `~` operator. */
const STYLE_GROUP_PATTERN = STYLE_GROUP_REGEX.source;

/** The group of the product row `p` (SQL). Mirrors productGroupKey() below. */
const GROUP_KEY = Prisma.sql`CASE
    WHEN p.created_by_seller_id IS NOT NULL
     AND p.style_group_code IS NOT NULL
     AND p.style_group_code ~ ${STYLE_GROUP_PATTERN}
    THEN 'g:' || p.created_by_seller_id::text || ':' || p.brand_id::text || ':' || p.category_id::text || ':' || p.style_group_code
    ELSE 'p:' || p.id::text
  END`;

/** The group of a product (TypeScript). Mirrors GROUP_KEY above. */
export function productGroupKey(p: {
  id: string;
  createdBySellerId: string | null;
  brandId: string;
  categoryId: string;
  styleGroupCode: string | null;
}): string {
  return p.createdBySellerId &&
    p.styleGroupCode &&
    STYLE_GROUP_REGEX.test(p.styleGroupCode)
    ? `g:${p.createdBySellerId}:${p.brandId}:${p.categoryId}:${p.styleGroupCode}`
    : `p:${p.id}`;
}

/** Which products a grouped list or a bulk action covers. */
export interface ProductGroupFilter {
  /** Seller lists: always the signed-in seller. Admin lists: optional ?sellerId. */
  sellerId?: string;
  status?: ProductStatus;
  categoryId?: string;
  brandId?: string;
  gender?: Gender;
  /** Seller search: title, brand style code, style group code (exact) or platform SKU (exact). */
  search?: string;
  /** Admin search: title, brand style code or the seller's display name. */
  adminSearch?: string;
  /** Count listings of this seller only (seller lists); every seller's when left out (admin). */
  listingsOf?: string;
}

export interface ProductGroupPage {
  /** This page's groups, newest change first; each lists its product ids, oldest colour first. */
  groups: { key: string; productIds: string[] }[];
  /** Pages count groups, not products. */
  meta: PaginationMeta;
}

/** Counts for the whole filter (not just the page). */
export interface ProductGroupTotals {
  groups: number;
  products: number;
  liveProducts: number;
  variants: number;
  listings: number;
  liveListings: number;
  sellers: number;
}

/** `%`, `_` and `\` typed by the person are matched as themselves. */
const likeText = (text: string) =>
  `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** WHERE for catalog_products `p`, with the same meaning as the existing product lists. */
export function productGroupWhere(f: ProductGroupFilter): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`p.deleted_at IS NULL`];
  if (f.sellerId)
    parts.push(Prisma.sql`p.created_by_seller_id = ${f.sellerId}::uuid`);
  if (f.status === 'ACTIVE')
    parts.push(Prisma.sql`p.catalog_status::text = ${CatalogStatus.ACTIVE}`);
  else if (f.status === 'DRAFT')
    parts.push(
      Prisma.sql`p.catalog_status::text IN (${Prisma.join(DRAFT_STATUSES)})`,
    );
  if (f.categoryId)
    parts.push(Prisma.sql`p.category_id = ${f.categoryId}::uuid`);
  if (f.brandId) parts.push(Prisma.sql`p.brand_id = ${f.brandId}::uuid`);
  if (f.gender) parts.push(Prisma.sql`p.gender::text = ${f.gender}`);
  const search = f.search?.trim();
  if (search) {
    const like = likeText(search);
    parts.push(Prisma.sql`(
      p.title ILIKE ${like}
      OR p.brand_style_code ILIKE ${like}
      OR lower(p.style_group_code) = lower(${search})
      OR EXISTS (SELECT 1 FROM product_variants sv
                 WHERE sv.catalog_product_id = p.id AND sv.variant_code = ${search.toUpperCase()})
    )`);
  }
  const adminSearch = f.adminSearch?.trim();
  if (adminSearch) {
    const like = likeText(adminSearch);
    parts.push(Prisma.sql`(
      p.title ILIKE ${like}
      OR p.brand_style_code ILIKE ${like}
      OR EXISTS (SELECT 1 FROM sellers ss
                 WHERE ss.id = p.created_by_seller_id AND ss.display_name ILIKE ${like})
    )`);
  }
  return Prisma.join(parts, ' AND ');
}

type Raw = { $queryRaw: <T = unknown>(query: Prisma.Sql) => Promise<T> };

/** One page of groups. */
export async function pageProductGroups(
  db: Raw,
  filter: ProductGroupFilter,
  pagination: { page?: number; limit?: number },
): Promise<ProductGroupPage> {
  const page = pagination.page && pagination.page > 0 ? pagination.page : 1;
  const perPage =
    pagination.limit && pagination.limit > 0 ? pagination.limit : 20;
  const where = productGroupWhere(filter);
  const [rows, [count]] = await Promise.all([
    db.$queryRaw<{ key: string; product_ids: string[] }[]>(Prisma.sql`
      WITH matched AS (
        SELECT p.id, p.created_at, p.updated_at, ${GROUP_KEY} AS group_key
        FROM catalog_products p
        WHERE ${where}
      )
      SELECT group_key AS key,
             array_agg(id::text ORDER BY created_at, id) AS product_ids
      FROM matched
      GROUP BY group_key
      ORDER BY max(updated_at) DESC, group_key
      LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`),
    db.$queryRaw<{ groups: number }[]>(Prisma.sql`
      SELECT count(DISTINCT ${GROUP_KEY})::int AS groups
      FROM catalog_products p
      WHERE ${where}`),
  ]);
  const total = count?.groups ?? 0;
  return {
    groups: rows.map((r) => ({ key: r.key, productIds: r.product_ids })),
    meta: {
      total_pages: Math.ceil(total / perPage),
      total_items: total,
      current_page: page,
      per_page: perPage,
    },
  };
}

/** Groups, products (colours), sizes and listings under the filter, each counted on its own. */
export async function productGroupTotals(
  db: Raw,
  filter: ProductGroupFilter,
): Promise<ProductGroupTotals> {
  const where = productGroupWhere(filter);
  const listingSeller = filter.listingsOf
    ? Prisma.sql`AND l.seller_id = ${filter.listingsOf}::uuid`
    : Prisma.empty;
  const [row] = await db.$queryRaw<ProductGroupTotals[]>(Prisma.sql`
    WITH matched AS (
      SELECT p.id, p.catalog_status, p.created_by_seller_id, ${GROUP_KEY} AS group_key
      FROM catalog_products p
      WHERE ${where}
    )
    SELECT
      (SELECT count(DISTINCT group_key) FROM matched)::int AS groups,
      (SELECT count(*) FROM matched)::int AS products,
      (SELECT count(*) FROM matched WHERE catalog_status::text = ${CatalogStatus.ACTIVE})::int AS "liveProducts",
      (SELECT count(DISTINCT created_by_seller_id) FROM matched)::int AS sellers,
      (SELECT count(*) FROM product_variants v
        WHERE v.catalog_product_id IN (SELECT id FROM matched))::int AS variants,
      (SELECT count(*) FROM seller_listings l
        JOIN product_variants v ON v.id = l.product_variant_id
        WHERE l.deleted_at IS NULL ${listingSeller}
          AND v.catalog_product_id IN (SELECT id FROM matched))::int AS listings,
      (SELECT count(*) FROM seller_listings l
        JOIN product_variants v ON v.id = l.product_variant_id
        WHERE l.deleted_at IS NULL ${listingSeller}
          AND l.listing_status::text = 'ACTIVE'
          AND v.catalog_product_id IN (SELECT id FROM matched))::int AS "liveListings"`);
  return row;
}

/**
 * Every product id under the filter, grouped — for "everything that matches" actions. Stops
 * at `max` + 1 ids so the caller can refuse instead of acting on a silent subset.
 */
export async function matchingProductIds(
  db: Raw,
  filter: ProductGroupFilter,
  max: number,
): Promise<{ productIds: string[]; groups: number; truncated: boolean }> {
  const where = productGroupWhere(filter);
  const rows = await db.$queryRaw<{ id: string; group_key: string }[]>(
    Prisma.sql`
      SELECT p.id::text AS id, ${GROUP_KEY} AS group_key
      FROM catalog_products p
      WHERE ${where}
      ORDER BY p.updated_at DESC, p.id
      LIMIT ${max + 1}`,
  );
  const truncated = rows.length > max;
  const kept = truncated ? rows.slice(0, max) : rows;
  return {
    productIds: kept.map((r) => r.id),
    groups: new Set(kept.map((r) => r.group_key)).size,
    truncated,
  };
}
