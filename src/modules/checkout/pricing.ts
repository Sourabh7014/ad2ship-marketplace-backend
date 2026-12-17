import { DeliveryType, FunderType, PaymentMethod } from '@prisma/client';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import type { FunderPart, TaxPolicy } from './coupon-rules';
import { GstSplit, Money, allocate, gstSplit, sum } from './money';

/**
 * What a checkout costs. The preview and the order use this one calculation. Pure; amounts in paise.
 *
 * Every rate and fee comes in from configuration (checkout_pricing_rules, delivery_settings,
 * tax_rules). Nothing is assumed here: the caller refuses the checkout when one is missing.
 */

/** The checkout_pricing_rules columns the calculation needs. */
export interface FeeRule {
  standardDeliveryFee: Money | null;
  sameDayDeliveryFee: Money | null;
  feeGstPercent: Money;
  pricesIncludeGst: boolean;
  sellerDiscountReducesTax: boolean;
  platformDiscountReducesTax: boolean;
  /** null or left out = not decided, so such money cannot be used. */
  brandDiscountReducesTax?: boolean | null;
  bankDiscountReducesTax?: boolean | null;
  limitsAfterCoupon: boolean;
  codEnabled: boolean;
  codFee: Money;
  codMinOrderValue: Money | null;
  codMaxOrderValue: Money | null;
}

/** delivery_settings of one delivery type; no row = no limits. */
export interface DeliveryLimits {
  minOrderValue: Money | null;
  freeDeliveryAbove: Money | null;
}
export type LimitsByType = Partial<Record<DeliveryType, DeliveryLimits>>;

/** One listing from one warehouse. */
export interface PriceUnit {
  /** Index of its shipment. */
  shipment: number;
  deliveryType: DeliveryType;
  quantity: number;
  mrp: number;
  price: number;
  /** GST rate in percent. An approved "no GST" is 0; a missing rate never gets here. */
  gstPercent: Money;
  sameState: boolean;
}

export interface PricedUnit {
  mrpTotal: number;
  /** Selling price × quantity. */
  itemsTotal: number;
  /** Share of the coupon. */
  discount: number;
  /** Who pays that share; the parts add up to it. */
  parts: FunderPart[];
  tax: GstSplit;
  /** What the shopper pays for it, GST included. */
  lineTotal: number;
}

export interface PricedShipment {
  itemsTotal: number;
  /** What the shopper pays for delivery, after a free-delivery coupon. */
  shippingFee: number;
  /** Taken off the delivery fee by a coupon. */
  shippingDiscount: number;
  codFee: number;
  /** GST contained in its two fees. */
  feeTax: GstSplit;
  payable: number;
}

export interface DeliveryCharge {
  deliveryType: DeliveryType;
  orderValue: number;
  fee: number;
  /** The fee before free delivery. */
  standardFee: number;
  isFree: boolean;
  freeAbove: number | null;
  minimum: number | null;
  belowMinimum: boolean;
}

export interface Pricing {
  units: PricedUnit[];
  shipments: PricedShipment[];
  charges: DeliveryCharge[];
  totalMrp: number;
  productDiscount: number;
  itemsTotal: number;
  /** Off the items. */
  couponDiscount: number;
  shippingFee: number;
  /** Off the delivery fee; shippingFee is already without it. */
  shippingDiscount: number;
  codFee: number;
  tax: GstSplit;
  grandTotal: number;
  totalSavings: number;
}

export const deliveryFeeOf = (
  rule: Pick<FeeRule, 'standardDeliveryFee' | 'sameDayDeliveryFee'>,
  type: DeliveryType,
): Money | null =>
  type === DeliveryType.SAME_DAY
    ? rule.sameDayDeliveryFee
    : rule.standardDeliveryFee;

export const taxPolicyOf = (rule: FeeRule): TaxPolicy => ({
  [FunderType.PLATFORM]: rule.platformDiscountReducesTax,
  [FunderType.SELLER]: rule.sellerDiscountReducesTax,
  [FunderType.BRAND]: rule.brandDiscountReducesTax ?? null,
  [FunderType.BANK]: rule.bankDiscountReducesTax ?? null,
});

const paiseOrNull = (value: Money | null | undefined) =>
  value === null || value === undefined ? null : toPaise(value);

/** One fee per delivery type in the order. Free from the limit on (the limit itself included). */
export function deliveryCharge(
  rule: FeeRule,
  limits: LimitsByType,
  deliveryType: DeliveryType,
  orderValue: number,
): DeliveryCharge {
  const standardFee = toPaise(deliveryFeeOf(rule, deliveryType) ?? NaN);
  const freeAbove = paiseOrNull(limits[deliveryType]?.freeDeliveryAbove);
  const minimum = paiseOrNull(limits[deliveryType]?.minOrderValue);
  const isFree = freeAbove !== null && orderValue >= freeAbove;
  return {
    deliveryType,
    orderValue,
    fee: isFree ? 0 : standardFee,
    standardFee,
    isFree,
    freeAbove,
    minimum,
    belowMinimum: minimum !== null && orderValue < minimum,
  };
}

export const COD_REASONS = [
  'COD_DISABLED',
  'COD_MIN_ORDER_VALUE',
  'COD_MAX_ORDER_VALUE',
] as const;
export type CodReason = (typeof COD_REASONS)[number];

