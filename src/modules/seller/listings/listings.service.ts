import { Injectable } from '@nestjs/common';
import {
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
import { MessageResult } from '@/common/utils/response-builder';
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
    return paginate<ListingRow>(
      this.prisma.sellerListing,
      { where, include: listingInclude, orderBy: [{ updatedAt: 'desc' }] },
      { page: query.page, per_page: query.limit ?? 20 },
    );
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
      throw new AppError('LISTING_SELLER_NOT_APPROVED');

    const variant = await this.prisma.productVariant.findUniqueOrThrow({
      where: { id: listing.productVariantId },
      include: { catalogProduct: true },
    });
    const product = variant.catalogProduct;
    if (product.deletedAt || product.catalogStatus !== CatalogStatus.ACTIVE)
      throw new AppError('LISTING_PRODUCT_NOT_LIVE');
    if (!variant.isActive) throw new AppError('VARIANT_INACTIVE');
    await this.access.assertBrandSellable(sellerId, product.brandId);
    await this.access.assertCategorySellable(sellerId, product.categoryId);
    if (!isValidPrice(listing.mrp, listing.sellingPrice))
      throw new AppError('PRICE_INVALID', { field: 'sellingPrice' });
  }

  private statusError(status: ListingStatus) {
    return new AppError('LISTING_STATUS_NOT_ALLOWED', {
      params: { status: LISTING_STATUS_LABEL[status] },
    });
  }
}
