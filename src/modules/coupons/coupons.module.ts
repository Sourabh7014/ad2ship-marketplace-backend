import { OwnedCouponService } from '../seller/coupons/owned.service';
import { Module } from '@nestjs/common';
import { CouponAgreementsService } from './coupon-agreements.service';
import { CouponEconomicsService } from './coupon-economics.service';
import { CouponReportsService } from './coupon-reports.service';

/**
 * Coupon campaigns behind the scenes, for the admin panel (modules/admin/coupons) and the seller
 * panel (modules/seller/campaigns): sellers' consent, what a campaign would mean per item, and
 * reports. What a coupon takes off an order is worked out in modules/checkout. See docs/coupons.md.
 */
@Module({
  providers: [
    OwnedCouponService,
    CouponAgreementsService,
    CouponEconomicsService,
    CouponReportsService,
  ],
  exports: [
    OwnedCouponService,
    CouponAgreementsService,
    CouponEconomicsService,
    CouponReportsService,
  ],
})
export class CouponsModule {}
