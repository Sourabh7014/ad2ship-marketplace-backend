import { Injectable } from '@nestjs/common';
import {
  CatalogProduct,
  CatalogStatus,
  ListingStatus,
  Prisma,
  SellerAccountStatus,
  SellerListing,
  SellerOnboardingStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { LISTING_STATUS_LABEL } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult, PaginationMeta } from '@/common/utils/response-builder';
import { CatalogAccessService } from '../catalog-access/catalog-access.service';
import { isValidPrice, retiredSku } from '../products/catalog-rules';
import { SellerActor } from '../seller-access';
import {
  CreateListingsDto,
  ListingItemDto,
  ListingListQueryDto,
  UpdateListingDto,
} from './listings.dto';

export const listingInclude = {
  productVariant: {
    include: {
      catalogProduct: {
        select: {
          id: true,
          title: true,
          baseColour: true,
          catalogStatus: true,
          brand: { select: { id: true, name: true } },
          media: {
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            take: 1,
          },
        },
      },
    },
  },
  inventory: {
    include: { warehouse: { select: { id: true, name: true, code: true } } },
  },
} satisfies Prisma.SellerListingInclude;

export type ListingRow = Prisma.SellerListingGetPayload<{
  include: typeof listingInclude;
}>;

/** Answers of the seller and brand / category checks, shared by the listings of one bulk run. */
export interface GoLiveChecks {
  seller?: Promise<AppError | null>;
  access: Map<string, Promise<AppError | null>>;
}

export const newGoLiveChecks = (): GoLiveChecks => ({ access: new Map() });

