import { attachCollections } from '@/modules/checkout/coupon-collections';
import { Injectable } from '@nestjs/common';
import {
  CheckoutSource,
  DeliveryType,
  GstRegistrationType,
  PaymentMethod,
  SameDayStatus,
  UserStatus,
  VerificationStatus,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { ErrorCode, MessageParams, errorText } from '@/common/messages/catalog';
import { PINCODE_REGEX, stateCodeFromName } from '@/common/utils/india';
import { formatRupees } from '@/modules/admin/orders/order-rules';
import { pickTaxRule } from '@/modules/admin/settings/settings-rules';
import {
  availableUnits,
  istToday,
  toPaise,
} from '@/modules/seller/products/catalog-rules';
import {
  MAX_QUANTITY_PER_ITEM,
  offerStock,
} from '@/modules/user/shopping/shop-rules';
import {
  CheckoutConfig,
  CheckoutConfigService,
  PrepaidGateway,
} from './checkout-config.service';
import { CheckoutSeal, seal } from './checkout-token.service';
import {
  CHECKOUT_LISTING_SELECT,
  Db,
  ServingArea,
  canBeSold,
  categoryChain,
  servingAreas,
} from './checkout.query';
import {
  CheckoutAddress,
  CheckoutCalculation,
  CheckoutIssue,
  CheckoutLine,
  CheckoutNode,
  CheckoutRequest,
  CheckoutShipment,
  CheckoutUnit,
  DeliveryOption,
  NODE_REASON_TEXT,
  PAYMENT_REASON_TEXT,
  PaymentOption,
  PaymentReason,
  requestKey,
} from './checkout.types';
import { CouponFinderService, roughBasket } from './coupon-finder.service';
import { Basket, Quoter } from './coupon-quote';
import { COUPON_REASON_TEXT, CouponLine, couponInclude } from './coupon-rules';
import { sum } from './money';
import { Pricing, codProblem, deliveryCharge, deliveryFeeOf } from './pricing';
import {
  NodeReason,
  sameDaySchedule,
  sameDaySlots,
  standardSchedule,
} from './schedule';
import {
  Allocation,
  AllocationFailure,
  allocateWarehouses,
} from './warehouse-allocation';

type ItemsRequest = Omit<CheckoutRequest, 'addressId'>;

/** A line whose delivery may not be chosen yet. */
type OpenLine = Omit<CheckoutLine, 'deliveryType'> & {
  deliveryType: CheckoutLine['deliveryType'] | null;
};

/** The issues found so far, in the order they were found. */
class Issues {
  readonly list: CheckoutIssue[] = [];

  add(
    code: ErrorCode,
    extra: {
      reason?: string;
      message?: string;
      params?: MessageParams;
      line?: CheckoutLine;
      details?: Record<string, unknown>;
    } = {},
  ) {
    this.list.push({
      code,
      reason: extra.reason ?? null,
      message: extra.message ?? errorText(code, extra.params),
      cartItemId: extra.line?.cartItemId ?? null,
      listingId: extra.line?.listingId ?? null,
      details: extra.details ?? null,
      params: extra.params ?? {},
    });
  }
}

const invalidInput = (detail: string, field: string) =>
  new AppError('CHECKOUT_INPUT_INVALID', { params: { detail }, field });

/** "2026-12-18": the Indian day of a moment. */
const indianDay = (date: Date) => istToday(date).toISOString().slice(0, 10);

/**
 * Works out a checkout from fresh data: items, warehouses, coupon, GST, fees and what stands in
 * the way. It writes nothing, so the preview runs it on the database and placing an order runs it
 * again inside its transaction. Nothing the client says about prices, stock or sellers is used.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly config: CheckoutConfigService,
    private readonly gateway: PrepaidGateway,
    private readonly coupons: CouponFinderService,
  ) {}

  async calculate(
    db: Db,
    userId: string,
    request: CheckoutRequest,
    now = new Date(),
  ): Promise<CheckoutCalculation> {
    const today = istToday(now);
    await this.assertCustomer(db, userId);
    const address = await this.address(db, userId, request.addressId);
    const lines = await this.lines(db, userId, request, today);
    const sellable = lines.filter((l) => l.sellable);
    const config = await this.config.load(
      db,
      sellable.map((l) => l.listing.productVariant.catalogProduct.hsnCode),
      now,
    );
    const areas = sellable.length
      ? await servingAreas(
          db,
          address.pincode,
          [...new Set(sellable.map((l) => l.listing.sellerId))],
          sellable.map((l) => l.listingId),
          today,
        )
      : [];
    const nodes = areas.flatMap((area) =>
      this.node(area, config, address.stateCode, now),
    );

    const issues = new Issues();
    if (!isComplete(address)) issues.add('ADDRESS_INCOMPLETE');
    for (const line of lines) {
      if (!line.sellable) issues.add('PRODUCT_UNAVAILABLE', { line });
      else if (line.quantity > MAX_QUANTITY_PER_ITEM)
        issues.add('QUANTITY_LIMIT', {
          line,
          params: { max: MAX_QUANTITY_PER_ITEM },
        });
    }

    const { shipments, failures } = allocateWarehouses(wanted(sellable), nodes);
    for (const failure of failures)
      this.deliveryIssue(
        issues,
        offered(failure.deliveryType, config)
          ? failure
          : { ...failure, reason: 'TURNED_OFF' },
        lines.find((l) => l.listingId === failure.listingId)!,
      );

    const units = this.units(shipments, lines, config, address, today);
    const missing = this.missingSettings(config, units, sellable);
    for (const reason of missing)
      issues.add('CHECKOUT_CONFIGURATION_MISSING', { reason });

    // The coupon looks at whole items, before they are split over warehouses.
    const deliverable = lines.filter((l) => units.some((u) => u.line === l));
    const priceable = units.length > 0 && !missing.length;
    const basket: Basket = {
      now,
      lines: deliverable.map(couponLine),
      units: priceable
        ? units.map((u) => ({
            line: deliverable.indexOf(u.line),
            shipment: u.shipment,
            deliveryType: u.line.deliveryType,
            quantity: u.quantity,
            mrp: toPaise(u.line.listing.mrp),
            price: toPaise(u.line.listing.sellingPrice),
            gstPercent: u.gstPercent!,
            sameState: u.sameState,
          }))
        : [],
      rule: priceable ? config.rule : null,
      limits: config.limits,
      sameDayOn: config.sameDayOn,
      paymentMethod: request.paymentMethod,
    };
    const quoter = new Quoter(basket);
    const { coupon, pricing } = await this.coupon(
      db,
      userId,
      request,
      basket,
      quoter,
      config.rule?.autoApplyCoupons ?? false,
    );
    if (coupon && !coupon.result.ok)
      issues.add('COUPON_NOT_APPLICABLE', {
        reason: coupon.result.reason,
        message: COUPON_REASON_TEXT[coupon.result.reason],
        details:
          coupon.result.missing === undefined
            ? undefined
            : { missingAmount: coupon.result.missing / 100 },
      });
    for (const charge of pricing?.charges ?? [])
      if (charge.belowMinimum)
        issues.add('MIN_ORDER_VALUE', {
          reason: charge.deliveryType,
          params: { amount: formatRupees(charge.minimum!) },
          details: {
            deliveryType: charge.deliveryType,
            minimum: charge.minimum! / 100,
            missingAmount: (charge.minimum! - charge.orderValue) / 100,
          },
        });

    const paymentOptions = this.paymentOptions(config, pricing, shipments);
    const chosen = paymentOptions.find(
      (o) => o.method === request.paymentMethod,
    );
    if (!chosen) issues.add('PAYMENT_METHOD_REQUIRED');
    else if (!chosen.isAvailable)
      issues.add('PAYMENT_METHOD_UNAVAILABLE', {
        reason: chosen.reason!,
        message: chosen.message!,
      });

    return {
      now,
      address,
      lines,
      units,
      shipments,
      config,
      coupon,
      pricing,
      ...this.options(config, lines, nodes),
      paymentOptions,
      issues: issues.list,
      seal: this.seal(userId, request, {
        address,
        lines,
        shipments,
        pricing,
        ruleId: config.rule?.id ?? null,
        couponId: coupon?.row?.id ?? null,
      }),
    };
  }

  /**
   * Items as coupons see them, without an address: for the coupon list and the cart's coupon. The
   * delivery type may still be open; then delivery rules are not checked and fees not counted.
   */
  async basket(
    db: Db,
    userId: string,
    request: ItemsRequest,
    now: Date,
  ): Promise<Basket> {
    await this.assertCustomer(db, userId);
    const items = await this.items(db, userId, request, istToday(now));
    const { rule, limits, sameDayOn } = await this.config.load(db, [], now);
    return roughBasket(
      items
        .filter((i) => i.sellable)
        .map((i) => ({
          ...couponLine(i),
          quantity: i.quantity,
          price: toPaise(i.listing.sellingPrice),
          mrp: toPaise(i.listing.mrp),
        })),
      { rule, limits, sameDayOn },
      { now, paymentMethod: request.paymentMethod },
    );
  }

  // ------------------------------------------------------------------ loading

  private async assertCustomer(db: Db, userId: string) {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { status: true, deletedAt: true },
    });
    if (!user || user.deletedAt || user.status !== UserStatus.ACTIVE)
      throw new AppError('ACCOUNT_INACTIVE');
  }

  private async address(
    db: Db,
    userId: string,
    id: string,
  ): Promise<CheckoutAddress> {
    const row = await db.userAddress.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!row) throw new AppError('ADDRESS_NOT_FOUND', { field: 'addressId' });
    return { ...row, stateCode: row.stateCode ?? stateCodeFromName(row.state) };
  }

  private async lines(
    db: Db,
    userId: string,
    request: ItemsRequest,
    today: Date,
  ): Promise<CheckoutLine[]> {
    const items = await this.items(db, userId, request, today);
    return items.map((item) => {
      const { deliveryType } = item;
      if (!deliveryType)
        throw invalidInput('Choose how to deliver every item.', 'deliveryType');
      return { ...item, deliveryType };
    });
  }

  private async items(
    db: Db,
    userId: string,
    request: ItemsRequest,
    today: Date,
  ): Promise<OpenLine[]> {
    const fromCart = request.source === CheckoutSource.CART;
    // A request that mixes the two would order something else than half of it says.
    if (fromCart && request.items)
      throw invalidInput('Send items only with Buy Now.', 'items');
    if (!fromCart && request.cartItemIds)
      throw invalidInput('Send cart items only for the cart.', 'cartItemIds');
    const items = fromCart
      ? await this.cartItems(db, userId, request.cartItemIds)
      : this.buyNowItems(request.items);

    const choices = request.deliverySelections ?? [];
    const names = (c: (typeof choices)[number], i: (typeof items)[number]) =>
      c.cartItemId
        ? c.cartItemId === i.cartItemId
        : c.listingId === i.listingId;
    if (choices.some((c) => !items.some((i) => names(c, i))))
      throw invalidInput(
        'A delivery choice names an item that is not in this checkout.',
        'deliverySelections',
      );

    const listings = await db.sellerListing.findMany({
      where: { id: { in: items.map((i) => i.listingId) } },
      select: CHECKOUT_LISTING_SELECT,
    });
    return items.map((item) => {
      const listing = listings.find((l) => l.id === item.listingId);
      if (!listing)
        throw new AppError('PRODUCT_UNAVAILABLE', { field: 'items' });
      const own = choices.filter((c) => names(c, item));
      if (own.length > 1)
        throw invalidInput(
          'Choose one delivery for each item.',
          'deliverySelections',
        );
      return {
        ...item,
        listing,
        deliveryType: own[0]?.deliveryType ?? request.deliveryType ?? null,
        sellable: canBeSold(listing, today),
        stock: offerStock(listing),
      };
    });
  }

  private async cartItems(db: Db, userId: string, chosen?: string[]) {
    const ids = chosen && [...new Set(chosen)];
    const rows = await db.cartItem.findMany({
      where: { cart: { userId }, ...(ids ? { id: { in: ids } } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, sellerListingId: true, quantity: true },
    });
    // Another shopper's item looks the same as one that is gone.
    if (ids && rows.length !== ids.length)
      throw new AppError('CART_ITEM_NOT_FOUND', { field: 'cartItemIds' });
    if (!rows.length) throw new AppError('CART_EMPTY');
    return rows.map((r) => ({
      cartItemId: r.id as string | null,
      listingId: r.sellerListingId,
      quantity: r.quantity,
    }));
  }

  private buyNowItems(items: CheckoutRequest['items'] = []) {
    if (!items.length)
      throw invalidInput('Choose what you want to buy.', 'items');
    if (new Set(items.map((i) => i.listingId)).size !== items.length)
      throw invalidInput(
        'Send each item once, with its full quantity.',
        'items',
      );
    return items.map((i) => ({
      cartItemId: null as string | null,
      listingId: i.listingId,
      quantity: i.quantity,
    }));
  }

  // ----------------------------------------------------------------- delivery

  private node(
    area: ServingArea,
    config: CheckoutConfig,
    shipState: string | null,
    now: Date,
  ): CheckoutNode[] {
    const { warehouse } = area;
    const sameDay = area.deliveryType === DeliveryType.SAME_DAY;
    if (!offered(area.deliveryType, config)) return [];
    if (sameDay && warehouse.sameDayStatus !== SameDayStatus.APPROVED)
      return [];
    const schedule = sameDay
      ? sameDaySchedule(warehouse, area.tatHours, now)
      : standardSchedule(warehouse, area.tatHours, now);
    const closed = 'reason' in schedule ? schedule.reason : null;
    const reason = this.gstProblem(area, config, shipState) ?? closed;
    return [
      {
        area,
        warehouseId: warehouse.id,
        sellerId: warehouse.sellerId,
        deliveryType: area.deliveryType,
        schedule: reason || 'reason' in schedule ? null : schedule,
        reason,
        stock: new Map(
          warehouse.inventory.map((b) => [
            b.sellerListingId,
            availableUnits(b),
          ]),
        ),
        slots: sameDay ? sameDaySlots(warehouse) : null,
        cost:
          area.fulfillmentCost === null ? null : toPaise(area.fulfillmentCost),
      },
    ];
  }

  /**
   * Only a verified registration can be invoiced from. Sellers without regular GST need a pricing
   * rule that allows them, and then only sell inside their own state.
   */
  private gstProblem(
    area: ServingArea,
    config: CheckoutConfig,
    shipState: string | null,
  ): NodeReason | null {
    const gst = area.warehouse.gstRegistration;
    if (gst?.verificationStatus !== VerificationStatus.VERIFIED)
      return 'GST_NOT_CONFIGURED';
    if (gst.type === GstRegistrationType.REGULAR) return null;
    if (!config.rule?.allowNonGstSellers) return 'GST_NOT_CONFIGURED';
    return gst.stateCode === shipState ? null : 'OTHER_STATE';
  }

  private deliveryIssue(
    issues: Issues,
    { reason, available }: AllocationFailure,
    line: CheckoutLine,
  ) {
    switch (reason) {
      case 'INSUFFICIENT_STOCK':
        return issues.add('INSUFFICIENT_STOCK', {
          line,
          params: { available },
          details: { available },
        });
      case 'NO_CAPACITY':
        return issues.add('WAREHOUSE_CAPACITY_FULL', { line, reason });
      case 'CAPACITY_NOT_CONFIGURED':
      case 'GST_NOT_CONFIGURED':
        return issues.add('CHECKOUT_CONFIGURATION_MISSING', { line, reason });
      default:
        return issues.add('DELIVERY_UNAVAILABLE', {
          line,
          reason,
          message: NODE_REASON_TEXT[reason],
        });
    }
  }

  /** What each delivery type on offer could do: for every item on its own, and for all of them together. */
  private options(
    config: CheckoutConfig,
    lines: CheckoutLine[],
    nodes: CheckoutNode[],
  ): Pick<CheckoutCalculation, 'lineOptions' | 'deliveryOptions'> {
    const types = Object.values(DeliveryType).filter((t) => offered(t, config));
    const sellable = lines.filter((l) => l.sellable);
    const value = sum(
      sellable.map((l) => toPaise(l.listing.sellingPrice) * l.quantity),
    );
    const { rule, limits } = config;
    const by = (type: DeliveryType, some: CheckoutLine[]) =>
      allocateWarehouses(wanted(some, type), nodes);
    return {
      lineOptions: lines.map((l) =>
        types.map((type) => option(type, l.sellable ? by(type, [l]) : null)),
      ),
      deliveryOptions: types.map((type) => ({
        ...option(
          type,
          sellable.length === lines.length ? by(type, sellable) : null,
        ),
        charge:
          rule && deliveryFeeOf(rule, type) !== null
            ? deliveryCharge(rule, limits, type, value)
            : null,
      })),
    };
  }

  // ------------------------------------------------------------------- prices

  private units(
    shipments: CheckoutShipment[],
    lines: CheckoutLine[],
    config: CheckoutConfig,
    address: CheckoutAddress,
    today: Date,
  ): CheckoutUnit[] {
    return shipments.flatMap((shipment, index) => {
      const { warehouse } = shipment.node.area;
      const gst = warehouse.gstRegistration!; // gstProblem() let only these through
      return shipment.lines.map(({ listingId, quantity }): CheckoutUnit => {
        const line = lines.find((l) => l.listingId === listingId)!;
        const regular = gst.type === GstRegistrationType.REGULAR;
        const taxRule = regular
          ? pickTaxRule(
              config.taxRules,
              line.listing.productVariant.catalogProduct.hsnCode,
              line.listing.sellingPrice,
              today,
            )
          : null;
        return {
          line,
          shipment: index,
          quantity,
          balanceId: warehouse.inventory.find(
            (b) => b.sellerListingId === listingId,
          )!.id,
          taxRule,
          gstPercent: regular
            ? (taxRule?.gstRatePercent.toString() ?? null)
            : '0',
          sameState: gst.stateCode === address.stateCode,
        };
      });
    });
  }

  /** What an admin still has to set before this can be priced. */
  private missingSettings(
    { rule }: CheckoutConfig,
    units: CheckoutUnit[],
    sellable: CheckoutLine[],
  ): string[] {
    if (!rule) return ['PRICING_RULE'];
    return [
      ...(sellable.some((l) => deliveryFeeOf(rule, l.deliveryType) === null)
        ? ['DELIVERY_FEE']
        : []),
      ...(units.some((u) => u.gstPercent === null) ? ['GST_RATE'] : []),
    ];
  }

  private paymentOptions(
    { rule }: CheckoutConfig,
    pricing: Pricing | null,
    shipments: CheckoutShipment[],
  ): PaymentOption[] {
    const answer = (
      method: PaymentMethod,
      reason: PaymentReason | null,
      fee = 0,
    ): PaymentOption => ({
      method,
      isAvailable: reason === null,
      reason,
      message: reason && PAYMENT_REASON_TEXT[reason],
      fee,
    });
    let cod: PaymentReason | null = 'NOT_CONFIGURED';
    if (rule) {
      cod = rule.codEnabled ? null : 'COD_DISABLED';
      if (pricing) cod = codProblem(rule, pricing.grandTotal - pricing.codFee);
      if (!cod && shipments.some((s) => !s.node.area.codAllowed))
        cod = 'COD_NOT_SERVED';
    }
    const prepaid =
      rule?.prepaidEnabled &&
      this.gateway.isReady &&
      (!pricing || pricing.grandTotal - pricing.codFee >= 100);
    return [
      answer(PaymentMethod.PREPAID, prepaid ? null : 'PREPAID_NOT_READY'),
      answer(PaymentMethod.COD, cod, rule ? toPaise(rule.codFee) : 0),
    ];
  }

  // ------------------------------------------------------------------ coupons

  /**
   * The shopper's coupon, or the best one when they chose none, asked for it, and the checkout
   * rule allows it. A code that was sent is never replaced, also when it does not apply.
   */
  private async coupon(
    db: Db,
    userId: string,
    request: CheckoutRequest,
    basket: Basket,
    quoter: Quoter,
    autoAllowed: boolean,
  ): Promise<Pick<CheckoutCalculation, 'coupon' | 'pricing'>> {
    const code = request.couponCode?.toUpperCase();
    if (code) {
      const row = await db.coupon.findUnique({
        where: { code },
        include: couponInclude(
          istToday(basket.now),
          basket.lines.map((l) => l.sellerId),
        ),
      });
      await attachCollections(db, row ? [row] : [], basket.lines);
      const usageOf = await this.coupons.usage(db, userId, row ? [row] : []);
      const { result, pricing } = quoter.quote(row, usageOf(row!));
      return {
        coupon: { code, row, result: result!, isAutomatic: false },
        pricing,
      };
    }
    if (request.autoApplyCoupon && autoAllowed && quoter.plain) {
      const best = await this.coupons.best(db, userId, basket);
      if (best) {
        const usageOf = await this.coupons.usage(db, userId, [best.coupon]);
        const { result, pricing } = quoter.quote(
          best.coupon,
          usageOf(best.coupon),
        );
        return {
          coupon: {
            code: best.coupon.code,
            row: best.coupon,
            result: result!,
            isAutomatic: true,
          },
          pricing,
        };
      }
    }
    return { coupon: null, pricing: quoter.plain };
  }

  // -------------------------------------------------------------------- token

  /** What the shopper agreed to. Placing the order compares it with a fresh calculation. */
  private seal(
    userId: string,
    request: CheckoutRequest,
    c: {
      address: CheckoutAddress;
      lines: CheckoutLine[];
      shipments: CheckoutShipment[];
      pricing: Pricing | null;
      ruleId: string | null;
      couponId: string | null;
    },
  ): CheckoutSeal {
    const { address: a, pricing: p } = c;
    const sorted = (rows: unknown[][]) =>
      rows.map((row) => JSON.stringify(row)).sort();
    return seal({
      request: requestKey(userId, request),
      items: sorted(
        c.lines.map((l) => [l.listingId, l.cartItemId, l.quantity]),
      ),
      // Warehouses are not named: another one may take over when the shopper sees no difference.
      delivery: [
        [a.name, a.phone, a.addressLine1, a.addressLine2, a.landmark],
        [a.city, a.state, a.pincode],
        sorted(
          c.shipments.map((s) => [
            s.sellerId,
            s.deliveryType,
            indianDay(s.schedule.promisedBy),
            sorted(s.lines.map((l) => [l.listingId, l.quantity])),
          ]),
        ),
      ],
      price: [
        c.ruleId,
        c.couponId,
        p && [p.totalMrp, p.itemsTotal, p.couponDiscount],
        p && [p.shippingFee, p.shippingDiscount, p.codFee],
        p && [p.tax.gst, p.grandTotal],
        sorted(
          c.lines.map(({ listing: l }) => [
            l.id,
            toPaise(l.mrp),
            toPaise(l.sellingPrice),
          ]),
        ),
      ],
    });
  }
}

