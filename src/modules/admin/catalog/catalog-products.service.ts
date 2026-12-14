import { Injectable, StreamableFile } from '@nestjs/common';
import { CatalogStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { DRAFT_STATUSES } from '@/modules/seller/products/catalog-rules';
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
