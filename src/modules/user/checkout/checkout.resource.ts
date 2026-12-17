import { ApiProperty } from '@nestjs/swagger';
import {
  AddressLabel,
  CheckoutSource,
  CouponDiscountType,
  DeliveryType,
  PaymentMethod,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { COUPON_REASONS } from '@/modules/checkout/coupon-rules';
import type { CouponReason } from '@/modules/checkout/coupon-rules';
import { ShopRefResource } from '../shopping/shopping.resource';

/** Money is in rupees with at most 2 decimals, e.g. 1299 or 499.5. */

export class CheckoutAddressResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  phone: string;

  @Expose()
  addressLine1: string;

  @Expose()
  addressLine2: string | null;

  @Expose()
  landmark: string | null;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  pincode: string;

  @ApiProperty({ enum: AddressLabel })
  @Expose()
  addressType: AddressLabel;
}

export class CheckoutDeliveryOptionResource extends BaseResource {
  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  @Expose()
  deliveryTypeLabel: string;

  @Expose()
  isAvailable: boolean;

  /**
   * Why not: PINCODE_NOT_SERVED, CLOSED_TODAY, CUTOFF_PASSED, NO_CAPACITY, INSUFFICIENT_STOCK,
   * ITEM_UNAVAILABLE, OTHER_STATE, NO_WORKING_DAY, CAPACITY_NOT_CONFIGURED or GST_NOT_CONFIGURED.
   */
  @Expose()
  reason: string | null;

  /** The reason as text to show. */
  @Expose()
  message: string | null;

  /** The latest time the last package arrives. */
  @Expose()
  promisedBy: Date | null;
}

/** One delivery type for the whole checkout, with its charge. */
export class CheckoutDeliveryChoiceResource extends CheckoutDeliveryOptionResource {
  /** null while no charge is set for this delivery type. */
  @Expose()
  fee: number | null;

  @Expose()
  isFree: boolean;

  @Expose()
  freeDeliveryAbove: number | null;

  @Expose()
  minOrderValue: number | null;

  /** "Add ₹101 more for free delivery"; null when it is free or never becomes free. */
  @Expose()
  amountForFreeDelivery: number | null;
}

export class CheckoutItemResource extends BaseResource {
  /** null for Buy Now. */
  @Expose()
  cartItemId: string | null;

  @Expose()
  listingId: string;

  @Expose()
  variantId: string;

  @Expose()
  productId: string;

  @Expose()
  title: string;

  @Expose()
  @Type(() => ShopRefResource)
  brand: ShopRefResource;

  @Expose()
  size: string;

  @Expose()
  colour: string;

  /** Platform SKU of the size. */
  @Expose()
  sku: string;

  /** Loads without a token. */
  @Expose()
  imageUrl: string | null;

  @Expose()
  @Type(() => ShopRefResource)
  seller: ShopRefResource;

  @Expose()
  quantity: number;

  /** The most the quantity picker should offer. */
  @Expose()
  maxQuantity: number;

  @Expose()
  mrp: number;

  @Expose()
  sellingPrice: number;

  @Expose()
  discountPercent: number;

  /** mrp × quantity. */
  @Expose()
  lineMrp: number;

  /** sellingPrice × quantity, before the coupon. */
  @Expose()
  lineTotal: number;

  @Expose()
  couponDiscount: number;

  /** What the shopper pays for this item, without delivery; null while it cannot be priced. */
  @Expose()
  payable: number | null;

  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  /** What each delivery type could do for this item alone. */
  @Expose()
  @Type(() => CheckoutDeliveryOptionResource)
  deliveryOptions: CheckoutDeliveryOptionResource[];

  /** false: one of the issues is about this item. */
  @Expose()
  isAvailable: boolean;
}

export class CheckoutPackageItemResource extends BaseResource {
  @Expose()
  cartItemId: string | null;

  @Expose()
  listingId: string;

  @Expose()
  quantity: number;
}

/** A package. An item in two packages is sent from two places. */
export class CheckoutFulfillmentResource extends BaseResource {
  /** 1, 2, 3 … */
  @Expose()
  number: number;

