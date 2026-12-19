import { Prisma } from '@prisma/client';
import {
  DISCOUNT,
  ProductSearch,
  filteredProducts,
  withOffers,
} from '@/modules/user/shopping/product-search';

/**
 * Everything a homepage needs to know about products, in one statement: how many each tile and
 * price card holds, its lowest price and best discount, and the ids of each product rail. The
 * offers are worked out once (the CTEs of product-search.ts) and every part reads them.
 */

/** Count, lowest price, best discount and one product of a set. */
export interface StatRequest {
  kind: 'STAT';
  ref: string;
  where: ProductSearch;
}

/** The first products of a set, in order. */
export interface ListRequest {
  kind: 'LIST';
  ref: string;
  where: ProductSearch;
  order: Prisma.Sql;
  limit: number;
}

/** The categories with the most recent activity. */
export interface CategoryRequest {
  kind: 'CATEGORIES';
  ref: string;
  where: ProductSearch;
  limit: number;
}

export type HomeRequest = StatRequest | ListRequest | CategoryRequest;

export interface HomeRow {
  ref: string;
  /** Product (LIST) or category (CATEGORIES); null for a STAT. */
  id: string | null;
  /** 0 for a STAT, otherwise the place in the list from 1. */
  pos: number;
  count: number | null;
  min_price: Prisma.Decimal | null;
  max_discount: number | null;
  /** A product to take a picture from. */
  sample: string | null;
}

const STATS = Prisma.sql`COUNT(*)::int AS count, MIN(best.selling_price) AS min_price,
  MAX(${DISCOUNT})::int AS max_discount,
  (array_agg(p.id ORDER BY p.first_published_at DESC NULLS LAST, p.id DESC))[1] AS sample`;

const SCORE = Prisma.sql`(SELECT pp.score FROM product_popularity pp WHERE pp.product_id = p.id)`;

function part(r: HomeRequest): Prisma.Sql {
  const from = filteredProducts(r.where);
  switch (r.kind) {
    case 'STAT':
      return Prisma.sql`(SELECT ${r.ref}::text AS ref, NULL::uuid AS id, 0 AS pos, ${STATS} ${from})`;
    case 'LIST':
      return Prisma.sql`(SELECT ${r.ref}::text AS ref, q.id, q.pos, NULL::int AS count,
          NULL::numeric AS min_price, NULL::int AS max_discount, NULL::uuid AS sample
        FROM (SELECT p.id, (row_number() OVER (ORDER BY ${r.order}))::int AS pos ${from}) q
        WHERE q.pos <= ${r.limit}::int)`;
    case 'CATEGORIES':
      // The average of a category's five best products, so a big catalog alone does not win.
      return Prisma.sql`(SELECT ${r.ref}::text AS ref, q.id, q.pos, q.count, q.min_price,
          q.max_discount, q.sample
        FROM (
          SELECT g.*, (row_number() OVER (ORDER BY
            (SELECT COALESCE(SUM(s), 0) / 5 FROM unnest(g.scores[1:5]) s) DESC, g.count DESC, g.id
          ))::int AS pos
          FROM (
            SELECT p.category_id AS id, ${STATS},
                   array_agg(${SCORE} ORDER BY ${SCORE} DESC NULLS LAST) AS scores
            ${from} GROUP BY p.category_id
          ) g
        ) q
        WHERE q.pos <= ${r.limit}::int)`;
  }
}

/** `nodeIds`: sell only from these warehouses (same-day delivery). */
export function homeSql(
  requests: HomeRequest[],
  nodeIds?: string[],
): Prisma.Sql {
  return Prisma.sql`${withOffers(nodeIds)}
    ${Prisma.join(requests.map(part), ' UNION ALL ')}`;
}
