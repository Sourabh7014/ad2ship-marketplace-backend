/// <reference types="jest" />

import { DeliveryType, FunderType, PaymentMethod } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { istToday } from '@/modules/seller/products/catalog-rules';
import type { SameDayNode } from '@/modules/user/shopping/delivery';
import {
  CheckoutTokenService,
  canonical,
  seal,
} from './checkout-token.service';
import { allocate, gstSplit, mulDiv, percentOf, sum } from './money';
import { FeeRule, PriceUnit, codProblem, priceCheckout } from './pricing';
import { sameDaySchedule, sameDaySlots, standardSchedule } from './schedule';
import { AllocationNode, allocateWarehouses } from './warehouse-allocation';

const { STANDARD, SAME_DAY } = DeliveryType;

/** Wednesday 16 December 2026 in India. */
const at = (time: string) => new Date(`2026-12-16T${time}:00+05:30`);

describe('money', () => {
  it('splits an amount so that the parts always add up to it', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(10000, [49900, 29900, 19900])).toEqual([5005, 2999, 1996]);
    for (let total = 0; total < 400; total += 7) {
      const weights = [total, 13, 0, 991, 250];
      const parts = allocate(total, weights);
      expect(sum(parts)).toBe(total);
      parts.forEach((p, i) => expect(p).toBeLessThanOrEqual(weights[i]));
    }
  });

  it('gives nothing to a zero weight, unless every weight is zero', () => {
    expect(allocate(5, [0, 10])).toEqual([0, 5]);
    expect(allocate(5, [0, 0])).toEqual([3, 2]);
    expect(allocate(5, [])).toEqual([]);
  });

  it('stays exact beyond the range of floating point', () => {
    const big = 9_999_999_999_99;
    expect(sum(allocate(big, [big, big - 1, 7]))).toBe(big);
    expect(mulDiv(big, 10_000, 10_000)).toBe(big);
  });

  it('rounds a percentage down', () => {
    expect(percentOf(9999, 10)).toBe(999);
    expect(percentOf(10001, '12.5')).toBe(1250);
  });

  it.each([1, 99, 100, 49900, 104999, 12345678])(
    'takes GST out of %i paise without losing one',
    (amount) => {
      for (const rate of ['0', '5', '12', '18', '2.5']) {
        const inside = gstSplit(amount, rate, true, true);
        expect(inside.taxable + inside.gst).toBe(amount);
        expect(inside.cgst).toBe(inside.sgst);
        expect(inside.igst).toBe(0);
        const between = gstSplit(amount, rate, true, false);
        expect(between.taxable + between.igst).toBe(amount);
        expect(between.cgst + between.sgst).toBe(0);
      }
    },
  );

  it('adds GST on top of a price without it', () => {
    expect(gstSplit(100000, '5', false, true)).toEqual({
      taxable: 100000,
      cgst: 2500,
      sgst: 2500,
      igst: 0,
      gst: 5000,
    });
  });
});

