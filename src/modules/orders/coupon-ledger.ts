import {
  CouponBudgetKind,
  CouponRedemptionStatus,
  FunderType,
  Prisma,
} from '@prisma/client';
import { paiseToAmount } from '@/modules/admin/orders/order-rules';
import { newId } from '@/common/utils/ids';
import {
  CouponRow,
  FunderPart,
  TOTAL_KEY,
  agreementOf,
  dailyKey,
  funderKey,
  fundersOf,
  sellerKey,
} from '@/modules/checkout/coupon-rules';
import type { OrderCouponTerms } from '@/modules/checkout/coupon-terms';
import { allocate, splitMatrix, sum } from '@/modules/checkout/money';
import { toPaise } from '@/modules/seller/products/catalog-rules';

/**
 * What a coupon costs and who pays for it, from the order to the last refund. One order has one
 * redemption, however many parts it is sent in.
 *
 * Taking: the use, then every budget, each by one conditional UPDATE, so orders placed at once
 * cannot spend the same rupee. Giving back: exactly the paise that were taken for those units, to
 * the same funders, once. Lock order: coupon, then its budgets by key (see reservations.ts).
 */

type Tx = Prisma.TransactionClient;

const UTC_NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

/** Discount on one order line, or on the delivery fee of one part. */
export interface DiscountEntry {
  orderItemId?: string;
  fulfillmentOrderId?: string;
  sellerId: string;
  /** Units of the line; 1 for a delivery fee. */
  quantity: number;
  parts: FunderPart[];
}

export interface CouponOrder {
  coupon: CouponRow;
  orderId: string;
  userId: string;
  /** false: it is only held until the payment arrives. */
  confirmed: boolean;
  day: Date;
  entries: DiscountEntry[];
  terms: OrderCouponTerms;
  reducesTax: Partial<Record<FunderType, boolean>>;
}

interface Claim {
  key: string;
  kind: CouponBudgetKind;
  limit: string | null;
  amount: number;
}

const text = (value: { toString(): string } | null) =>
  value === null ? null : value.toString();

