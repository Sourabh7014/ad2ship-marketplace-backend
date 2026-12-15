import { ApiProperty } from '@nestjs/swagger';
import { Gender } from '@prisma/client';
import { Expose, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { ProductTileResource } from '../shopping/shopping.resource';
import type { FilterParam } from './search-view';

export class FilterOptionResource extends BaseResource {
  /** Send this in the group's `param`. */
  @Expose()
  value: string;

  @Expose()
  label: string;

  @Expose()
  count: number;

  @Expose()
  selected: boolean;
}

export class FilterGroupResource extends BaseResource {
  /** The query parameter of GET /user/products this group sets. */
  @ApiProperty({
    enum: ['categoryId', 'gender', 'brandId', 'size', 'colour', 'minDiscount'],
  })
  @Expose()
  param: FilterParam;

  @Expose()
  label: string;

  /** true: several values, comma-separated; false: one value. */
  @Expose()
  multiple: boolean;

  @Expose()
  @Type(() => FilterOptionResource)
  options: FilterOptionResource[];
}

export class PriceRangeResource extends BaseResource {
  /** Rupees. */
  @Expose()
  min: number;

  @Expose()
  max: number;
}

/** GET /user/search/filters. */
export class ProductFiltersResource extends BaseResource {
  @Expose()
  total: number;

  /** For the price slider (minPrice / maxPrice); null when nothing matches. */
  @Expose()
  @Type(() => PriceRangeResource)
  price: PriceRangeResource | null;

  @Expose()
  @Type(() => FilterGroupResource)
  filters: FilterGroupResource[];
}

export class CategorySuggestionResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @ApiProperty({ enum: Gender, nullable: true })
  @Expose()
  gender: Gender | null;

  /** "Jeans for Men". */
  @Expose()
  label: string;

  @Expose()
  count: number;
}

export class BrandSuggestionResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  count: number;
}

/** GET /user/search/suggestions. */
export class SearchSuggestionsResource extends BaseResource {
  @Expose()
  query: string;

  @Expose()
  @Type(() => CategorySuggestionResource)
  categories: CategorySuggestionResource[];

  @Expose()
  @Type(() => BrandSuggestionResource)
  brands: BrandSuggestionResource[];

  @Expose()
  @Type(() => ProductTileResource)
  products: ProductTileResource[];
}