describe('delivery schedule', () => {
  const node = { closeTime: '20:00', weeklyOffDays: [], handlingDays: 1 };
  const dates = (s: ReturnType<typeof standardSchedule>) => {
    if ('reason' in s) throw new Error(s.reason);
    return [s.packBy, s.promisedBy].map((d) => d.toISOString());
  };

  it('packs by closing time after the handling days, then adds the transit hours', () => {
    expect(dates(standardSchedule(node, 48, at('11:00')))).toEqual([
      at('20:00').toISOString().replace('-16T', '-17T'),
      at('20:00').toISOString().replace('-16T', '-19T'),
    ]);
  });

  it('starts tomorrow once the warehouse is closed', () => {
    const [open] = dates(standardSchedule(node, 24, at('19:59')));
    const [closed] = dates(standardSchedule(node, 24, at('20:00')));
    expect(Date.parse(closed) - Date.parse(open)).toBe(24 * 3_600_000);
  });

  it('does not count weekly days off', () => {
    const offThursday = { ...node, weeklyOffDays: [4] };
    const [packBy] = dates(standardSchedule(offThursday, 24, at('11:00')));
    expect(packBy).toBe('2026-12-18T14:30:00.000Z');
    expect(
      standardSchedule(
        { ...node, weeklyOffDays: [0, 1, 2, 3, 4, 5, 6] },
        24,
        at('11:00'),
      ),
    ).toEqual({ reason: 'NO_WORKING_DAY' });
  });

  it('asks the seller to accept before it has to be packed', () => {
    const s = standardSchedule(node, 24, at('11:00'));
    if ('reason' in s) throw new Error(s.reason);
    expect(s.acceptBy > at('11:00') && s.acceptBy < s.packBy).toBe(true);
  });

  const sameDay = (over: Partial<SameDayNode> = {}): SameDayNode => ({
    id: 'w1',
    openTime: '10:00',
    closeTime: '20:00',
    weeklyOffDays: [],
    sameDayCutoff: '15:00',
    sameDayHandlingMinutes: 60,
    sameDayDailyCapacity: 5,
    capacities: [],
    ...over,
  });

  it('works out a same-day promise from the warehouse hours', () => {
    expect(sameDaySchedule(sameDay(), 3, at('09:00'))).toMatchObject({
      packBy: at('11:00'),
      promisedBy: at('14:00'),
    });
  });

  it.each([
    ['CUTOFF_PASSED', {}, '15:00'],
    ['CLOSED_TODAY', { weeklyOffDays: [3] }, '11:00'],
    ['CAPACITY_NOT_CONFIGURED', { sameDayDailyCapacity: null }, '11:00'],
    [
      'NO_CAPACITY',
      { capacities: [{ maxOrders: 2, bookedOrders: 2 }] },
      '11:00',
    ],
  ])('refuses same-day: %s', (reason, over, time) => {
    expect(sameDaySchedule(sameDay(over), 3, at(time))).toEqual({ reason });
  });

  it("counts the slots left from today's row, else from the daily limit", () => {
    expect(sameDaySlots(sameDay())).toBe(5);
    expect(
      sameDaySlots(
        sameDay({ capacities: [{ maxOrders: 3, bookedOrders: 1 }] }),
      ),
    ).toBe(2);
    expect(sameDaySlots(sameDay({ sameDayDailyCapacity: null }))).toBe(0);
  });

  it('uses the Indian calendar day around midnight', () => {
    expect(istToday(new Date('2026-12-16T18:29:00Z')).getUTCDate()).toBe(16);
    expect(istToday(new Date('2026-12-16T18:30:00Z')).getUTCDate()).toBe(17);
  });
});

