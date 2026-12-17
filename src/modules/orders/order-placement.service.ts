import { Injectable } from '@nestjs/common';
import {
  ActorType,
  CheckoutSource,
  DeliveryType,
  FulfillmentStatus,
  FunderType,
  InventoryMovementType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { randomInt } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';
import { newId } from '@/common/utils/ids';
import { PrismaService } from '@/database/prisma.service';
import { paiseToAmount } from '@/modules/admin/orders/order-rules';
import { CheckoutConfigService } from '@/modules/checkout/checkout-config.service';
import {
  CheckoutToken,
  CheckoutTokenService,
  sha256,
} from '@/modules/checkout/checkout-token.service';
import { CheckoutService } from '@/modules/checkout/checkout.service';
import {
  CheckoutCalculation,
  CheckoutRequest,
  requestKey,
} from '@/modules/checkout/checkout.types';
import { agreementOf } from '@/modules/checkout/coupon-rules';
import { sellerTerms } from '@/modules/checkout/coupon-terms';
import { Pricing, taxPolicyOf } from '@/modules/checkout/pricing';
import { istToday } from '@/modules/seller/products/catalog-rules';
import type { PricingSnapshot } from './order-money';
import {
  CouponOrder,
  DiscountEntry,
  recordCoupon,
  spendCoupon,
} from './coupon-ledger';
import { reserveSlots, reserveStock } from './reservations';
import { inTransaction } from './transactions';

type Tx = Prisma.TransactionClient;

export interface PlaceOrderRequest extends CheckoutRequest {
  checkoutToken: string;
  paymentMethod: PaymentMethod;
}

/** The answer to POST /user/orders. Stored as it was sent, so a repeated request gets the same one. */
export interface PlacedOrder {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  grandTotal: number;
  /** Prepaid: set when the payment is confirmed. */
  placedAt: string | null;
  /** Prepaid: pay before this, or the order is cancelled. */
  reservationExpiresAt: string | null;
  fulfillments: {
    id: string;
    fulfillmentNumber: string;
    sellerName: string;
    deliveryType: DeliveryType;
    promisedBy: string;
    itemCount: number;
  }[];
}

/** No 0/O, 1/I/L: numbers get read out on the phone. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** "AD261216-7K3M9QXZ": the Indian date and 8 random characters; the database refuses a repeat. */
export function orderNumber(now: Date): string {
  const day = istToday(now).toISOString().slice(2, 10).replace(/-/g, '');
  const code = Array.from(
    { length: 8 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join('');
  return `AD${day}-${code}`;
}

const text = (value: { toString(): string } | null) =>
  value === null ? null : value.toString();

/**
 * Places an order. One transaction claims the Idempotency-Key, works the checkout out again from
 * fresh data, compares it with what the shopper saw, takes coupon, stock and same-day slots, and
 * writes the order. If anything fails, nothing of it remains, the key included.
 */
@Injectable()
export class OrderPlacementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkout: CheckoutService,
    private readonly tokens: CheckoutTokenService,
    private readonly config: CheckoutConfigService,
  ) {}

  async place(
    userId: string,
    key: string,
    request: PlaceOrderRequest,
  ): Promise<PlacedOrder> {
    const requestHash = sha256([
      requestKey(userId, request),
      request.checkoutToken,
    ]);
    // First, so that a retry gets its order back even after the checkout has expired.
    const earlier = await this.earlierAnswer(
      this.prisma,
      userId,
      key,
      requestHash,
    );
    if (earlier) return earlier;
    const token = this.tokens.read(request.checkoutToken, new Date());

    return inTransaction(this.prisma, async (tx) => {
      const now = new Date();
      const claimed = await this.claimKey(tx, userId, key, requestHash, now);
      if (!claimed) {
        const answer = await this.earlierAnswer(tx, userId, key, requestHash);
        if (!answer) throw new AppError('STATUS_CHANGED');
        return answer;
      }
      await this.lockCustomer(tx, userId, request.source);
      await this.assertTokenUnused(tx, token);

      const calc = await this.checkout.calculate(tx, userId, request, now);
      this.assertUnchanged(token, calc);
      const placed = await this.write(tx, userId, request, token, calc);
      await tx.orderIdempotencyKey.update({
        where: { userId_key: { userId, key } },
        data: {
          orderId: placed.orderId,
          response: placed as unknown as Prisma.InputJsonObject,
        },
      });
      return placed;
    });
  }

  // -------------------------------------------------------------- idempotency

  private async earlierAnswer(
    db: Tx,
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<PlacedOrder | null> {
    const row = await db.orderIdempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
    });
    if (!row || row.expiresAt <= new Date()) return null;
    if (row.requestHash !== requestHash)
      throw new AppError('IDEMPOTENCY_CONFLICT');
    return row.response as unknown as PlacedOrder | null;
  }

  /**
   * false when another request holds the key. PostgreSQL makes this wait for a running transaction
   * with the same key: if that one fails, the key is free again and this request goes on.
   */
  private async claimKey(
    tx: Tx,
    userId: string,
    key: string,
    requestHash: string,
    now: Date,
  ) {
    await tx.orderIdempotencyKey.deleteMany({
      where: { userId, key, expiresAt: { lte: now } },
    });
    const { count } = await tx.orderIdempotencyKey.createMany({
      data: [
        {
          userId,
          key,
          requestHash,
          expiresAt: new Date(
            now.getTime() + this.config.idempotencyHours * 3_600_000,
          ),
        },
      ],
      skipDuplicates: true,
    });
    return count === 1;
  }

  // ------------------------------------------------------------------- checks

  /**
   * One order at a time per shopper: coupon limits per customer, "first order only" and the cart
   * cannot be used twice by two requests with different keys.
   */
  private async lockCustomer(tx: Tx, userId: string, source: CheckoutSource) {
    await tx.$queryRaw`
      SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
    if (source !== CheckoutSource.CART) return;
    await tx.$queryRaw`
      SELECT id FROM carts WHERE user_id = ${userId}::uuid FOR UPDATE`;
    await tx.$queryRaw`
      SELECT i.id FROM cart_items i JOIN carts c ON c.id = i.cart_id
      WHERE c.user_id = ${userId}::uuid ORDER BY i.id FOR UPDATE OF i`;
  }

  private async assertTokenUnused(tx: Tx, token: CheckoutToken) {
    const order = await tx.order.findUnique({
      where: { checkoutTokenId: token.id },
      select: { id: true, orderNumber: true },
    });
    if (order)
      throw new AppError('CHECKOUT_ALREADY_USED', {
        details: { orderId: order.id, orderNumber: order.orderNumber },
      });
  }

  /** The request is the one that was previewed, nothing stands in the way, and nothing looks different. */
  private assertUnchanged(token: CheckoutToken, calc: CheckoutCalculation) {
    if (token.request !== calc.seal.request)
      throw new AppError('CHECKOUT_INPUT_INVALID', {
        params: {
          detail:
            'These details are not the ones you reviewed. Please review your order again.',
        },
        field: 'checkoutToken',
      });
    if (token.items !== calc.seal.items) throw new AppError('CART_CHANGED');
    const [first] = calc.issues;
    if (first)
      throw new AppError(first.code, {
        params: first.params,
        details: {
          issues: calc.issues.map((issue) => ({ ...issue, params: undefined })),
        },
      });
    if (token.price !== calc.seal.price)
      throw new AppError('CHECKOUT_PRICE_CHANGED');
    if (token.delivery !== calc.seal.delivery)
      throw new AppError('DELIVERY_OPTION_CHANGED');
  }

  // ------------------------------------------------------------------ writing

  private async write(
    tx: Tx,
    userId: string,
    request: PlaceOrderRequest,
    token: CheckoutToken,
    calc: CheckoutCalculation,
  ): Promise<PlacedOrder> {
    const { now, units, shipments } = calc;
    const pricing = calc.pricing!; // no issues, so everything has a price
    const rule = calc.config.rule!;
    const coupon = calc.coupon?.row ?? null;
    const cod = request.paymentMethod === PaymentMethod.COD;

    const orderId = newId();
    const number = orderNumber(now);
    const parts = shipments.map((s, i) => ({
      ...s,
      id: newId(),
      number: `${number}-${i + 1}`,
      money: pricing.shipments[i],
    }));
    const items = units.map((u, i) => ({
      ...u,
      id: newId(),
      money: pricing.units[i],
    }));
    const couponOrder: CouponOrder | null = coupon && {
      coupon,
      orderId,
      userId,
      confirmed: cod,
      day: istToday(now),
      ...this.couponTerms(calc, pricing, [
        ...items.map((i) => ({
          orderItemId: i.id,
          sellerId: i.line.listing.sellerId,
          quantity: i.quantity,
          parts: i.money.parts,
        })),
        ...parts.map((p) => ({
          fulfillmentOrderId: p.id,
          sellerId: p.sellerId,
          quantity: 1,
          parts: [
            { type: FunderType.PLATFORM, amount: p.money.shippingDiscount },
          ],
        })),
      ]),
    };

    // 1. Coupon, budgets, stock, slots: in the lock order reservations.ts describes.
    if (couponOrder && !(await spendCoupon(tx, couponOrder)))
      throw new AppError('COUPON_NOT_APPLICABLE', {
        details: { reason: 'USED_UP' },
      });
    const short = await reserveStock(
      tx,
      units.map((u) => ({ balanceId: u.balanceId, units: u.quantity })),
    );
    if (short) {
      const unit = units.find((u) => u.balanceId === short)!;
      throw new AppError('INSUFFICIENT_STOCK', {
        params: { available: 0 },
        details: {
          listingId: unit.line.listingId,
          cartItemId: unit.line.cartItemId,
        },
      });
    }
    const sameDay = shipments.flatMap((s, index) =>
      s.deliveryType === DeliveryType.SAME_DAY ? [{ ...s, index }] : [],
    );
    const slots = await reserveSlots(
      tx,
      sameDay.map((s) => ({
        warehouseId: s.node.warehouseId,
        day: istToday(now),
        dailyLimit: s.node.area.warehouse.sameDayDailyCapacity,
      })),
    );
    if ('full' in slots) throw new AppError('WAREHOUSE_CAPACITY_FULL');

    // 2. The order and its parts.
    const status = cod ? OrderStatus.CONFIRMED : OrderStatus.PENDING_PAYMENT;
    const paymentStatus = cod
      ? PaymentStatus.COD_PENDING
      : PaymentStatus.PENDING;
    const reservationExpiresAt = cod
      ? null
      : new Date(now.getTime() + rule.reservationMinutes * 60_000);
    const { address } = calc;

    await tx.order.create({
      data: {
        id: orderId,
        orderNumber: number,
        userId,
        status,
        paymentMethod: request.paymentMethod,
        paymentStatus,
        shippingAddress: {
          addressId: address.id,
          label: address.label,
          name: address.name,
          phone: address.phone,
          addressLine1: address.addressLine1,
          addressLine2: address.addressLine2,
          landmark: address.landmark,
          city: address.city,
          state: address.state,
          stateCode: address.stateCode,
          pincode: address.pincode,
          country: address.country,
          latitude: address.latitude && Number(address.latitude),
          longitude: address.longitude && Number(address.longitude),
        },
        shipPincode: address.pincode,
        shipStateCode: address.stateCode,
        itemsTotal: paiseToAmount(pricing.itemsTotal),
        discountTotal: paiseToAmount(pricing.couponDiscount),
        shippingFee: paiseToAmount(pricing.shippingFee),
        codFee: paiseToAmount(pricing.codFee),
        grandTotal: paiseToAmount(pricing.grandTotal),
        checkoutSource: request.source,
        mrpTotal: paiseToAmount(pricing.totalMrp),
        taxTotal: paiseToAmount(pricing.tax.gst),
        payableTotal: paiseToAmount(pricing.grandTotal),
        couponCode: coupon?.code ?? null,
        reservationExpiresAt,
        checkoutTokenId: token.id,
        pricingSnapshot: this.snapshot(
          calc,
          pricing,
          Object.fromEntries(items.map((i) => [i.id, i.taxRule?.id ?? null])),
        ) as unknown as Prisma.InputJsonObject,
        placedAt: cod ? now : null,
      },
    });
    await tx.fulfillmentOrder.createMany({
      data: parts.map((p) => ({
        id: p.id,
        fulfillmentNumber: p.number,
        orderId,
        sellerId: p.sellerId,
        warehouseId: p.node.warehouseId,
        deliveryType: p.deliveryType,
        status: FulfillmentStatus.CREATED,
        ...p.schedule,
        itemsTotal: paiseToAmount(p.money.itemsTotal),
        shippingFee: paiseToAmount(p.money.shippingFee),
        codFee: paiseToAmount(p.money.codFee),
        payableTotal: paiseToAmount(p.money.payable),
        snapshot: partSnapshot(
          p.node.area,
          items.find((i) => parts[i.shipment] === p)!.line.listing.seller,
        ),
      })),
    });
    await tx.orderItem.createMany({
      data: items.map((i) => {
        const { listing } = i.line;
        const variant = listing.productVariant;
        const product = variant.catalogProduct;
        return {
          id: i.id,
          orderId,
          fulfillmentOrderId: parts[i.shipment].id,
          sellerId: listing.sellerId,
          sellerListingId: listing.id,
          productVariantId: variant.id,
          productTitle: product.title,
          brandName: product.brand.name,
          size: variant.size,
          colour: product.baseColour,
          sellerSku: listing.sellerSku,
          imageKey: product.media[0]?.fileKey ?? null,
          hsnCode: product.hsnCode,
          quantity: i.quantity,
          mrp: listing.mrp,
          unitSellingPrice: listing.sellingPrice,
          discountAmount: paiseToAmount(i.money.discount),
          taxableValue: paiseToAmount(i.money.tax.taxable),
          gstRatePercent: i.gstPercent!,
          cgstAmount: paiseToAmount(i.money.tax.cgst),
          sgstAmount: paiseToAmount(i.money.tax.sgst),
          igstAmount: paiseToAmount(i.money.tax.igst),
          lineTotal: paiseToAmount(i.money.lineTotal),
        };
      }),
    });

    // 3. What was reserved, and for which line or part.
    await tx.inventoryMovement.createMany({
      data: items.map((i) => ({
        inventoryBalanceId: i.balanceId,
        movementType: InventoryMovementType.ORDER_RESERVED,
        reservedDelta: i.quantity,
        orderItemId: i.id,
        note: `Order ${number}`,
      })),
    });
    if (sameDay.length)
      await tx.fulfillmentCapacityReservation.createMany({
        data: sameDay.map((s, i) => ({
          fulfillmentOrderId: parts[s.index].id,
          nodeCapacityId: slots.ids[i],
        })),
      });
    if (couponOrder) await recordCoupon(tx, couponOrder);
    await tx.orderEvent.create({
      data: {
        orderId,
        eventType: 'ORDER_PLACED',
        toStatus: status,
        actorType: ActorType.CUSTOMER,
        actorId: userId,
      },
    });
    // Prepaid: the cart stays until the payment is confirmed.
    if (cod) await this.emptyCart(tx, userId, calc);

    return {
      orderId,
      orderNumber: number,
      status,
      paymentMethod: request.paymentMethod,
      paymentStatus,
      grandTotal: pricing.grandTotal / 100,
      placedAt: cod ? now.toISOString() : null,
      reservationExpiresAt: reservationExpiresAt?.toISOString() ?? null,
      fulfillments: parts.map((p) => {
        const own = items.filter((i) => parts[i.shipment] === p);
        return {
          id: p.id,
          fulfillmentNumber: p.number,
          sellerName: own[0].line.listing.seller.displayName,
          deliveryType: p.deliveryType,
          promisedBy: p.schedule.promisedBy.toISOString(),
          itemCount: own.reduce((n, i) => n + i.quantity, 0),
        };
      }),
    };
  }

  /** The order keeps its own copy of everything the coupon promised (coupon_redemptions.terms). */
  private couponTerms(
    calc: CheckoutCalculation,
    pricing: Pricing,
    entries: DiscountEntry[],
  ): Pick<CouponOrder, 'entries' | 'terms' | 'reducesTax'> {
    const coupon = calc.coupon!.row!;
    const result = calc.coupon!.result;
    const rule = calc.config.rule!;
    const policy = taxPolicyOf(rule);
    const reducesTax = Object.fromEntries(
      coupon.funders.map((f) => [f.type, policy[f.type] === true]),
    );
    const sellers = [
      ...new Set(
        entries.flatMap((e) =>
          e.parts.some((p) => p.type === FunderType.SELLER && p.amount > 0)
            ? [e.sellerId]
            : [],
        ),
      ),
    ];
    return {
      entries: entries.filter((e) => e.parts.some((p) => p.amount > 0)),
      reducesTax,
      terms: {
        ...sellerTerms(coupon),
        version: coupon.version,
        title: coupon.title,
        restoreOnCancel: coupon.restoreOnCancel,
        restoreLimitPerCustomer: coupon.restoreLimitPerCustomer,
        reducesTax,
        agreements: sellers.map((sellerId) => {
          const agreement = agreementOf(coupon, sellerId)!;
          return {
            sellerId,
            agreementId: agreement.id,
            maxCommitment: agreement.maxCommitment!.toString(),
          };
        }),
        eligibleAmount: paiseToAmount(result.ok ? result.eligibleAmount : 0),
        itemDiscount: paiseToAmount(pricing.couponDiscount),
        shippingDiscount: paiseToAmount(pricing.shippingDiscount),
        policies: {
          checkoutRuleId: rule.id,
          refundFeesOnPartialCancel: rule.refundFeesOnPartialCancel,
          pricesIncludeGst: rule.pricesIncludeGst,
          taxRuleIds: [
            ...new Set(calc.units.flatMap((u) => u.taxRule?.id ?? [])),
          ],
        },
      },
    };
  }

  /** Only what was bought; Buy Now has no cart items, so it never touches the cart. */
  private async emptyCart(tx: Tx, userId: string, calc: CheckoutCalculation) {
    const ids = calc.lines.flatMap((l) => l.cartItemId ?? []);
    if (!ids.length) return;
    await tx.cartItem.deleteMany({
      where: { id: { in: ids }, cart: { userId } },
    });
    await tx.cart.update({
      where: { userId },
      data: { updatedAt: calc.now },
      select: { id: true },
    });
    // The choice was for this order. What is left in the cart starts without a coupon.
    await tx.cartCoupon.deleteMany({ where: { cart: { userId } } });
  }

  private snapshot(
    calc: CheckoutCalculation,
    pricing: Pricing,
    taxRules: PricingSnapshot['taxRules'],
  ): PricingSnapshot {
    const rule = calc.config.rule!;
    const coupon = calc.coupon?.row ?? null;
    return {
      version: 1,
      cartItems: calc.lines.flatMap((l) =>
        l.cartItemId ? [{ id: l.cartItemId, listingId: l.listingId }] : [],
      ),
      rule: {
        id: rule.id,
        name: rule.name,
        standardDeliveryFee: text(rule.standardDeliveryFee),
        sameDayDeliveryFee: text(rule.sameDayDeliveryFee),
        feeGstPercent: rule.feeGstPercent.toString(),
        pricesIncludeGst: rule.pricesIncludeGst,
        sellerDiscountReducesTax: rule.sellerDiscountReducesTax,
        platformDiscountReducesTax: rule.platformDiscountReducesTax,
        limitsAfterCoupon: rule.limitsAfterCoupon,
        codFee: rule.codFee.toString(),
        refundFeesOnPartialCancel: rule.refundFeesOnPartialCancel,
      },
      deliveryLimits: Object.fromEntries(
        Object.entries(calc.config.limits).map(([type, l]) => [
          type,
          {
            minOrderValue: text(l.minOrderValue),
            freeDeliveryAbove: text(l.freeDeliveryAbove),
          },
        ]),
      ),
      charges: pricing.charges.map((c) => ({
        deliveryType: c.deliveryType,
        orderValue: paiseToAmount(c.orderValue),
        fee: paiseToAmount(c.fee),
        standardFee: paiseToAmount(c.standardFee),
      })),
      coupon: coupon && {
        id: coupon.id,
        code: coupon.code,
        version: coupon.version,
        title: coupon.title,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue.toString(),
        maxDiscount: text(coupon.maxDiscount),
        fundedBy: coupon.fundedBy,
        restoreOnCancel: coupon.restoreOnCancel,
        isAutomatic: calc.coupon!.isAutomatic,
        itemDiscount: paiseToAmount(pricing.couponDiscount),
        shippingDiscount: paiseToAmount(pricing.shippingDiscount),
      },
      tax: {
        taxableValue: paiseToAmount(pricing.tax.taxable),
        cgst: paiseToAmount(pricing.tax.cgst),
        sgst: paiseToAmount(pricing.tax.sgst),
        igst: paiseToAmount(pricing.tax.igst),
        total: paiseToAmount(pricing.tax.gst),
        pricesIncludeGst: rule.pricesIncludeGst,
      },
      taxRules,
    };
  }
}

function partSnapshot(
  area: CheckoutCalculation['shipments'][number]['node']['area'],
  seller: CheckoutCalculation['lines'][number]['listing']['seller'],
): Prisma.InputJsonObject {
  const { warehouse } = area;
  const gst = warehouse.gstRegistration!;
  return {
    seller: {
      id: seller.id,
      displayName: seller.displayName,
      legalName: seller.legalName,
    },
    gst: {
      id: gst.id,
      type: gst.type,
      gstin: gst.gstin,
      stateCode: gst.stateCode,
    },
    warehouse: {
      id: warehouse.id,
      name: warehouse.name,
      code: warehouse.code,
      city: warehouse.city,
      state: warehouse.state,
      pincode: warehouse.pincode,
    },
    serviceArea: {
      id: area.id,
      tatHours: area.tatHours,
      partnerCode: area.partnerCode,
      codAllowed: area.codAllowed,
      fulfillmentCost: text(area.fulfillmentCost),
    },
  };
}
