import { FunderType, Prisma } from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { sha256 } from './checkout-token.service';

/**
 * The terms of a coupon as plain data: what a seller agrees to, and what an order keeps. Amounts
 * are rupees as text ("100.00"), so they are stored and hashed exactly.
 */

/** Who pays first when a paisa is left over. */
export const FUNDER_ORDER: FunderType[] = [
  FunderType.BRAND,
  FunderType.BANK,
  FunderType.SELLER,
  FunderType.PLATFORM,
];

const money = (value: { toString(): string } | null) =>
  value === null ? null : (toPaise(value) / 100).toFixed(2);

/** The coupon columns that are terms. Title, listing and alerts are not. */
export interface TermsSource {
  code: string;
  version: number;
  title: string;
  discountType: string;
  discountValue: Prisma.Decimal | string;
  maxDiscount: Prisma.Decimal | string | null;
  minOrderValue: Prisma.Decimal | string | null;
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  usageLimitPerCustomer: number | null;
  maxDiscountPerCustomer: Prisma.Decimal | string | null;
  firstOrderOnly: boolean;
  paymentMethods: string[];
  deliveryTypes: string[];
  restoreOnCancel: boolean;
  restoreLimitPerCustomer: number | null;
  funders: { type: FunderType; sharePercent: Prisma.Decimal | string }[];
  buyQuantity?: number | null;
  rewardQuantity?: number | null;
  repeatLimit?: number | null;
  targets: {
    productId?: string | null;
    variantId?: string | null;
    listingId?: string | null;
    collectionId?: string | null;
    excludedProductId?: string | null;
    excludedListingId?: string | null;
    sellerId: string | null;
    brandId: string | null;
    categoryId: string | null;
  }[];
}

const ids = (values: (string | null)[]) =>
  values.filter((v): v is string => v !== null).sort();

/**
 * What a seller is shown and agrees to. Which other sellers take part is left out: that is not
 * this seller's business, and inviting one more does not change anybody's terms.
 */
export function sellerTerms(c: TermsSource) {
  return {
    // Omit absent extensions so existing signed campaigns keep their original hash.
    ...(c.discountType === 'BUY_X_GET_Y'
      ? {
          buyQuantity: c.buyQuantity,
          rewardQuantity: c.rewardQuantity,
          repeatLimit: c.repeatLimit ?? null,
        }
      : {}),
    ...(c.targets.some((t) => t.productId)
      ? { productIds: ids(c.targets.map((t) => t.productId ?? null)) }
      : {}),
    ...(c.targets.some((t) => t.variantId)
      ? { variantIds: ids(c.targets.map((t) => t.variantId ?? null)) }
      : {}),
    ...(c.targets.some((t) => t.listingId)
      ? { listingIds: ids(c.targets.map((t) => t.listingId ?? null)) }
      : {}),
    ...(c.targets.some((t) => t.collectionId)
      ? { collectionIds: ids(c.targets.map((t) => t.collectionId ?? null)) }
      : {}),
    ...(c.targets.some((t) => t.excludedProductId)
      ? {
          excludedProductIds: ids(
            c.targets.map((t) => t.excludedProductId ?? null),
          ),
        }
      : {}),
    ...(c.targets.some((t) => t.excludedListingId)
      ? {
          excludedListingIds: ids(
            c.targets.map((t) => t.excludedListingId ?? null),
          ),
        }
      : {}),
    code: c.code,
    discountType: c.discountType,
    discountValue: money(c.discountValue),
    maxDiscount: money(c.maxDiscount),
    minOrderValue: money(c.minOrderValue),
    startsAt: c.startsAt.toISOString(),
    endsAt: c.endsAt?.toISOString() ?? null,
    usageLimit: c.usageLimit,
    usageLimitPerCustomer: c.usageLimitPerCustomer,
    maxDiscountPerCustomer: money(c.maxDiscountPerCustomer),
    firstOrderOnly: c.firstOrderOnly,
    paymentMethods: [...c.paymentMethods].sort(),
    deliveryTypes: [...c.deliveryTypes].sort(),
    funding: shares(c),
    brandIds: ids(c.targets.map((t) => t.brandId)),
    categoryIds: ids(c.targets.map((t) => t.categoryId)),
  };
}
export type SellerTerms = ReturnType<typeof sellerTerms>;

/** Two coupons with the same hash ask the same of a seller. */
export const sellerTermsHash = (c: TermsSource) => sha256(sellerTerms(c));

export const shares = (c: Pick<TermsSource, 'funders'>) =>
  FUNDER_ORDER.flatMap((type) => {
    const funder = c.funders.find((f) => f.type === type);
    return funder ? [{ type, sharePercent: money(funder.sharePercent)! }] : [];
  });

/** coupon_redemptions.terms: everything that decides this order's discount, now and at a refund. */
export interface OrderCouponTerms extends SellerTerms {
  version: number;
  title: string;
  restoreOnCancel: boolean;
  restoreLimitPerCustomer: number | null;
  /** How GST was worked out for each funder's money. */
  reducesTax: Partial<Record<FunderType, boolean>>;
  agreements: {
    sellerId: string;
    agreementId: string;
    maxCommitment: string;
  }[];
  eligibleAmount: string;
  itemDiscount: string;
  shippingDiscount: string;
  /** The rules behind it: what is refunded with a package, and how it was taxed. */
  policies: {
    checkoutRuleId: string;
    refundFeesOnPartialCancel: boolean;
    pricesIncludeGst: boolean;
    taxRuleIds: string[];
  };
}
