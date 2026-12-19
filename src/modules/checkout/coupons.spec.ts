/// <reference types="jest" />

import {
  CouponDiscountType,
  DeliveryType,
  DiscountFunding,
  FunderType,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import {
  CouponFinderService,
  roughBasket,
  usable,
} from './coupon-finder.service';
import { NOT_ONLY_SAME_DAY } from './coupon-offer';
import { Basket, Quoter } from './coupon-quote';
import {
  CouponContext,
  CouponRow,
  NO_USAGE,
  evaluateCoupon,
  partOf,
  sellerKey,
  splitLineDiscount,
} from './coupon-rules';
import { sellerTermsHash } from './coupon-terms';
import { splitMatrix, sum } from './money';
import { FeeRule } from './pricing';

/* eslint-disable @typescript-eslint/no-explicit-any */

const { STANDARD, SAME_DAY } = DeliveryType;
const { PLATFORM, SELLER, BRAND } = FunderType;
const at = (time: string) => new Date(`2026-12-16T${time}:00+05:30`);
const D = (n: number | string) => new Prisma.Decimal(n);

const target = (over: object) => ({
  id: 't',
  couponId: 'c1',
  sellerId: null,
  brandId: null,
  categoryId: null,
  ...over,
});
const funder = (type: FunderType, share = 100, budget: number | null = null) =>
  ({ type, sharePercent: D(share), budget: budget && D(budget) }) as any;

type Over = Omit<Partial<CouponRow>, 'targets'> & { targets?: object[] };
export const coupon = (over: Over = {}): CouponRow =>
  ({
    id: 'c1',
    code: 'SAVE',
    version: 1,
    title: 'Save',
    description: null,
    discountType: CouponDiscountType.FIXED,
    discountValue: D(100),
    maxDiscount: null,
    minOrderValue: null,
    fundedBy: DiscountFunding.PLATFORM,
    startsAt: at('00:00'),
    endsAt: null,
    usageLimit: null,
    usageLimitPerCustomer: null,
    maxDiscountPerCustomer: null,
    usedCount: 0,
    firstOrderOnly: false,
    paymentMethods: [],
    deliveryTypes: [],
    restoreOnCancel: true,
    restoreLimitPerCustomer: null,
    totalBudget: null,
    dailyBudget: null,
    alertPercents: [50, 75, 90, 100],
    isListed: true,
    isActive: true,
    createdById: null,
    createdAt: at('00:00'),
    updatedAt: at('00:00'),
    funders: [funder(PLATFORM)],
    agreements: [],
    budgets: [],
    ...over,
    targets: (over.targets ?? []).map(target),
  }) as unknown as CouponRow;

/** With every seller's consent to exactly these terms. */
const agreed = (c: CouponRow, sellers: Record<string, number>): CouponRow => ({
  ...c,
  agreements: Object.entries(sellers).map(([sellerId, most]) => ({
    id: `agreement-${sellerId}`,
    sellerId,
    termsHash: sellerTermsHash(c),
    maxCommitment: D(most),
  })),
});
const spent = (key: string, limit: number | null, confirmed: number) => ({
  key,
  limitAmount: limit === null ? null : D(limit),
  reserved: D(0),
  confirmed: D(confirmed),
  reversed: D(0),
});

const shirt = {
  sellerId: 's1',
  brandId: 'b1',
  categoryChain: ['shirts', 'topwear', 'apparel'],
  deliveryType: STANDARD as DeliveryType | null,
  amount: 50000,
};
const shoes = {
  sellerId: 's2',
  brandId: 'b2',
  categoryChain: ['shoes', 'footwear'],
  deliveryType: SAME_DAY as DeliveryType | null,
  amount: 30000,
};
const POLICY = { PLATFORM: false, SELLER: true, BRAND: null, BANK: null };
const ctx = (over: Partial<CouponContext> = {}): CouponContext => ({
  now: at('12:00'),
  lines: [shirt, shoes],
  usage: NO_USAGE,
  deliveryFees: { STANDARD: 4900, SAME_DAY: 9900 },
  taxPolicy: POLICY,
  ...over,
});
describe('seller acceptance baskets in paise', () => {
  const kurta = {
    ...shirt,
    amount: 100000,
    listingId: 'A1',
    productId: 'kurta',
    variantId: 'small',
    quantity: 1,
    collectionIds: ['festive'],
  };
  const dress = {
    ...shirt,
    amount: 150000,
    listingId: 'A2',
    productId: 'dress',
    quantity: 1,
  };
  const jeans = {
    ...shoes,
    amount: 200000,
    listingId: 'B1',
    productId: 'jeans',
    quantity: 1,
  };
  const boots = {
    ...shoes,
    sellerId: 's3',
    amount: 300000,
    listingId: 'C1',
    productId: 'boots',
    quantity: 1,
  };
  const lines = [kurta, dress, jeans, boots];
  const owned = (extra: Over = {}) =>
    agreed(
      coupon({
        ownerSellerId: 's1',
        fundedBy: 'SELLER',
        funders: [funder(SELLER)],
        discountType: 'PERCENT',
        discountValue: D(20),
        ...extra,
      }),
      { s1: 20000 },
    );
  const on = (c: CouponRow, items = lines) =>
    evaluateCoupon(c, ctx({ lines: items }));
  it.each([
    ['all own', [], 250000, 50000, 700000, [20000, 30000, 0, 0]],
    [
      'kurta only',
      [{ productId: 'kurta' }],
      100000,
      20000,
      730000,
      [20000, 0, 0, 0],
    ],
  ] as const)(
    '%s',
    (label, targets, eligibleAmount, discount, payable, off) => {
      const r = on(owned({ targets: [...targets] }));
      expect(r).toMatchObject({ ok: true, eligibleAmount, discount });
      if (r.ok) {
        expect(sum(lines.map((l) => l.amount)) - r.discount).toBe(payable);
        expect(r.lines.map((l) => l?.amount ?? 0)).toEqual(off);
      }
    },
  );
  it('does not count the dress or another seller towards the kurta minimum', () => {
    expect(
      on(owned({ targets: [{ productId: 'kurta' }], minOrderValue: D(1500) })),
    ).toEqual({ ok: false, reason: 'MIN_ORDER_VALUE', missing: 50000 });
  });
  it('isolates the same catalogue product and variant across sellers', () => {
    expect(
      on(owned({ targets: [{ productId: 'kurta' }] }), [
        kurta,
        { ...kurta, listingId: 'B2', sellerId: 's2' },
      ]),
    ).toMatchObject({
      eligibleAmount: 100000,
      lines: [{ amount: 20000 }, null],
    });
  });
  it('protects gross seller proceeds for the platform share', () => {
    const r = on(
      agreed(
        coupon({
          discountType: 'PERCENT',
          discountValue: D(20),
          fundedBy: 'SHARED',
          funders: [funder(SELLER, 60), funder(PLATFORM, 40)],
        }),
        { s2: 1000 },
      ),
      [jeans],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = partOf(r.lines[0]!, SELLER);
    expect([
      jeans.amount - r.discount,
      s,
      partOf(r.lines[0]!, PLATFORM),
      jeans.amount - s,
    ]).toEqual([160000, 24000, 16000, 176000]);
  });
  it('intersects categories, variant and collection and prioritizes exclusions', () => {
    const targets = [
      { categoryId: 'apparel' },
      { variantId: 'small' },
      { collectionId: 'festive' },
      { productId: 'kurta' },
      { productId: 'dress' },
    ];
    expect(on(owned({ targets }))).toMatchObject({ eligibleAmount: 100000 });
    for (const excluded of [
      { excludedListingId: 'A1' },
      { excludedProductId: 'kurta' },
    ])
      expect(on(owned({ targets: [...targets, excluded] }))).toMatchObject({
        ok: false,
        reason: 'NO_ELIGIBLE_ITEMS',
      });
  });
  it('splits odd fixed paise and caps a percent only once', () => {
    expect(
      on(owned({ discountType: 'FIXED', discountValue: D('100.01') })),
    ).toMatchObject({
      lines: [{ amount: 4000 }, { amount: 6001 }, null, null],
    });
    expect(on(owned({ maxDiscount: D('100.01') }))).toMatchObject({
      discount: 10001,
    });
  });
  it('rewards only present units, with stable ties, repeat cap and warehouse splitting', () => {
    const c = owned({
      discountType: 'BUY_X_GET_Y',
      discountValue: D(100),
      buyQuantity: 1,
      rewardQuantity: 1,
      repeatLimit: 1,
    });
    expect(on(c, [kurta])).toMatchObject({ ok: false });
    const r = on(c, [
      { ...dress, amount: 200000, quantity: 2 },
      { ...kurta, amount: 200000, quantity: 2 },
    ]);
    expect(r).toMatchObject({
      discount: 100000,
      lines: [{ unitAmounts: [0, 0] }, { unitAmounts: [100000, 0] }],
    });
    if (r.ok)
      expect(
        splitLineDiscount(r.lines[1]!, [1, 1]).map((a) => a[0].amount),
      ).toEqual([100000, 0]);
  });
});

/** The discount in paise, or why there is none. */
const answer = (c: CouponRow | null, over: Partial<CouponContext> = {}) => {
  const r = evaluateCoupon(c, ctx(over));
  return r.ok ? r.discount + r.shippingDiscount : r.reason;
};
const ok = (c: CouponRow, over: Partial<CouponContext> = {}) => {
  const r = evaluateCoupon(c, ctx(over));
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('a coupon', () => {
  it('takes off a fixed amount, never more than the items', () => {
    expect(answer(coupon())).toBe(10000);
    expect(answer(coupon({ discountValue: D(5000) }))).toBe(80000);
  });

  it('takes off a percentage up to its maximum', () => {
    const percent = {
      discountType: CouponDiscountType.PERCENT,
      discountValue: D(20),
    };
    expect(answer(coupon(percent))).toBe(16000);
    expect(answer(coupon({ ...percent, maxDiscount: D(150) }))).toBe(15000);
  });

  it.each<[string, Over | null, Partial<CouponContext>]>([
    ['NOT_FOUND', null, {}],
    ['NOT_FOUND', { isActive: false }, {}],
    ['NOT_STARTED', { startsAt: at('12:01') }, {}],
    ['EXPIRED', { endsAt: at('12:00') }, {}],
    ['USED_UP', { usageLimit: 3, usedCount: 3 }, {}],
    [
      'ALREADY_USED',
      { usageLimitPerCustomer: 1 },
      { usage: { ...NO_USAGE, used: 1 } },
    ],
    [
      'FIRST_ORDER_ONLY',
      { firstOrderOnly: true },
      { usage: { ...NO_USAGE, hasOrders: true } },
    ],
    // The first order was cancelled, but its use was not given back.
    [
      'FIRST_ORDER_ONLY',
      { firstOrderOnly: true },
      { usage: { ...NO_USAGE, used: 1 } },
    ],
    [
      'CUSTOMER_LIMIT',
      { maxDiscountPerCustomer: D(250) },
      { usage: { ...NO_USAGE, saved: 15001 } },
    ],
    ['NO_ELIGIBLE_ITEMS', { targets: [{ brandId: 'b9' }] }, {}],
    [
      'DELIVERY_TYPE',
      { targets: [{ brandId: 'b1' }], deliveryTypes: [SAME_DAY] },
      {},
    ],
    ['MIN_ORDER_VALUE', { minOrderValue: D(801) }, {}],
    [
      'PAYMENT_METHOD',
      { paymentMethods: [PaymentMethod.PREPAID] },
      { paymentMethod: PaymentMethod.COD },
    ],
    ['TAX_POLICY_MISSING', { funders: [funder(BRAND)] }, {}],
  ])('refuses: %s', (expected, over, context) => {
    expect(answer(over && coupon(over), context)).toBe(expected);
  });

  it('says how much is missing, counting only the items it applies to', () => {
    expect(
      evaluateCoupon(
        coupon({ minOrderValue: D(600), targets: [{ sellerId: 's1' }] }),
        ctx(),
      ),
    ).toEqual({ ok: false, reason: 'MIN_ORDER_VALUE', missing: 10000 });
  });

  it('needs every kind of target, any of one kind, and covers sub-categories', () => {
    const touched = (targets: object[]) => {
      const r = evaluateCoupon(coupon({ targets }), ctx());
      return r.ok && r.lines.map((l) => l !== null);
    };
    expect(touched([{ sellerId: 's1' }, { sellerId: 's2' }])).toEqual([
      true,
      true,
    ]);
    expect(touched([{ categoryId: 'apparel' }])).toEqual([true, false]);
    expect(touched([{ categoryId: 'apparel' }, { sellerId: 's2' }])).toBe(
      false,
    );
  });

  it('only touches the lines of its delivery type in a mixed checkout', () => {
    const quick = ok(coupon({ deliveryTypes: [SAME_DAY] }));
    expect(quick.lines.map((l) => l?.amount ?? 0)).toEqual([0, 10000]);
    expect(quick.eligibleAmount).toBe(30000);
    const standard = ok(coupon({ deliveryTypes: [STANDARD] }));
    expect(standard.lines.map((l) => l?.amount ?? 0)).toEqual([10000, 0]);
  });

  it('waits with the delivery type and payment method until they are chosen', () => {
    expect(
      answer(
        coupon({
          deliveryTypes: [SAME_DAY],
          paymentMethods: [PaymentMethod.PREPAID],
        }),
        { lines: [{ ...shirt, deliveryType: null }] },
      ),
    ).toBe(10000);
  });
});

describe('free delivery', () => {
  const free = (over: Over = {}) =>
    coupon({
      discountType: CouponDiscountType.FREE_SHIPPING,
      discountValue: D(100),
      ...over,
    });

  it('takes the fee off, not the items', () => {
    const r = ok(free());
    expect(r.discount).toBe(0);
    expect(r.shipping).toEqual({ SAME_DAY: 9900, STANDARD: 4900 });
  });

  it('only frees the delivery types it is for, up to its maximum', () => {
    expect(ok(free({ deliveryTypes: [STANDARD] })).shipping).toEqual({
      STANDARD: 4900,
    });
    const capped = ok(free({ maxDiscount: D(100) }));
    expect(capped.shippingDiscount).toBe(10000);
    expect(sum(Object.values(capped.shipping))).toBe(10000);
  });

  it('is of no use when delivery is free already', () => {
    expect(answer(free(), { deliveryFees: { STANDARD: 0, SAME_DAY: 0 } })).toBe(
      'NO_DELIVERY_FEE',
    );
  });
});

describe('who pays for a coupon', () => {
  const shared = (sellerShare: number, over: Over = {}) =>
    coupon({
      fundedBy: DiscountFunding.SHARED,
      funders: [
        funder(SELLER, sellerShare),
        funder(PLATFORM, 100 - sellerShare),
      ],
      targets: [{ sellerId: 's1' }, { sellerId: 's2' }],
      ...over,
    });

  it('splits every paisa over items and funders at once', () => {
    for (const value of [0.01, 0.03, 33.33, 99.99, 250.01, 800]) {
      for (const share of [0.01, 33.33, 50, 60, 99.99]) {
        const c = agreed(shared(share, { discountValue: D(value) }), {
          s1: 10000,
          s2: 10000,
        });
        const r = ok(c);
        const lines = r.lines.map((l) => l!);
        expect(sum(lines.map((l) => l.amount))).toBe(Math.round(value * 100));
        lines.forEach((l, i) => {
          expect(sum(l.parts.map((p) => p.amount))).toBe(l.amount);
          l.parts.forEach((p) => expect(p.amount).toBeGreaterThanOrEqual(0));
          expect(l.amount).toBeLessThanOrEqual([shirt, shoes][i].amount);
        });
      }
    }
  });

  it('keeps both sides of the split exact', () => {
    const rows = [7, 0, 13, 1];
    const columns = [11, 3, 7];
    const matrix = splitMatrix(rows, columns);
    expect(matrix.map(sum)).toEqual(rows);
    expect(columns.map((_, c) => sum(matrix.map((r) => r[c])))).toEqual(
      columns,
    );
  });

  it('never lets a seller pay without its consent', () => {
    const c = shared(60);
    expect(answer(c)).toBe('SELLER_NOT_PARTICIPATING');
    const one = ok(agreed(c, { s1: 1000 }));
    expect(one.lines[1]).toBeNull();
    expect(partOf(one.lines[0]!, SELLER)).toBe(6000);
    expect(partOf(one.lines[0]!, PLATFORM)).toBe(4000);
  });

  it('does not count consent to other terms', () => {
    const old = agreed(shared(60), { s1: 1000, s2: 1000 });
    const changed = { ...old, discountValue: D(200) } as CouponRow;
    expect(answer(changed)).toBe('SELLER_NOT_PARTICIPATING');
    // What is not a term of the seller does not matter.
    expect(answer({ ...old, title: 'New title', isListed: false })).toBe(10000);
  });

  it('drops a seller whose commitment is spent, and nobody pays its share', () => {
    const c = agreed(shared(60), { s1: 1000, s2: 1000 });
    const r = ok({
      ...c,
      budgets: [spent(sellerKey('s1'), 1000, 990)],
    } as CouponRow);
    expect(r.lines[0]).toBeNull();
    expect(partOf(r.lines[1]!, SELLER)).toBe(6000);
    expect(partOf(r.lines[1]!, PLATFORM)).toBe(4000);
    expect(
      answer({
        ...c,
        budgets: [
          spent(sellerKey('s1'), 1000, 1000),
          spent(sellerKey('s2'), 1000, 1000),
        ],
      } as CouponRow),
    ).toBe('BUDGET_USED_UP');
  });

  it.each([
    ['campaign', { totalBudget: D(500) }, spent('TOTAL', 500, 401)],
    ['day', { dailyBudget: D(500) }, spent('DAILY:2026-12-16', 500, 401)],
    [
      'funder',
      { funders: [funder(PLATFORM, 100, 500)] },
      spent('FUNDER:PLATFORM', 500, 401),
    ],
  ])('stops when the budget of the %s is spent', (_name, over, row) => {
    expect(answer(coupon(over as Over))).toBe(10000);
    expect(
      answer({ ...coupon(over as Over), budgets: [row] } as CouponRow),
    ).toBe('BUDGET_USED_UP');
  });

  it('spends a budget to the last rupee, counting what was given back', () => {
    const row = { ...spent('TOTAL', 500, 700), reversed: D(300) };
    const c = { ...coupon({ totalBudget: D(500) }), budgets: [row] };
    expect(answer(c as CouponRow)).toBe(10000);
    expect(
      answer({ ...c, budgets: [{ ...row, reserved: D('0.01') }] } as CouponRow),
    ).toBe('BUDGET_USED_UP');
  });

  it('shows an estimate before anybody agreed', () => {
    const r = ok(shared(60, { isActive: false, minOrderValue: D(5000) }), {
      estimate: true,
    });
    expect(r.discount).toBe(10000);
  });
});

describe('the best coupon', () => {
  const RULE: FeeRule = {
    standardDeliveryFee: 49,
    sameDayDeliveryFee: 99,
    feeGstPercent: 18,
    pricesIncludeGst: true,
    sellerDiscountReducesTax: true,
    platformDiscountReducesTax: false,
    limitsAfterCoupon: true,
    codEnabled: true,
    codFee: 0,
    codMinOrderValue: null,
    codMaxOrderValue: null,
  };
  const basket = (over: Partial<Basket> = {}): Basket => ({
    ...roughBasket(
      [{ ...shirt, quantity: 1, price: 50000, mrp: 90000 }],
      {
        rule: RULE,
        limits: {
          STANDARD: { minOrderValue: null, freeDeliveryAbove: 450 },
        },
      },
      { now: at('12:00') },
    ),
    ...over,
  });
  const value = (c: CouponRow, b = basket()) =>
    new Quoter(b).value(c, NO_USAGE);

  it('counts the delivery fee that comes back below the free-delivery limit', () => {
    const v = value(coupon({ discountValue: D(60) }));
    expect(v.savings).toBe(6000 - 4900);
    expect(v.deliveryFeeChange).toBe(4900);
    expect(value(coupon({ discountValue: D(50) })).savings).toBe(5000);
  });

  it('is not one that makes the order dearer or too small', () => {
    expect(usable(value(coupon({ discountValue: D(51) })))).toBe(true);
    const b = basket({
      limits: { STANDARD: { minOrderValue: 450, freeDeliveryAbove: null } },
    });
    const v = value(coupon({ discountValue: D(60) }), b);
    expect(v.breaksMinimum).toBe(true);
    expect(usable(v)).toBe(false);
  });

  /** Stands in for the table: batches by id, as the service asks for them. */
  const finder = (rows: CouponRow[]) => {
    const findMany = jest.fn(async ({ where, take }: any) =>
      rows
        .filter((c) => !where.id || c.id > where.id.gt)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, take),
    );
    const groupBy = jest.fn(async () => []);
    const db = {
      coupon: { findMany },
      couponRedemption: { groupBy },
      order: { count: async () => 0 },
    } as any;
    return { service: new CouponFinderService(), db, findMany, groupBy };
  };

  it('looks at every coupon, not only the newest ones', async () => {
    const rows = Array.from({ length: 450 }, (_, i) =>
      coupon({
        id: `c${String(i).padStart(4, '0')}`,
        code: `C${i}`,
        discountValue: D(i === 7 ? 49 : 1 + (i % 40)),
      }),
    );
    const f = finder(rows);
    const { rows: top, total } = await f.service.rank(f.db, 'u1', basket(), 20);
    expect(top[0].coupon.code).toBe('C7');
    expect(top).toHaveLength(20);
    expect(total).toBe(450);
    // Three batches, one usage query each: no query per coupon.
    expect(f.findMany).toHaveBeenCalledTimes(3);
    expect(f.groupBy).toHaveBeenCalledTimes(3);
  });

  it('puts seller and platform coupons in one order, each judged alone', async () => {
    const sellers = coupon({
      id: 'c2',
      code: 'SHOP',
      fundedBy: DiscountFunding.SELLER,
      funders: [funder(SELLER)],
      targets: [{ sellerId: 's1' }],
      discountValue: D(45),
    });
    const f = finder([
      coupon({ code: 'AD2SHIP', discountValue: D(40) }),
      agreed(sellers, { s1: 1000 }),
      coupon({ id: 'c3', code: 'LATER', minOrderValue: D(600) }),
    ]);
    const { rows } = await f.service.rank(f.db, 'u1', basket(), 10);
    expect(rows.map((r) => [r.coupon.code, r.savings])).toEqual([
      ['SHOP', 4500],
      ['AD2SHIP', 4000],
      ['LATER', 0],
    ]);
    const best = await f.service.best(f.db, 'u1', basket());
    expect(best?.coupon.code).toBe('SHOP');
  });

  it('leaves out coupons for same-day alone while that is switched off', async () => {
    const asked = async (sameDayOn?: boolean) => {
      const f = finder([]);
      await f.service.rank(f.db, 'u1', basket({ sameDayOn }), 10);
      await f.service.best(f.db, 'u1', basket({ sameDayOn }));
      return f.findMany.mock.calls.map(([{ where }]) =>
        where.AND.includes(NOT_ONLY_SAME_DAY),
      );
    };
    expect(await asked()).toEqual([false, false]);
    expect(await asked(true)).toEqual([false, false]);
    expect(await asked(false)).toEqual([true, true]);
  });

  it('finds none when nothing saves anything', async () => {
    const f = finder([coupon({ minOrderValue: D(600) })]);
    expect(await f.service.best(f.db, 'u1', basket())).toBeNull();
  });

  it('breaks ties by the end date, then the code', async () => {
    const f = finder([
      coupon({ id: 'a', code: 'B' }),
      coupon({ id: 'b', code: 'A' }),
      coupon({ id: 'c', code: 'C', endsAt: at('23:00') }),
    ]);
    const { rows } = await f.service.rank(
      f.db,
      'u1',
      basket({ limits: {} }),
      3,
    );
    expect(rows.map((r) => r.coupon.code)).toEqual(['C', 'A', 'B']);
  });
});