  @Expose()
  @Type(() => ShopRefResource)
  seller: ShopRefResource;

  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  @Expose()
  deliveryTypeLabel: string;

  @Expose()
  promisedBy: Date;

  @Expose()
  @Type(() => CheckoutPackageItemResource)
  items: CheckoutPackageItemResource[];
}

export class CheckoutPaymentOptionResource extends BaseResource {
  @ApiProperty({ enum: PaymentMethod })
  @Expose()
  method: PaymentMethod;

  @Expose()
  isAvailable: boolean;

  /**
   * COD_DISABLED, COD_MIN_ORDER_VALUE, COD_MAX_ORDER_VALUE, COD_NOT_SERVED, NOT_CONFIGURED or
   * PREPAID_NOT_READY.
   */
  @Expose()
  reason: string | null;

  @Expose()
  message: string | null;

  /** Added to the order when this method is chosen. */
  @Expose()
  fee: number;
}

export class CheckoutCouponResultResource extends BaseResource {
  @Expose()
  code: string;

  @Expose()
  title: string | null;

  @Expose()
  isApplied: boolean;

  /** true: the checkout chose it, because none was sent and autoApplyCoupon was. */
  @Expose()
  isAutomatic: boolean;

  /** Off the items and off the delivery fee together. */
  @Expose()
  discount: number;

  @ApiProperty({ enum: COUPON_REASONS, nullable: true })
  @Expose()
  reason: CouponReason | null;

  @Expose()
  message: string | null;
}

export class CheckoutTaxResource extends BaseResource {
  @Expose()
  taxableValue: number;

  @Expose()
  cgst: number;

  @Expose()
  sgst: number;

  @Expose()
  igst: number;

  @Expose()
  total: number;

  /** true: the prices contain it already. false: it was added to them in grandTotal. */
  @Expose()
  isIncludedInPrices: boolean;
}

/**
 * grandTotal = itemsTotal − couponDiscount + shippingFee + codFee, plus tax.total when GST is not
 * included in the prices. What is not known yet is null.
 */
export class CheckoutPricingResource extends BaseResource {
  @ApiProperty({ example: 'INR' })
  @Expose()
  currency: string;

  @Expose()
  totalMrp: number;

  /** totalMrp − itemsTotal. */
  @Expose()
  productDiscount: number;

  @Expose()
  itemsTotal: number;

  @Expose()
  couponDiscount: number;

  /** One charge for the customer, however many packages there are. After shippingDiscount. */
  @Expose()
  shippingFee: number | null;

  /** What a free-delivery coupon took off; shippingFee is already without it. */
  @Expose()
  shippingDiscount: number;

  @Expose()
  codFee: number | null;

  /** GST of the goods and the fees. */
  @Expose()
  @Type(() => CheckoutTaxResource)
  tax: CheckoutTaxResource | null;

  @Expose()
  grandTotal: number | null;

  /** productDiscount + couponDiscount + shippingDiscount. */
  @Expose()
  totalSavings: number;
}

export class CheckoutIssueResource extends BaseResource {
  /** The error code placing the order would answer with, e.g. INSUFFICIENT_STOCK. */
  @Expose()
  code: string;

  /** A finer cause, e.g. CUTOFF_PASSED or GST_RATE. */
  @Expose()
  reason: string | null;

  @Expose()
  message: string;

  /** The item it is about; null for the whole checkout. */
  @Expose()
  cartItemId: string | null;

  @Expose()
  listingId: string | null;

  /** Numbers, e.g. { "available": 1 } or { "missingAmount": 101 }. */
  @Expose()
  @Transform(({ obj }) => obj.details)
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  details: Record<string, unknown> | null;
}

/** POST /user/checkout/preview. */
export class CheckoutPreviewResource extends BaseResource {
  /** Send it to POST /user/orders with the same choices; null while the order cannot be placed. */
  @Expose()
  checkoutToken: string | null;

  /** After this, ask for a new preview. */
  @Expose()
  expiresAt: Date | null;

  @Expose()
  canPlaceOrder: boolean;

