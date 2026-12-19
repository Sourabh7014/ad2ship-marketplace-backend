import { DeliveryType, PaymentMethod } from '@prisma/client';
import {
  CouponLine,
  CouponResult,
  CouponRow,
  CouponUsage,
  FunderPart,
  evaluateCoupon,
  splitLineDiscount,
} from './coupon-rules';
import {
  FeeRule,
  LimitsByType,
  PriceUnit,
  Pricing,
  priceCheckout,
  taxPolicyOf,
} from './pricing';

/**
 * One checkout priced with any coupon, or none. The preview, the order, the coupon list and the
 * search for the best coupon all ask here, so a coupon is worth the same everywhere. Pure.
 */

export interface Basket {
  now: Date;
  lines: CouponLine[];
  /** What is sent: a line that comes from two warehouses is two units. `line` is its index. */
  units: (PriceUnit & { line: number })[];
  /** null = it cannot be priced (a setting is missing); coupons are then judged by the items alone. */
  rule: FeeRule | null;
  limits: LimitsByType;
  /** false: coupons that only count for same-day delivery are left out. */
  sameDayOn?: boolean;
  paymentMethod?: PaymentMethod;
}

export interface Quote {
  result: CouponResult | null;
  pricing: Pricing | null;
}

export interface CouponValue {
  result: CouponResult;
  /**
   * What the shopper really pays less, in paise: the discount, minus a delivery fee that comes
   * back because the order fell below the free-delivery limit, and with GST where it is added.
   */
  savings: number;
  /** Change of the delivery fee the shopper pays: negative = less. */
  deliveryFeeChange: number;
  /** The order would fall below the smallest order for its delivery. */
  breaksMinimum: boolean;
}

const price = (
  basket: Basket,
  coupon: Parameters<typeof priceCheckout>[0]['coupon'],
) =>
  basket.rule && basket.units.length
    ? priceCheckout({
        units: basket.units,
        rule: basket.rule,
        limits: basket.limits,
        coupon,
        paymentMethod: basket.paymentMethod,
      })
    : null;

export class Quoter {
  /** Without a coupon. */
  readonly plain: Pricing | null;

  constructor(private readonly basket: Basket) {
    this.plain = price(basket, null);
  }

  quote(coupon: CouponRow | null, usage: CouponUsage): Quote {
    const { basket, plain } = this;
    const result = evaluateCoupon(coupon, {
      now: basket.now,
      lines: basket.lines,
      paymentMethod: basket.paymentMethod,
      usage,
      deliveryFees:
        plain &&
        (Object.fromEntries(
          plain.charges.map((c) => [c.deliveryType, c.fee]),
        ) as Partial<Record<DeliveryType, number>>),
      taxPolicy: basket.rule && taxPolicyOf(basket.rule),
    });
    return {
      result,
      pricing: result.ok
        ? price(basket, {
            parts: this.unitParts(result),
            shipping: result.shipping,
          })
        : plain,
    };
  }

  value(coupon: CouponRow, usage: CouponUsage): CouponValue {
    const { result, pricing } = this.quote(coupon, usage);
    const { plain } = this;
    if (!result!.ok || !pricing || !plain)
      return {
        result: result!,
        savings: result!.ok ? result!.discount + result!.shippingDiscount : 0,
        deliveryFeeChange: 0,
        breaksMinimum: false,
      };
    const below = (p: Pricing) => p.charges.some((c) => c.belowMinimum);
    return {
      result: result!,
      savings: plain.grandTotal - pricing.grandTotal,
      deliveryFeeChange: pricing.shippingFee - plain.shippingFee,
      breaksMinimum: below(pricing) && !below(plain),
    };
  }

  /** Every line's discount over the units it is sent in. */
  private unitParts(result: CouponResult & { ok: true }): FunderPart[][] {
    const { units } = this.basket;
    const parts: FunderPart[][] = units.map(() => []);
    result.lines.forEach((discount, line) => {
      const own = units.flatMap((u, i) => (u.line === line ? [i] : []));
      if (!discount || !own.length) return;
      splitLineDiscount(
        discount,
        own.map((i) => units[i].quantity),
      ).forEach((p, n) => (parts[own[n]] = p));
    });
    return parts;
  }
}