/** The state decides between CGST + SGST and IGST, so an address without a known one is refused. */
function isComplete(a: CheckoutAddress): boolean {
  return (
    PINCODE_REGEX.test(a.pincode) &&
    a.stateCode !== null &&
    [a.name, a.phone, a.addressLine1, a.city].every((v) => v.trim())
  );
}

/** STANDARD always is; SAME_DAY while its switch is on. */
const offered = (type: DeliveryType, config: CheckoutConfig) =>
  type !== DeliveryType.SAME_DAY || config.sameDayOn;

/** The lines for the allocation; `type` asks "what if all of them went this way". */
const wanted = (lines: CheckoutLine[], type?: DeliveryType) =>
  lines.map((l) => ({
    listingId: l.listingId,
    sellerId: l.listing.sellerId,
    quantity: l.quantity,
    deliveryType: type ?? l.deliveryType,
  }));

const couponLine = (line: OpenLine): CouponLine => ({
  listingId: line.listing.id,
  variantId: line.listing.productVariant.id,
  productId: line.listing.productVariant.catalogProduct.id,
  quantity: line.quantity,
  sellerId: line.listing.sellerId,
  brandId: line.listing.productVariant.catalogProduct.brandId,
  categoryChain: categoryChain(line.listing).map((c) => c.id),
  deliveryType: line.deliveryType,
  amount: toPaise(line.listing.sellingPrice) * line.quantity,
});

function option(
  deliveryType: DeliveryType,
  allocation: Allocation | null,
): DeliveryOption {
  const no = (reason: string, message: string): DeliveryOption => ({
    deliveryType,
    isAvailable: false,
    reason,
    message,
    promisedBy: null,
  });
  if (!allocation)
    return no('ITEM_UNAVAILABLE', errorText('PRODUCT_UNAVAILABLE'));
  const failure = allocation.failures[0];
  if (failure?.reason === 'INSUFFICIENT_STOCK')
    return no(
      failure.reason,
      errorText('INSUFFICIENT_STOCK', { available: failure.available }),
    );
  if (failure) return no(failure.reason, NODE_REASON_TEXT[failure.reason]);
  return {
    deliveryType,
    isAvailable: true,
    reason: null,
    message: null,
    promisedBy: new Date(
      Math.max(
        ...allocation.shipments.map((s) => s.schedule.promisedBy.getTime()),
      ),
    ),
  };
}
