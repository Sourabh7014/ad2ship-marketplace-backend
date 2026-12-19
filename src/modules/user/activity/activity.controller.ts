import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ProductTileResource } from '../shopping/shopping.resource';
import {
  RecentlyViewedQueryDto,
  RecommendationsQueryDto,
} from './activity.dto';
import { ProductViewService } from './product-view.service';
import {
  RECOMMENDATION_BASES,
  RecommendationService,
} from './recommendation.service';
import {
  CurrentShopper,
  Shopper,
  ShopperGuard,
  VISITOR_HEADER,
  ViewThrottlerGuard,
} from './shopper.guard';

/** The answers depend on who asks, so no shared cache may keep them. */
const PRIVATE = 'private, no-store';

/**
 * What the shopper looked at, and what suits them. For customers (token) and guests (X-Visitor-Id).
 * Send X-Visitor-Id after the login as well: the views from before then move to the account.
 */
@ApiTags('User / Recently viewed & recommendations')
@ApiSecurity({})
@ApiBearerAuth('user')
@ApiHeader({
  name: VISITOR_HEADER,
  required: false,
  description:
    'A random UUID the app or website makes once per device and keeps. Guests are known by it.',
  schema: { type: 'string', format: 'uuid' },
})
@UseGuards(ShopperGuard)
@Controller()
export class UserActivityController {
  constructor(
    private readonly views: ProductViewService,
    private readonly recommendations: RecommendationService,
  ) {}

  /**
   * Call it once when a product page opens, from the shopper's own device, and ignore a failure.
   * Needs a token or X-Visitor-Id.
   */
  @ApiOperation({ summary: 'Record a product page view' })
  @ApiResult(null)
  @ApiErrors('VISITOR_ID_INVALID', 'PRODUCT_UNAVAILABLE', 'TOO_MANY_REQUESTS')
  @Post('products/:id/view')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ViewThrottlerGuard)
  @SuccessMessage('PRODUCT_VIEW_RECORDED')
  async record(@CurrentShopper() shopper: Shopper, @Param('id') id: string) {
    await this.views.record(shopper, parseId(id));
    return ResponseBuilder.success(null);
  }

  /** ?excludeProductId &deliveryType &pincode &page &limit — last viewed first, 50 at most. */
  @ApiOperation({ summary: 'Get recently viewed products' })
  @ApiResult(ProductTileResource, { page: 'products' })
  @Get('recently-viewed')
  @Header('Cache-Control', PRIVATE)
  @SuccessMessage('RECENTLY_VIEWED_LOADED')
  async recent(
    @CurrentShopper() shopper: Shopper,
    @Query() query: RecentlyViewedQueryDto,
  ) {
    const { data, meta } = await this.views.recent(shopper, query);
    return ResponseBuilder.asSuccess()
      .withPagination(ProductTileResource.collection(data), meta, 'products')
      .build();
  }

  @ApiOperation({ summary: 'Clear the recently viewed products' })
  @ApiResult(null)
  @Delete('recently-viewed')
  @SuccessMessage('RECENTLY_VIEWED_CLEARED')
  async clear(@CurrentShopper() shopper: Shopper) {
    await this.views.forget(shopper);
    return ResponseBuilder.success(null);
  }

  @ApiOperation({ summary: 'Remove one recently viewed product' })
  @ApiResult(null)
  @Delete('recently-viewed/:productId')
  @SuccessMessage('RECENTLY_VIEWED_REMOVED')
  async remove(
    @CurrentShopper() shopper: Shopper,
    @Param('productId') productId: string,
  ) {
    await this.views.forget(shopper, parseId(productId, 'productId'));
    return ResponseBuilder.success(null);
  }

  /**
   * ?deliveryType &pincode &page &limit. `data.basis`: PERSONAL, or TRENDING while nothing is known
   * about the shopper (call the list "Popular now" then, not "Recommended for you").
   */
  @ApiOperation({ summary: 'Get recommended products' })
  @ApiResult(ProductTileResource, {
    page: 'products',
    extra: { basis: { type: 'string', enum: [...RECOMMENDATION_BASES] } },
  })
  @Get('recommendations')
  @Header('Cache-Control', PRIVATE)
  @SuccessMessage('RECOMMENDATIONS_LOADED')
  async recommended(
    @CurrentShopper() shopper: Shopper,
    @Query() query: RecommendationsQueryDto,
  ) {
    const { basis, data, meta } = await this.recommendations.list(
      shopper,
      query,
    );
    return ResponseBuilder.asSuccess()
      .withData({ basis })
      .withPagination(ProductTileResource.collection(data), meta, 'products')
      .build();
  }
}