/** What has to come out of which budget. Every funder is counted, also without a limit of its own. */
export function budgetClaims(
  coupon: CouponRow,
  entries: DiscountEntry[],
  day: Date,
): Claim[] {
  const claims = new Map<string, Claim>();
  const add = (claim: Claim) => {
    const row = claims.get(claim.key);
    if (row) row.amount += claim.amount;
    else if (claim.amount > 0) claims.set(claim.key, { ...claim });
  };
  for (const entry of entries)
    for (const { type, amount } of entry.parts) {
      if (amount <= 0) continue;
      add({
        key: TOTAL_KEY,
        kind: CouponBudgetKind.TOTAL,
        limit: text(coupon.totalBudget),
        amount,
      });
      add({
        key: funderKey(type),
        kind: CouponBudgetKind.FUNDER,
        limit: text(fundersOf(coupon).find((f) => f.type === type)!.budget),
        amount,
      });
      if (type === FunderType.SELLER)
        add({
          key: sellerKey(entry.sellerId),
          kind: CouponBudgetKind.SELLER,
          limit: text(agreementOf(coupon, entry.sellerId)!.maxCommitment),
          amount,
        });
      if (coupon.dailyBudget !== null)
        add({
          key: dailyKey(day),
          kind: CouponBudgetKind.DAILY,
          limit: text(coupon.dailyBudget),
          amount,
        });
    }
  return [...claims.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/**
 * Takes the use and the money, before the order exists. false: the coupon, its budget or a
 * seller's commitment was used up a moment ago; the transaction has to be given up.
 */
export async function spendCoupon(
  tx: Tx,
  { coupon, entries, day, confirmed, terms }: CouponOrder,
): Promise<boolean> {
  const used = await tx.$executeRaw`
    UPDATE coupons
    SET used_count = used_count + 1, updated_at = ${UTC_NOW}
    WHERE id = ${coupon.id}::uuid
      AND is_active
      AND version = ${coupon.version}::int
      AND (usage_limit IS NULL OR used_count < usage_limit)`;
  if (used !== 1) return false;

  // A seller can leave or replace their commitment without changing coupon.version.
  // At this point the coupon lock serializes us with both agreement operations.
  if (terms.agreements.length) {
    const current = await tx.coupon.findUnique({
      where: { id: coupon.id },
      select: {
        agreements: {
          where: {
            status: 'ACCEPTED',
            sellerId: { in: terms.agreements.map((a) => a.sellerId) },
          },
          select: { id: true, sellerId: true },
        },
      },
    });
    if (
      !current ||
      terms.agreements.some(
        (a) =>
          !current.agreements.some(
            (signed) =>
              signed.sellerId === a.sellerId && signed.id === a.agreementId,
          ),
      )
    )
      return false;
  }

  for (const claim of budgetClaims(coupon, entries, day)) {
    await tx.couponBudget.createMany({
      data: [
        {
          couponId: coupon.id,
          kind: claim.kind,
          key: claim.key,
          limitAmount: claim.limit,
        },
      ],
      skipDuplicates: true,
    });
    const amount = paiseToAmount(claim.amount);
    const column = Prisma.raw(confirmed ? 'confirmed' : 'reserved');
    const rows = await tx.$queryRaw<
      { id: string; used: string; limit_amount: string | null }[]
    >`
      UPDATE coupon_budgets
      SET ${column} = ${column} + ${amount}::numeric, updated_at = ${UTC_NOW}
      WHERE coupon_id = ${coupon.id}::uuid
        AND key = ${claim.key}
        AND (limit_amount IS NULL
          OR reserved + confirmed - reversed + ${amount}::numeric <= limit_amount)
      RETURNING id::text AS id, limit_amount::text AS limit_amount,
        (reserved + confirmed - reversed)::text AS used`;
    if (!rows.length) return false;
    const [{ id, used: spent, limit_amount: limit }] = rows;
    if (limit === null) continue;
    const reached = alertsReached(
      coupon.alertPercents,
      toPaise(spent) - claim.amount,
      toPaise(spent),
      toPaise(limit),
    );
    if (reached.length)
      await tx.couponBudgetAlert.createMany({
        data: reached.map((percent) => ({
          budgetId: id,
          percent,
          usedAmount: spent,
          limitAmount: limit,
        })),
        skipDuplicates: true, // it was reached before, and then something was given back
      });
  }
  return true;
}

/** The percentages that were crossed by this order. */
export function alertsReached(
  percents: number[],
  before: number,
  after: number,
  limit: number,
): number[] {
  return percents.filter(
    (p) => before * 100 < limit * p && after * 100 >= limit * p,
  );
}

/** The records of it, once the order and its lines exist. */
export async function recordCoupon(tx: Tx, input: CouponOrder): Promise<void> {
  const { coupon, orderId, entries, terms, reducesTax } = input;
  const total = (some: DiscountEntry[]) =>
    paiseToAmount(sum(some.flatMap((e) => e.parts.map((p) => p.amount))));
  await tx.couponRedemption.create({
    data: {
      couponId: coupon.id,
      userId: input.userId,
      orderId,
      status: input.confirmed
        ? CouponRedemptionStatus.REDEEMED
        : CouponRedemptionStatus.RESERVED,
      discountAmount: total(entries),
      shippingDiscount: total(entries.filter((e) => e.fulfillmentOrderId)),
      eligibleAmount: terms.eligibleAmount,
      couponVersion: coupon.version,
      terms: terms as unknown as Prisma.InputJsonObject,
      restoreOnCancel: coupon.restoreOnCancel,
      budgetDay: coupon.dailyBudget === null ? null : input.day,
    },
  });

  const allocations: Prisma.OrderDiscountAllocationCreateManyInput[] = [];
  const contributions: Prisma.OrderDiscountContributionCreateManyInput[] = [];
  for (const entry of entries) {
    const parts = entry.parts.filter((p) => p.amount > 0);
    if (!parts.length) continue;
    const id = newId();
    // Rows are units, columns are funders: both add up, so a refund of one unit is exact.
    const exact = parts.every((p) => p.unitAmounts?.length === entry.quantity);
    const units = exact
      ? Array.from({ length: entry.quantity }, (_, i) =>
          sum(parts.map((p) => p.unitAmounts![i])),
        )
      : allocate(
          sum(parts.map((p) => p.amount)),
          new Array<number>(entry.quantity).fill(1),
        );
    const matrix = splitMatrix(
      units,
      parts.map((p) => p.amount),
    );
    allocations.push({
      id,
      orderId,
      orderItemId: entry.orderItemId ?? null,
      fulfillmentOrderId: entry.fulfillmentOrderId ?? null,
      couponId: coupon.id,
      fundedBy: coupon.fundedBy,
      amount: paiseToAmount(sum(units)),
      unitAmounts: units,
    });
    parts.forEach(({ type, amount }, column) => {
      const seller = type === FunderType.SELLER;
      contributions.push({
        allocationId: id,
        funderType: type,
        sellerId: seller ? entry.sellerId : null,
        agreementId: seller ? agreementOf(coupon, entry.sellerId)!.id : null,
        reducesTax: reducesTax[type] === true,
        amount: paiseToAmount(amount),
        unitAmounts: exact
          ? parts[column].unitAmounts
          : matrix.map((row) => row[column]),
      });
    });
  }
  if (allocations.length) {
    await tx.orderDiscountAllocation.createMany({ data: allocations });
    await tx.orderDiscountContribution.createMany({ data: contributions });
  }
}

/** Called under the order lock. Spend only the original, still-reserved shares. */
export async function confirmCoupon(tx: Tx, orderId: string) {
  const redemption = await tx.couponRedemption.findUnique({
    where: { orderId },
  });
  if (!redemption || redemption.status !== CouponRedemptionStatus.RESERVED)
    return;
  const { couponId, budgetDay } = redemption;
  await tx.$queryRaw`SELECT id FROM coupons WHERE id = ${couponId}::uuid FOR UPDATE`;
  const allocations = await tx.orderDiscountAllocation.findMany({
    where: { orderId },
    include: { contributions: true },
  });
  const claims = new Map<string, number>();
  const add = (key: string, amount: number) =>
    claims.set(key, (claims.get(key) ?? 0) + amount);
  for (const { contributions } of allocations) {
    for (const part of contributions) {
      const amount = toPaise(part.amount) - toPaise(part.reversedAmount);
      if (!amount) continue;
      add(TOTAL_KEY, amount);
      add(funderKey(part.funderType), amount);
      if (part.sellerId) add(sellerKey(part.sellerId), amount);
      if (budgetDay) add(dailyKey(budgetDay), amount);
    }
  }
  for (const key of [...claims.keys()].sort()) {
    const amount = paiseToAmount(claims.get(key)!);
    const { count } = await tx.couponBudget.updateMany({
      where: { couponId, key, reserved: { gte: amount } },
      data: {
        reserved: { decrement: amount },
        confirmed: { increment: amount },
      },
    });
    if (count !== 1) throw new Error('Missing coupon reservation');
  }
  await tx.couponRedemption.update({
    where: { orderId },
    data: { status: CouponRedemptionStatus.REDEEMED },
  });
}

/** What is given back. `units`: how many units of a line; left out = all that are left. */
export interface Reversal {
  orderItems: { id: string; units?: number }[];
  /** Parts whose delivery fee is given back too. */
  fulfillmentIds: string[];
}

/**
 * Takes the discount of cancelled or returned units back out of the books. The caller holds the
 * order's row lock. Units that were reversed before are skipped, so doing it twice does nothing.
 * Answers the paise that were reversed.
 */
export async function reverseCoupon(
  tx: Tx,
  orderId: string,
  what: Reversal,
): Promise<number> {
  const redemption = await tx.couponRedemption.findUnique({
    where: { orderId },
  });
  if (!redemption) return 0;
  const allocations = await tx.orderDiscountAllocation.findMany({
    where: {
      orderId,
      OR: [
        { orderItemId: { in: what.orderItems.map((i) => i.id) } },
        { fulfillmentOrderId: { in: what.fulfillmentIds } },
      ],
    },
    include: { contributions: true },
  });

  const back = new Map<string, number>();
  const give = (key: string, amount: number) =>
    back.set(key, (back.get(key) ?? 0) + amount);
  let total = 0;
  for (const allocation of allocations) {
    const wanted = what.orderItems.find(
      (i) => i.id === allocation.orderItemId,
    )?.units;
    const from = allocation.reversedUnits;
    const to = Math.min(
      allocation.unitAmounts.length,
      from + (wanted ?? allocation.unitAmounts.length),
    );
    if (to <= from) continue;
    const amount = sum(allocation.unitAmounts.slice(from, to));
    await tx.orderDiscountAllocation.update({
      where: { id: allocation.id },
      data: {
        reversedUnits: to,
        reversedAmount: { increment: paiseToAmount(amount) },
      },
    });
    for (const c of allocation.contributions) {
      const part = sum(c.unitAmounts.slice(from, to));
      if (!part) continue;
      await tx.orderDiscountContribution.update({
        where: { id: c.id },
        data: { reversedAmount: { increment: paiseToAmount(part) } },
      });
      give(funderKey(c.funderType), part);
      if (c.sellerId) give(sellerKey(c.sellerId), part);
    }
    total += amount;
  }
  if (!total) return 0;
  give(TOTAL_KEY, total);
  if (redemption.budgetDay) give(dailyKey(redemption.budgetDay), total);

  // The coupon first, as placing an order does.
  await tx.$queryRaw`
    SELECT id FROM coupons WHERE id = ${redemption.couponId}::uuid FOR UPDATE`;
  // Money that was only held goes back as if it had never been taken.
  const held = redemption.status === CouponRedemptionStatus.RESERVED;
  for (const key of [...back.keys()].sort()) {
    const amount = paiseToAmount(back.get(key)!);
    await tx.couponBudget.updateMany({
      where: { couponId: redemption.couponId, key },
      data: held
        ? { reserved: { decrement: amount } }
        : { reversed: { increment: amount } },
    });
  }
  await tx.couponRedemption.update({
    where: { id: redemption.id },
    data: { reversedAmount: { increment: paiseToAmount(total) } },
  });
  return total;
}

/**
 * The whole order is gone: may the shopper use the coupon again? The order's own terms decide, not
 * what the coupon says today. An order that was never paid always gives the use back. The money
 * was taken back by reverseCoupon(), which runs before this.
 */
export async function returnCoupon(
  tx: Tx,
  orderId: string,
  now: Date,
): Promise<void> {
  const redemption = await tx.couponRedemption.findUnique({
    where: { orderId },
    include: { coupon: { select: { restoreOnCancel: true } } },
  });
  if (!redemption || redemption.status === CouponRedemptionStatus.RELEASED)
    return;
  const { couponId, userId, status } = redemption;
  await tx.$queryRaw`
    SELECT id FROM coupons WHERE id = ${couponId}::uuid FOR UPDATE`;
  if (status === CouponRedemptionStatus.REDEEMED) {
    const restore =
      redemption.restoreOnCancel ?? redemption.coupon.restoreOnCancel;
    if (!restore) return;
    const limit = (redemption.terms as unknown as OrderCouponTerms | null)
      ?.restoreLimitPerCustomer;
    if (limit !== null && limit !== undefined) {
      // Ordering and cancelling again and again stops here.
      const before = await tx.couponRedemption.count({
        where: {
          couponId,
          userId,
          releasedFrom: CouponRedemptionStatus.REDEEMED,
        },
      });
      if (before >= limit) return;
    }
  }
  const { count } = await tx.couponRedemption.updateMany({
    where: { id: redemption.id, status },
    data: {
      status: CouponRedemptionStatus.RELEASED,
      releasedFrom: status,
      releasedAt: now,
    },
  });
  if (count)
    await tx.coupon.updateMany({
      where: { id: couponId, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
}
