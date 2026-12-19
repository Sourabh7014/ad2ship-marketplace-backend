import {
  CouponAgreementStatus,
  CouponDiscountType,
  DeliveryType,
  DiscountFunding,
  PaymentMethod,
} from '@prisma/client';
import {
  BooleanField,
  ChoiceField,
  DateField,
  DateTimeField,
  DecimalField,
  EnumField,
  EnumListField,
  IdField,
  IdListField,
  FlagField,
  IntField,
  IntListField,
  TextField,
} from '@/common/validation/fields';

const MAX_AMOUNT = 10_000_000;
const MAX_TARGETS = 200;
const TARGETS = { optional: true, allowEmpty: true };

export const COUPON_STATES = [
  'ACTIVE',
  'INACTIVE',
  'UPCOMING',
  'EXPIRED',
] as const;
export type CouponState = (typeof COUPON_STATES)[number];

/** ?q (code or title) &state &fundedBy &sellerId &page &limit */
export class CouponListQueryDto {
  @TextField('Search text', 100, { optional: true })
  q?: string;

  /** ACTIVE: on and inside its dates. INACTIVE: turned off. */
  @ChoiceField(COUPON_STATES, 'State', { optional: true })
  state?: CouponState;

  @EnumField(DiscountFunding, 'Funding', { optional: true })
  fundedBy?: DiscountFunding;

  /** Coupons limited to this seller. */
  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** A new coupon is off until it is activated. */
export class CouponProductsDto {
  /** Paid units required per group of BUY_X_GET_Y. */
  @IntField('Buy quantity', { optional: true, min: 1, max: 1000 })
  buyQuantity?: number;
  @IntField('Reward quantity', { optional: true, min: 1, max: 1000 })
  rewardQuantity?: number;
  /** Omit for as many complete groups as are present. */
  @IntField('Repeat limit', {
    optional: true,
    nullable: true,
    min: 1,
    max: 1000,
  })
  repeatLimit?: number | null;
  @IdListField('productIds', 'productId', MAX_TARGETS, { optional: true })
  productIds?: string[];
  @IdListField('variantIds', 'variantId', MAX_TARGETS, { optional: true })
  variantIds?: string[];
  @IdListField('listingIds', 'listingId', MAX_TARGETS, { optional: true })
  listingIds?: string[];
  @IdListField('collectionIds', 'collectionId', MAX_TARGETS, { optional: true })
  collectionIds?: string[];
  @IdListField('excludedProductIds', 'excludedProductId', MAX_TARGETS, {
    optional: true,
  })
  excludedProductIds?: string[];
  @IdListField('excludedListingIds', 'excludedListingId', MAX_TARGETS, {
    optional: true,
  })
  excludedListingIds?: string[];
}
export class CreateCouponDto extends CouponProductsDto {
  /** 3 to 40 letters, digits, dashes or underscores; stored in capitals. */
  @TextField('Coupon code', 40, { min: 3 })
  code!: string;

  /** Shoppers see the title and the description. */
  @TextField('Title', 120)
  title!: string;

  @TextField('Description', 500, { optional: true })
  description?: string;

  @EnumField(CouponDiscountType, 'Discount type')
  discountType!: CouponDiscountType;

  /** Rupees for FIXED; percent of the items for PERCENT, of the delivery fee for FREE_SHIPPING (100 = free). */
  @DecimalField('Discount', { min: 0.01, max: MAX_AMOUNT })
  discountValue!: number;

  /** The most a PERCENT or FREE_SHIPPING coupon takes off per order, in rupees. */
  @DecimalField('Largest discount', {
    optional: true,
    min: 0.01,
    max: MAX_AMOUNT,
  })
  maxDiscount?: number;

  /** Selling prices of the items it applies to must reach this. */
  @DecimalField('Smallest order', { optional: true, min: 0, max: MAX_AMOUNT })
  minOrderValue?: number;

  /**
   * PLATFORM: Ad2Ship pays, sellers keep their full price. SELLER: the one seller in sellerIds
   * pays, for its own items. SHARED: the sellers in sellerIds pay sellerSharePercent, Ad2Ship the
   * rest. Sellers are invited, and nothing is paid by one who has not agreed.
   */
  @EnumField(DiscountFunding, 'Funding')
  fundedBy!: DiscountFunding;

  /** SHARED only: the percentage of the discount each seller pays for its own items; Ad2Ship pays the rest. */
  @DecimalField('Seller share %', { optional: true, min: 0.01, max: 99.99 })
  sellerSharePercent?: number;

