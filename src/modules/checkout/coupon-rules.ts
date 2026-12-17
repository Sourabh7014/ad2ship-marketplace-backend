import {
  CouponAgreementStatus,
  CouponBudgetKind,
  CouponDiscountType,
  DeliveryType,
  FunderType,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { istToday, toPaise } from '@/modules/seller/products/catalog-rules';
import { FUNDER_ORDER, sellerTermsHash } from './coupon-terms';
import { Money, allocate, percentOf, splitMatrix, sum } from './money';

/**
 * Whether a coupon applies to a checkout, what it takes off every item, and who pays for it. Pure:
 * uses, spending and budgets are read by the caller, and taken atomically when an order is placed
 * (modules/orders/coupon-ledger.ts).
 */

/** Today's spending and the consents of these sellers come with the coupon, in one query. */
export const couponInclude = (today: Date, sellerIds?: string[]) =>
  ({
    targets: {
      include: { seller: { select: { id: true, displayName: true } } },
    },
    funders: true,
    agreements: {
      where: {
        status: CouponAgreementStatus.ACCEPTED,
        ...(sellerIds ? { sellerId: { in: sellerIds } } : {}),
      },
      select: {
        id: true,
        sellerId: true,
        termsHash: true,
        maxCommitment: true,
      },
    },
    budgets: {
      where: {
        OR: [
          { kind: { in: [CouponBudgetKind.TOTAL, CouponBudgetKind.FUNDER] } },
          { key: dailyKey(today) },
          sellerIds
            ? { key: { in: sellerIds.map(sellerKey) } }
            : { kind: CouponBudgetKind.SELLER },
        ],
      },
      select: {
        key: true,
        limitAmount: true,
        reserved: true,
        confirmed: true,
        reversed: true,
      },
    },
  }) satisfies Prisma.CouponInclude;
export type CouponRow = Prisma.CouponGetPayload<{
  include: ReturnType<typeof couponInclude>;
}>;

// Keys of coupon_budgets.
export const TOTAL_KEY = 'TOTAL';
export const dailyKey = (day: Date) =>
  `DAILY:${day.toISOString().slice(0, 10)}`;
export const funderKey = (type: FunderType) => `FUNDER:${type}`;
export const sellerKey = (sellerId: string) => `SELLER:${sellerId}`;

export const COUPON_REASONS = [
  'NOT_FOUND',
  'NOT_STARTED',
  'EXPIRED',
  'USED_UP',
  'ALREADY_USED',
  'FIRST_ORDER_ONLY',
  'CUSTOMER_LIMIT',
  'NO_ELIGIBLE_ITEMS',
  'DELIVERY_TYPE',
  'SELLER_NOT_PARTICIPATING',
  'MIN_ORDER_VALUE',
  'PAYMENT_METHOD',
  'BUDGET_USED_UP',
  'NO_DELIVERY_FEE',
  'TAX_POLICY_MISSING',
  'BELOW_DELIVERY_MINIMUM',
] as const;
export type CouponReason = (typeof COUPON_REASONS)[number];

export const COUPON_REASON_TEXT: Record<CouponReason, string> = {
  NOT_FOUND: 'This coupon code is not valid.',
  NOT_STARTED: 'This coupon cannot be used yet.',
  EXPIRED: 'This coupon has expired.',
  USED_UP: 'This coupon has been used up.',
  ALREADY_USED: 'You have already used this coupon.',
  FIRST_ORDER_ONLY: 'This coupon is for your first order only.',
  CUSTOMER_LIMIT: 'You have reached the most you can save with this coupon.',
  NO_ELIGIBLE_ITEMS: 'This coupon does not apply to these items.',
  DELIVERY_TYPE: 'This coupon does not apply to the delivery you chose.',
  SELLER_NOT_PARTICIPATING: 'This coupon does not apply to these items.',
  MIN_ORDER_VALUE: 'The items this coupon applies to do not add up to enough.',
  PAYMENT_METHOD: 'This coupon does not apply to this payment method.',
  BUDGET_USED_UP: 'This coupon has been used up.',
  NO_DELIVERY_FEE: 'Delivery is already free for this order.',
  TAX_POLICY_MISSING: 'This coupon cannot be used right now.',
  BELOW_DELIVERY_MINIMUM:
    'With this coupon the order would be too small for its delivery.',
};

export interface CouponLine {
  /** All identifiers come from the server-loaded listing, never the request. */
  listingId?: string;
  variantId?: string;
  productId?: string;
  collectionIds?: string[];
  quantity?: number;
  sellerId: string;
  brandId: string;
  /** The product type first, then its parents. */
  categoryChain: string[];
  /** null: not chosen yet (the cart), so it is not checked. */
  deliveryType: DeliveryType | null;
  /** Selling price × quantity, in paise. */
  amount: number;
}

/** What this shopper did with a coupon before. */
export interface CouponUsage {
  /** Redemptions that were not given back. */
  used: number;
  /** What they saved with it, in paise, without reversed amounts. */
  saved: number;
  /** They have an order that was not cancelled. */
  hasOrders: boolean;
}
export const NO_USAGE: CouponUsage = { used: 0, saved: 0, hasOrders: false };

/** Whether a funder's money lowers the GST value; null = finance has not decided. */
export type TaxPolicy = Record<FunderType, boolean | null>;

export interface CouponContext {
  now: Date;
  lines: CouponLine[];
  /** Not chosen yet = not checked. */
  paymentMethod?: PaymentMethod;
  usage: CouponUsage;
  /** Delivery fees before this coupon, in paise; null = not known. */
  deliveryFees: Partial<Record<DeliveryType, number>> | null;
  /** null = not known yet (no checkout rule), so it is not checked. */
  taxPolicy: TaxPolicy | null;
  /**
   * An offer shown before anybody agreed or bought: consent, budgets, the minimum order and
   * earlier uses are left out.
   */
  estimate?: boolean;
}

export interface FunderPart {
  unitAmounts?: number[];
  type: FunderType;
  amount: number;
}

export interface LineDiscount {
  /** Present for rewards, where qualifying units have zero discount. */
  unitAmounts?: number[];
  amount: number;
  /** They add up to amount. */
  parts: FunderPart[];
}

export type CouponResult =
  | {
      ok: true;
      /** Off the items. */
      discount: number;
      /** Per line; null = the coupon does not touch it. */
      lines: (LineDiscount | null)[];
      eligibleAmount: number;
      /** Off the delivery fee, per delivery type. */
      shipping: Partial<Record<DeliveryType, number>>;
      shippingDiscount: number;
    }
  | {
      ok: false;
      reason: CouponReason;
      /** MIN_ORDER_VALUE: paise still missing. */
      missing?: number;
    };

/** Targets of one kind are alternatives; every kind that has targets must match. */
export function matchesTargets(
  targets: Partial<CouponRow['targets'][number]>[],
  line: CouponLine,
): boolean {
  const matches = (ids: (string | null | undefined)[], own: string[]) => {
    const wanted = ids.filter((id): id is string => id != null);
    return !wanted.length || wanted.some((id) => own.includes(id));
  };
  return (
    matches(
      targets.map((t) => t.sellerId),
      [line.sellerId],
    ) &&
    !targets.some(
      (t) =>
        (t.excludedListingId && t.excludedListingId === line.listingId) ||
        (t.excludedProductId && t.excludedProductId === line.productId),
    ) &&
    matches(
      targets.map((t) => t.listingId),
      [line.listingId ?? ''],
    ) &&
    matches(
      targets.map((t) => t.variantId),
      [line.variantId ?? ''],
    ) &&
    matches(
      targets.map((t) => t.productId),
      [line.productId ?? ''],
    ) &&
    matches(
      targets.map((t) => t.collectionId),
      line.collectionIds ?? [],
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

const paise = (value: Money | null) => (value === null ? null : toPaise(value));

/** What may still be spent under a key; null = not limited. */
export function budgetLeft(
  coupon: Pick<CouponRow, 'budgets'>,
  key: string,
  /** The limit while nothing was spent yet (no row). */
  limit: Money | null,
): number | null {
  const row = coupon.budgets.find((b) => b.key === key);
  const most = row ? paise(row.limitAmount) : paise(limit);
  if (most === null) return null;
  return row
    ? most -
        toPaise(row.reserved) -
        toPaise(row.confirmed) +
        toPaise(row.reversed)
    : most;
}

/** Funders in a fixed order, so a paisa left over always lands on the same one. */
export const fundersOf = (coupon: Pick<CouponRow, 'funders'>) =>
  FUNDER_ORDER.flatMap(
    (type) => coupon.funders.find((f) => f.type === type) ?? [],
  );

const hashes = new WeakMap<CouponRow, string>();

/** The consent that covers a seller now: the terms must still be the ones that were accepted. */
export function agreementOf(coupon: CouponRow, sellerId: string) {
  const agreement = coupon.agreements.find((a) => a.sellerId === sellerId);
  if (!agreement) return null;
  const hash = hashes.get(coupon) ?? sellerTermsHash(coupon);
  hashes.set(coupon, hash);
  return agreement.termsHash === hash ? agreement : null;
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
  if (!coupon || (!coupon.isActive && !ctx.estimate)) return no('NOT_FOUND');
  const { usage } = ctx;
  if (!ctx.estimate) {
    if (ctx.now < coupon.startsAt) return no('NOT_STARTED');
    if (coupon.endsAt && ctx.now >= coupon.endsAt) return no('EXPIRED');
    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)
      return no('USED_UP');
    if (
      coupon.usageLimitPerCustomer !== null &&
      usage.used >= coupon.usageLimitPerCustomer
    )
      return no('ALREADY_USED');
    // A use that was not given back still was the first order, even if it was cancelled.
    if (coupon.firstOrderOnly && (usage.hasOrders || usage.used > 0))
      return no('FIRST_ORDER_ONLY');
  }

  const funders = fundersOf(coupon);
  if (!funders.length) return no('TAX_POLICY_MISSING');
  if (ctx.taxPolicy && funders.some((f) => ctx.taxPolicy![f.type] === null))
    return no('TAX_POLICY_MISSING');

  const onTarget = ctx.lines.map(
    (l) =>
      (!coupon.ownerSellerId ||
        (!!l.listingId && coupon.ownerSellerId === l.sellerId)) &&
      matchesTargets(coupon.targets, l),
  );
  if (!onTarget.includes(true)) return no('NO_ELIGIBLE_ITEMS');
  const eligible = ctx.lines.map(
    (l, i) =>
      onTarget[i] &&
      (l.deliveryType === null ||
        !coupon.deliveryTypes.length ||
        coupon.deliveryTypes.includes(l.deliveryType)),
  );
  if (!eligible.includes(true)) return no('DELIVERY_TYPE');

  const sellersPay = funders.some((f) => f.type === FunderType.SELLER);
  if (sellersPay && !ctx.estimate) {
    ctx.lines.forEach((l, i) => {
      if (eligible[i] && !agreementOf(coupon, l.sellerId)) eligible[i] = false;
    });
    if (!eligible.includes(true)) return no('SELLER_NOT_PARTICIPATING');
  }
  if (
    ctx.paymentMethod &&
    coupon.paymentMethods.length &&
    !coupon.paymentMethods.includes(ctx.paymentMethod)
  )
    return no('PAYMENT_METHOD');

  // A seller whose commitment is spent drops out with its items; nobody else pays its share.
  for (;;) {
    const value = sum(ctx.lines.map((l, i) => (eligible[i] ? l.amount : 0)));
    const minimum = paise(coupon.minOrderValue) ?? 0;
    if (value < minimum && !ctx.estimate)
      return no('MIN_ORDER_VALUE', minimum - value);

    const result = discountOf(coupon, ctx, eligible, value);
    if (!result.ok || ctx.estimate) return result;

    const spent = result.discount + result.shippingDiscount;
    const own = paise(coupon.maxDiscountPerCustomer);
    if (own !== null && usage.saved + spent > own) return no('CUSTOMER_LIMIT');

    const over = sellersPay
      ? [...new Set(ctx.lines.map((l) => l.sellerId))].filter((sellerId) => {
          const share = sum(
            result.lines.map((d, i) =>
              d && ctx.lines[i].sellerId === sellerId
                ? partOf(d, FunderType.SELLER)
                : 0,
            ),
          );
          const left = budgetLeft(
            coupon,
            sellerKey(sellerId),
            agreementOf(coupon, sellerId)?.maxCommitment ?? 0,
          );
          return share > 0 && left !== null && share > left;
        })
      : [];
    if (over.length) {
      ctx.lines.forEach((l, i) => {
        if (over.includes(l.sellerId)) eligible[i] = false;
      });
      if (!eligible.includes(true)) return no('BUDGET_USED_UP');
      continue;
    }

    const exceeds = (key: string, limit: Money | null, amount: number) => {
      const left = budgetLeft(coupon, key, limit);
      return left !== null && amount > left;
    };
    // The daily budget follows the Indian day.
    const today = dailyKey(istToday(ctx.now));
    if (
      exceeds(TOTAL_KEY, coupon.totalBudget, spent) ||
      exceeds(today, coupon.dailyBudget, spent) ||
      funders.some((f) =>
        exceeds(
          funderKey(f.type),
          f.budget,
          sum(result.lines.map((d) => (d ? partOf(d, f.type) : 0))) +
            (f.type === FunderType.PLATFORM ? result.shippingDiscount : 0),
        ),
      )
    )
      return no('BUDGET_USED_UP');
    return result;
  }
}

export const partOf = (d: LineDiscount, type: FunderType) =>
  d.parts.find((p) => p.type === type)?.amount ?? 0;

function discountOf(
  coupon: CouponRow,
  ctx: CouponContext,
  eligible: boolean[],
  value: number,
): CouponResult {
  const cap = paise(coupon.maxDiscount) ?? Infinity;
  const base = { ok: true as const, eligibleAmount: value };

  if (coupon.discountType === CouponDiscountType.FREE_SHIPPING) {
    const types = [
      ...new Set(
        ctx.lines.flatMap((l, i) =>
          eligible[i] && l.deliveryType ? [l.deliveryType] : [],
        ),
      ),
    ].sort();
    const fees = types.map((t) => ctx.deliveryFees?.[t] ?? 0);
    const discount = Math.min(percentOf(sum(fees), coupon.discountValue), cap);
    // Without fees (the cart, an offer) it only says that the coupon would apply.
    if (ctx.deliveryFees && types.length && discount <= 0)
      return { ok: false, reason: 'NO_DELIVERY_FEE' };
    const shares = allocate(discount, fees);
    return {
      ...base,
      discount: 0,
      lines: ctx.lines.map(() => null),
      shipping: Object.fromEntries(types.map((t, i) => [t, shares[i]])),
      shippingDiscount: discount,
    };
  }

  // One eligible pool. Reserve X distinct paid units per group, and reward the
  // cheapest Y units actually present. Stable listing IDs break price ties.
  let rewards: number[][] | undefined;
  if (coupon.discountType === 'BUY_X_GET_Y') {
    const x = coupon.buyQuantity,
      y = coupon.rewardQuantity;
    if (!x || !y) return { ok: false, reason: 'NO_ELIGIBLE_ITEMS' };
    const units = ctx.lines.flatMap((line, i) => {
      const count = line.quantity ?? 1;
      return eligible[i]
        ? Array.from({ length: count }, (_, unit) => ({
            i,
            unit,
            price: line.amount / count,
            id: line.listingId ?? '',
          }))
        : [];
    });
    const groups = Math.min(
      Math.floor(units.length / (x + y)),
      coupon.repeatLimit ?? Infinity,
    );
    if (!groups) return { ok: false, reason: 'NO_ELIGIBLE_ITEMS' };
    const selected = units
      .sort(
        (a, b) =>
          a.price - b.price || a.id.localeCompare(b.id) || a.unit - b.unit,
      )
      .slice(0, groups * y);
    const weights = selected.map((u) => u.price);
    const off = allocate(
      Math.min(cap, percentOf(sum(weights), coupon.discountValue)),
      weights,
    );
    const amounts = ctx.lines.map((l) =>
      new Array<number>(l.quantity ?? 1).fill(0),
    );
    selected.forEach(({ i, unit }, n) => {
      amounts[i][unit] = off[n];
    });
    rewards = amounts;
  }
  const full = rewards
    ? sum(rewards.map(sum))
    : coupon.discountType === CouponDiscountType.PERCENT
      ? percentOf(value, coupon.discountValue)
      : toPaise(coupon.discountValue);
  const discount = Math.min(full, cap, value);
  if (discount <= 0) return { ok: false, reason: 'NO_ELIGIBLE_ITEMS' };
  const perLine = rewards
    ? rewards.map(sum)
    : allocate(
        discount,
        ctx.lines.map((l, i) => (eligible[i] ? l.amount : 0)),
      );
  const funders = fundersOf(coupon);
  const matrix = splitMatrix(
    perLine,
    allocate(
      discount,
      funders.map((f) => toPaise(f.sharePercent)),
    ),
  );
  return {
    ...base,
    discount,
    lines: perLine.map((amount, i) =>
      eligible[i]
        ? {
            amount,
            ...(rewards ? { unitAmounts: rewards[i] } : {}),
            parts: funders.map((f, n) => ({
              type: f.type,
              amount: matrix[i][n],
            })),
          }
        : null,
    ),
    shipping: {},
    shippingDiscount: 0,
  };
}

/**
 * One line's discount over the parts it is sent in (by quantity), still split by funder. Every
 * part and every funder keeps its exact total.
 */
export function splitLineDiscount(
  discount: LineDiscount,
  quantities: number[],
): FunderPart[][] {
  if (discount.unitAmounts) {
    const matrix = splitMatrix(
      discount.unitAmounts,
      discount.parts.map((p) => p.amount),
    );
    let start = 0;
    return quantities.map((n) => {
      const rows = matrix.slice(start, start + n);
      start += n;
      return discount.parts.map(({ type }, column) => {
        const unitAmounts = rows.map((r) => r[column]);
        return { type, amount: sum(unitAmounts), unitAmounts };
      });
    });
  }
  return splitMatrix(
    allocate(discount.amount, quantities),
    discount.parts.map((p) => p.amount),
  ).map((row) =>
    row.map((amount, i) => ({ type: discount.parts[i].type, amount })),
  );
}
