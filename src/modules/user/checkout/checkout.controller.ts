import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import { CheckoutCouponsQueryDto, CheckoutPreviewDto } from './checkout.dto';
import {
  CheckoutCouponResource,
  CheckoutPreviewResource,
} from './checkout.resource';
import { UserCheckoutService } from './user-checkout.service';

/** Checkout. Every route needs the bearer token; nothing here changes the cart or reserves stock. */
@ApiTags('User / Checkout')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('checkout')
export class UserCheckoutController {
  constructor(private readonly checkout: UserCheckoutService) {}

  /**
   * Work out a checkout: what can be delivered, when, in how many packages, and what it costs.
   * Ask again whenever the address, items, delivery, payment method or coupon change. Problems
   * that the shopper can solve come back in `issues` with canPlaceOrder false; only a request that
   * makes no sense is an error.
   */
  @ApiOperation({ summary: 'Preview a checkout' })
  @ApiResult(CheckoutPreviewResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'CHECKOUT_INPUT_INVALID',
    'CART_EMPTY',
    'ADDRESS_NOT_FOUND',
    'CART_ITEM_NOT_FOUND',
    'PRODUCT_UNAVAILABLE',
  )
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CHECKOUT_PREVIEW_LOADED')
  async preview(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: CheckoutPreviewDto,
  ) {
    const data = await this.checkout.preview(customer.id, dto);
    return ResponseBuilder.success(CheckoutPreviewResource.transform(data));
  }

  /**
   * All seller and platform coupons that fit these items, each with what it would save alone, or
   * the reason it does not apply; the best one first, marked isRecommended. One order takes one
   * coupon: send the code the shopper picked as couponCode to the preview, or keep it for the cart
   * with POST /user/cart/coupon.
   */
  @ApiOperation({ summary: 'List coupons for a checkout' })
  @ApiResult(CheckoutCouponResource, { page: 'coupons' })
  @ApiErrors(
    'VALIDATION_FAILED',
    'CHECKOUT_INPUT_INVALID',
    'CART_EMPTY',
    'CART_ITEM_NOT_FOUND',
    'PRODUCT_UNAVAILABLE',
  )
  @Get('coupons')
  @SuccessMessage('CHECKOUT_COUPONS_LOADED')
  async coupons(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Query() query: CheckoutCouponsQueryDto,
  ) {
    const { data, meta } = await this.checkout.coupons(customer.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(CheckoutCouponResource.collection(data), meta, 'coupons')
      .build();
  }
}
