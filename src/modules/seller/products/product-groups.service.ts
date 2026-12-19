import { Injectable } from '@nestjs/common';
import { CatalogStatus, ListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { sellerStatus } from './catalog-rules';
import { ProductListQueryDto } from './dto/product.dto';
import {
  ProductGroupFilter,
  ProductGroupPage,
  ProductGroupTotals,
  pageProductGroups,
  productGroupTotals,
} from './product-groups';

const groupProductInclude = (sellerId: string) =>
  ({
    brand: { select: { id: true, name: true } },
    category: { select: { id: true, name: true } },
    media: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1 },
    variants: {
      orderBy: [{ sizeSortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        listings: {
          where: { sellerId, deletedAt: null },
          include: { inventory: true },
        },
      },
    },
  }) satisfies Prisma.CatalogProductInclude;

export type GroupProductRow = Prisma.CatalogProductGetPayload<{
  include: ReturnType<typeof groupProductInclude>;
}>;

/** Listing counts by status, for a group or a product. */
export type ListingStatusCounts = Record<
  Exclude<ListingStatus, 'ARCHIVED'>,
  number
>;

const noListings = (): ListingStatusCounts => ({
  DRAFT: 0,
  ACTIVE: 0,
  PAUSED: 0,
  BLOCKED: 0,
});

/**
 * Loaded products back in their page groups, in page order (newest change first) and each
 * group's colours oldest first. Products deleted between the two queries are left out, and so
 * is a group that has none left.
 */
export function assembleGroups<P extends { id: string }>(
  page: Pick<ProductGroupPage, 'groups'>,
  rows: P[],
): { key: string; products: P[] }[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return page.groups.flatMap((g) => {
    const products = g.productIds.flatMap((id) => byId.get(id) ?? []);
    return products.length ? [{ key: g.key, products }] : [];
  });
}

/** A group row for the seller panel: the design, its colours, their sizes and this seller's listings. */
export function toSellerGroup(key: string, products: GroupProductRow[]) {
  const first = products[0];
  const listings = noListings();
  let sizeCount = 0;
  let sizesWithoutListing = 0;
  let liveProductCount = 0;
  let updatedAt = first.updatedAt;
  const shaped = products.map((p) => {
    const status = sellerStatus(p.catalogStatus);
    if (status === CatalogStatus.ACTIVE) liveProductCount++;
    if (p.updatedAt > updatedAt) updatedAt = p.updatedAt;
    const productListings = noListings();
    const sizes = p.variants.map(({ listings: own, ...v }) => {
      sizeCount++;
      const listing = own[0] ?? null;
      if (!listing) sizesWithoutListing++;
      else if (listing.listingStatus !== ListingStatus.ARCHIVED) {
        listings[listing.listingStatus]++;
        productListings[listing.listingStatus]++;
      }
      return { ...v, listing };
    });
    return {
      id: p.id,
      title: p.title,
      baseColour: p.baseColour,
      gender: p.gender,
      styleGroupCode: p.styleGroupCode,
      brandStyleCode: p.brandStyleCode,
      catalogStatus: p.catalogStatus,
      mainImage: p.media[0] ?? null,
      listingStatusCounts: productListings,
      updatedAt: p.updatedAt,
      sizes,
    };
  });
  const listingCount =
    listings.DRAFT + listings.ACTIVE + listings.PAUSED + listings.BLOCKED;
  return {
    key,
    styleGroupCode: key.startsWith('g:') ? first.styleGroupCode : null,
    title: first.title,
    brand: first.brand,
    category: first.category,
    gender: first.gender,
    mainImage: products.find((p) => p.media[0])?.media[0] ?? null,
    productCount: products.length,
    liveProductCount,
    draftProductCount: products.length - liveProductCount,
    sizeCount,
    sizesWithoutListing,
    listingCount,
    liveListingCount: listings.ACTIVE,
    listingStatusCounts: listings,
    /** Drafts and draft / paused listings a bulk publish would try. */
    pendingCount:
      products.length - liveProductCount + listings.DRAFT + listings.PAUSED,
    updatedAt,
    products: shaped,
  };
}

export type SellerProductGroup = ReturnType<typeof toSellerGroup>;

/**
 * The seller's products grouped by design (GET /seller/products/groups): one row per style group,
 * its colours, sizes and listings nested. Pages and `meta.total_items` count groups; `totals`
 * counts groups, products, sizes and listings separately. Only the signed-in seller's products.
 */
@Injectable()
export class ProductGroupsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    sellerId: string,
    query: ProductListQueryDto,
  ): Promise<{
    data: SellerProductGroup[];
    meta: ProductGroupPage['meta'];
    totals: ProductGroupTotals;
  }> {
    const filter: ProductGroupFilter = {
      sellerId,
      listingsOf: sellerId,
      status: query.status,
      categoryId: query.categoryId,
      brandId: query.brandId,
      gender: query.gender,
      search: query.search,
    };
    const [page, totals] = await Promise.all([
      pageProductGroups(this.prisma, filter, {
        page: query.page,
        limit: query.limit ?? 20,
      }),
      productGroupTotals(this.prisma, filter),
    ]);
    const ids = page.groups.flatMap((g) => g.productIds);
    const rows = ids.length
      ? await this.prisma.catalogProduct.findMany({
          // The seller again: a group never shows someone else's product.
          where: {
            id: { in: ids },
            createdBySellerId: sellerId,
            deletedAt: null,
          },
          include: groupProductInclude(sellerId),
        })
      : [];
    return {
      data: assembleGroups(page, rows).map((g) =>
        toSellerGroup(g.key, g.products),
      ),
      meta: page.meta,
      totals,
    };
  }
}
