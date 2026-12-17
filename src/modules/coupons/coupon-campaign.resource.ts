import { ApiProperty } from '@nestjs/swagger';
import {
  CouponAgreementStatus,
  CouponBudgetKind,
  CouponDiscountType,
  DeliveryType,
  DiscountFunding,
  FunderType,
  PaymentMethod,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** Shapes the admin and the seller panel share. Money in rupees. */

interface BudgetRow {
  limitAmount: number | null;
  reserved: number;
  confirmed: number;
  reversed: number;
}
const round = (n: number) => Math.round(n * 100) / 100;
const net = (b: BudgetRow) => round(b.confirmed - b.reversed);

/** net = confirmed − reversed; remaining = limit − reserved − net. */
export class CouponSpendingResource extends BaseResource {
  /** null = no limit. */
  @Expose()
  @Transform(({ obj }) => obj.limitAmount)
  limit: number | null;

  /** Held by orders that are not paid yet. */
  @Expose()
  reserved: number;

  @Expose()
  confirmed: number;

  /** Cancelled or returned after it was confirmed. */
  @Expose()
  reversed: number;

  @Expose()
  @Transform(({ obj }) => net(obj))
  net: number;

  /** Still to spend; null without a limit, 0 when a limit was lowered below what is spent. */
  @Expose()
  @Transform(({ obj }) =>
    obj.limitAmount === null
      ? null
      : Math.max(0, round(obj.limitAmount - obj.reserved - net(obj))),
  )
  remaining: number | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.limitAmount
      ? Math.floor(((obj.reserved + net(obj)) * 100) / obj.limitAmount)
      : null,
  )
  usedPercent: number | null;
}

/** One unit sold with the coupon: an estimate, never a settlement amount. */
export class UnitEconomicsResource extends BaseResource {
  @Expose()
  listingId: string;

  @Expose()
  sellerId: string;

  @Expose()
  sellerName: string;

  @Expose()
  sku: string;

  @Expose()
  title: string;

  @Expose()
  size: string;

  @Expose()
  sellingPrice: number;

  @Expose()
  customerDiscount: number;

  @Expose()
  customerPays: number;

  @Expose()
  sellerContribution: number;

  @Expose()
  platformContribution: number;

  @Expose()
  otherContribution: number;

  /** By today's commission rules, on the selling price; null when no rule covers the item. */
  @Expose()
  estimatedCommission: number | null;

  /** sellingPrice − sellerContribution − estimatedCommission; null without a commission rule. */
  @Expose()
  estimatedReceivable: number | null;
}

export class FunderShareResource extends BaseResource {
  @ApiProperty({ enum: FunderType })
  @Expose()
  type: FunderType;

  @Expose()
  @Transform(({ value }) => Number(value))
  sharePercent: number;
}

/** Exactly what a seller is asked to agree to. */
export class CampaignTermsResource extends BaseResource {
  @Expose()
  code: string;

  @ApiProperty({ enum: CouponDiscountType })
  @Expose()
  discountType: CouponDiscountType;
  @Expose() buyQuantity?: number | null;
  @Expose() rewardQuantity?: number | null;
  @Expose() repeatLimit?: number | null;
  @Expose() productIds?: string[];
  @Expose() variantIds?: string[];
  @Expose() listingIds?: string[];
  @Expose() collectionIds?: string[];
  @Expose() excludedProductIds?: string[];
  @Expose() excludedListingIds?: string[];

  @Expose()
  @Transform(({ value }) => Number(value))
  discountValue: number;

  @Expose()
  @Transform(({ value }) => (value === null ? null : Number(value)))
  maxDiscount: number | null;

  @Expose()
  @Transform(({ value }) => (value === null ? null : Number(value)))
  minOrderValue: number | null;

  @Expose()
  startsAt: Date;

  @Expose()
  endsAt: Date | null;

  @Expose()
  usageLimit: number | null;

  @Expose()
  usageLimitPerCustomer: number | null;

  @Expose()
  firstOrderOnly: boolean;

  @ApiProperty({ enum: PaymentMethod, isArray: true })
  @Expose()
  paymentMethods: PaymentMethod[];

  @ApiProperty({ enum: DeliveryType, isArray: true })
  @Expose()
  deliveryTypes: DeliveryType[];

  /** Who pays which share of the discount. */
  @Expose()
  @Type(() => FunderShareResource)
  funding: FunderShareResource[];

  /** Empty = every brand. */
  @Expose()
  brandIds: string[];

  /** Empty = every category. */
  @Expose()
  categoryIds: string[];
}

export class CampaignRefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  title: string;

  @Expose()
  description: string | null;

  @ApiProperty({ enum: DiscountFunding })
  @Expose()
  fundedBy: DiscountFunding;

  /** The coupon is on. It only works on items of sellers who agreed. */
  @Expose()
  isActive: boolean;
}

/** A campaign as one seller sees it: its own agreement, and nothing about others. */
export class SellerCampaignResource extends BaseResource {
  /** The agreement: use this id in the other routes. */
  @Expose()
  id: string;

  @ApiProperty({ enum: CouponAgreementStatus })
  @Expose()
  status: CouponAgreementStatus;

  @Expose()
  @Type(() => CampaignRefResource)
  coupon: CampaignRefResource;

  /** The seller's share of every discount on its own items, in percent. */
  @Expose()
  sharePercent: number;

  @Expose()
  @Type(() => CampaignTermsResource)
  terms: CampaignTermsResource;

  /** Send it back when agreeing: it proves which terms were on the screen. */
  @Expose()
  termsHash: string;

  /** The most the seller pays, set when it agreed. */
  @Expose()
  maxCommitment: number | null;

  /** What it has paid so far; null before it agreed. */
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

/** GET seller/campaigns/:id/estimate */
export class CampaignEstimateResource extends BaseResource {
  /** Always true: settlement decides the real amounts. */
  @Expose()
  isEstimate: boolean;

  /** What the estimate leaves out. */
  @ApiProperty({
    type: String,
    isArray: true,
    example: ['GST_TCS', 'TDS_194O'],
  })
  @Expose()
  notIncluded: string[];

  /** The order has to reach this before the coupon applies at all. */
  @Expose()
  minOrderValue: number | null;

  @Expose()
  @Type(() => UnitEconomicsResource)
  items: UnitEconomicsResource[];
}

/** One seller's part of a campaign it paid for. */
export class SellerCampaignReportResource extends BaseResource {
  @Expose()
  couponId: string;

  @Expose()
  code: string;

  @Expose()
  title: string;

  @Expose()
  orders: number;

  @Expose()
  units: number;

  /** Selling prices of the seller's items that got the coupon. */
  @Expose()
  sales: number;

  @Expose()
  customerDiscount: number;

  @Expose()
  sellerFunded: number;

  @Expose()
  platformFunded: number;

  @Expose()
  reversedSellerFunded: number;

  /** What the campaign cost the seller. Recorded order amounts, not yet a settlement. */
  @Expose()
  netSellerFunded: number;
}

export const budgetLabel = (kind: CouponBudgetKind, key: string) =>
  ({
    [CouponBudgetKind.TOTAL]: 'Campaign',
    [CouponBudgetKind.DAILY]: `Day ${key.slice(6)}`,
    [CouponBudgetKind.FUNDER]:
      key === 'FUNDER:PLATFORM' ? 'Ad2Ship' : 'All sellers',
    [CouponBudgetKind.SELLER]: 'Seller commitment',
  })[kind];
