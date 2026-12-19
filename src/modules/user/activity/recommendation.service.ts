import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PaginationMeta } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { TRENDING } from '@/modules/homepage/collection-sql';
import { LIVE_CATALOG } from '@/modules/homepage/content-rules';
import { UTC_NOW } from '@/modules/homepage/popularity.service';
import { deliveryScope } from '../shopping/delivery';
import { UserProductService } from '../shopping/product.service';
import type { ProductTileView } from '../shopping/shop-rules';
import { RecommendationsQueryDto } from './activity.dto';
import {
  ProductViewService,
  VIEW_RETENTION_DAYS,
} from './product-view.service';
import type { Shopper } from './shopper.guard';
import { Signal, productIds, tasteOf, tasteOrder } from './taste';

/** PERSONAL: from what this shopper did. TRENDING: nothing is known yet, so what is popular. */
export const RECOMMENDATION_BASES = ['PERSONAL', 'TRENDING'] as const;
export type RecommendationBasis = (typeof RECOMMENDATION_BASES)[number];

const DEFAULT_PAGE_SIZE = 20;
/** The latest of each kind; older ones hardly count any more. */
const MAX_SIGNALS = 100;

/**
 * "Recommended for you": products in stock, ordered by how well they fit what the shopper viewed,
 * saved, put in the cart and bought (taste.ts). What is in the cart or was bought is left out, what
 * was already looked at comes last, so the list is never empty while there is something to sell.
 */
@Injectable()
export class RecommendationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: UserProductService,
    private readonly views: ProductViewService,
  ) {}

  async list(
    shopper: Shopper,
    query: RecommendationsQueryDto,
  ): Promise<{
    basis: RecommendationBasis;
    data: ProductTileView[];
    meta: PaginationMeta;
  }> {
    const scope = await deliveryScope(this.prisma, query);
    await this.views.claim(shopper);
    const signals = await this.signals(shopper);
    const taste = tasteOf(signals, new Date());
    const owned = productIds(signals, 'CART', 'ORDER');
    const found = await this.products.page(
      {
        terms: [],
        nodeIds: scope.nodeIds,
        inStock: true,
        extra: [
          LIVE_CATALOG,
          ...(owned.length ? [Prisma.sql`p.id <> ALL(${owned}::uuid[])`] : []),
        ],
      },
      { page: query.page ?? 1, limit: query.limit ?? DEFAULT_PAGE_SIZE },
      taste ? tasteOrder(taste) : TRENDING.order,
    );
    return { basis: taste ? 'PERSONAL' : 'TRENDING', ...found };
  }

  private async signals(shopper: Shopper): Promise<Signal[]> {
    if (!shopper.userId && !shopper.visitorId) return [];
    return this.prisma.$queryRaw<Signal[]>(signalSql(shopper));
  }
}

/** A guest has views only: wishlist, cart and orders need a login. */
export function signalSql({ userId, visitorId }: Shopper): Prisma.Sql {
  const viewer = userId
    ? Prisma.sql`user_id = ${userId}::uuid`
    : Prisma.sql`visitor_id = ${visitorId}::uuid`;
  const since = Prisma.sql`${UTC_NOW} - ${VIEW_RETENTION_DAYS}::int * interval '1 day'`;
  const parts = [
    Prisma.sql`(SELECT product_id, 'VIEW' AS kind, view_count AS times, last_viewed_at AS at
      FROM product_views WHERE ${viewer} AND last_viewed_at > ${since}
      ORDER BY last_viewed_at DESC LIMIT ${MAX_SIGNALS}::int)`,
  ];
  if (userId)
    parts.push(
      Prisma.sql`(SELECT catalog_product_id, 'WISHLIST', 1, created_at
        FROM wishlist_items WHERE user_id = ${userId}::uuid AND created_at > ${since}
        ORDER BY created_at DESC LIMIT ${MAX_SIGNALS}::int)`,
      Prisma.sql`(SELECT v.catalog_product_id, 'CART', 1, MAX(ci.created_at)
        FROM carts ct
        JOIN cart_items ci ON ci.cart_id = ct.id
        JOIN seller_listings l ON l.id = ci.seller_listing_id
        JOIN product_variants v ON v.id = l.product_variant_id
        WHERE ct.user_id = ${userId}::uuid
        GROUP BY v.catalog_product_id)`,
      Prisma.sql`(SELECT v.catalog_product_id, 'ORDER', 1, MAX(oi.created_at)
        FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        JOIN product_variants v ON v.id = oi.product_variant_id
        WHERE o.user_id = ${userId}::uuid AND o.status IN ('CONFIRMED', 'COMPLETED')
          AND oi.status NOT IN ('CANCELLED', 'RETURNED') AND oi.created_at > ${since}
        GROUP BY v.catalog_product_id
        ORDER BY 4 DESC LIMIT ${MAX_SIGNALS}::int)`,
    );
  return Prisma.sql`
    SELECT p.id AS "productId", p.category_id AS "categoryId", c.parent_id AS "familyId",
           p.brand_id AS "brandId", p.gender::text AS gender, e.kind, e.times, e.at
    FROM (${Prisma.join(parts, ' UNION ALL ')}) e
    JOIN catalog_products p ON p.id = e.product_id
    JOIN categories c ON c.id = p.category_id`;
}