  /** The most the campaign may cost altogether, in rupees. Left out = no limit. */
  @DecimalField('Campaign budget', {
    optional: true,
    min: 1,
    max: 1_000_000_000,
  })
  totalBudget?: number;

  /** The most it may cost per Indian day. */
  @DecimalField('Daily budget', { optional: true, min: 1, max: 1_000_000_000 })
  dailyBudget?: number;

  /** The most Ad2Ship pays of it. */
  @DecimalField('Ad2Ship budget', {
    optional: true,
    min: 1,
    max: 1_000_000_000,
  })
  platformBudget?: number;

  /** The most all sellers together pay. Each seller also has its own agreed commitment. */
  @DecimalField('Sellers budget', {
    optional: true,
    min: 1,
    max: 1_000_000_000,
  })
  sellerBudget?: number;

  /** The most one customer can save with it over all orders. */
  @DecimalField('Largest saving per customer', {
    optional: true,
    min: 0.01,
    max: MAX_AMOUNT,
  })
  maxDiscountPerCustomer?: number;

  /** How often a cancelled order gives the use back to one customer. Left out = always. */
  @IntField('Give-back limit per customer', {
    optional: true,
    min: 0,
    max: 100,
  })
  restoreLimitPerCustomer?: number;

  /** Percentages of a budget that raise an alert. Default 50, 75, 90, 100; [] = none. */
  @IntListField('Alert percentages', { min: 1, max: 100, maxItems: 10 })
  alertPercents?: number[];

  /** Items of any of these sellers, and … Exactly one for SELLER funding, at least one for SHARED. */
  @IdListField('Sellers', 'Seller', MAX_TARGETS, TARGETS)
  sellerIds?: string[];

  /** … of any of these brands, and … */
  @IdListField('Brands', 'Brand', MAX_TARGETS, TARGETS)
  brandIds?: string[];

  /** … in any of these categories or below them. Empty lists limit nothing. */
  @IdListField('Categories', 'Category', MAX_TARGETS, TARGETS)
  categoryIds?: string[];

  @DateTimeField('Starts at')
  startsAt!: Date;

  /** Excluded. Left out = no end. */
  @DateTimeField('Ends at', { optional: true })
  endsAt?: Date;

  /** Orders altogether. Left out = not limited. */
  @IntField('Usage limit', { optional: true, min: 1, max: 100_000_000 })
  usageLimit?: number;

  @IntField('Usage limit per customer', { optional: true, min: 1, max: 1000 })
  usageLimitPerCustomer?: number;

  @BooleanField('First order only', { optional: true })
  firstOrderOnly?: boolean;

  /** Empty = every payment method. */
  @EnumListField(PaymentMethod, 'Payment methods')
  paymentMethods?: PaymentMethod[];

  /** Only items sent this way count. Empty = every delivery type. */
  @EnumListField(DeliveryType, 'Delivery types')
  deliveryTypes?: DeliveryType[];

  /** true: cancelling the whole order gives the use back. An unpaid order always gives it back. */
  @BooleanField('Give back when cancelled')
  restoreOnCancel!: boolean;

  /** false: not in the shopper's list, works only when the code is typed. Default true. */
  @BooleanField('Show to shoppers', { optional: true })
  isListed?: boolean;
}

const CLEARABLE = { optional: true, nullable: true } as const;

/**
 * Only the fields sent are changed; null removes a limit. Once a customer has used the coupon its
 * code, discount, funding and targets are fixed. Changed terms are a new version: sellers who pay
 * for the coupon have to agree again before it works on their items.
 */
export class UpdateCouponDto extends CouponProductsDto {
  @TextField('Coupon code', 40, { optional: true, min: 3 })
  code?: string;

  @TextField('Title', 120, { optional: true, min: 1 })
  title?: string;

  @TextField('Description', 500, CLEARABLE)
  description?: string | null;

  @EnumField(CouponDiscountType, 'Discount type', { optional: true })
  discountType?: CouponDiscountType;

  @DecimalField('Discount', { optional: true, min: 0.01, max: MAX_AMOUNT })
  discountValue?: number;

  @DecimalField('Largest discount', {
    ...CLEARABLE,
    min: 0.01,
    max: MAX_AMOUNT,
  })
  maxDiscount?: number | null;

  @DecimalField('Smallest order', { ...CLEARABLE, min: 0, max: MAX_AMOUNT })
  minOrderValue?: number | null;

  @EnumField(DiscountFunding, 'Funding', { optional: true })
  fundedBy?: DiscountFunding;

