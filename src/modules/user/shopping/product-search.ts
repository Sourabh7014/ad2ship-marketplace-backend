import { Gender, Prisma } from '@prisma/client';
import { sizeKey } from '@/modules/seller/products/catalog-rules';
import type { ProductListQueryDto, ProductSort } from './dto/shopping.dto';

/**
 * The SQL behind GET /user/products. Price lives on each seller's listing, not on the product,
 * so filtering and sorting by price needs one query over the buyable offers: Prisma's query API
 * cannot sort products by the cheapest of their listings.
 *
 * The query only finds the ids of one page, in order. The service then loads those products with
 * Prisma and shop-rules.ts works out what each card shows, so the price on a card follows the
 * same rules as the cart.
 *
 * Other queries over the same products (filter counts in /user/search) reuse WITH_OFFERS and
 * filteredProducts(), so their numbers match the list exactly:
 *   Prisma.sql`${WITH_OFFERS} SELECT br.id, COUNT(*) ${filteredProducts(f)} GROUP BY br.id`
 */

export interface ProductSearch {
  /** LIKE patterns from parseSearchText(); every one must match the title, brand or category. */
  terms: string[];
  /** Gender words in the search text ("men", "ladies", "kids"), as a filter. */
  textGenders?: Gender[];
  categoryIds?: string[];
  /** Products added by these sellers (catalog_products.created_by_seller_id). */
  sellerIds?: string[];
  genders?: Gender[];
  brandIds?: string[];
  sizes?: string[];
  colours?: string[];
  /** Rupees. */
  minPrice?: number;
  maxPrice?: number;
  minDiscount?: number;
  /** Only products that can be bought now. */
  inStock?: boolean;
  /** Products these sellers sell now (not `sellerIds`, who added them). */
  listingSellerIds?: string[];
  /** Sell only from these warehouses (same-day delivery); undefined = every active one. */
  nodeIds?: string[];
  /** More conditions over `p`, `br`, `c` and `best` (homepage collections and tabs). */
  extra?: Prisma.Sql[];
  /** Default NEWEST. Only the product list uses it. */
  sort?: ProductSort;
}

/** Words searched for at most; the rest of the search text is ignored. */
export const MAX_SEARCH_TERMS = 5;

const MEN: Gender[] = [Gender.MEN, Gender.UNISEX];
const WOMEN: Gender[] = [Gender.WOMEN, Gender.UNISEX];
const KIDS: Gender[] = [Gender.BOYS, Gender.GIRLS];

/**
 * Search words that mean a gender. They filter by gender instead of matching text, so "men"
 * does not find "women" (as a LIKE pattern it would). Apostrophes are ignored: "men's" → "mens".
 */
const GENDER_WORDS: Record<string, Gender[]> = {
  men: MEN,
  mens: MEN,
  man: MEN,
  male: MEN,
  gents: MEN,
  women: WOMEN,
  womens: WOMEN,
  woman: WOMEN,
  female: WOMEN,
  ladies: WOMEN,
  lady: WOMEN,
  boys: [Gender.BOYS],
  boy: [Gender.BOYS],
  girls: [Gender.GIRLS],
  girl: [Gender.GIRLS],
  kids: KIDS,
  kid: KIDS,
  children: KIDS,
  unisex: [Gender.UNISEX],
};

/**
 * "Men's blue  shirt" → terms ["%blue%", "%shirt%"], genders [MEN, UNISEX].
 * Terms are LIKE patterns with %, _ and \ matched literally.
 */
