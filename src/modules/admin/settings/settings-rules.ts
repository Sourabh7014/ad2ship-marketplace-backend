import { CommissionScope } from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';

/**
 * Commission and GST rule matching. Pure functions (no Nest / Prisma client), shared by the admin
 * preview endpoints and, later, by checkout and settlement.
 */

type Money = number | string | { toString(): string };

/** The id column each commission scope must set (and the only one). */
export const SCOPE_TARGET: Record<
  CommissionScope,
  'categoryId' | 'brandId' | 'sellerId' | null
> = {
  [CommissionScope.DEFAULT]: null,
  [CommissionScope.CATEGORY]: 'categoryId',
  [CommissionScope.BRAND]: 'brandId',
  [CommissionScope.SELLER]: 'sellerId',
};

const SCOPE_RANK: Record<CommissionScope, number> = {
  [CommissionScope.SELLER]: 4,
  [CommissionScope.BRAND]: 3,
  [CommissionScope.CATEGORY]: 2,
  [CommissionScope.DEFAULT]: 1,
};

export interface CommissionRuleLike {
  scope: CommissionScope;
  categoryId: string | null;
  brandId: string | null;
  sellerId: string | null;
  minSellingPrice: Money | null;
  maxSellingPrice: Money | null;
  commissionPercent: Money;
  fixedFee: Money;
  priority: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

/** Commission rules run from effectiveFrom (included) to effectiveTo (excluded). */
export function ruleActiveAt(
  rule: { effectiveFrom: Date; effectiveTo: Date | null },
  at: Date,
): boolean {
  return (
    rule.effectiveFrom <= at && (!rule.effectiveTo || at < rule.effectiveTo)
  );
}

/** Both ends included; an empty end is open. */
export function priceInRange(
  min: Money | null,
  max: Money | null,
  price: Money,
): boolean {
  const p = toPaise(price);
  return (
    (min == null || toPaise(min) <= p) && (max == null || p <= toPaise(max))
  );
}

export function priceRangesOverlap(
  a: { min: Money | null; max: Money | null },
  b: { min: Money | null; max: Money | null },
): boolean {
  const lo = (v: Money | null) => (v == null ? -Infinity : toPaise(v));
  const hi = (v: Money | null) => (v == null ? Infinity : toPaise(v));
  return lo(a.min) <= hi(b.max) && lo(b.min) <= hi(a.max);
}

/** Half-open periods [from, to); an empty `to` is open-ended. */
export function periodsOverlap(
  a: { from: Date; to: Date | null },
  b: { from: Date; to: Date | null },
): boolean {
  const end = (d: Date | null) => (d ? d.getTime() : Infinity);
  return a.from.getTime() < end(b.to) && b.from.getTime() < end(a.to);
}

/**
 * The rule that applies to a sale: the most specific active rule wins (SELLER > BRAND > CATEGORY
 * > DEFAULT); among category rules the one closest to the product type; then the highest
 * priority; then the newest. `categoryChain` is the product type first, then its parents.
 */
export function pickCommissionRule<T extends CommissionRuleLike>(
  rules: T[],
  ctx: {
    sellerId?: string;
    brandId?: string;
    categoryChain: string[];
    sellingPrice: Money;
    at: Date;
  },
): T | null {
  const categoryRank = (r: T) =>
    r.scope === CommissionScope.CATEGORY && r.categoryId
      ? ctx.categoryChain.length - ctx.categoryChain.indexOf(r.categoryId)
      : 0;
  const matches = (r: T) => {
    switch (r.scope) {
      case CommissionScope.SELLER:
        return !!ctx.sellerId && r.sellerId === ctx.sellerId;
      case CommissionScope.BRAND:
        return !!ctx.brandId && r.brandId === ctx.brandId;
      case CommissionScope.CATEGORY:
        return !!r.categoryId && ctx.categoryChain.includes(r.categoryId);
      default:
        return true;
    }
  };
  const candidates = rules.filter(
    (r) =>
      ruleActiveAt(r, ctx.at) &&
      priceInRange(r.minSellingPrice, r.maxSellingPrice, ctx.sellingPrice) &&
      matches(r),
  );
  candidates.sort(
    (a, b) =>
      SCOPE_RANK[b.scope] - SCOPE_RANK[a.scope] ||
      categoryRank(b) - categoryRank(a) ||
      b.priority - a.priority ||
      b.effectiveFrom.getTime() - a.effectiveFrom.getTime(),
  );
  return candidates[0] ?? null;
}

/** Commission in paise: selling price × percent, plus the fixed fee. */
export function commissionPaise(
  rule: { commissionPercent: Money; fixedFee: Money },
  sellingPrice: Money,
): number {
  return (
    Math.round(
      (toPaise(sellingPrice) * Number(rule.commissionPercent.toString())) / 100,
    ) + toPaise(rule.fixedFee)
  );
}

// -------------------------------------------------------------------- GST

export interface TaxRuleLike {
  hsnPrefix: string;
  minUnitPrice: Money | null;
  maxUnitPrice: Money | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

/** GST rules are by Indian date: both the first and the last day are included. */
export function dateRangeContains(
  rule: { effectiveFrom: Date; effectiveTo: Date | null },
  day: Date,
): boolean {
  return (
    rule.effectiveFrom <= day && (!rule.effectiveTo || day <= rule.effectiveTo)
  );
}

/** Inclusive date ranges; an empty end is open. */
export function dateRangesOverlap(
  a: { from: Date; to: Date | null },
  b: { from: Date; to: Date | null },
): boolean {
  const end = (d: Date | null) => (d ? d.getTime() : Infinity);
  return a.from.getTime() <= end(b.to) && b.from.getTime() <= end(a.to);
}

/**
 * The GST rule for an HSN code and unit price on a day: the longest matching HSN prefix wins,
 * then the newest rule.
 */
export function pickTaxRule<T extends TaxRuleLike>(
  rules: T[],
  hsnCode: string,
  unitPrice: Money,
  day: Date,
): T | null {
  const candidates = rules.filter(
    (r) =>
      hsnCode.startsWith(r.hsnPrefix) &&
      dateRangeContains(r, day) &&
      priceInRange(r.minUnitPrice, r.maxUnitPrice, unitPrice),
  );
  candidates.sort(
    (a, b) =>
      b.hsnPrefix.length - a.hsnPrefix.length ||
      b.effectiveFrom.getTime() - a.effectiveFrom.getTime(),
  );
  return candidates[0] ?? null;
}

/** "2027-04-01" → that calendar day as stored in a DATE column (UTC midnight). */
export function dateOnly(date: string): Date {
  return new Date(`${date.slice(0, 10)}T00:00:00.000Z`);
}

export function addDays(day: Date, days: number): Date {
  return new Date(day.getTime() + days * 24 * 60 * 60 * 1000);
}