  /** SHARED only: the percentage of the discount each seller pays for its own items; Ad2Ship pays the rest. */
  @DecimalField('Seller share %', { optional: true, min: 0.01, max: 99.99 })
  sellerSharePercent?: number;

  /** The most the campaign may cost altogether, in rupees. Left out = no limit. */
  @DecimalField('Campaign budget', { ...CLEARABLE, min: 1, max: 1_000_000_000 })
  totalBudget?: number | null;

  /** The most it may cost per Indian day. */
  @DecimalField('Daily budget', { ...CLEARABLE, min: 1, max: 1_000_000_000 })
  dailyBudget?: number | null;

  /** The most Ad2Ship pays of it. */
  @DecimalField('Ad2Ship budget', { ...CLEARABLE, min: 1, max: 1_000_000_000 })
  platformBudget?: number | null;

  /** The most all sellers together pay. Each seller also has its own agreed commitment. */
  @DecimalField('Sellers budget', { ...CLEARABLE, min: 1, max: 1_000_000_000 })
  sellerBudget?: number | null;

  /** The most one customer can save with it over all orders. */
  @DecimalField('Largest saving per customer', {
    ...CLEARABLE,
    min: 0.01,
    max: MAX_AMOUNT,
  })
  maxDiscountPerCustomer?: number | null;

  /** How often a cancelled order gives the use back to one customer. Left out = always. */
  @IntField('Give-back limit per customer', { ...CLEARABLE, min: 0, max: 100 })
  restoreLimitPerCustomer?: number | null;

  /** Percentages of a budget that raise an alert. Default 50, 75, 90, 100; [] = none. */
  @IntListField('Alert percentages', { min: 1, max: 100, maxItems: 10 })
  alertPercents?: number[];

  /** Replaces the list; [] removes the limit. */
  @IdListField('Sellers', 'Seller', MAX_TARGETS, TARGETS)
  sellerIds?: string[];

  @IdListField('Brands', 'Brand', MAX_TARGETS, TARGETS)
  brandIds?: string[];

  @IdListField('Categories', 'Category', MAX_TARGETS, TARGETS)
  categoryIds?: string[];

  @DateTimeField('Starts at', { optional: true })
  startsAt?: Date;

  @DateTimeField('Ends at', CLEARABLE)
  endsAt?: Date | null;

  @IntField('Usage limit', { ...CLEARABLE, min: 1, max: 100_000_000 })
  usageLimit?: number | null;

  @IntField('Usage limit per customer', { ...CLEARABLE, min: 1, max: 1000 })
  usageLimitPerCustomer?: number | null;

  @BooleanField('First order only', { optional: true })
  firstOrderOnly?: boolean;

  @EnumListField(PaymentMethod, 'Payment methods')
  paymentMethods?: PaymentMethod[];

  @EnumListField(DeliveryType, 'Delivery types')
  deliveryTypes?: DeliveryType[];

  @BooleanField('Give back when cancelled', { optional: true })
  restoreOnCancel?: boolean;

  @BooleanField('Show to shoppers', { optional: true })
  isListed?: boolean;
}

/** ?page &limit */
export class PageQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** ?status &page &limit */
export class AgreementListQueryDto extends PageQueryDto {
  @EnumField(CouponAgreementStatus, 'Status', { optional: true })
  status?: CouponAgreementStatus;
}

export class InviteSellerDto {
  @IdField('Seller')
  sellerId!: string;
}

/** ?seen &page &limit */
export class AlertListQueryDto extends PageQueryDto {
  /** false: only new alerts. */
  @FlagField('Seen', { optional: true })
  seen?: boolean;
}

/** ?from &to (Indian dates, both included) &couponId &fundedBy &page &limit */
export class CouponReportQueryDto extends PageQueryDto {
  @DateField('From date', { optional: true })
  from?: string;

  @DateField('To date', { optional: true })
  to?: string;

  @IdField('Coupon', { optional: true })
  couponId?: string;

  @EnumField(DiscountFunding, 'Funding', { optional: true })
  fundedBy?: DiscountFunding;
}

/** The same filters; one file holds up to 1000 coupons. */
export class CouponReportExportQueryDto {
  @DateField('From date', { optional: true })
  from?: string;

  @DateField('To date', { optional: true })
  to?: string;

  @IdField('Coupon', { optional: true })
  couponId?: string;

  @EnumField(DiscountFunding, 'Funding', { optional: true })
  fundedBy?: DiscountFunding;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 1000 })
  limit?: number;
}
