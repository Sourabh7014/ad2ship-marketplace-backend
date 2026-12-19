import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';

/**
 * How much each signal counts for "Trending", and how fast it fades: it is worth half after
 * `halfLifeDays` and nothing after `windowDays`. First guesses, to be tuned with real traffic.
 * Every shopper counts once per product and signal, so one person cannot push a product up.
 * A guest is known only by an id their device makes up, so all guests together can add no more than
 * `guestViewCap` to a product: made-up ids cannot carry it past real orders.
 */
export const TRENDING_WEIGHTS = {
  view: 1,
  guestView: 0.5,
  guestViewCap: 20,
  wishlist: 3,
  cart: 5,
  order: 8,
  /** On top of `order`. */
  delivered: 10,
  halfLifeDays: 7,
  windowDays: 30,
} as const;

/** Any number, as long as no other job uses it. */
const LOCK_ID = 7_160_001;

/** Timestamps are stored in UTC without a zone. */
export const UTC_NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

/**
 * Rebuilds product_popularity every ten minutes. One transaction: shoppers see the old scores
 * until it ends. A database lock and the age check let one instance do it, however many run.
 */
@Injectable()
export class PopularityService {
  private readonly logger = new Logger(PopularityService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('*/10 * * * *', { name: 'homepage-popularity' })
  async refresh(): Promise<void> {
    try {
      const products = await this.rebuild();
      if (products !== null)
        this.logger.log(`Trending scores rebuilt for ${products} products.`);
    } catch (err) {
      // The next run tries again; until then the previous scores stay.
      this.logger.error(
        `Trending scores were not rebuilt: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Products scored; null when another instance is doing it or just did. */
  rebuild(): Promise<number | null> {
    return this.prisma.$transaction(
      async (tx) => {
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(${LOCK_ID}::bigint) AS locked`;
        if (!locked) return null;
        const [{ fresh }] = await tx.$queryRaw<{ fresh: boolean }[]>`
          SELECT COALESCE(MAX(computed_at) > ${UTC_NOW} - interval '5 minutes', FALSE) AS fresh
          FROM product_popularity`;
        if (fresh) return null;
        await tx.$executeRaw`DELETE FROM product_popularity`;
        return tx.$executeRaw(scoreSql());
      },
      { timeout: 60_000 },
    );
  }
}

export function scoreSql(w = TRENDING_WEIGHTS): Prisma.Sql {
  const since = Prisma.sql`${UTC_NOW} - ${w.windowDays}::int * interval '1 day'`;
  return Prisma.sql`
    INSERT INTO product_popularity
      (product_id, viewers, wishlist_adds, cart_adds, buyers, delivered_to, score, computed_at)
    SELECT e.product_id,
           COUNT(*) FILTER (WHERE e.kind IN ('VIEW', 'GUEST_VIEW')),
           COUNT(*) FILTER (WHERE e.kind = 'WISHLIST'),
           COUNT(*) FILTER (WHERE e.kind = 'CART'),
           COUNT(*) FILTER (WHERE e.kind = 'ORDER'),
           COUNT(*) FILTER (WHERE e.kind = 'DELIVERED'),
           COALESCE(SUM(e.points) FILTER (WHERE e.kind <> 'GUEST_VIEW'), 0)
             + LEAST(COALESCE(SUM(e.points) FILTER (WHERE e.kind = 'GUEST_VIEW'), 0), ${w.guestViewCap}::float),
           ${UTC_NOW}
    FROM (
      SELECT s.product_id, s.kind,
             s.weight * power(0.5,
               GREATEST(EXTRACT(EPOCH FROM ${UTC_NOW} - s.at), 0) / 86400 / ${w.halfLifeDays}::float) AS points
      FROM (
      SELECT pv.product_id, pv.user_id,
             CASE WHEN pv.user_id IS NULL THEN 'GUEST_VIEW' ELSE 'VIEW' END AS kind,
             CASE WHEN pv.user_id IS NULL THEN ${w.guestView}::float ELSE ${w.view}::float END AS weight,
             pv.last_viewed_at AS at
      FROM product_views pv
      WHERE pv.last_viewed_at > ${since}
      UNION ALL
      SELECT w.catalog_product_id AS product_id, w.user_id, 'WISHLIST' AS kind,
             ${w.wishlist}::float AS weight, MAX(w.created_at) AS at
      FROM wishlist_items w
      WHERE w.created_at > ${since}
      GROUP BY w.catalog_product_id, w.user_id
      UNION ALL
      SELECT v.catalog_product_id, c.user_id, 'CART', ${w.cart}::float, MAX(ci.created_at)
      FROM cart_items ci
      JOIN carts c ON c.id = ci.cart_id
      JOIN seller_listings l ON l.id = ci.seller_listing_id
      JOIN product_variants v ON v.id = l.product_variant_id
      WHERE ci.created_at > ${since}
      GROUP BY v.catalog_product_id, c.user_id
      UNION ALL
      SELECT v.catalog_product_id, o.user_id, k.kind,
             CASE k.kind WHEN 'ORDER' THEN ${w.order}::float ELSE ${w.delivered}::float END,
             MAX(oi.created_at)
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id AND o.status IN ('CONFIRMED', 'COMPLETED')
      JOIN product_variants v ON v.id = oi.product_variant_id
      JOIN (VALUES ('ORDER'), ('DELIVERED')) AS k(kind)
        ON k.kind = 'ORDER' OR oi.status = 'DELIVERED'
      WHERE oi.created_at > ${since} AND oi.status NOT IN ('CANCELLED', 'RETURNED')
      GROUP BY v.catalog_product_id, o.user_id, k.kind
      ) s
      LEFT JOIN users u ON u.id = s.user_id
      WHERE s.user_id IS NULL OR u.status <> 'BLOCKED'
    ) e
    GROUP BY e.product_id`;
}
