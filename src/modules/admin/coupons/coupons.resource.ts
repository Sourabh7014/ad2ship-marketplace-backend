import { CouponReview, CouponTarget } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import {
  CouponAgreementStatus,
  CouponBudgetKind,
  CouponDiscountType,
  CouponRedemptionStatus,
  DeliveryType,
  DiscountFunding,
  OrderStatus,
  PaymentMethod,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { ORDER_STATUS_LABEL } from '@/common/messages/labels';
import { BaseResource } from '@/common/resources/base.resource';
import {
  CampaignTermsResource,
  CouponSpendingResource,
  FunderShareResource,
  UnitEconomicsResource,
  budgetLabel,
} from '@/modules/coupons/coupon-campaign.resource';
import { COUPON_STATES, CouponState } from './dto';

export class CouponTargetResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

interface TargetRow {
  seller: { id: string; displayName: string } | null;
  brand: { id: string; name: string } | null;
  category: { id: string; name: string } | null;
}
const targets = (obj: { targets?: TargetRow[] }) => obj.targets ?? [];

function couponState(c: {
  isActive: boolean;
  startsAt: Date | string;
  endsAt: Date | string | null;
}): CouponState {
  const now = Date.now();
  if (c.endsAt && +new Date(c.endsAt) <= now) return 'EXPIRED';
  if (!c.isActive) return 'INACTIVE';
  return +new Date(c.startsAt) > now ? 'UPCOMING' : 'ACTIVE';
}

export class CouponFunderResource extends FunderShareResource {
  @Expose()
  budget: number | null;
}

/** Money in rupees. */
export class CouponResource extends BaseResource {
  @Expose() ownerSellerId: string | null;
  @ApiProperty({ enum: CouponReview, nullable: true })
  @Expose()
  review: CouponReview | null;
  @Expose() reviewReason: string | null;
  @Expose() suspended: boolean;
  @Expose() buyQuantity: number | null;
  @Expose() rewardQuantity: number | null;
  @Expose() repeatLimit: number | null;
  @Expose()
  @Transform(({ obj }) =>
    (obj.targets ?? []).flatMap((t: CouponTarget) => t.productId ?? []),
  )
  productIds: string[];
  @Expose()
  @Transform(({ obj }) =>
    (obj.targets ?? []).flatMap((t: CouponTarget) => t.variantId ?? []),
  )
  variantIds: string[];
  @Expose()
  @Transform(({ obj }) =>
    (obj.targets ?? []).flatMap((t: CouponTarget) => t.listingId ?? []),
  )
  listingIds: string[];
  @Expose()
  @Transform(({ obj }) =>
    (obj.targets ?? []).flatMap((t: CouponTarget) => t.collectionId ?? []),
  )
  collectionIds: string[];
  @Expose()
  @Transform(({ obj }) =>
    (obj.targets ?? []).flatMap((t: CouponTarget) => t.excludedProductId ?? []),
  )
  excludedProductIds: string[];
  @Expose()
  @Transform(({ obj }) =>
    (obj.targets ?? []).flatMap((t: CouponTarget) => t.excludedListingId ?? []),
  )
  excludedListingIds: string[];
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  title: string;

  @Expose()
  description: string | null;

  @ApiProperty({ enum: CouponDiscountType })
  @Expose()
  discountType: CouponDiscountType;

  /** Rupees for FIXED; percent of the items for PERCENT, of the delivery fee for FREE_SHIPPING. */
  @Expose()
  discountValue: number;

  @Expose()
  maxDiscount: number | null;

  @Expose()
  minOrderValue: number | null;

  @ApiProperty({ enum: DiscountFunding })
  @Expose()
  fundedBy: DiscountFunding;

  /** Who pays which share, with the most each pays altogether. */
  @Expose()
  @Type(() => CouponFunderResource)
  funders: CouponFunderResource[];

  /** Goes up when the terms change; every order keeps the version it was placed with. */
  @Expose()
  version: number;

  /** null = no limit, like the next three. */
  @Expose()
  totalBudget: number | null;

  @Expose()
  dailyBudget: number | null;

  @Expose()
  maxDiscountPerCustomer: number | null;

  @Expose()
  restoreLimitPerCustomer: number | null;

  /** Percentages of a budget that raise an alert. */
  @Expose()
  alertPercents: number[];

  /** Empty = every seller. */
  @Expose()
  @Transform(({ obj }) =>
    targets(obj).flatMap((t) =>
      t.seller ? [{ id: t.seller.id, name: t.seller.displayName }] : [],
    ),
  )
  @ApiProperty({ type: () => CouponTargetResource, isArray: true })
  sellers: CouponTargetResource[];

  /** Empty = every brand. */
  @Expose()
  @Transform(({ obj }) =>
    targets(obj).flatMap((t) =>
      t.brand ? [{ id: t.brand.id, name: t.brand.name }] : [],
    ),
  )
  @ApiProperty({ type: () => CouponTargetResource, isArray: true })
  brands: CouponTargetResource[];

  /** With everything below them. Empty = every category. */
  @Expose()
  @Transform(({ obj }) =>
    targets(obj).flatMap((t) =>
      t.category ? [{ id: t.category.id, name: t.category.name }] : [],
    ),
  )
  @ApiProperty({ type: () => CouponTargetResource, isArray: true })
  categories: CouponTargetResource[];

  @Expose()
  startsAt: Date;

  /** Excluded; null = no end. */
  @Expose()
  endsAt: Date | null;

  @Expose()
  usageLimit: number | null;

  @Expose()
  usageLimitPerCustomer: number | null;

  /** Orders that use it, without those that gave it back. */
  @Expose()
  usedCount: number;

  @Expose()
  firstOrderOnly: boolean;

  /** Empty = every payment method. */
  @ApiProperty({ enum: PaymentMethod, isArray: true })
  @Expose()
  paymentMethods: PaymentMethod[];

  /** Empty = every delivery type. */
  @ApiProperty({ enum: DeliveryType, isArray: true })
  @Expose()
  deliveryTypes: DeliveryType[];

  @Expose()
  restoreOnCancel: boolean;

  @Expose()
  isListed: boolean;

  @Expose()
  isActive: boolean;

  @ApiProperty({ enum: COUPON_STATES })
  @Expose()
  @Transform(({ obj }) => couponState(obj))
  state: CouponState;

  @Expose()
  createdById: string | null;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

export class CouponOrderResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus })
  @Expose()
  status: OrderStatus;

  @Expose()
  @Transform(({ obj }) => ORDER_STATUS_LABEL[obj.status as OrderStatus])
  statusLabel: string;

  @ApiProperty({ enum: PaymentMethod })
  @Expose()
  paymentMethod: PaymentMethod;

  @Expose()
  grandTotal: number;
}

