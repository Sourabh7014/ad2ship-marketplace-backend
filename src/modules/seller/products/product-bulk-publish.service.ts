import { Injectable, Logger } from '@nestjs/common';
import {
  CatalogStatus,
  ListingStatus,
  Prisma,
  SellerListing,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { ErrorCode, errorText, successText } from '@/common/messages/catalog';
import {
  CATALOG_STATUS_LABEL,
  LISTING_STATUS_LABEL,
} from '@/common/messages/labels';
import { MessageResult } from '@/common/utils/response-builder';
import {
  GoLiveChecks,
  ListingsService,
  caught,
  newGoLiveChecks,
} from '../listings/listings.service';
import { SellerActor } from '../seller-access';
import { BULK_PUBLISH_MAX_FILTER, BulkPublishDto } from './dto/product.dto';
import { matchingProductIds } from './product-groups';
import { ProductsService } from './products.service';

/** What happened to one product or one size. */
export type PublishResult =
  'PUBLISHED' | 'ALREADY_LIVE' | 'BLOCKED' | 'SKIPPED';

export interface SizeOutcome {
  variantId: string;
  size: string;
  variantCode: string;
  listingId: string | null;
  sellerSku: string | null;
  /** SKIPPED = not tried: no listing yet, the product could not go live, or listings were left out. */
  result: PublishResult;
  /** Stable error code of the blocker (frontends switch on it), or null. */
  code: ErrorCode | null;
  message: string | null;
  /** Our team's reason when the listing is blocked. */
  reason: string | null;
}

export interface ProductOutcome {
  productId: string;
  /** null when the product is not yours or not found. */
  title: string | null;
  baseColour: string | null;
  styleGroupCode: string | null;
  result: Exclude<PublishResult, 'SKIPPED'>;
  code: ErrorCode | null;
  message: string | null;
  /** What the product still lacks (PRODUCT_INCOMPLETE), e.g. "at least one image". */
  blockers: string[];
  sizes: SizeOutcome[];
}

export type Tally = Record<PublishResult, number>;

/**
 * COMPLETE: something went live and nothing was blocked. PARTIAL: some went live, some blocked.
 * NOTHING_PUBLISHED: only blockers. NOTHING_TO_DO: everything was already live (or skipped).
 */
export type BulkOutcome =
  'COMPLETE' | 'PARTIAL' | 'NOTHING_PUBLISHED' | 'NOTHING_TO_DO';

export interface BulkPublishResult {
  outcome: BulkOutcome;
  /** Products by result. */
  products: Tally;
  /** Your existing listings by result. */
  listings: Tally;
  /** Sizes with no listing (no SKU / price yet), so nothing to publish for them. */
  sizesWithoutListing: number;
  items: ProductOutcome[];
}

const productInclude = (sellerId: string) =>
  ({
    variants: {
      orderBy: [{ sizeSortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { listings: { where: { sellerId, deletedAt: null } } },
    },
  }) satisfies Prisma.CatalogProductInclude;

type ProductRow = Prisma.CatalogProductGetPayload<{
  include: ReturnType<typeof productInclude>;
}>;
type VariantRow = ProductRow['variants'][number];

const tally = (): Tally => ({
  PUBLISHED: 0,
  ALREADY_LIVE: 0,
  BLOCKED: 0,
  SKIPPED: 0,
});

const explain = (error: AppError) => ({
  code: error.code,
  message: error.message,
  blockers: Array.isArray(error.details?.blockers)
    ? (error.details.blockers as string[])
    : [],
});

const sizeOutcome = (
  variant: VariantRow,
  result: PublishResult,
  code: ErrorCode | null = null,
  error?: AppError,
): SizeOutcome => {
  const listing = variant.listings[0] ?? null;
  return {
    variantId: variant.id,
    size: variant.size,
    variantCode: variant.variantCode,
    listingId: listing?.id ?? null,
    sellerSku: listing?.sellerSku ?? null,
    result,
    code: error?.code ?? code,
    message: error?.message ?? (code ? errorText(code) : null),
    reason:
      listing?.listingStatus === ListingStatus.BLOCKED
        ? listing.blockedReason
        : null,
  };
};

/**
 * Publishes several of the seller's products and their listings at once (POST
 * /seller/products/bulk-publish), with exactly the checks of the one-by-one routes:
 * ProductsService.assertCanGoLive for a product, ListingsService.goLiveBlocker for a listing.
 *
 * - Ownership comes from the login: only the seller's own, not deleted products are touched;
 *   any other id answers PRODUCT_NOT_FOUND (it does not reveal whose product it is).
 * - Partial success is normal: every product and size reports PUBLISHED, ALREADY_LIVE, BLOCKED
 *   (with the exact code, message and missing details) or SKIPPED.
 * - Each product and its listings change in one short transaction, every update only from the
 *   status that was checked (as the single routes do), so a repeated or concurrent request
 *   reports ALREADY_LIVE instead of changing anything twice.
 * - Bounded: at most 100 selected or 200 filtered products, processed one product at a time.
 */
@Injectable()
export class ProductBulkPublishService {
  private readonly logger = new Logger(ProductBulkPublishService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly listings: ListingsService,
  ) {}

  async publish(
    actor: SellerActor,
    dto: BulkPublishDto,
  ): Promise<MessageResult<BulkPublishResult>> {
    const { sellerId } = actor;
    const ids = await this.scope(sellerId, dto);
    const includeListings = dto.includeListings ?? true;

    const rows = ids.length
      ? await this.prisma.catalogProduct.findMany({
          where: {
            id: { in: ids },
            createdBySellerId: sellerId,
            deletedAt: null,
          },
          include: productInclude(sellerId),
        })
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const checks = newGoLiveChecks();

    const items: ProductOutcome[] = [];
    for (const id of ids) {
      const product = byId.get(id);
      items.push(
        product
          ? await this.publishOne(sellerId, product, includeListings, checks)
          : {
              productId: id,
              title: null,
              baseColour: null,
              styleGroupCode: null,
              result: 'BLOCKED',
              code: 'PRODUCT_NOT_FOUND',
              message: errorText('PRODUCT_NOT_FOUND'),
              blockers: [],
              sizes: [],
            },
      );
    }

    const products = tally();
    const listings = tally();
    let sizesWithoutListing = 0;
    for (const item of items) {
      products[item.result]++;
      for (const size of item.sizes)
        if (size.listingId) listings[size.result]++;
        else sizesWithoutListing++;
    }
    const published = products.PUBLISHED + listings.PUBLISHED;
    const blocked = products.BLOCKED + listings.BLOCKED;
    const outcome: BulkOutcome = blocked
      ? published
        ? 'PARTIAL'
        : 'NOTHING_PUBLISHED'
      : published
        ? 'COMPLETE'
        : 'NOTHING_TO_DO';
    return {
      message: successText('BULK_PUBLISHED', {
        products: products.PUBLISHED,
        listings: listings.PUBLISHED,
        blocked,
      }),
      data: { outcome, products, listings, sizesWithoutListing, items },
    };
  }

  /** The product ids to publish, in order. FILTER is refused rather than cut short. */
  private async scope(
    sellerId: string,
    dto: BulkPublishDto,
  ): Promise<string[]> {
    if (dto.scope === 'SELECTED') {
      const ids = [...new Set(dto.productIds ?? [])];
      if (!ids.length)
        throw new AppError('BULK_PUBLISH_NOTHING_SELECTED', {
          field: 'productIds',
        });
      return ids;
    }
    if (dto.expectedGroupCount === undefined)
      throw new AppError('BULK_PUBLISH_EXPECTED_COUNT', {
        field: 'expectedGroupCount',
      });
    const f = dto.filter ?? {};
    const match = await matchingProductIds(
      this.prisma,
      {
        status: f.status,
        categoryId: f.categoryId,
        brandId: f.brandId,
        gender: f.gender,
        search: f.search,
        // Always the signed-in seller, whatever the request says.
        sellerId,
      },
      BULK_PUBLISH_MAX_FILTER,
    );
    if (match.truncated)
      throw new AppError('BULK_PUBLISH_TOO_MANY', {
        params: { max: BULK_PUBLISH_MAX_FILTER },
      });
    if (match.groups !== dto.expectedGroupCount)
      throw new AppError('BULK_SCOPE_CHANGED', {
        params: { groups: match.groups, expected: dto.expectedGroupCount },
        details: { groups: match.groups, products: match.productIds.length },
      });
    return match.productIds;
  }

  private async publishOne(
    sellerId: string,
    product: ProductRow,
    includeListings: boolean,
    checks: GoLiveChecks,
  ): Promise<ProductOutcome> {
    const base = {
      productId: product.id,
      title: product.title,
      baseColour: product.baseColour,
      styleGroupCode: product.styleGroupCode,
    };
    /** The product cannot go live, so none of its listings can: they are not tried. */
    const notLive = (v: VariantRow) =>
      sizeOutcome(
        v,
        'SKIPPED',
        v.listings[0] ? 'LISTING_PRODUCT_NOT_LIVE' : 'LISTING_MISSING',
      );
    const blockedProduct = (error: AppError): ProductOutcome => ({
      ...base,
      result: 'BLOCKED',
      ...explain(error),
      sizes: product.variants.map(notLive),
    });

    // 1. The product, with the checks of POST products/:id/status { ACTIVE }.
    const wasLive = product.catalogStatus === CatalogStatus.ACTIVE;
    if (product.catalogStatus === CatalogStatus.ARCHIVED)
      return blockedProduct(
        new AppError('PRODUCT_STATUS_NOT_ALLOWED', {
          params: { status: CATALOG_STATUS_LABEL[product.catalogStatus] },
        }),
      );
    if (!wasLive) {
      const error = await caught(
        this.products.assertCanGoLive(sellerId, product),
      );
      if (error) return blockedProduct(error);
    }

    // 2. Each size: what its listing needs, as if the product were live already.
    const asLive = { ...product, catalogStatus: CatalogStatus.ACTIVE };
    const sizes: SizeOutcome[] = [];
    const toActivate: {
      index: number;
      listing: SellerListing;
      variant: VariantRow;
    }[] = [];
    for (const variant of product.variants) {
      const listing = variant.listings[0];
      if (!listing) {
        sizes.push(sizeOutcome(variant, 'SKIPPED', 'LISTING_MISSING'));
        continue;
      }
      if (!includeListings) {
        sizes.push(sizeOutcome(variant, 'SKIPPED'));
        continue;
      }
      switch (listing.listingStatus) {
        case ListingStatus.ACTIVE:
          sizes.push(sizeOutcome(variant, 'ALREADY_LIVE'));
          continue;
        case ListingStatus.BLOCKED:
          sizes.push(sizeOutcome(variant, 'BLOCKED', 'LISTING_BLOCKED'));
          continue;
        case ListingStatus.ARCHIVED:
          sizes.push(
            sizeOutcome(
              variant,
              'SKIPPED',
              null,
              new AppError('LISTING_STATUS_NOT_ALLOWED', {
                params: { status: LISTING_STATUS_LABEL[listing.listingStatus] },
              }),
            ),
          );
          continue;
      }
      const error = await this.listings.goLiveBlocker(
        sellerId,
        listing,
        variant,
        asLive,
        checks,
      );
      if (error) {
        sizes.push(sizeOutcome(variant, 'BLOCKED', null, error));
        continue;
      }
      toActivate.push({ index: sizes.length, listing, variant });
      sizes.push(sizeOutcome(variant, 'SKIPPED')); // filled in after the write
    }

    if (wasLive && !toActivate.length)
      return {
        ...base,
        result: 'ALREADY_LIVE',
        code: null,
        message: null,
        blockers: [],
        sizes,
      };

    // 3. Write: the product and its listings together, each only from the checked status.
    let productResult: 'PUBLISHED' | 'ALREADY_LIVE' = 'ALREADY_LIVE';
    let listingResults: ('PUBLISHED' | 'ALREADY_LIVE' | 'STATUS_CHANGED')[] =
      [];
    try {
      ({ productResult, listingResults } = await this.prisma.$transaction(
        async (tx) => {
          let moved: 'PUBLISHED' | 'ALREADY_LIVE' = 'ALREADY_LIVE';
          if (!wasLive) {
            if (
              await this.products.moveStatus(tx, product, CatalogStatus.ACTIVE)
            )
              moved = 'PUBLISHED';
            else {
              // Someone changed it meanwhile: fine if it is live now, otherwise stop here.
              const now = await tx.catalogProduct.findFirst({
                where: { id: product.id, deletedAt: null },
                select: { catalogStatus: true },
              });
              if (now?.catalogStatus !== CatalogStatus.ACTIVE)
                throw new AppError('STATUS_CHANGED');
            }
          }
          const results: ('PUBLISHED' | 'ALREADY_LIVE' | 'STATUS_CHANGED')[] =
            [];
          for (const { listing } of toActivate) {
            const { count } = await tx.sellerListing.updateMany({
              where: {
                id: listing.id,
                sellerId,
                deletedAt: null,
                listingStatus: {
                  in: [ListingStatus.DRAFT, ListingStatus.PAUSED],
                },
              },
              data: { listingStatus: ListingStatus.ACTIVE },
            });
            if (count) {
              results.push('PUBLISHED');
              continue;
            }
            const now = await tx.sellerListing.findFirst({
              where: { id: listing.id, sellerId, deletedAt: null },
              select: { listingStatus: true },
            });
            results.push(
              now?.listingStatus === ListingStatus.ACTIVE
                ? 'ALREADY_LIVE'
                : 'STATUS_CHANGED',
            );
          }
          return { productResult: moved, listingResults: results };
        },
        { timeout: 15_000 },
      ));
    } catch (error) {
      const known = error instanceof AppError;
      if (!known)
        this.logger.error(
          `Bulk publish could not save product ${product.id}`,
          error instanceof Error ? error.stack : undefined,
        );
      // Nothing of this product was saved.
      const reason = known ? error : new AppError('REQUEST_FAILED');
      if (!wasLive) {
        for (const { index, variant } of toActivate)
          sizes[index] = notLive(variant);
        return { ...base, result: 'BLOCKED', ...explain(reason), sizes };
      }
      for (const { index, variant } of toActivate)
        sizes[index] = sizeOutcome(variant, 'BLOCKED', null, reason);
      return {
        ...base,
        result: 'ALREADY_LIVE',
        code: null,
        message: null,
        blockers: [],
        sizes,
      };
    }

    toActivate.forEach(({ index, variant }, i) => {
      const r = listingResults[i];
      sizes[index] =
        r === 'STATUS_CHANGED'
          ? sizeOutcome(variant, 'BLOCKED', 'STATUS_CHANGED')
          : sizeOutcome(variant, r);
    });
    return {
      ...base,
      result: productResult,
      code: null,
      message: null,
      blockers: [],
      sizes,
    };
  }
}
