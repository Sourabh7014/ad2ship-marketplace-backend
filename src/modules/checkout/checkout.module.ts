import { Module } from '@nestjs/common';
import {
  CheckoutConfigService,
  PrepaidGateway,
} from './checkout-config.service';
import { CheckoutTokenService } from './checkout-token.service';
import { CouponAttemptsService } from './coupon-attempts.service';
import { CouponFinderService } from './coupon-finder.service';
import { CheckoutService } from './checkout.service';

/**
 * The one checkout calculation behind the customer routes (modules/user/checkout), placing orders
 * (modules/orders) and the admin fee preview. No routes here. See docs/checkout.md.
 */
@Module({
  providers: [
    CheckoutService,
    CheckoutConfigService,
    CheckoutTokenService,
    PrepaidGateway,
    CouponFinderService,
    CouponAttemptsService,
  ],
  exports: [
    CheckoutService,
    CheckoutConfigService,
    CheckoutTokenService,
    PrepaidGateway,
    CouponFinderService,
    CouponAttemptsService,
  ],
})
export class CheckoutModule {}