/** Name only: contact details need customer.read. */
export class CouponCustomerResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string | null;
}

/** GET coupons/:id/redemptions */
export class CouponRedemptionResource extends BaseResource {
  @Expose()
  id: string;

  /** Version of the coupon the order was placed with. */
  @Expose()
  couponVersion: number;

  /** Off the items and the delivery fee together. */
  @Expose()
  discountAmount: number;

  /** Taken back since, because items were cancelled or returned. */
  @Expose()
  reversedAmount: number;

  /** RESERVED: the order is not paid yet. RELEASED: given back, it no longer counts. */
  @ApiProperty({ enum: CouponRedemptionStatus })
  @Expose()
  status: CouponRedemptionStatus;

  @Expose()
  @Type(() => CouponCustomerResource)
  user: CouponCustomerResource;

  @Expose()
  @Type(() => CouponOrderResource)
  order: CouponOrderResource;

  @Expose()
  createdAt: Date;

  @Expose()
  releasedAt: Date | null;
}

/** A seller's consent to pay for a coupon. */
export class AdminCouponAgreementResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: CouponAgreementStatus })
  @Expose()
  status: CouponAgreementStatus;

  @Expose()
  @Transform(({ obj }) =>
    obj.seller ? { id: obj.seller.id, name: obj.seller.displayName } : null,
  )
  @ApiProperty({ type: () => CouponTargetResource })
  seller: CouponTargetResource;

  @Expose()
  couponVersion: number;

  @Expose()
  sharePercent: number;

  /** The most the seller pays; null until it agreed. */
  @Expose()
  maxCommitment: number | null;

  /** What was agreed, word for word. */
  @Expose()
  @Type(() => CampaignTermsResource)
  terms: CampaignTermsResource;

  /** What the seller has paid so far, over all of its agreements for this coupon. */
  @Expose()
  @Transform(({ obj }) =>
    obj.budget ? CouponSpendingResource.transform(obj.budget) : null,
  )
  @ApiProperty({ type: () => CouponSpendingResource, nullable: true })
  spending: CouponSpendingResource | null;

  @Expose()
  respondedAt: Date | null;

  @Expose()
  endedAt: Date | null;

  @Expose()
  reason: string | null;

  @Expose()
  createdAt: Date;
}

