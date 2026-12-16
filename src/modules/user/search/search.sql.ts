import { Gender, Prisma } from '@prisma/client';
import {
  DISCOUNT,
  ProductSearch,
  WITH_OFFERS,
  filteredProducts,
  withOffers,
} from '../shopping/product-search';
import { DISCOUNT_STEPS } from './search-view';

/**
 * SQL for the filter panel and the search suggestions. Every query runs over the product list's
 * own FROM … WHERE (shopping/product-search.ts: filteredProducts), so each count here is what
 * GET /user/products would show: every live product matching the same filters, out-of-stock ones
 * included. Products without a live offer have no price, so the price range and the discount
 * group leave them out; sizes count only sizes in stock (the size filter's own rule).
 */

export const CATEGORY_SUGGESTIONS = 6;
export const BRAND_SUGGESTIONS = 5;

/**
 * The options of each filter with their product counts. A group ignores its own filter, so the
 * panel can offer more than one choice: with Nike picked, the Brand group still counts Puma.
 * Categories are the exception: categoryId is the page the shopper is on, so the group lists the
 * product types under it.
 */
export function facetSql(f: ProductSearch): Prisma.Sql {
  const without = (patch: Partial<ProductSearch>) =>
    filteredProducts({ ...f, ...patch });
  const anyPrice = without({ minPrice: undefined, maxPrice: undefined });
  return Prisma.sql`${withOffers(f.nodeIds)}
SELECT 'category' AS facet, p.category_id::text AS value, min(c.name)::text AS label,
       count(*)::int AS count, NULL::numeric AS extra
  ${filteredProducts(f)}
 GROUP BY p.category_id
UNION ALL
SELECT 'gender', p.gender::text, NULL, count(*)::int, NULL
  ${without({ genders: undefined })}
 GROUP BY p.gender
UNION ALL
SELECT 'brand', p.brand_id::text, min(br.name)::text, count(*)::int, NULL
  ${without({ brandIds: undefined })}
 GROUP BY p.brand_id
UNION ALL
SELECT 'size', regexp_replace(upper(o.size), '[^A-Z0-9]', '', 'g'), min(o.size)::text,
       count(DISTINCT o.product_id)::int, min(v.size_sort_order)::numeric
  FROM offer o
  JOIN seller_listings l ON l.id = o.listing_id
  JOIN product_variants v ON v.id = l.product_variant_id
 WHERE o.product_id IN (SELECT p.id ${without({ sizes: undefined })})
 GROUP BY regexp_replace(upper(o.size), '[^A-Z0-9]', '', 'g')
UNION ALL
SELECT 'colour', lower(trim(p.base_colour)), min(trim(p.base_colour))::text, count(*)::int, NULL
  ${without({ colours: undefined })}
 GROUP BY lower(trim(p.base_colour))
UNION ALL
SELECT 'discount', s.step::text, NULL, count(*)::int, NULL
  FROM (SELECT ${DISCOUNT} AS discount ${without({ minDiscount: undefined })}) d
 CROSS JOIN unnest(${DISCOUNT_STEPS}::int[]) AS s(step)
 WHERE d.discount >= s.step
 GROUP BY s.step
UNION ALL
SELECT 'price_min', NULL, NULL, count(*)::int, min(best.selling_price)
  ${anyPrice}
UNION ALL
SELECT 'price_max', NULL, NULL, count(*)::int, max(best.selling_price)
  ${anyPrice}
UNION ALL
SELECT 'total', NULL, NULL, count(*)::int, NULL
  ${filteredProducts(f)}`;
}

/**
 * Product types (one row per gender: "Jeans for Men") and brands whose name contains one of the
 * search words; names starting with a word first, then those with the most products. Gender
 * words in the text ("men") narrow both. With gender words only, the biggest product types of
 * that gender are suggested and no brands.
 * `text` comes from parseSearchText(): terms are LIKE patterns such as "%shirt%".
 */
export function suggestionSql(text: {
  terms: string[];
  genders: Gender[];
}): Prisma.Sql {
  const from = filteredProducts({
    terms: [],
    textGenders: text.genders.length ? text.genders : undefined,
  });
  // "%shirt%" → "shirt%": parseSearchText() escapes the word, so only its first character is a wildcard.
  const prefixes = text.terms.map((t) => t.slice(1));
  const named = (column: Prisma.Sql) =>
    text.terms.length
      ? Prisma.sql`AND ${column} ILIKE ANY(${text.terms}::text[])`
      : Prisma.empty;
  const startsFirst = (column: Prisma.Sql) =>
    text.terms.length
      ? Prisma.sql`bool_or(${column} ILIKE ANY(${prefixes}::text[])) DESC,`
      : Prisma.empty;
  return Prisma.sql`${WITH_OFFERS}
(SELECT 'category' AS kind, p.category_id::text AS id, min(c.name)::text AS name,
        p.gender::text AS gender, count(*)::int AS count
   ${from} ${named(Prisma.sql`c.name`)}
  GROUP BY p.category_id, p.gender
  ORDER BY ${startsFirst(Prisma.sql`c.name`)} count DESC, name
  LIMIT ${CATEGORY_SUGGESTIONS}::int)
UNION ALL
(SELECT 'brand' AS kind, p.brand_id::text AS id, min(br.name)::text AS name,
        NULL::text AS gender, count(*)::int AS count
   ${from} ${text.terms.length ? named(Prisma.sql`br.name`) : Prisma.sql`AND FALSE`}
  GROUP BY p.brand_id
  ORDER BY ${startsFirst(Prisma.sql`br.name`)} count DESC, name
  LIMIT ${BRAND_SUGGESTIONS}::int)`;
}
