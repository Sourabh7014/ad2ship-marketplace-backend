import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CouponOfferResource } from './coupon-offer.resource';
import { OffersQueryDto, ProductOffersQueryDto } from './offers.dto';
import { ProductOffersResource } from './offers.resource';
import { UserOffersService } from './offers.service';

/**
 * Public coupons, without a login: for the homepage, product lists and product pages. What a
 * coupon is worth for a cart is answered by GET /user/checkout/coupons, after a login.
 */
@ApiTags('User / Offers')
@Controller('offers')
export class UserOffersController {
  constructor(private readonly offers: UserOffersService) {}

  /** ?sellerId &brandId &categoryId &deliveryType &page &limit — `data.offers`, newest first. */
  @ApiOperation({ summary: 'List public coupons' })
  @ApiResult(CouponOfferResource, { page: 'offers' })
  @ApiErrors('VALIDATION_FAILED')
  @Get()
  @SuccessMessage('OFFERS_LOADED')
  async list(@Query() query: OffersQueryDto) {
    const { data, meta } = await this.offers.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(CouponOfferResource.collection(data), meta, 'offers')
      .build();
  }

  /**
   * ?productIds=a,b,c — `data.products`. Load it after the products are on the screen: it is extra
   * information and nothing has to wait for it. Products without an offer have an empty list;
   * products that are not on sale are left out.
   */
  @ApiOperation({ summary: 'Get the coupons of products' })
  @ApiResult(ProductOffersResource, { list: true, key: 'products' })
  @ApiErrors('VALIDATION_FAILED')
  @Get('products')
  @SuccessMessage('OFFERS_LOADED')
  async products(@Query() query: ProductOffersQueryDto) {
    const rows = await this.offers.forProducts(query.productIds ?? []);
    return ResponseBuilder.success({
      products: ProductOffersResource.collection(rows),
    });
  }
}
