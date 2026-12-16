import { Injectable } from '@nestjs/common';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { deliveryScope } from '../shopping/delivery';
import { ProductListQueryDto } from '../shopping/dto/shopping.dto';
import { parseSearchText, toProductSearch } from '../shopping/product-search';
import { UserProductService } from '../shopping/product.service';
import {
  FacetRow,
  PickedNames,
  ProductFiltersView,
  SuggestionRow,
  SuggestionsView,
  buildFilters,
  buildSuggestions,
} from './search-view';
import { facetSql, suggestionSql } from './search.sql';

/** Products shown under the search box. */
export const PRODUCT_SUGGESTIONS = 5;

/**
 * The shop's filter panel and search-box suggestions. Both follow GET /user/products: the same
 * filters, the same search words, only products the list would show.
 */
@Injectable()
export class UserSearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: UserProductService,
  ) {}

  async filters(query: ProductListQueryDto): Promise<ProductFiltersView> {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    )
      throw new AppError('PRICE_RANGE_INVALID', { field: 'maxPrice' });

    const categoryIds = query.categoryId
      ? await this.products.categoryTree(query.categoryId)
      : undefined;
    const rows = await this.prisma.$queryRaw<FacetRow[]>(
      facetSql({
        ...toProductSearch(query, categoryIds),
        ...(await deliveryScope(this.prisma, query)),
      }),
    );
    return buildFilters(
      rows,
      {
        categoryId: query.categoryId,
        genders: query.gender,
        brandIds: query.brandId,
        sizes: query.size,
        colours: query.colour,
        minDiscount: query.minDiscount,
      },
      await this.pickedNames(query, rows),
    );
  }

  async suggestions(q: string): Promise<SuggestionsView> {
    const text = parseSearchText(q);
    if (!text.terms.length && !text.genders.length)
      return buildSuggestions(q, [], []);
    const [rows, page] = await Promise.all([
      this.prisma.$queryRaw<SuggestionRow[]>(suggestionSql(text)),
      this.products.list(
        Object.assign(new ProductListQueryDto(), {
          q,
          limit: PRODUCT_SUGGESTIONS,
        }),
      ),
    ]);
    return buildSuggestions(q, rows, page.data);
  }

  // -------------------------------------------------------------------------

  /** Names of a picked category or brands that no longer match anything (their counts are 0). */
  private async pickedNames(
    query: ProductListQueryDto,
    rows: FacetRow[],
  ): Promise<PickedNames> {
    const present = (facet: string, id: string) =>
      rows.some((r) => r.facet === facet && r.value === id);
    const brandIds = (query.brandId ?? []).filter(
      (id) => !present('brand', id),
    );
    const categoryId =
      query.categoryId && !present('category', query.categoryId)
        ? query.categoryId
        : null;
    const [brands, category] = await Promise.all([
      brandIds.length
        ? this.prisma.brand.findMany({
            where: { id: { in: brandIds } },
            select: { id: true, name: true },
          })
        : [],
      categoryId
        ? this.prisma.category.findUnique({
            where: { id: categoryId },
            select: { id: true, name: true },
          })
        : null,
    ]);
    return {
      brands: new Map(brands.map((b) => [b.id, b.name])),
      categories: new Map(category ? [[category.id, category.name]] : []),
    };
  }
}
