import {
  CouponDiscountType,
  DeliveryType,
  DiscountFunding,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';

/** A public coupon as anybody may see it, also without a login. */
export interface CouponOffer {
  id: string;
  code: string;
  title: string;
  description: string | null;
  buyQuantity?: number | null;
  rewardQuantity?: number | null;
  repeatLimit?: number | null;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscount: number | null;
  minOrderValue: number | null;
  endsAt: Date | null;
  paymentMethods: PaymentMethod[];
  deliveryTypes: DeliveryType[];
  firstOrderOnly: boolean;
  /** SELLER: one seller's coupon, for that seller's items only. Who pays for it is not told. */
  scope: 'SELLER' | 'PLATFORM';
  seller: { id: string; name: string } | null;
  /** Whether it applies depends on the shopper's orders: only checkout can tell, after a login. */
  needsLogin: boolean;
}

/** Only these columns leave the database: no budgets, funding, limits or sellers. */
export const OFFER_SELECT = {
  id: true,
  code: true,
  title: true,
  description: true,
  buyQuantity: true,
  rewardQuantity: true,
  repeatLimit: true,
  discountType: true,
  discountValue: true,
  maxDiscount: true,
  minOrderValue: true,
  endsAt: true,
  paymentMethods: true,
  deliveryTypes: true,
  firstOrderOnly: true,
  usageLimitPerCustomer: true,
  maxDiscountPerCustomer: true,
  fundedBy: true,
  targets: {
    where: { sellerId: { not: null } },
    select: { seller: { select: { id: true, displayName: true } } },
  },
} satisfies Prisma.CouponSelect;

type OfferRow = Prisma.CouponGetPayload<{ select: typeof OFFER_SELECT }>;

const rupees = (value: Prisma.Decimal | null) =>
  value === null ? null : toPaise(value) / 100;

/** A coupon paid for by one seller is that seller's; every other coupon is the marketplace's. */
export function couponScope(
  c: Pick<OfferRow, 'fundedBy'> & {
    targets: { seller?: { id: string; displayName: string } | null }[];
  },
): Pick<CouponOffer, 'scope' | 'seller'> {
  const seller = c.targets.find((t) => t.seller)?.seller;
  return c.fundedBy === DiscountFunding.SELLER && seller
    ? { scope: 'SELLER', seller: { id: seller.id, name: seller.displayName } }
    : { scope: 'PLATFORM', seller: null };
}

export const couponOffer = (c: OfferRow): CouponOffer => ({
  id: c.id,
  code: c.code,
  title: c.title,
  description: c.description,
  ...(c.discountType === 'BUY_X_GET_Y'
    ? {
        buyQuantity: c.buyQuantity,
        rewardQuantity: c.rewardQuantity,
        repeatLimit: c.repeatLimit,
      }
    : {}),
  discountType: c.discountType,
  discountValue: rupees(c.discountValue)!,
  maxDiscount: rupees(c.maxDiscount),
  minOrderValue: rupees(c.minOrderValue),
  endsAt: c.endsAt,
  paymentMethods: c.paymentMethods,
  deliveryTypes: c.deliveryTypes,
  firstOrderOnly: c.firstOrderOnly,
  ...couponScope(c),
  needsLogin:
    c.firstOrderOnly ||
    c.usageLimitPerCustomer !== null ||
    c.maxDiscountPerCustomer !== null,
});

/** Leaves out coupons for same-day delivery alone, while that is switched off. */
export const NOT_ONLY_SAME_DAY = {
  OR: [
    { deliveryTypes: { isEmpty: true } },
    { deliveryTypes: { has: DeliveryType.STANDARD } },
  ],
} satisfies Prisma.CouponWhereInput;

/** On, public and inside its dates. */
export const isPublicNow = (now: Date) =>
  ({
    isActive: true,
    isListed: true,
    startsAt: { lte: now },
    OR: [{ endsAt: null }, { endsAt: { gt: now } }],
  }) satisfies Prisma.CouponWhereInput;
