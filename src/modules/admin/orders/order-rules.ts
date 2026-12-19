import {
  FulfillmentStatus,
  PaymentAttemptStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  ReturnStatus,
} from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';

/**
 * Order rules for the admin panel. Pure functions (no Nest / Prisma client), so they are easy to
 * unit test. Money is handled in paise (integers) and written back as "123.45" strings.
 */

type Money = number | string | { toString(): string };

/** A seller part (fulfillment order) can be cancelled until it is handed to the courier. */
export const CANCELLABLE_FULFILLMENT: FulfillmentStatus[] = [
  FulfillmentStatus.CREATED,
  FulfillmentStatus.ACCEPTED,
  FulfillmentStatus.PACKED,
];

/** Return actions an admin may take, by the return's current status. */
export const RETURN_DECIDABLE: ReturnStatus[] = [ReturnStatus.REQUESTED];
export const RETURN_QC_FROM: ReturnStatus[] = [
  ReturnStatus.PICKED_UP,
  ReturnStatus.RECEIVED_BY_SELLER,
];
export const RETURN_CANCELLABLE: ReturnStatus[] = [
  ReturnStatus.REQUESTED,
  ReturnStatus.APPROVED,
  ReturnStatus.PICKUP_SCHEDULED,
];

/** Payment statuses that mean the cash of a COD order was collected (before or after refunds). */
const COD_PAID: PaymentStatus[] = [
  PaymentStatus.COD_COLLECTED,
  PaymentStatus.PARTIALLY_REFUNDED,
  PaymentStatus.REFUNDED,
];

/**
 * What the customer has paid on the order, in paise. Prepaid: the captured gateway payments.
 * COD: the order total once the cash is collected, else nothing. Parts cancelled before that
 * were never collected: payableTotal (null on older orders) is the total without them.
 */
export function paidPaise(
  order: {
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    grandTotal: Money;
    payableTotal?: Money | null;
  },
  payments: { status: PaymentAttemptStatus; amount: Money; excess?: boolean }[],
): number {
  if (order.paymentMethod === PaymentMethod.COD)
    return COD_PAID.includes(order.paymentStatus)
      ? toPaise(order.payableTotal ?? order.grandTotal)
      : 0;
  return payments
    .filter((p) => !p.excess && p.status === PaymentAttemptStatus.CAPTURED)
    .reduce((sum, p) => sum + toPaise(p.amount), 0);
}

export interface RefundTotals {
  /** PROCESSED refunds. */
  refunded: number;
  /** PENDING or PROCESSING refunds (already promised). */
  inProgress: number;
  /** What may still be refunded: paid − refunded − in progress (never below 0). */
  refundable: number;
}

/** Failed refunds do not count; pending and processing ones are already promised. */
export function refundTotals(
  paid: number,
  refunds: { status: RefundStatus; amount: Money; excess?: boolean }[],
): RefundTotals {
  let refunded = 0;
  let inProgress = 0;
  for (const r of refunds) {
    if (r.excess) continue;
    if (r.status === RefundStatus.PROCESSED) refunded += toPaise(r.amount);
    else if (r.status !== RefundStatus.FAILED) inProgress += toPaise(r.amount);
  }
  return {
    refunded,
    inProgress,
    refundable: Math.max(0, paid - refunded - inProgress),
  };
}

/** The order's payment status once `refunded` paise have actually been paid back. */
export function paymentStatusAfterRefund(
  current: PaymentStatus,
  paid: number,
  refunded: number,
): PaymentStatus {
  if (refunded <= 0 || paid <= 0) return current;
  return refunded >= paid
    ? PaymentStatus.REFUNDED
    : PaymentStatus.PARTIALLY_REFUNDED;
}

/** Refund for `quantity` units of an order line: its line total shared evenly per unit. */
export function lineRefundPaise(
  lineTotal: Money,
  lineQuantity: number,
  quantity: number,
): number {
  if (lineQuantity <= 0) return 0;
  const units = Math.min(Math.max(quantity, 0), lineQuantity);
  return Math.round((toPaise(lineTotal) * units) / lineQuantity);
}

/**
 * Units still reserved for one order item, per inventory balance, from its stock movements
 * (ORDER_RESERVED adds, ORDER_RELEASED / ORDER_SHIPPED take away). Only balances with units left.
 */
export function reservedByBalance(
  movements: { inventoryBalanceId: string; reservedDelta: number }[],
): Map<string, number> {
  const net = new Map<string, number>();
  for (const m of movements)
    net.set(
      m.inventoryBalanceId,
      (net.get(m.inventoryBalanceId) ?? 0) + m.reservedDelta,
    );
  for (const [id, units] of net) if (units <= 0) net.delete(id);
  return net;
}

/** 12345 → "123.45", for Decimal columns. */
export function paiseToAmount(paise: number): string {
  return (paise / 100).toFixed(2);
}

/** 129900 → "1,299.00", for messages ("₹1,299.00"). */
export function formatRupees(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "2026-12-01" → the start of that day in India (UTC+05:30). */
export function istDayStart(date: string): Date {
  return new Date(`${date.slice(0, 10)}T00:00:00+05:30`);
}

/** `createdAt` filter for ?from &to (both Indian dates, both days included). */
export function istDateRange(
  from?: string,
  to?: string,
): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: istDayStart(from) } : {}),
    ...(to
      ? { lt: new Date(istDayStart(to).getTime() + 24 * 60 * 60 * 1000) }
      : {}),
  };
}
