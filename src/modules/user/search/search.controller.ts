import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ProductListQueryDto } from '../shopping/dto/shopping.dto';
import { SuggestionQueryDto } from './dto/search.dto';
import {
  ProductFiltersResource,
  SearchSuggestionsResource,
} from './search.resource';
import { UserSearchService } from './search.service';

/**
 * The shop's filter panel and search box. No token needed, like GET /user/products.
 */
@ApiTags('User / Search')
@Controller('search')
export class UserSearchController {
  constructor(private readonly search: UserSearchService) {}

  /**
   * The query of GET /user/products (?q &categoryId &gender &brandId &size &colour &minPrice
   * &maxPrice &minDiscount; sort and paging are ignored). `data.filters`: one group per query
   * parameter, each option with the products it would show; `data.price`: the price range.
   */
  @ApiOperation({ summary: 'Get search filters and counts' })
  @ApiResult(ProductFiltersResource)
  @Get('filters')
  @SuccessMessage('PRODUCT_FILTERS_LOADED')
  async filters(@Query() query: ProductListQueryDto) {
    const view = await this.search.filters(query);
    return ResponseBuilder.success(ProductFiltersResource.transform(view));
  }

  /** ?q (2+ characters): product types ("Jeans for Men"), brands and the first products. */
  @ApiOperation({ summary: 'Get suggestions and matching products' })
  @ApiResult(SearchSuggestionsResource)
  @Get('suggestions')
  @SuccessMessage('SEARCH_SUGGESTIONS_LOADED')
  async suggestions(@Query() query: SuggestionQueryDto) {
    const view = await this.search.suggestions(query.q);
    return ResponseBuilder.success(SearchSuggestionsResource.transform(view));
  }
}