describe('warehouse allocation', () => {
  const schedule = (hours: number) => {
    const promisedBy = new Date(at('11:00').getTime() + hours * 3_600_000);
    return { acceptBy: promisedBy, packBy: promisedBy, promisedBy };
  };
  const node = (
    warehouseId: string,
    stock: Record<string, number>,
    over: Partial<AllocationNode> & { hours?: number } = {},
  ): AllocationNode => {
    const { hours = 48, ...rest } = over;
    return {
      warehouseId,
      sellerId: 's1',
      deliveryType: STANDARD,
      schedule: schedule(hours),
      reason: null,
      stock: new Map(Object.entries(stock)),
      slots: null,
      cost: null,
      ...rest,
    };
  };
  const line = (
    listingId: string,
    quantity = 1,
    over: Partial<{ sellerId: string; deliveryType: DeliveryType }> = {},
  ) => ({
    listingId,
    quantity,
    sellerId: 's1',
    deliveryType: STANDARD as DeliveryType,
    ...over,
  });
  const shape = (result: ReturnType<typeof allocateWarehouses>) =>
    result.shipments.map((s) => [
      s.node.warehouseId,
      s.sellerId,
      s.deliveryType,
      s.lines.map((l) => `${l.listingId}×${l.quantity}`).join(),
    ]);

  it('sends everything in one package when one warehouse can, even if another is faster', () => {
    const nodes = [
      node('a', { shirt: 5 }, { hours: 24 }),
      node('b', { shirt: 5, jeans: 5 }, { hours: 72 }),
    ];
    expect(
      shape(allocateWarehouses([line('shirt'), line('jeans')], nodes)),
    ).toEqual([['b', 's1', STANDARD, 'shirt×1,jeans×1']]);
  });

  it('prefers the earlier delivery, then the lower cost, then the warehouse id', () => {
    const pick = (...nodes: AllocationNode[]) =>
      allocateWarehouses([line('shirt')], nodes).shipments[0].node.warehouseId;
    const stock = { shirt: 1 };
    expect(
      pick(node('a', stock, { hours: 48 }), node('b', stock, { hours: 24 })),
    ).toBe('b');
    expect(
      pick(node('a', stock, { cost: 5000 }), node('b', stock, { cost: 4000 })),
    ).toBe('b');
    expect(pick(node('a', stock), node('b', stock, { cost: 4000 }))).toBe('b');
    expect(pick(node('b', stock), node('a', stock))).toBe('a');
  });

  it('splits a quantity only when no warehouse has all of it, over as few as possible', () => {
    const nodes = [
      node('a', { shirt: 2 }),
      node('b', { shirt: 3 }),
      node('c', { shirt: 4 }),
    ];
    expect(shape(allocateWarehouses([line('shirt', 4)], nodes))).toEqual([
      ['c', 's1', STANDARD, 'shirt×4'],
    ]);
    const split = allocateWarehouses([line('shirt', 6)], nodes);
    expect(split.shipments).toHaveLength(2);
    expect(
      sum(split.shipments.flatMap((s) => s.lines.map((l) => l.quantity))),
    ).toBe(6);
  });

  it('never uses the warehouse of another seller, but may use one of the platform', () => {
    const lines = [line('shirt')];
    expect(
      allocateWarehouses(lines, [node('a', { shirt: 9 }, { sellerId: 's2' })])
        .failures,
    ).toEqual([
      {
        listingId: 'shirt',
        deliveryType: STANDARD,
        reason: 'PINCODE_NOT_SERVED',
        available: 0,
      },
    ]);
    expect(
      shape(
        allocateWarehouses(lines, [
          node('p', { shirt: 9 }, { sellerId: null }),
        ]),
      ),
    ).toEqual([['p', 's1', STANDARD, 'shirt×1']]);
  });

  it('never turns same-day into standard', () => {
    const nodes = [node('a', { shirt: 9 })];
    const lines = [line('shirt', 1, { deliveryType: SAME_DAY })];
    expect(allocateWarehouses(lines, nodes)).toMatchObject({
      shipments: [],
      failures: [{ reason: 'PINCODE_NOT_SERVED' }],
    });
  });

  it('makes one package per seller, warehouse and delivery type', () => {
    const nodes = [
      node('jaipur', { shirt: 9, jeans: 9 }),
      node(
        'jaipur',
        { shirt: 9, jeans: 9 },
        { deliveryType: SAME_DAY, slots: 1 },
      ),
      node('delhi', { shoes: 9 }, { sellerId: 's2' }),
    ];
    expect(
      shape(
        allocateWarehouses(
          [
            line('shirt', 1, { deliveryType: SAME_DAY }),
            line('jeans'),
            line('shoes', 1, { sellerId: 's2' }),
          ],
          nodes,
        ),
      ),
    ).toEqual([
      ['jaipur', 's1', SAME_DAY, 'shirt×1'],
      ['jaipur', 's1', STANDARD, 'jeans×1'],
      ['delhi', 's2', STANDARD, 'shoes×1'],
    ]);
  });

  it('counts one same-day slot per package of a shared warehouse', () => {
    const nodes = [
      node(
        'dark',
        { shirt: 9, shoes: 9 },
        { sellerId: null, deliveryType: SAME_DAY, slots: 1 },
      ),
    ];
    const result = allocateWarehouses(
      [
        line('shirt', 1, { deliveryType: SAME_DAY }),
        line('shoes', 1, { sellerId: 's2', deliveryType: SAME_DAY }),
      ],
      nodes,
    );
    expect(result.shipments).toHaveLength(1);
    expect(result.failures).toMatchObject([
      { listingId: 'shoes', reason: 'NO_CAPACITY' },
    ]);
  });

  it('says how many units can come, and lets the other items go on', () => {
    const result = allocateWarehouses(
      [line('shirt', 5), line('jeans')],
      [
        node('a', { shirt: 2, jeans: 1 }),
        node(
          'b',
          { shirt: 9 },
          { schedule: null, reason: 'GST_NOT_CONFIGURED' },
        ),
      ],
    );
    expect(result.failures).toMatchObject([
      { reason: 'INSUFFICIENT_STOCK', available: 2 },
    ]);
    expect(shape(result)).toEqual([['a', 's1', STANDARD, 'jeans×1']]);
  });

  it('gives the reason of the closed warehouse that has the item', () => {
    const closed = node(
      'a',
      { shirt: 1 },
      { schedule: null, reason: 'CUTOFF_PASSED' },
    );
    expect(
      allocateWarehouses([line('shirt')], [closed, node('b', {})]).failures[0]
        .reason,
    ).toBe('CUTOFF_PASSED');
  });
});

