import type { Prisma } from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';

/** Money rules of an order after it was placed. Pure; amounts in paise. */

type Money = number | string | { toString(): string };

/**
 * orders.pricing_snapshot: the settings as they were applied, so an order can always be explained
 * and its cancellation follows the rule it was placed under.
 */
export interface PricingSnapshot {
  version: 1;
  cartItems?: { id: string; listingId: string }[];
  rule: {
    id: string;
    refundFeesOnPartialCancel: boolean;
    [key: string]: Prisma.InputJsonValue | null;
  };
  deliveryLimits: Record<
    string,
    { minOrderValue: string | null; freeDeliveryAbove: string | null }
  >;
  charges: {
    deliveryType: string;
    orderValue: string;
    fee: string;
    standardFee: string;
  }[];
  /** In full on coupon_redemptions.terms. */
  coupon: {
    id: string;
    code: string;
    version: number;
    title: string;
    discountType: string;
    discountValue: string;
    maxDiscount: string | null;
    fundedBy: string;
    restoreOnCancel: boolean;
    isAutomatic: boolean;
    itemDiscount: string;
    shippingDiscount: string;
  } | null;
  tax: {
    taxableValue: string;
    cgst: string;
    sgst: string;
    igst: string;
    total: string;
    pricesIncludeGst: boolean;
  };
  /** tax_rules.id by order line. */
  taxRules: Record<string, string | null>;
}

/** Orders from before checkout have no snapshot: admins only ever refunded the lines of a part. */
export function refundsFees(snapshot: Prisma.JsonValue | null): boolean {
  const rule = (snapshot as unknown as PricingSnapshot | null)?.rule;
  return rule?.refundFeesOnPartialCancel === true;
}

/**
 * What goes away with one part: its lines (already without their share of the coupon), and its
 * share of the delivery and COD fees, which are either given up or kept (with fees kept from
 * parts cancelled before it). Nothing else changes: the rest of the order never gets dearer, even
 * if it falls below a free-delivery limit.
 */
export function partCancellation(input: {
  /** Line totals of the lines that are still open. */
  lines: number[];
  part: {
    shippingFee: Money | null;
    codFee: Money | null;
    payableTotal: Money | null;
  };
  refundFees: boolean;
}): { cancelled: number; kept: number } {
  const goods = input.lines.reduce((a, b) => a + b, 0);
  const { shippingFee, codFee, payableTotal } = input.part;
  if (input.refundFees)
    return {
      cancelled: goods + toPaise(shippingFee ?? 0) + toPaise(codFee ?? 0),
      kept: 0,
    };
  return {
    cancelled: goods,
    kept:
      payableTotal === null ? 0 : Math.max(0, toPaise(payableTotal) - goods),
  };
}
