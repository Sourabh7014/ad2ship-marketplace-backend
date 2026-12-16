import {
  CouponDiscountType,
  DeliveryType,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { percentOf, sum } from './money';

/** Whether a coupon applies to a checkout, and what it takes off. Pure; limits are counted by the caller. */

export const COUPON_INCLUDE = { targets: true } satisfies Prisma.CouponInclude;
export type CouponRow = Prisma.CouponGetPayload<{
  include: typeof COUPON_INCLUDE;
}>;

export const COUPON_REASONS = [
  'NOT_FOUND',
  'NOT_STARTED',
  'EXPIRED',
  'USED_UP',
  'ALREADY_USED',
  'FIRST_ORDER_ONLY',
  'NO_ELIGIBLE_ITEMS',
  'DELIVERY_TYPE',
  'MIN_ORDER_VALUE',
  'PAYMENT_METHOD',
] as const;
export type CouponReason = (typeof COUPON_REASONS)[number];

export const COUPON_REASON_TEXT: Record<CouponReason, string> = {
  NOT_FOUND: 'This coupon code is not valid.',
  NOT_STARTED: 'This coupon cannot be used yet.',
  EXPIRED: 'This coupon has expired.',
  USED_UP: 'This coupon has been used up.',
  ALREADY_USED: 'You have already used this coupon.',
  FIRST_ORDER_ONLY: 'This coupon is for your first order only.',
  NO_ELIGIBLE_ITEMS: 'This coupon does not apply to these items.',
  DELIVERY_TYPE: 'This coupon does not apply to the delivery you chose.',
  MIN_ORDER_VALUE: 'The items this coupon applies to do not add up to enough.',
  PAYMENT_METHOD: 'This coupon does not apply to this payment method.',
};

export interface CouponLine {
  sellerId: string;
  brandId: string;
  /** The product type first, then its parents. */
  categoryChain: string[];
  deliveryType: DeliveryType;
  /** Selling price × quantity, in paise. */
  amount: number;
}

export interface CouponContext {
  now: Date;
  lines: CouponLine[];
  /** Not chosen yet = not checked. */
  paymentMethod?: PaymentMethod;
  /** This shopper's redemptions that were not given back. */
  usedByCustomer: number;
  /** This shopper has an order that was not cancelled. */
  hasOrders: boolean;
}

export type CouponResult =
  | { ok: true; discount: number; eligible: boolean[] }
  | {
      ok: false;
      reason: CouponReason;
      /** MIN_ORDER_VALUE: paise still missing. */
      missing?: number;
    };

/** Targets of one kind are alternatives; every kind that has targets must match. */
export function matchesTargets(
  targets: CouponRow['targets'],
  line: Pick<CouponLine, 'sellerId' | 'brandId' | 'categoryChain'>,
): boolean {
  const matches = (ids: (string | null)[], own: string[]) => {
    const wanted = ids.filter((id): id is string => id !== null);
    return !wanted.length || wanted.some((id) => own.includes(id));
  };
  return (
    matches(
      targets.map((t) => t.sellerId),
      [line.sellerId],
    ) &&
    matches(
      targets.map((t) => t.brandId),
      [line.brandId],
    ) &&
    matches(
      targets.map((t) => t.categoryId),
      line.categoryChain,
    )
  );
}

export function evaluateCoupon(
  coupon: CouponRow | null,
  ctx: CouponContext,
): CouponResult {
  const no = (reason: CouponReason, missing?: number): CouponResult => ({
    ok: false,
    reason,
    ...(missing === undefined ? {} : { missing }),
  });
  // Switched off looks like it never existed.
  if (!coupon || !coupon.isActive) return no('NOT_FOUND');
  if (ctx.now < coupon.startsAt) return no('NOT_STARTED');
  if (coupon.endsAt && ctx.now >= coupon.endsAt) return no('EXPIRED');
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)
    return no('USED_UP');
  if (
    coupon.usageLimitPerCustomer !== null &&
    ctx.usedByCustomer >= coupon.usageLimitPerCustomer
  )
    return no('ALREADY_USED');
  if (coupon.firstOrderOnly && ctx.hasOrders) return no('FIRST_ORDER_ONLY');

  const onTarget = ctx.lines.map((l) => matchesTargets(coupon.targets, l));
  if (!onTarget.includes(true)) return no('NO_ELIGIBLE_ITEMS');
  const eligible = ctx.lines.map(
    (l, i) =>
      onTarget[i] &&
      (!coupon.deliveryTypes.length ||
        coupon.deliveryTypes.includes(l.deliveryType)),
  );
  if (!eligible.includes(true)) return no('DELIVERY_TYPE');

  const value = sum(ctx.lines.map((l, i) => (eligible[i] ? l.amount : 0)));
  const minimum =
    coupon.minOrderValue === null ? 0 : toPaise(coupon.minOrderValue);
  if (value < minimum) return no('MIN_ORDER_VALUE', minimum - value);
  if (
    ctx.paymentMethod &&
    coupon.paymentMethods.length &&
    !coupon.paymentMethods.includes(ctx.paymentMethod)
  )
    return no('PAYMENT_METHOD');

  const full =
    coupon.discountType === CouponDiscountType.PERCENT
      ? percentOf(value, coupon.discountValue)
      : toPaise(coupon.discountValue);
  const cap =
    coupon.maxDiscount === null ? Infinity : toPaise(coupon.maxDiscount);
  return { ok: true, discount: Math.min(full, cap, value), eligible };
}
