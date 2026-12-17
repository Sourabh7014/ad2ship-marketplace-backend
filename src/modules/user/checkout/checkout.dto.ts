import { CheckoutSource, DeliveryType, PaymentMethod } from '@prisma/client';
import {
  BooleanField,
  EnumField,
  FilterListField,
  IdField,
  IdListField,
  IntField,
  NestedListField,
  TextField,
} from '@/common/validation/fields';
import { MAX_CART_ITEMS, MAX_QUANTITY_PER_ITEM } from '../shopping/shop-rules';

export class CheckoutItemDto {
  /** The seller's offer, from the product page. */
  @IdField('Item')
  listingId!: string;

  @IntField('Quantity', { min: 1, max: MAX_QUANTITY_PER_ITEM })
  quantity!: number;
}

/** How to deliver one item. Name it by cartItemId (cart) or listingId (cart and Buy Now). */
export class DeliverySelectionDto {
  @IdField('Cart item', { optional: true })
  cartItemId?: string;

  @IdField('Item', { optional: true })
  listingId?: string;

  @EnumField(DeliveryType, 'Delivery type')
  deliveryType!: DeliveryType;
}

/**
 * What is bought, where it goes and how. Prices, discounts, taxes, sellers and stock are never
 * read from the request.
 */
export class CheckoutChoicesDto {
  /** CART: the cart, or the items in cartItemIds. BUY_NOW: the items in `items`; the cart is not touched. */
  @EnumField(CheckoutSource, 'Checkout source')
  source!: CheckoutSource;

  /** One of GET /user/addresses. */
  @IdField('Address')
  addressId!: string;

  /** CART only. Left out = the whole cart; an empty list is refused. */
  @IdListField('Cart items', 'Cart item', MAX_CART_ITEMS, { optional: true })
  cartItemIds?: string[];

  /** BUY_NOW only. */
  @NestedListField(() => CheckoutItemDto, 'Items', MAX_CART_ITEMS, {
    optional: true,
  })
  items?: CheckoutItemDto[];

  /** For every item without a choice in deliverySelections. */
  @EnumField(DeliveryType, 'Delivery type', { optional: true })
  deliveryType?: DeliveryType;

  /** For a mixed order: the items that go another way. Required for every item when deliveryType is left out. */
  @NestedListField(
    () => DeliverySelectionDto,
    'Delivery choices',
    MAX_CART_ITEMS,
    { optional: true },
  )
  deliverySelections?: DeliverySelectionDto[];

  /** One coupon per order. Leave it out to remove the coupon. */
  @TextField('Coupon code', 40, { optional: true })
  couponCode?: string;

  /**
   * true: when no couponCode is sent, use the best public coupon, if Ad2Ship has switched that on.
   * coupon.isAutomatic says that it happened. A code that is sent is never replaced.
   */
  @BooleanField('Apply the best coupon', { optional: true })
  autoApplyCoupon?: boolean;
}

/** Body of POST /user/checkout/preview. */
export class CheckoutPreviewDto extends CheckoutChoicesDto {
  /** Needed to get a token. UPI, cards and net banking are all PREPAID. */
  @EnumField(PaymentMethod, 'Payment method', { optional: true })
  paymentMethod?: PaymentMethod;
}

/** ?cartItemIds &deliveryType &deliverySelections &paymentMethod, all optional. */
export class CartCouponQueryDto {
  /** Only these cart items. Left out = the whole cart. */
  @FilterListField('Cart items', MAX_CART_ITEMS, { ids: true })
  cartItemIds?: string[];

  /** Left out: delivery rules are not checked and delivery fees not counted. */
  @EnumField(DeliveryType, 'Delivery type', { optional: true })
  deliveryType?: DeliveryType;

  /** listingId:SAME_DAY or listingId:STANDARD, for the items that do not use deliveryType. */
  @FilterListField('Delivery choices', MAX_CART_ITEMS, { maxLength: 60 })
  deliverySelections?: string[];

  /** Left out: not checked. */
  @EnumField(PaymentMethod, 'Payment method', { optional: true })
  paymentMethod?: PaymentMethod;
}

/** Body of POST /user/cart/coupon. */
export class ApplyCartCouponDto extends CartCouponQueryDto {
  @TextField('Coupon code', 40)
  code!: string;
}

/** ?source &cartItemIds &items &deliveryType &deliverySelections &paymentMethod */
export class CheckoutCouponsQueryDto {
  @EnumField(CheckoutSource, 'Checkout source')
  source!: CheckoutSource;

  /** CART only: cart item ids. Left out = the whole cart. */
  @FilterListField('Cart items', MAX_CART_ITEMS, { ids: true })
  cartItemIds?: string[];

  /** BUY_NOW only: listingId:quantity, e.g. 0198c0de-0000-7000-8000-000000000001:2 */
  @FilterListField('Items', MAX_CART_ITEMS, { maxLength: 40 })
  items?: string[];

  /** Left out for some items: delivery rules are not checked and fees not counted in savings. */
  @EnumField(DeliveryType, 'Delivery type', { optional: true })
  deliveryType?: DeliveryType;

  /** listingId:SAME_DAY or listingId:STANDARD, for the items that do not use deliveryType. */
  @FilterListField('Delivery choices', MAX_CART_ITEMS, { maxLength: 60 })
  deliverySelections?: string[];

  /** Left out: coupons are not checked against the payment method. */
  @EnumField(PaymentMethod, 'Payment method', { optional: true })
  paymentMethod?: PaymentMethod;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  /** Default 50. */
  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
