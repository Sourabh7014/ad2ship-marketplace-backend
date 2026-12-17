import {
  Body,
  Controller,
  Delete,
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
import { ApplyCartCouponDto, CartCouponQueryDto } from './checkout.dto';
import {
  CartCouponResource,
  CartCouponStateResource,
} from './checkout.resource';
import { UserCheckoutService } from './user-checkout.service';

/**
 * The coupon of the cart, kept on the server so it follows the shopper from the app to the
 * website. It is a choice, not a discount: send its code as couponCode to the checkout preview.
 * Buy Now has no part in it. It ends when the cart is ordered.
 */
@ApiTags('User / Cart')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('cart/coupon')
export class UserCartCouponController {
  constructor(private readonly checkout: UserCheckoutService) {}

  /**
   * `coupon` is null when none is chosen. A chosen coupon that does not apply at the moment stays
   * chosen, with isApplicable false and the reason, e.g. while an item was taken out.
   */
  @ApiOperation({ summary: "Get the cart's coupon" })
  @ApiResult(CartCouponStateResource)
  @ApiErrors('VALIDATION_FAILED', 'CHECKOUT_INPUT_INVALID', 'CART_EMPTY')
  @Get()
  @SuccessMessage('CART_COUPON_LOADED')
  async get(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Query() query: CartCouponQueryDto,
  ) {
    const coupon = await this.checkout.cartCoupon(customer.id, query);
    return ResponseBuilder.success({
      coupon: coupon && CartCouponResource.transform(coupon),
    });
  }

  /**
   * Choose a coupon, also in place of another one. When the new one does not apply, the answer is
   * COUPON_NOT_APPLICABLE with details.reason, and the coupon chosen before (details.currentCode)
   * stays. Without deliveryType, delivery rules are left for the checkout to check.
   */
  @ApiOperation({ summary: 'Apply a coupon to the cart' })
  @ApiResult(CartCouponStateResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'CHECKOUT_INPUT_INVALID',
    'CART_EMPTY',
    'COUPON_NOT_APPLICABLE',
    'CART_ITEM_NOT_FOUND',
    'TOO_MANY_REQUESTS',
  )
  @Post()
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('CART_COUPON_APPLIED')
  async apply(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Body() dto: ApplyCartCouponDto,
  ) {
    const coupon = await this.checkout.applyCartCoupon(customer.id, dto);
    return ResponseBuilder.success({
      coupon: CartCouponResource.transform(coupon),
    });
  }

  /** Also fine when no coupon is chosen. */
  @ApiOperation({ summary: 'Remove the coupon from the cart' })
  @ApiResult(CartCouponStateResource)
  @Delete()
  @SuccessMessage('CART_COUPON_REMOVED')
  async remove(@CurrentUser() customer: AuthenticatedCustomer) {
    await this.checkout.removeCartCoupon(customer.id);
    return ResponseBuilder.success({ coupon: null });
  }
}
