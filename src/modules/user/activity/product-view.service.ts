import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CatalogStatus, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { newId } from '@/common/utils/ids';
import type { PaginationMeta } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { deliveryScope } from '../shopping/delivery';
import { UserProductService } from '../shopping/product.service';
import { ProductTileView, isProductLive } from '../shopping/shop-rules';
import { RecentlyViewedQueryDto } from './activity.dto';
import type { Shopper } from './shopper.guard';

/** Older views are deleted every night. */
export const VIEW_RETENTION_DAYS = 90;
/** "Recently viewed" goes back this many products. */
export const MAX_RECENT = 50;
const DEFAULT_PAGE_SIZE = 20;

/** Timestamps are stored in UTC without a zone. */
const CLOCK = Prisma.sql`(clock_timestamp() AT TIME ZONE 'UTC')`;

/** The rows of a shopper; null when there is nothing to know them by. */
function ownViews({ userId, visitorId }: Shopper) {
  if (userId) return { userId };
  return visitorId ? { visitorId } : null;
}

/**
 * Product page views. One row per shopper and product (product_views), for customers by account
 * and for guests by device. When a guest logs in, the views of the device move to the account.
 */
@Injectable()
export class ProductViewService {
  private readonly logger = new Logger(ProductViewService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly products: UserProductService,
  ) {}

  /** A reload within a minute is the same view. */
  async record(shopper: Shopper, productId: string): Promise<void> {
    const viewer = shopper.userId ?? shopper.visitorId;
    if (!viewer) throw new AppError('VISITOR_ID_INVALID');
    const product = await this.prisma.catalogProduct.findUnique({
      where: { id: productId },
      select: { catalogStatus: true, deletedAt: true },
    });
    if (!product || !isProductLive(product))
      throw new AppError('PRODUCT_UNAVAILABLE');

    await this.claim(shopper);
    const column = shopper.userId
      ? Prisma.sql`user_id`
      : Prisma.sql`visitor_id`;
    await this.prisma.$executeRaw`
      INSERT INTO product_views AS pv
        (id, ${column}, product_id, view_count, first_viewed_at, last_viewed_at)
      VALUES (${newId()}::uuid, ${viewer}::uuid, ${productId}::uuid, 1, ${CLOCK}, ${CLOCK})
      ON CONFLICT (${column}, product_id) DO UPDATE SET
        view_count = pv.view_count
          + CASE WHEN pv.last_viewed_at < ${CLOCK} - interval '1 minute' THEN 1 ELSE 0 END,
        last_viewed_at = EXCLUDED.last_viewed_at`;
  }

  /**
   * Last viewed first. Products that were taken down are left out; sold-out ones stay, as the
   * shopper may be looking for them (not with SAME_DAY, which shows only what can come today).
   */
  async recent(
    shopper: Shopper,
    query: RecentlyViewedQueryDto,
  ): Promise<{ data: ProductTileView[]; meta: PaginationMeta }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const scope = await deliveryScope(this.prisma, query);
    await this.claim(shopper);
    const own = ownViews(shopper);
    const views = own
      ? await this.prisma.productView.findMany({
          where: {
            ...own,
            productId: { not: query.excludeProductId },
            product: { deletedAt: null, catalogStatus: CatalogStatus.ACTIVE },
          },
          orderBy: [{ lastViewedAt: 'desc' }, { id: 'desc' }],
          take: MAX_RECENT,
          select: { productId: true },
        })
      : [];
    const tiles = await this.products.tiles(
      views.map((v) => v.productId),
      scope.nodeIds,
    );
    const shown = scope.inStock ? tiles.filter((t) => t.inStock) : tiles;
    return {
      data: shown.slice((page - 1) * limit, page * limit),
      meta: {
        total_pages: Math.ceil(shown.length / limit),
        total_items: shown.length,
        current_page: page,
        per_page: limit,
      },
    };
  }

  /** Forgets one product, or everything. Nothing to forget is not an error. */
  async forget(shopper: Shopper, productId?: string): Promise<void> {
    await this.claim(shopper);
    const own = ownViews(shopper);
    if (own)
      await this.prisma.productView.deleteMany({
        where: { ...own, productId },
      });
  }

  /** A customer on a device with views from before the login: they become the customer's. */
  async claim({ userId, visitorId }: Shopper): Promise<void> {
    if (!userId || !visitorId) return;
    await this.prisma.$executeRaw`
      WITH guest AS (
        DELETE FROM product_views WHERE visitor_id = ${visitorId}::uuid
        RETURNING product_id, view_count, first_viewed_at, last_viewed_at
      )
      INSERT INTO product_views AS pv
        (id, user_id, product_id, view_count, first_viewed_at, last_viewed_at)
      SELECT gen_random_uuid(), ${userId}::uuid, g.product_id, g.view_count, g.first_viewed_at, g.last_viewed_at
      FROM guest g
      ON CONFLICT (user_id, product_id) DO UPDATE SET
        view_count = pv.view_count + EXCLUDED.view_count,
        first_viewed_at = LEAST(pv.first_viewed_at, EXCLUDED.first_viewed_at),
        last_viewed_at = GREATEST(pv.last_viewed_at, EXCLUDED.last_viewed_at)`;
  }

  /** Running on several servers does no harm: the others find nothing left to delete. */
  @Cron('30 3 * * *', { name: 'product-view-retention' })
  async deleteOld(now = new Date()): Promise<void> {
    const before = new Date(now.getTime() - VIEW_RETENTION_DAYS * 86_400_000);
    try {
      const { count } = await this.prisma.productView.deleteMany({
        where: { lastViewedAt: { lt: before } },
      });
      if (count) this.logger.log(`${count} old product views deleted.`);
    } catch (err) {
      // The next night tries again.
      this.logger.error(
        `Old product views were not deleted: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