  @ApiProperty({ enum: CheckoutSource })
  @Expose()
  source: CheckoutSource;

  @Expose()
  @Type(() => CheckoutAddressResource)
  address: CheckoutAddressResource;

  @Expose()
  @Type(() => CheckoutItemResource)
  items: CheckoutItemResource[];

  @Expose()
  @Type(() => CheckoutDeliveryChoiceResource)
  deliveryOptions: CheckoutDeliveryChoiceResource[];

  /** The packages this order would be sent in. */
  @Expose()
  @Type(() => CheckoutFulfillmentResource)
  fulfillments: CheckoutFulfillmentResource[];

  @Expose()
  @Type(() => CheckoutPaymentOptionResource)
  paymentOptions: CheckoutPaymentOptionResource[];

  /** null when no code was sent. */
  @Expose()
  @Type(() => CheckoutCouponResultResource)
  coupon: CheckoutCouponResultResource | null;

  @Expose()
  @Type(() => CheckoutPricingResource)
  pricing: CheckoutPricingResource;

  /** Everything that has to be solved before the order can be placed; empty when nothing. */
  @Expose()
  @Type(() => CheckoutIssueResource)
  issues: CheckoutIssueResource[];
}

/** A coupon judged for the shopper's items. */
export class CheckoutCouponResource extends BaseResource {
  /** SELLER: one seller's coupon, for that seller's items only. PLATFORM: an Ad2Ship coupon. */
  @ApiProperty({ enum: ['SELLER', 'PLATFORM'] })
  @Expose()
  scope: 'SELLER' | 'PLATFORM';

  /** SELLER only. */
  @Expose()
  @Type(() => ShopRefResource)
  seller: ShopRefResource | null;

  /** The coupon that saves the most; at most one in the whole list. */
  @Expose()
  @Transform(({ value }) => value === true)
  isRecommended: boolean;

  @Expose()
  code: string;

  @Expose()
  title: string;

  @Expose()
  description: string | null;

  @ApiProperty({ enum: CouponDiscountType })
  @Expose()
  discountType: CouponDiscountType;
  @Expose() buyQuantity: number | null;
  @Expose() rewardQuantity: number | null;
  @Expose() repeatLimit: number | null;

  /** Rupees for FIXED, percent for PERCENT. */
  @Expose()
  discountValue: number;

  @Expose()
  maxDiscount: number | null;

  /** Of the items the coupon applies to. */
  @Expose()
  minOrderValue: number | null;

  @Expose()
  endsAt: Date | null;

  /** Empty = every payment method. */
  @ApiProperty({ enum: PaymentMethod, isArray: true })
  @Expose()
  paymentMethods: PaymentMethod[];

  /** Empty = every delivery type. */
  @ApiProperty({ enum: DeliveryType, isArray: true })
  @Expose()
  deliveryTypes: DeliveryType[];

  @Expose()
  firstOrderOnly: boolean;

  @Expose()
  isApplicable: boolean;

  /** What it takes off these items and their delivery; 0 when it does not apply. */
  @Expose()
  discount: number;

  /**
   * What the shopper really pays less. Below discount when the order falls under the free-delivery
   * limit because of it. The list is sorted by it: the first applicable coupon is the best one.
   */
  @Expose()
  savings: number;

  /** Change of the delivery fee, e.g. 49 when free delivery is lost, -49 when it becomes free. */
  @Expose()
  deliveryFeeChange: number;

  @ApiProperty({ enum: COUPON_REASONS, nullable: true })
  @Expose()
  reason: CouponReason | null;

  @Expose()
  message: string | null;

  /** MIN_ORDER_VALUE: rupees still missing. */
  @Expose()
  missingAmount: number | null;
}

/** The coupon chosen for the cart, judged for the cart as it is now. */
export class CartCouponResource extends CheckoutCouponResource {
  @Expose()
  chosenAt: Date;
}

/** GET, POST and DELETE /user/cart/coupon. */
export class CartCouponStateResource extends BaseResource {
  /** null when no coupon is chosen. */
  @Expose()
  @Type(() => CartCouponResource)
  coupon: CartCouponResource | null;
}