export class CouponAlertPointResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  percent: number;

  @Expose()
  seenAt: Date | null;

  @Expose()
  createdAt: Date;
}

export class CouponBudgetResource extends CouponSpendingResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: CouponBudgetKind })
  @Expose()
  kind: CouponBudgetKind;

  @Expose()
  @Transform(({ obj }) => budgetLabel(obj.kind, obj.key))
  label: string;

  /** SELLER only. */
  @Expose()
  @Transform(({ obj }) =>
    obj.seller ? { id: obj.seller.id, name: obj.seller.displayName } : null,
  )
  @ApiProperty({ type: () => CouponTargetResource, nullable: true })
  seller: CouponTargetResource | null;

  @Expose()
  @Type(() => CouponAlertPointResource)
  alerts: CouponAlertPointResource[];
}

/** GET coupons/:id/budget */
export class CouponBudgetStateResource extends BaseResource {
  @Expose()
  @Type(() => CouponResource)
  coupon: CouponResource;

  /** The campaign, today, every funder and every seller; empty until the coupon is used. */
  @Expose()
  @Type(() => CouponBudgetResource)
  budgets: CouponBudgetResource[];
}

/** GET coupons/:id/impact */
export class CouponImpactResource extends BaseResource {
  /** Always true: settlement decides the real amounts. */
  @Expose()
  isEstimate: boolean;

  @ApiProperty({
    type: String,
    isArray: true,
    example: ['GST_TCS', 'TDS_194O'],
  })
  @Expose()
  notIncluded: string[];

  @Expose()
  minOrderValue: number | null;

  /** Sellers who agreed to the present terms. */
  @Expose()
  agreedSellers: number;

  /** The most they pay together. */
  @Expose()
  @Transform(({ value }) => Number(value))
  maxSellerCommitment: number;

  @Expose()
  @Type(() => UnitEconomicsResource)
  items: UnitEconomicsResource[];
}

/** GET coupon-alerts */
export class CouponAlertResource extends CouponAlertPointResource {
  @Expose()
  usedAmount: number;

  @Expose()
  limitAmount: number;

  /** Campaign, Day 2026-12-16, Ad2Ship, All sellers or Seller commitment. */
  @Expose()
  @Transform(({ obj }) => budgetLabel(obj.budget.kind, obj.budget.key))
  budgetLabel: string;

  @Expose()
  @Transform(({ obj }) => obj.budget.coupon)
  @ApiProperty({
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      code: { type: 'string' },
      title: { type: 'string' },
    },
  })
  coupon: { id: string; code: string; title: string };
}

/** Recorded amounts of confirmed orders. netDiscount = grossDiscount − reversed. */
export class CouponDayReportResource extends BaseResource {
  /** The Indian day; left out in totals. */
  @ApiProperty({ type: String, required: false, example: '2026-12-16' })
  @Expose()
  day?: string;

  @Expose()
  uses: number;

  @Expose()
  orders: number;

  /** Different customers. Days do not add up to the total: one customer may come back. */
  @Expose()
  customers: number;

  /** Selling prices of the items that got a coupon. */
  @Expose()
  eligibleSales: number;

  @Expose()
  grossDiscount: number;

  /** The part of it that was taken off delivery fees. */
  @Expose()
  shippingDiscount: number;

  @Expose()
  sellerFunded: number;

  @Expose()
  platformFunded: number;

  @Expose()
  otherFunded: number;

  @Expose()
  reversed: number;

  @Expose()
  reversedSellerFunded: number;

  @Expose()
  reversedPlatformFunded: number;

  @Expose()
  netDiscount: number;

  /** The funders' parts add up to the discounts. false needs a look by the engineers. */
  @Expose()
  isBalanced: boolean;
}

/** A coupon in GET coupon-reports. */
export class CouponReportResource extends CouponDayReportResource {
  @Expose()
  couponId: string;

  @Expose()
  code: string;

  @Expose()
  title: string;

  @ApiProperty({ enum: DiscountFunding })
  @Expose()
  fundedBy: DiscountFunding;

  @Expose()
  isActive: boolean;

  @Expose()
  totalBudget: number | null;

  /** Over all of its time, not only these dates; null without a budget. */
  @Expose()
  remainingBudget: number | null;
}
