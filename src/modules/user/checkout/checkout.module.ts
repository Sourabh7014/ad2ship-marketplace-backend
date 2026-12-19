import { Module } from '@nestjs/common';
import { CheckoutModule } from '@/modules/checkout/checkout.module';
import { UserAuthModule } from '../auth/auth.module';
import { UserCartCouponController } from './cart-coupon.controller';
import { UserCheckoutController } from './checkout.controller';
import { UserCheckoutService } from './user-checkout.service';

/** /user/checkout and /user/cart/coupon. Placing the order is /user/orders. */
@Module({
  imports: [UserAuthModule, CheckoutModule],
  controllers: [UserCheckoutController, UserCartCouponController],
  providers: [UserCheckoutService],
})
export class UserCheckoutModule {}