/** `orderValue`: what the shopper pays, before the COD fee. Both limits are included. */
export function codProblem(
  rule: Pick<FeeRule, 'codEnabled' | 'codMinOrderValue' | 'codMaxOrderValue'>,
  orderValue: number,
): CodReason | null {
  if (!rule.codEnabled) return 'COD_DISABLED';
  const min = paiseOrNull(rule.codMinOrderValue);
  const max = paiseOrNull(rule.codMaxOrderValue);
  if (min !== null && orderValue < min) return 'COD_MIN_ORDER_VALUE';
  if (max !== null && orderValue > max) return 'COD_MAX_ORDER_VALUE';
  return null;
}

const NO_TAX: GstSplit = { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0 };
const addTax = (a: GstSplit, b: GstSplit): GstSplit => ({
  taxable: a.taxable + b.taxable,
  cgst: a.cgst + b.cgst,
  sgst: a.sgst + b.sgst,
  igst: a.igst + b.igst,
  gst: a.gst + b.gst,
});

export function priceCheckout(input: {
  units: PriceUnit[];
  rule: FeeRule;
  limits: LimitsByType;
  /** What coupon-rules.ts worked out. */
  coupon: {
    /** Per unit: who pays how much of its discount. */
    parts: FunderPart[][];
    /** Off the delivery fees; paid for by the platform. */
    shipping: Partial<Record<DeliveryType, number>>;
  } | null;
  paymentMethod?: PaymentMethod;
}): Pricing {
  const { units, rule, limits, coupon } = input;

  const gross = units.map((u) => u.price * u.quantity);
  const parts = units.map((_, i) => coupon?.parts[i] ?? []);
  const discounts = parts.map((p) => sum(p.map((x) => x.amount)));
  const taxPolicy = taxPolicyOf(rule);

  const priced = units.map((unit, i): PricedUnit => {
    // Each funder's money follows its own approved GST treatment.
    const untaxed = sum(
      parts[i].filter((p) => taxPolicy[p.type]).map((p) => p.amount),
    );
    const tax = gstSplit(
      gross[i] - untaxed,
      unit.gstPercent,
      rule.pricesIncludeGst,
      unit.sameState,
    );
    return {
      mrpTotal: unit.mrp * unit.quantity,
      itemsTotal: gross[i],
      discount: discounts[i],
      parts: parts[i],
      tax,
      lineTotal:
        gross[i] - discounts[i] + (rule.pricesIncludeGst ? 0 : tax.gst),
    };
  });

  const types = [...new Set(units.map((u) => u.deliveryType))].sort();
  const charges = types.map((type) =>
    deliveryCharge(
      rule,
      limits,
      type,
      sum(
        units.map((u, i) =>
          u.deliveryType === type
            ? gross[i] - (rule.limitsAfterCoupon ? discounts[i] : 0)
            : 0,
        ),
      ),
    ),
  );

  const count = units.length
    ? Math.max(...units.map((u) => u.shipment)) + 1
    : 0;
  const inShipment = <T>(s: number, values: T[]) =>
    values.filter((_, i) => units[i].shipment === s);
  const goods = Array.from({ length: count }, (_, s) =>
    sum(inShipment(s, priced).map((p) => p.lineTotal)),
  );
  const typeOf = Array.from(
    { length: count },
    (_, s) => inShipment(s, units)[0].deliveryType,
  );
  const shipping = goods.map(() => 0);
  const waived = goods.map(() => 0);
  for (const charge of charges) {
    const members = typeOf.flatMap((t, s) =>
      t === charge.deliveryType ? [s] : [],
    );
    const fees = allocate(
      charge.fee,
      members.map((s) => goods[s]),
    );
    const off = Math.min(
      coupon?.shipping[charge.deliveryType] ?? 0,
      charge.fee,
    );
    allocate(off, fees).forEach((less, i) => {
      waived[members[i]] = less;
      shipping[members[i]] = fees[i] - less;
    });
  }
  const codFee =
    input.paymentMethod === PaymentMethod.COD ? toPaise(rule.codFee) : 0;
  const cod = allocate(codFee, goods);

  const shipments = goods.map((itemsTotal, s): PricedShipment => ({
    itemsTotal,
    shippingFee: shipping[s],
    shippingDiscount: waived[s],
    codFee: cod[s],
    feeTax: gstSplit(
      shipping[s] + cod[s] + (taxPolicy[FunderType.PLATFORM] ? 0 : waived[s]),
      rule.feeGstPercent,
      true,
      inShipment(s, units)[0].sameState,
    ),
    payable: itemsTotal + shipping[s] + cod[s],
  }));

  const totalMrp = sum(priced.map((p) => p.mrpTotal));
  const itemsTotal = sum(gross);
  const couponDiscount = sum(discounts);
  const shippingDiscount = sum(waived);
  return {
    units: priced,
    shipments,
    charges,
    totalMrp,
    productDiscount: totalMrp - itemsTotal,
    itemsTotal,
    couponDiscount,
    shippingFee: sum(shipping),
    shippingDiscount,
    codFee,
    tax: [
      ...priced.map((p) => p.tax),
      ...shipments.map((s) => s.feeTax),
    ].reduce(addTax, NO_TAX),
    grandTotal: sum(shipments.map((s) => s.payable)),
    totalSavings: totalMrp - itemsTotal + couponDiscount + shippingDiscount,
  };
}