/** The AppError a check throws, as a value (other errors still throw). */
export async function caught(
  check: Promise<unknown>,
): Promise<AppError | null> {
  try {
    await check;
    return null;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
}

/** A product with the listings (sizes) of it that match a filter. */
export interface ListedProduct {
  id: string;
  listings: ListingRow[];
}

/**
 * Listings grouped by product. A listing is one size, so there are more listings than products:
 * pages and `meta.total_items` count products here, `listingCount` the listings. Newest product
 * first; with a filter, a product shows only the sizes that match it.
 */
export async function pageListingsByProduct(
  prisma: Pick<PrismaService, 'catalogProduct' | 'sellerListing'>,
  where: Prisma.SellerListingWhereInput,
  pagination: { page?: number; limit?: number },
): Promise<{
  data: ListedProduct[];
  meta: PaginationMeta;
  listingCount: number;
}> {
  const [products, listingCount] = await Promise.all([
    paginate<{ id: string }>(
      prisma.catalogProduct,
      {
        where: { variants: { some: { listings: { some: where } } } },
        select: { id: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: pagination.page, per_page: pagination.limit ?? 20 },
    ),
    prisma.sellerListing.count({ where }),
  ]);
  const ids = products.data.map((p) => p.id);
  const rows: ListingRow[] = ids.length
    ? await prisma.sellerListing.findMany({
        where: {
          AND: [where, { productVariant: { catalogProductId: { in: ids } } }],
        },
        include: listingInclude,
        orderBy: [{ productVariant: { sizeSortOrder: 'asc' } }, { id: 'asc' }],
      })
    : [];
  return {
    data: ids.flatMap((id) => {
      const listings = rows.filter(
        (r) => r.productVariant.catalogProductId === id,
      );
      return listings.length ? [{ id, listings }] : [];
    }),
    meta: products.meta,
    listingCount,
  };
}

/**
 * A seller's offers (price per size). The price rule 0 < selling price ≤ MRP is only a comment in
 * the schema, so it is enforced here. A listing goes live only when the seller is approved, the
 * product is ACTIVE, the size is on, and the seller may still sell the brand. When its product
 * goes back to DRAFT the listing keeps its status, so buyer-facing queries must also check
 * that the product is ACTIVE.
 */
@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CatalogAccessService,
  ) {}

  list(sellerId: string, query: ListingListQueryDto) {
    return paginate<ListingRow>(
      this.prisma.sellerListing,
      {
        where: this.listWhere(sellerId, query),
        include: listingInclude,
        orderBy: [{ updatedAt: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /**
   * The same listings and filters, grouped by product (GET listings/by-product): pages and
   * `meta.total_items` count products, `listingCount` the listings (sizes).
   */
  listByProduct(sellerId: string, query: ListingListQueryDto) {
    return pageListingsByProduct(this.prisma, this.listWhere(sellerId, query), {
      page: query.page,
      limit: query.limit,
    });
  }

  private listWhere(
    sellerId: string,
    query: ListingListQueryDto,
  ): Prisma.SellerListingWhereInput {
    const where: Prisma.SellerListingWhereInput = {
      sellerId,
      deletedAt: null,
      listingStatus: query.status,
      productVariantId: query.productVariantId,
    };
    if (query.productId)
      where.productVariant = { catalogProductId: query.productId };
    if (query.q) {
      const q = query.q;
      where.OR = [
        { sellerSku: { contains: q, mode: 'insensitive' } },
        {
          productVariant: {
            catalogProduct: { title: { contains: q, mode: 'insensitive' } },
          },
        },
        { productVariant: { variantCode: q.toUpperCase() } },
      ];
    }
    return where;
  }

  /** One listing, or `items` for several sizes at once. All are checked before any is saved. */
  async create(
    actor: SellerActor,
    dto: CreateListingsDto,
  ): Promise<MessageResult<ListingRow[]>> {
    const { sellerId } = actor;
    const bulk = Boolean(dto.items?.length);
    const items: ListingItemDto[] = bulk
      ? dto.items!
      : dto.productVariantId
        ? [
            {
              productVariantId: dto.productVariantId,
              sellerSku: dto.sellerSku!,
              mrp: dto.mrp!,
              sellingPrice: dto.sellingPrice!,
            },
          ]
        : [];
    if (!items.length)
      throw new AppError('LISTING_ITEMS_REQUIRED', {
        field: 'productVariantId',
      });
    const at = (i: number, field: string) =>
      bulk ? `items.${i}.${field}` : field;

    const seenVariants = new Set<string>();
    const seenSkus = new Set<string>();
    for (const [i, item] of items.entries()) {
      if (!bulk) {
        const missing = (['sellerSku', 'mrp', 'sellingPrice'] as const).find(
          (f) => item[f] === undefined || item[f] === null,
        );
        if (missing)
          throw new AppError('LISTING_ITEMS_REQUIRED', { field: missing });
      }
      if (!isValidPrice(item.mrp, item.sellingPrice))
        throw new AppError('PRICE_INVALID', { field: at(i, 'sellingPrice') });
      if (seenVariants.has(item.productVariantId))
        throw new AppError('LISTING_VARIANT_REPEATED', {
          field: at(i, 'productVariantId'),
        });
      if (seenSkus.has(item.sellerSku))
        throw new AppError('SELLER_SKU_REPEATED', {
          params: { sku: item.sellerSku },
          field: at(i, 'sellerSku'),
        });
      seenVariants.add(item.productVariantId);
      seenSkus.add(item.sellerSku);
    }

    const variantIds = [...seenVariants];
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: { catalogProduct: true },
    });
    const variantById = new Map(variants.map((v) => [v.id, v]));
    for (const [i, item] of items.entries()) {
      const field = at(i, 'productVariantId');
      const variant = variantById.get(item.productVariantId);
      if (!variant) throw new AppError('VARIANT_NOT_FOUND', { field });
      if (!variant.isActive) throw new AppError('VARIANT_INACTIVE', { field });
      const product = variant.catalogProduct;
      const listable =
        !product.deletedAt &&
        product.catalogStatus !== CatalogStatus.ARCHIVED &&
        (product.createdBySellerId === sellerId ||
          product.catalogStatus === CatalogStatus.ACTIVE);
      if (!listable) throw new AppError('PRODUCT_NOT_LISTABLE', { field });
    }

    // Brand authorisation is what stops counterfeit listings on someone else's product.
    const products = [
      ...new Map(
        variants.map((v) => [v.catalogProductId, v.catalogProduct]),
      ).values(),
    ];
    for (const brandId of new Set(products.map((p) => p.brandId)))
      await this.access.assertBrandSellable(
        sellerId,
        brandId,
        'productVariantId',
      );
    for (const categoryId of new Set(products.map((p) => p.categoryId)))
      await this.access.assertCategorySellable(
        sellerId,
        categoryId,
        'productVariantId',
      );

    // One listing per (seller, size): a deleted one is brought back instead of inserting a duplicate.
    const existing = await this.prisma.sellerListing.findMany({
      where: { sellerId, productVariantId: { in: variantIds } },
    });
    const existingByVariant = new Map(
      existing.map((l) => [l.productVariantId, l]),
    );
    for (const [i, item] of items.entries()) {
      const current = existingByVariant.get(item.productVariantId);
      if (!current) continue;
      const field = at(i, 'productVariantId');
      if (!current.deletedAt)
        throw new AppError('LISTING_EXISTS', {
          params: { size: variantById.get(item.productVariantId)!.size },
          field,
        });
      if (current.blockedReason)
        throw new AppError('LISTING_BLOCKED', { field });
    }

    const skuOwners = await this.prisma.sellerListing.findMany({
      where: { sellerId, sellerSku: { in: [...seenSkus] } },
      select: { sellerSku: true, productVariantId: true },
    });
    for (const [i, item] of items.entries()) {
      const owner = skuOwners.find((o) => o.sellerSku === item.sellerSku);
      if (owner && owner.productVariantId !== item.productVariantId)
        throw new AppError('SELLER_SKU_IN_USE', {
          params: { sku: item.sellerSku },
          field: at(i, 'sellerSku'),
        });
    }

    const ids = await this.prisma.$transaction(async (tx) => {
      const saved: string[] = [];
      for (const item of items) {
        const data = {
          sellerSku: item.sellerSku,
          mrp: item.mrp,
          sellingPrice: item.sellingPrice,
          listingStatus: ListingStatus.DRAFT,
        };
        const revived = existingByVariant.get(item.productVariantId);
        const row = revived
          ? await tx.sellerListing.update({
              where: { id: revived.id },
              data: { ...data, deletedAt: null },
            })
          : await tx.sellerListing.create({
              data: {
                ...data,
                sellerId,
                productVariantId: item.productVariantId,
              },
            });
        saved.push(row.id);
      }
      return saved;
    });

    const rows = await this.prisma.sellerListing.findMany({
      where: { id: { in: ids } },
      include: listingInclude,
    });
    return {
      message: successText('LISTINGS_CREATED', { count: rows.length }),
      data: ids.map((id) => rows.find((r) => r.id === id)!),
    };
  }

  async update(actor: SellerActor, id: string, dto: UpdateListingDto) {
    const { sellerId } = actor;
    const listing = await this.ownListing(sellerId, id);
    if (listing.listingStatus === ListingStatus.ARCHIVED)
      throw this.statusError(listing.listingStatus);

    const mrp = dto.mrp ?? listing.mrp;
    const sellingPrice = dto.sellingPrice ?? listing.sellingPrice;
    if (!isValidPrice(mrp, sellingPrice))
      throw new AppError('PRICE_INVALID', {
        field: dto.sellingPrice !== undefined ? 'sellingPrice' : 'mrp',
      });

    if (dto.sellerSku && dto.sellerSku !== listing.sellerSku) {
      const clash = await this.prisma.sellerListing.findFirst({
        where: { sellerId, sellerSku: dto.sellerSku, id: { not: id } },
        select: { id: true },
      });
      if (clash)
        throw new AppError('SELLER_SKU_IN_USE', {
          params: { sku: dto.sellerSku },
          field: 'sellerSku',
        });
    }

    // Only if the prices are still the ones we checked: two edits at once cannot break the rule.
    const { count } = await this.prisma.sellerListing.updateMany({
      where: {
        id,
        deletedAt: null,
        mrp: listing.mrp,
        sellingPrice: listing.sellingPrice,
      },
      data: {
        mrp: dto.mrp,
        sellingPrice: dto.sellingPrice,
        sellerSku: dto.sellerSku,
      },
    });
    if (!count) throw new AppError('STATUS_CHANGED');
    return this.getRow(id);
  }

  /** ACTIVE (go live) or PAUSED. */
  async setStatus(
    actor: SellerActor,
    id: string,
    status: 'ACTIVE' | 'PAUSED',
  ): Promise<MessageResult<ListingRow>> {
    const { sellerId } = actor;
    const listing = await this.ownListing(sellerId, id);
    if (listing.listingStatus === ListingStatus.BLOCKED)
      throw new AppError('LISTING_BLOCKED');

    const target = ListingStatus[status];
    const message = successText(
      status === 'ACTIVE' ? 'LISTING_LIVE' : 'LISTING_PAUSED',
    );
    if (listing.listingStatus === target)
      return { message, data: await this.getRow(id) };

    const from: ListingStatus[] =
      status === 'ACTIVE'
        ? [ListingStatus.DRAFT, ListingStatus.PAUSED]
        : [ListingStatus.DRAFT, ListingStatus.ACTIVE];
    if (!from.includes(listing.listingStatus))
      throw this.statusError(listing.listingStatus);

    if (status === 'ACTIVE') await this.assertCanGoLive(sellerId, listing);

    const { count } = await this.prisma.sellerListing.updateMany({
      where: { id, deletedAt: null, listingStatus: { in: from } },
      data: { listingStatus: target },
    });
    if (!count) throw new AppError('STATUS_CHANGED');
    return { message, data: await this.getRow(id) };
  }

  /** Soft delete. Not while units are reserved for open orders. Frees the SKU for reuse. */
  async remove(actor: SellerActor, id: string) {
    const listing = await this.ownListing(actor.sellerId, id);
    const { count } = await this.prisma.sellerListing.updateMany({
      where: {
        id,
        deletedAt: null,
        inventory: { none: { reserved: { gt: 0 } } },
      },
      data: {
        deletedAt: new Date(),
        listingStatus: ListingStatus.ARCHIVED,
        sellerSku: retiredSku(listing.sellerSku, listing.id),
      },
    });
    if (!count) {
      const reserved = await this.prisma.inventoryBalance.count({
        where: { sellerListingId: id, reserved: { gt: 0 } },
      });
      throw new AppError(
        reserved ? 'LISTING_HAS_RESERVED_STOCK' : 'LISTING_NOT_FOUND',
      );
    }
    return { id };
  }

  // ----------------------------------------------------------------- helpers

  async ownListing(sellerId: string, id: string): Promise<SellerListing> {
    const listing = await this.prisma.sellerListing.findFirst({
      where: { id, sellerId, deletedAt: null },
    });
    if (!listing) throw new AppError('LISTING_NOT_FOUND');
    return listing;
  }

  private getRow(id: string) {
    return this.prisma.sellerListing.findUniqueOrThrow({
      where: { id },
      include: listingInclude,
    });
  }

  /** Seller approved and active, product live, size on, brand / category still allowed, price valid. */
  private async assertCanGoLive(sellerId: string, listing: SellerListing) {
    const checks = newGoLiveChecks();
    checks.seller = this.sellerBlocker(sellerId);
    const sellerError = await checks.seller;
    if (sellerError) throw sellerError;
    const variant = await this.prisma.productVariant.findUniqueOrThrow({
      where: { id: listing.productVariantId },
      include: { catalogProduct: true },
    });
    const error = await this.goLiveBlocker(
      sellerId,
      listing,
      variant,
      variant.catalogProduct,
      checks,
    );
    if (error) throw error;
  }

  /**
   * What stops a listing from going live, or null — the checks of POST listings/:id/status, in
   * the same order: seller approved and active, product live, size on, brand and product type
   * still allowed, price valid. `checks` remembers the seller and brand / category answers, so a
   * bulk publish asks once per seller, brand and product type.
   */
  async goLiveBlocker(
    sellerId: string,
    listing: Pick<SellerListing, 'mrp' | 'sellingPrice'>,
    variant: { isActive: boolean },
    product: Pick<
      CatalogProduct,
      'deletedAt' | 'catalogStatus' | 'brandId' | 'categoryId'
    >,
    checks: GoLiveChecks,
  ): Promise<AppError | null> {
    checks.seller ??= this.sellerBlocker(sellerId);
    const sellerError = await checks.seller;
    if (sellerError) return sellerError;
    if (product.deletedAt || product.catalogStatus !== CatalogStatus.ACTIVE)
      return new AppError('LISTING_PRODUCT_NOT_LIVE');
    if (!variant.isActive) return new AppError('VARIANT_INACTIVE');
    const brandKey = `brand:${product.brandId}`;
    if (!checks.access.has(brandKey))
      checks.access.set(
        brandKey,
        caught(this.access.assertBrandSellable(sellerId, product.brandId)),
      );
    const brandError = await checks.access.get(brandKey)!;
    if (brandError) return brandError;
    const categoryKey = `category:${product.categoryId}`;
    if (!checks.access.has(categoryKey))
      checks.access.set(
        categoryKey,
        caught(
          this.access.assertCategorySellable(sellerId, product.categoryId),
        ),
      );
    const categoryError = await checks.access.get(categoryKey)!;
    if (categoryError) return categoryError;
    if (!isValidPrice(listing.mrp, listing.sellingPrice))
      return new AppError('PRICE_INVALID', { field: 'sellingPrice' });
    return null;
  }

  /** LISTING_SELLER_NOT_APPROVED unless the seller is approved, active and not deleted. */
  private async sellerBlocker(sellerId: string): Promise<AppError | null> {
    const seller = await this.prisma.seller.findUnique({
      where: { id: sellerId },
      select: { onboardingStatus: true, accountStatus: true, deletedAt: true },
    });
    if (
      !seller ||
      seller.deletedAt ||
      seller.onboardingStatus !== SellerOnboardingStatus.APPROVED ||
      seller.accountStatus !== SellerAccountStatus.ACTIVE
    )
      return new AppError('LISTING_SELLER_NOT_APPROVED');
    return null;
  }

  private statusError(status: ListingStatus) {
    return new AppError('LISTING_STATUS_NOT_ALLOWED', {
      params: { status: LISTING_STATUS_LABEL[status] },
    });
  }
}
