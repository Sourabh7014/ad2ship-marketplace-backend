import { Injectable, StreamableFile } from '@nestjs/common';
import { CatalogStatus, ListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import {
  DRAFT_STATUSES,
  sellerStatus,
} from '@/modules/seller/products/catalog-rules';
import {
  ProductGroupFilter,
  ProductGroupPage,
  ProductGroupTotals,
  pageProductGroups,
  productGroupTotals,
} from '@/modules/seller/products/product-groups';
import { assembleGroups } from '@/modules/seller/products/product-groups.service';
import { ProductMediaService } from '@/modules/seller/products/product-media.service';
import { ProductsService } from '@/modules/seller/products/products.service';
import { TaxonomyService } from '@/modules/seller/taxonomy/taxonomy.service';
import { AdminProductListQueryDto } from './dto';

const sellerSelect = {
  select: { id: true, displayName: true, legalName: true },
} as const;

const listInclude = {
  brand: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  createdBySeller: sellerSelect,
  media: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1 },
  _count: { select: { variants: true, media: true } },
} satisfies Prisma.CatalogProductInclude;

type AdminProductListRow = Prisma.CatalogProductGetPayload<{
  include: typeof listInclude;
}>;

const detailInclude = {
  ...listInclude,
  sizeChart: {
    include: {
      category: { select: { id: true, name: true } },
      brand: { select: { id: true, name: true } },
    },
  },
  media: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
  variants: { orderBy: [{ sizeSortOrder: 'asc' }, { createdAt: 'asc' }] },
} satisfies Prisma.CatalogProductInclude;

const groupInclude = {
  brand: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  createdBySeller: sellerSelect,
  media: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1 },
  _count: { select: { media: true } },
  variants: {
    orderBy: [{ sizeSortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      listings: {
        where: { deletedAt: null },
        select: {
          id: true,
          sellerId: true,
          sellerSku: true,
          mrp: true,
          sellingPrice: true,
          listingStatus: true,
          blockedReason: true,
        },
      },
    },
  },
} satisfies Prisma.CatalogProductInclude;

type AdminGroupProductRow = Prisma.CatalogProductGetPayload<{
  include: typeof groupInclude;
}>;

/**
 * A group row for the admin panel. Groups never mix sellers (the key holds the seller), so the
 * group's seller is its first product's. The owner's listing is shown per size; listings other
 * sellers have on the same size are counted.
 */
export function toAdminGroup(key: string, products: AdminGroupProductRow[]) {
  const first = products[0];
  let sizeCount = 0;
  let listingCount = 0;
  let liveListingCount = 0;
  let ownerListingCount = 0;
  let liveProductCount = 0;
  let updatedAt = first.updatedAt;
  const shaped = products.map((p) => {
    if (sellerStatus(p.catalogStatus) === CatalogStatus.ACTIVE)
      liveProductCount++;
    if (p.updatedAt > updatedAt) updatedAt = p.updatedAt;
    const sizes = p.variants.map(({ listings, ...v }) => {
      sizeCount++;
      listingCount += listings.length;
      liveListingCount += listings.filter(
        (l) => l.listingStatus === ListingStatus.ACTIVE,
      ).length;
      const owner = listings.find((l) => l.sellerId === p.createdBySellerId);
      if (owner) ownerListingCount++;
      return {
        ...v,
        ownerListing: owner ?? null,
        otherSellerListings: listings.length - (owner ? 1 : 0),
      };
    });
    return {
      id: p.id,
      title: p.title,
      baseColour: p.baseColour,
      styleGroupCode: p.styleGroupCode,
      brandStyleCode: p.brandStyleCode,
      catalogStatus: p.catalogStatus,
      mainImage: p.media[0] ?? null,
      imageCount: p._count.media,
      updatedAt: p.updatedAt,
      sizes,
    };
  });
  return {
    key,
    styleGroupCode: key.startsWith('g:') ? first.styleGroupCode : null,
    seller: first.createdBySeller,
    title: first.title,
    brand: first.brand,
    category: first.category,
    gender: first.gender,
    mainImage: products.find((p) => p.media[0])?.media[0] ?? null,
    productCount: products.length,
    liveProductCount,
    draftProductCount: products.length - liveProductCount,
    sizeCount,
    ownerListingCount,
    listingCount,
    liveListingCount,
    updatedAt,
    products: shaped,
  };
}

export type AdminProductGroup = ReturnType<typeof toAdminGroup>;

/**
 * Sellers' products, read-only. Admins do not check products: sellers make them ACTIVE or DRAFT
 * themselves (admins approve brands and categories instead, see ./catalog-requests.service.ts).
 */
@Injectable()
export class CatalogProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly media: ProductMediaService,
    private readonly taxonomy: TaxonomyService,
  ) {}

  /** Last changed first. */
  list(query: AdminProductListQueryDto) {
    const where: Prisma.CatalogProductWhereInput = {
      deletedAt: null,
      catalogStatus:
        query.status === 'ACTIVE'
          ? CatalogStatus.ACTIVE
          : query.status === 'DRAFT'
            ? { in: DRAFT_STATUSES }
            : undefined,
      createdBySellerId: query.sellerId,
      categoryId: query.categoryId,
      brandId: query.brandId,
      gender: query.gender,
    };
    if (query.q)
      where.OR = [
        { title: { contains: query.q, mode: 'insensitive' } },
        { brandStyleCode: { contains: query.q, mode: 'insensitive' } },
        {
          createdBySeller: {
            displayName: { contains: query.q, mode: 'insensitive' },
          },
        },
      ];
    return paginate<AdminProductListRow>(
      this.prisma.catalogProduct,
      { where, include: listInclude, orderBy: [{ updatedAt: 'desc' }] },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /**
   * The same products and filters, one row per design (GET admin/catalog/products/groups). A
   * group never mixes sellers; ?sellerId narrows to one seller. Pages count groups; `totals`
   * counts groups, products, sizes, listings (every seller's) and sellers for the whole filter.
   */
  async listGroups(query: AdminProductListQueryDto): Promise<{
    data: AdminProductGroup[];
    meta: ProductGroupPage['meta'];
    totals: ProductGroupTotals;
  }> {
    const filter: ProductGroupFilter = {
      sellerId: query.sellerId,
      status: query.status,
      categoryId: query.categoryId,
      brandId: query.brandId,
      gender: query.gender,
      adminSearch: query.q,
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
          where: { id: { in: ids }, deletedAt: null },
          include: groupInclude,
        })
      : [];
    return {
      data: assembleGroups(page, rows).map((g) =>
        toAdminGroup(g.key, g.products),
      ),
      meta: page.meta,
      totals,
    };
  }

  /** The product with the form definition of its article type and what it lacks to be ACTIVE. */
  async detail(id: string) {
    const product = await this.prisma.catalogProduct.findFirst({
      where: { id, deletedAt: null },
      include: detailInclude,
    });
    if (!product) throw new AppError('PRODUCT_NOT_FOUND');
    const [readiness, attributeDefinitions] = await Promise.all([
      this.products.liveReadiness(product),
      this.taxonomy.getCategoryAttributes(product.categoryId),
    ]);
    return {
      ...product,
      attributeDefinitions,
      blockers: readiness.blockers,
    };
  }

  mediaFile(productId: string, mediaId: string): Promise<StreamableFile> {
    return this.media.streamMedia(productId, mediaId);
  }
}
