import { Injectable } from '@nestjs/common';
import { CatalogStatus, CategoryLevel, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PaginationMeta } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { deliveryScope } from './delivery';
import { ProductListQueryDto } from './dto/shopping.dto';
import {
  ProductSearch,
  productSearchSql,
  toProductSearch,
} from './product-search';
import {
  OTHER_COLOUR_SELECT,
  PRODUCT_DETAIL_INCLUDE,
  productWithOffersInclude,
} from './shop.query';
import {
  MAX_OTHER_COLOURS,
  ProductDetailView,
  ProductTileView,
  isProductLive,
  productDetailView,
  productTileView,
} from './shop-rules';

/** Products per page when ?limit is not sent. */
const DEFAULT_PAGE_SIZE = 20;

/** Extra filters of the shared GET /products list (catalog module); /user/products sends none. */
export interface ProductListScope {
  /** Products added by this seller. */
  sellerId?: string;
  /** A department (main category): every product type under it. */
  departmentId?: string;
}

/**
 * The product catalogue for shoppers: the product list (search, filters, sort) and the product
 * page. Every live product (the seller made it ACTIVE) is shown, even out of stock or before it
 * has a live listing (no price then); in the list, products that can be bought come first.
 */
@Injectable()
export class UserProductService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    query: ProductListQueryDto,
    scope: ProductListScope = {},
  ): Promise<{ data: ProductTileView[]; meta: PaginationMeta }> {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    )
      throw new AppError('PRICE_RANGE_INVALID', { field: 'maxPrice' });

    const categoryIds = await this.categoryScope(
      query.categoryId,
      scope.departmentId,
    );
    const search = {
      ...toProductSearch(query, categoryIds),
      ...(await deliveryScope(this.prisma, query)),
    };
    if (scope.sellerId) search.sellerIds = [scope.sellerId];
    return this.page(search, {
      page: query.page ?? 1,
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
    });
  }

  /** One page of a search as product cards. `order` replaces the sort of `search`. */
  async page(
    search: ProductSearch,
    { page, limit }: { page: number; limit: number },
    order?: Prisma.Sql,
  ): Promise<{ data: ProductTileView[]; meta: PaginationMeta }> {
    const sql = productSearchSql(
      search,
      { limit, offset: (page - 1) * limit },
      order,
    );
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>(sql.page),
      this.prisma.$queryRaw<{ total: number }[]>(sql.count),
    ]);

    return {
      data: await this.tiles(
        rows.map((r) => r.id),
        search.nodeIds,
      ),
      meta: {
        total_pages: Math.ceil(total / limit),
        total_items: total,
        current_page: page,
        per_page: limit,
      },
    };
  }

  /**
   * Product cards in the order of `ids`; ids that no longer exist are left out. `nodeIds`: sell
   * only from these warehouses (same-day delivery).
   */
  async tiles(ids: string[], nodeIds?: string[]): Promise<ProductTileView[]> {
    if (!ids.length) return [];
    const products = await this.prisma.catalogProduct.findMany({
      where: { id: { in: ids } },
      include: productWithOffersInclude(nodeIds),
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    return ids.flatMap((id) => {
      const product = byId.get(id);
      return product ? [productTileView(product)] : [];
    });
  }

  /** The product page. A product that is not live answers 404, like one that never existed. */
  async detail(productId: string): Promise<ProductDetailView> {
    const product = await this.prisma.catalogProduct.findUnique({
      where: { id: productId },
      include: PRODUCT_DETAIL_INCLUDE,
    });
    if (!product || !isProductLive(product))
      throw new AppError('PRODUCT_UNAVAILABLE');

    // Style groups never cross sellers, brands or product types (the seller API checks that).
    const otherColours = product.styleGroupCode
      ? await this.prisma.catalogProduct.findMany({
          where: {
            styleGroupCode: product.styleGroupCode,
            id: { not: product.id },
            deletedAt: null,
            catalogStatus: CatalogStatus.ACTIVE,
          },
          select: OTHER_COLOUR_SELECT,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: MAX_OTHER_COLOURS,
        })
      : [];
    return productDetailView(product, otherColours);
  }

  /**
   * Categories a list covers: ?categoryId and the department, each with everything under it;
   * both → only the categories in both (an empty list then finds nothing). undefined = all.
   */
  private async categoryScope(
    categoryId?: string,
    departmentId?: string,
  ): Promise<string[] | undefined> {
    const byCategory = categoryId
      ? await this.categoryTree(categoryId)
      : undefined;
    if (!departmentId) return byCategory;
    const byDepartment = await this.categoryTree(departmentId, true);
    if (!byCategory) return byDepartment;
    const inDepartment = new Set(byDepartment);
    return byCategory.filter((id) => inDepartment.has(id));
  }

  /**
   * The category and every active category under it, so a main category lists all its types.
   * Also used by /user/search/filters, so its counts cover the same categories as the list.
   * `asDepartment`: the id must be a main category (DEPARTMENT_NOT_FOUND otherwise).
   */
  async categoryTree(
    categoryId: string,
    asDepartment = false,
  ): Promise<string[]> {
    const category = await this.prisma.category.findFirst({
      where: {
        id: categoryId,
        isActive: true,
        ...(asDepartment ? { level: CategoryLevel.MASTER } : {}),
      },
      select: { id: true, path: true },
    });
    if (!category)
      throw asDepartment
        ? new AppError('DEPARTMENT_NOT_FOUND', { field: 'departmentId' })
        : new AppError('CATEGORY_NOT_FOUND', { field: 'categoryId' });
    const below = await this.prisma.category.findMany({
      where: { path: { startsWith: `${category.path}/` }, isActive: true },
      select: { id: true },
    });
    return [category.id, ...below.map((c) => c.id)];
  }
}
