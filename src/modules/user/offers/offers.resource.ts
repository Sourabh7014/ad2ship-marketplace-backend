import { Expose, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CouponOfferResource } from './coupon-offer.resource';

/** An offer on one unit of a product, at the price of its best seller. An estimate: checkout decides. */
export class ProductOfferResource extends CouponOfferResource {
  /** Off one unit; 0 when one unit is not enough, or for free delivery. */
  @Expose()
  discount: number;

  @Expose()
  priceWithCoupon: number | null;

  /** Rupees still missing to its smallest order. */
  @Expose()
  missingAmount: number | null;
}

export class ProductOffersResource extends BaseResource {
  @Expose()
  productId: string;

  /** The price the offers were worked out with. */
  @Expose()
  price: number;

  /** The biggest discount first; at most 5. */
  @Expose()
  @Type(() => ProductOfferResource)
  offers: ProductOfferResource[];
}