describe('pricing', () => {
  const rule = (over: Partial<FeeRule> = {}): FeeRule => ({
    standardDeliveryFee: 49,
    sameDayDeliveryFee: 99,
    feeGstPercent: 18,
    pricesIncludeGst: true,
    sellerDiscountReducesTax: true,
    platformDiscountReducesTax: false,
    limitsAfterCoupon: true,
    codEnabled: true,
    codFee: 40,
    codMinOrderValue: null,
    codMaxOrderValue: null,
    ...over,
  });
  const unit = (over: Partial<PriceUnit> = {}): PriceUnit => ({
    shipment: 0,
    deliveryType: STANDARD,
    quantity: 1,
    mrp: 99900,
    price: 49900,
    gstPercent: 5,
    sameState: true,
    ...over,
  });
  const price = (over: Partial<Parameters<typeof priceCheckout>[0]> = {}) =>
    priceCheckout({
      units: [unit({ quantity: 2 })],
      rule: rule(),
      limits: {},
      coupon: null,
      paymentMethod: PaymentMethod.COD,
      ...over,
    });

  /** A discount shared over the units, all paid for by one funder. */
  const off = (
    units: PriceUnit[],
    discount: number,
    type: FunderType = FunderType.PLATFORM,
    eligible: boolean[] = units.map(() => true),
  ) => ({
    parts: allocate(
      discount,
      units.map((u, i) => (eligible[i] ? u.price * u.quantity : 0)),
    ).map((amount) => [{ type, amount }]),
    shipping: {},
  });

  /** Everything that has to hold for any checkout. */
  function assertAddsUp(p: ReturnType<typeof price>, included = true) {
    expect(p.grandTotal).toBe(
      p.itemsTotal -
        p.couponDiscount +
        p.shippingFee +
        p.codFee +
        (included ? 0 : sum(p.units.map((u) => u.tax.gst))),
    );
    expect(sum(p.units.map((u) => u.discount))).toBe(p.couponDiscount);
    expect(sum(p.shipments.map((s) => s.shippingFee))).toBe(p.shippingFee);
    expect(sum(p.shipments.map((s) => s.codFee))).toBe(p.codFee);
    expect(sum(p.shipments.map((s) => s.payable))).toBe(p.grandTotal);
    expect(p.tax.cgst + p.tax.sgst + p.tax.igst).toBe(p.tax.gst);
    expect(p.totalMrp - p.productDiscount).toBe(p.itemsTotal);
    expect(p.totalSavings).toBe(
      p.productDiscount + p.couponDiscount + p.shippingDiscount,
    );
    p.units.forEach((u) =>
      expect(sum(u.parts.map((x) => x.amount))).toBe(u.discount),
    );
  }

  it('adds up a simple cash-on-delivery order', () => {
    const p = price();
    assertAddsUp(p);
    expect(p).toMatchObject({
      totalMrp: 199800,
      itemsTotal: 99800,
      shippingFee: 4900,
      codFee: 4000,
      grandTotal: 108700,
    });
  });

  it('charges no COD fee for another payment method', () => {
    expect(price({ paymentMethod: PaymentMethod.PREPAID }).codFee).toBe(0);
    expect(price({ paymentMethod: undefined }).codFee).toBe(0);
  });

  it('takes one delivery fee per delivery type, however many packages', () => {
    const p = price({
      units: [
        unit(),
        unit({ shipment: 1, price: 30000 }),
        unit({ shipment: 2, deliveryType: SAME_DAY, sameState: false }),
      ],
    });
    assertAddsUp(p);
    expect(p.shippingFee).toBe(4900 + 9900);
    expect(p.shipments[2].shippingFee).toBe(9900);
    expect(p.shipments[0].shippingFee + p.shipments[1].shippingFee).toBe(4900);
  });

  it('delivers free from the limit on, and only compares that delivery type', () => {
    const limits = {
      STANDARD: { minOrderValue: null, freeDeliveryAbove: 998 },
      SAME_DAY: { minOrderValue: 600, freeDeliveryAbove: 2000 },
    };
    expect(price({ limits }).shippingFee).toBe(0);
    const mixed = price({
      limits,
      units: [
        unit({ quantity: 2 }),
        unit({ shipment: 1, deliveryType: SAME_DAY }),
      ],
    });
    expect(mixed.shippingFee).toBe(9900);
    expect(mixed.charges.map((c) => c.belowMinimum)).toEqual([true, false]);
    expect(mixed.charges[0]).toMatchObject({
      deliveryType: SAME_DAY,
      orderValue: 49900,
    });
  });

  it('compares the limits before or after the coupon, as configured', () => {
    const limits = {
      STANDARD: { minOrderValue: null, freeDeliveryAbove: 998 },
    };
    const coupon = off([unit({ quantity: 2 })], 10000);
    expect(price({ limits, coupon }).shippingFee).toBe(4900);
    expect(
      price({ limits, coupon, rule: rule({ limitsAfterCoupon: false }) })
        .shippingFee,
    ).toBe(0);
  });

  it('shares a coupon over the eligible items only', () => {
    const units = [unit(), unit({ price: 29900 }), unit({ price: 19900 })];
    const p = price({
      units,
      coupon: off(units, 10001, FunderType.SELLER, [true, false, true]),
    });
    assertAddsUp(p);
    expect(p.units[1].discount).toBe(0);
    expect(p.units[0].discount + p.units[2].discount).toBe(10001);
  });

  it('works GST out on the price before or after the coupon, by who pays for it', () => {
    const taxed = (type: FunderType) =>
      price({ coupon: off([unit({ quantity: 2 })], 10000, type) }).units[0];
    const platform = taxed(FunderType.PLATFORM);
    const seller = taxed(FunderType.SELLER);
    const both = price({
      coupon: {
        parts: [
          [
            { type: FunderType.SELLER, amount: 6000 },
            { type: FunderType.PLATFORM, amount: 4000 },
          ],
        ],
        shipping: {},
      },
    }).units[0];
    expect(both.tax.taxable + both.tax.gst).toBe(99800 - 6000);
    expect(both.lineTotal).toBe(89800);
    expect(platform.tax.taxable + platform.tax.gst).toBe(99800);
    expect(seller.tax.taxable + seller.tax.gst).toBe(89800);
    expect(platform.lineTotal).toBe(89800);
    expect(seller.lineTotal).toBe(89800);
  });

  it('adds GST to prices that do not contain it', () => {
    const p = price({ rule: rule({ pricesIncludeGst: false }) });
    assertAddsUp(p, false);
    expect(p.units[0].lineTotal).toBe(99800 + 4990);
  });

  it('stays exact for many odd amounts', () => {
    for (let i = 1; i < 60; i++) {
      const units = Array.from({ length: (i % 5) + 1 }, (_, n) =>
        unit({
          shipment: n % 3,
          deliveryType: n % 3 === 2 ? SAME_DAY : STANDARD,
          quantity: (n % 4) + 1,
          price: 101 * i + 37 * n,
          mrp: 101 * i + 37 * n + 11,
          gstPercent: [5, 12, 18][n % 3],
          sameState: n % 2 === 0,
        }),
      );
      const total = sum(units.map((u) => u.price * u.quantity));
      assertAddsUp(
        price({
          units,
          coupon: off(units, Math.min(total, 33 * i + 1)),
        }),
      );
    }
  });

  it('takes a free-delivery coupon off the fee, package by package', () => {
    const units = [
      unit(),
      unit({ shipment: 1, price: 30000 }),
      unit({ shipment: 2, deliveryType: SAME_DAY }),
    ];
    const p = price({
      units,
      coupon: { parts: units.map(() => []), shipping: { STANDARD: 4900 } },
    });
    assertAddsUp(p);
    expect(p.shippingFee).toBe(9900);
    expect(p.shippingDiscount).toBe(4900);
    expect(p.shipments.map((x) => x.shippingFee)).toEqual([0, 0, 9900]);
    expect(p.couponDiscount).toBe(0);
  });

  it('limits cash on delivery by order value, both ends included', () => {
    const r = rule({ codMinOrderValue: 100, codMaxOrderValue: 500 });
    expect(codProblem(r, 10000)).toBeNull();
    expect(codProblem(r, 50000)).toBeNull();
    expect(codProblem(r, 9999)).toBe('COD_MIN_ORDER_VALUE');
    expect(codProblem(r, 50001)).toBe('COD_MAX_ORDER_VALUE');
    expect(codProblem(rule({ codEnabled: false }), 100)).toBe('COD_DISABLED');
  });
});