export function parseSearchText(q?: string): {
  terms: string[];
  genders: Gender[];
} {
  const words = [...new Set((q ?? '').toLowerCase().split(/\s+/))].filter(
    Boolean,
  );
  const genders = new Set<Gender>();
  const terms: string[] = [];
  for (const word of words) {
    const gender = GENDER_WORDS[word.replace(/['’]/g, '')];
    if (gender) gender.forEach((g) => genders.add(g));
    else terms.push(`%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  }
  return { terms: terms.slice(0, MAX_SEARCH_TERMS), genders: [...genders] };
}

/** The list's query string as a search. `categoryIds`: from UserProductService.categoryTree(). */
export function toProductSearch(
  query: ProductListQueryDto,
  categoryIds?: string[],
): ProductSearch {
  const text = parseSearchText(query.q);
  return {
    terms: text.terms,
    textGenders: text.genders.length ? text.genders : undefined,
    categoryIds,
    genders: query.gender,
    brandIds: query.brandId,
    sizes: query.size,
    colours: query.colour,
    minPrice: query.minPrice,
    maxPrice: query.maxPrice,
    minDiscount: query.minDiscount,
    inStock: query.inStock,
    listingSellerIds: query.listingSellerId
      ? [query.listingSellerId]
      : undefined,
    sort: query.sort,
  };
}

/**
 * Live offers: an active listing of an active size, its seller approved and active, with its
 * stock in active warehouses (0 when out of stock). The same rules as isOfferLive and offerStock
 * in shop-rules.ts — change both together.
 * With `nodeIds` only the stock of those warehouses counts, so the price and the stock of a
 * same-day product come from the same offer.
 */
const liveOffers = (nodeIds?: string[]) => Prisma.sql`
  SELECT v.catalog_product_id AS product_id, v.size, l.id AS listing_id, l.seller_id,
         l.mrp, l.selling_price,
         (
           SELECT COALESCE(SUM(GREATEST(b.on_hand - b.reserved - b.safety_stock, 0)), 0)
           FROM inventory_balances b
           JOIN warehouses w ON w.id = b.warehouse_id
           WHERE b.seller_listing_id = l.id
             AND w.status = 'ACTIVE' AND w.deleted_at IS NULL${
               nodeIds
                 ? Prisma.sql` AND w.id = ANY(${nodeIds}::uuid[])`
                 : Prisma.empty
             }
         ) AS stock
  FROM seller_listings l
  JOIN product_variants v ON v.id = l.product_variant_id
  JOIN sellers s ON s.id = l.seller_id
  WHERE l.listing_status = 'ACTIVE' AND l.deleted_at IS NULL
    AND v.is_active
    AND s.deleted_at IS NULL
    AND s.account_status = 'ACTIVE'
    AND s.onboarding_status = 'APPROVED'`;

/**
 * CTEs every product query starts with:
 * - `live_offer`: every live offer, with its `stock`.
 * - `offer`: the live offers in stock (what the size filter matches). Keep its columns: the size
 *   filter counts in user/search/search.sql.ts join `offer.listing_id`.
 * - `best`: each product's best offer, as pickOffer() chooses it (in stock first, then cheapest,
 *   then lowest listing id) — the price on its card. `in_stock` is false when no size is in stock.
 *   A product with no live offer has no `best` row (filteredProducts() joins it with LEFT JOIN).
 */
export const withOffers = (nodeIds?: string[]) => Prisma.sql`
  WITH live_offer AS (${liveOffers(nodeIds)}),
  offer AS (SELECT * FROM live_offer WHERE stock > 0),
  best AS (
    SELECT DISTINCT ON (product_id) product_id, mrp, selling_price,
           stock > 0 AS in_stock
    FROM live_offer
    ORDER BY product_id, (stock > 0) DESC, selling_price, listing_id
  )`;
export const WITH_OFFERS = withOffers();

/** Whole percent off MRP of a product's best offer, rounded down like discountPercent(). */
export const DISCOUNT = Prisma.sql`floor((best.mrp - best.selling_price) * 100 / NULLIF(best.mrp, 0))`;

const NEWEST = Prisma.sql`p.created_at DESC, p.id DESC`;

/** Every sort shows products that can be bought first, then those out of stock or not yet priced. */
const IN_STOCK_FIRST = Prisma.sql`COALESCE(best.in_stock, FALSE) DESC`;

/** Each sort without "in stock first". */
export const SORT_SQL: Record<ProductSort, Prisma.Sql> = {
  NEWEST,
  PRICE_ASC: Prisma.sql`best.selling_price ASC NULLS LAST, ${NEWEST}`,
  PRICE_DESC: Prisma.sql`best.selling_price DESC NULLS LAST, ${NEWEST}`,
  DISCOUNT: Prisma.sql`${DISCOUNT} DESC NULLS LAST, ${NEWEST}`,
};

/**
 * WHERE conditions of a search, over `p` (catalog_products), `br` (brands), `c` (categories) and
 * `best` / `offer` from WITH_OFFERS. Live products only.
 */
export function conditions(f: ProductSearch): Prisma.Sql[] {
  const where = [
    Prisma.sql`p.deleted_at IS NULL`,
    Prisma.sql`p.catalog_status = 'ACTIVE'`,
  ];
  if (f.categoryIds)
    where.push(Prisma.sql`p.category_id = ANY(${f.categoryIds}::uuid[])`);
  if (f.sellerIds?.length)
    where.push(
      Prisma.sql`p.created_by_seller_id = ANY(${f.sellerIds}::uuid[])`,
    );
  if (f.genders?.length)
    where.push(Prisma.sql`p.gender::text = ANY(${f.genders}::text[])`);
  if (f.textGenders?.length)
    where.push(Prisma.sql`p.gender::text = ANY(${f.textGenders}::text[])`);
  if (f.brandIds?.length)
    where.push(Prisma.sql`p.brand_id = ANY(${f.brandIds}::uuid[])`);
  if (f.colours?.length) {
    const colours = f.colours.map((c) => c.trim().toLowerCase());
    where.push(
      Prisma.sql`lower(trim(p.base_colour)) = ANY(${colours}::text[])`,
    );
  }
  if (f.sizes?.length) {
    // Compared like sizeKey(): "uk 8", "UK-8" and "UK8" are the same size.
    const keys = f.sizes.map(sizeKey);
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM offer o
      WHERE o.product_id = p.id
        AND regexp_replace(upper(o.size), '[^A-Z0-9]', '', 'g') = ANY(${keys}::text[])
    )`);
  }
  if (f.minPrice !== undefined)
    where.push(Prisma.sql`best.selling_price >= ${f.minPrice}::numeric`);
  if (f.maxPrice !== undefined)
    where.push(Prisma.sql`best.selling_price <= ${f.maxPrice}::numeric`);
  if (f.minDiscount !== undefined)
    where.push(Prisma.sql`${DISCOUNT} >= ${f.minDiscount}::int`);
  if (f.inStock) where.push(Prisma.sql`best.in_stock`);
  if (f.listingSellerIds?.length)
    where.push(Prisma.sql`EXISTS (
      SELECT 1 FROM live_offer lo
      WHERE lo.product_id = p.id AND lo.seller_id = ANY(${f.listingSellerIds}::uuid[])
        ${f.inStock ? Prisma.sql`AND lo.stock > 0` : Prisma.empty}
    )`);
  if (f.extra) where.push(...f.extra);
  for (const term of f.terms)
    where.push(
      Prisma.sql`(p.title ILIKE ${term} OR br.name ILIKE ${term} OR c.name ILIKE ${term})`,
    );
  return where;
}

/**
 * FROM … WHERE of the products a search finds: every live product (ACTIVE, not deleted) matching
 * `f`, including those out of stock or with no live listing yet (`best` columns are then NULL, so
 * a price or discount filter leaves them out). Put WITH_OFFERS in front of the query.
 */
export function filteredProducts(f: ProductSearch): Prisma.Sql {
  return Prisma.sql`
    FROM catalog_products p
    LEFT JOIN best ON best.product_id = p.id
    JOIN brands br ON br.id = p.brand_id
    JOIN categories c ON c.id = p.category_id
    WHERE ${Prisma.join(conditions(f), ' AND ')}`;
}

/**
 * `page`: ids of one page in display order. `count`: products matching the filters.
 * Products that can be bought come first in every sort. `order` replaces the sort of `f`.
 */
export function productSearchSql(
  f: ProductSearch,
  page: { limit: number; offset: number },
  order: Prisma.Sql = SORT_SQL[f.sort ?? 'NEWEST'],
): { page: Prisma.Sql; count: Prisma.Sql } {
  const from = filteredProducts(f);
  const offers = withOffers(f.nodeIds);
  return {
    page: Prisma.sql`${offers}
      SELECT p.id ${from}
      ORDER BY ${IN_STOCK_FIRST}, ${order}
      LIMIT ${page.limit}::int OFFSET ${page.offset}::int`,
    count: Prisma.sql`${offers}
      SELECT COUNT(*)::int AS total ${from}`,
  };
}
