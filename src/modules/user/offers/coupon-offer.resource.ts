import { ApiProperty } from '@nestjs/swagger';
import {
  CouponDiscountType,
  DeliveryType,
  PaymentMethod,
} from '@prisma/client';
import { Expose, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { ShopRefResource } from '../shopping/shopping.resource';

/** A public coupon, as the homepage, product pages and the offer list show it. Money in rupees. */
export class CouponOfferResource extends BaseResource {
  @Expose()
  id: string;

  /** Send it as couponCode to checkout, or to POST /user/cart/coupon. */
  @Expose()
  code: string;

  @Expose()
  title: string;

  @Expose()
  description: string | null;

  @ApiProperty({ enum: CouponDiscountType })
  @Expose()
  discountType: CouponDiscountType;
  @Expose() buyQuantity?: number | null;
  @Expose() rewardQuantity?: number | null;
  @Expose() repeatLimit?: number | null;

  /** Rupees for FIXED; percent of the items for PERCENT, of the delivery fee for FREE_SHIPPING. */
  @Expose()
  discountValue: number;

  @Expose()
  maxDiscount: number | null;

  @Expose()
  minOrderValue: number | null;

  @Expose()
  endsAt: Date | null;

  /** Empty = every payment method. */
  @ApiProperty({ enum: PaymentMethod, isArray: true })
  @Expose()
  paymentMethods: PaymentMethod[];

  /** Only items sent this way get it. Empty = every delivery type. */
  @ApiProperty({ enum: DeliveryType, isArray: true })
  @Expose()
  deliveryTypes: DeliveryType[];

  @Expose()
  firstOrderOnly: boolean;

  /** SELLER: one seller's coupon, for that seller's items only. PLATFORM: an Ad2Ship coupon. */
  @ApiProperty({ enum: ['SELLER', 'PLATFORM'] })
  @Expose()
  scope: 'SELLER' | 'PLATFORM';

  /** SELLER only. */
  @Expose()
  @Type(() => ShopRefResource)
  seller: ShopRefResource | null;

  /** true: whether this shopper may use it is only known after a login. */
  @Expose()
  needsLogin: boolean;
}