describe('checkout token', () => {
  const service = (secret = 'x'.repeat(32)) =>
    new CheckoutTokenService({
      getOrThrow: () => secret,
    } as unknown as ConfigService);
  const content = seal({ request: 1, items: 2, delivery: 3, price: 4 });
  const expiresAt = at('12:15');

  it('reads back what it signed', () => {
    const token = service().issue(content, expiresAt);
    expect(service().read(token, at('12:00'))).toMatchObject({
      ...content,
      expiresAt,
    });
  });

  it('gives every preview its own id', () => {
    const ids = [1, 2].map(
      () => service().read(service().issue(content, expiresAt), at('12:00')).id,
    );
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('refuses a changed, foreign or malformed token', () => {
    const token = service().issue(content, expiresAt);
    const [body, signature] = token.split('.');
    const later = Buffer.from(
      Buffer.from(body, 'base64url')
        .toString()
        .replace(String(+expiresAt), String(+expiresAt + 1e9)),
    ).toString('base64url');
    for (const bad of [
      `${later}.${signature}`,
      `${body}.${signature}x`,
      body,
      '',
      'a.b.c',
      service('y'.repeat(32)).issue(content, expiresAt),
    ])
      expect(() => service().read(bad, at('12:00'))).toThrow(
        expect.objectContaining({ code: 'CHECKOUT_INPUT_INVALID' }),
      );
  });

  it('expires', () => {
    const token = service().issue(content, expiresAt);
    expect(() => service().read(token, expiresAt)).toThrow(
      expect.objectContaining({ code: 'CHECKOUT_EXPIRED' }),
    );
  });

  it('carries no personal data', () => {
    const token = service().issue(
      seal({
        request: { userId: 'user-1', phone: '9876543210' },
        items: 1,
        delivery: 'MI Road',
        price: 108700,
      }),
      expiresAt,
    );
    const text = Buffer.from(token.split('.')[0], 'base64url').toString();
    expect(text).not.toMatch(/user-1|9876543210|MI Road|108700/);
  });

  it('does not care in which order fields were written', () => {
    expect(canonical({ a: 1, b: [2, { d: 3, c: undefined }] })).toBe(
      canonical({ b: [2, { d: 3 }], a: 1 }),
    );
  });
});
