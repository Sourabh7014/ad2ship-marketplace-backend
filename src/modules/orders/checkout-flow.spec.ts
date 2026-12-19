/// <reference types="jest" />

import { ConfigService } from '@nestjs/config';
import {
  CheckoutSource,
  DeliveryType,
  FunderType,
  Prisma,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import type { PrismaService } from '@/database/prisma.service';
import { AdminOrdersService } from '@/modules/admin/orders/orders.service';
import type { AdminAuditService } from '@/modules/admin/audit/admin-audit.service';
import {
  CheckoutConfigService,
  PrepaidGateway,
} from '@/modules/checkout/checkout-config.service';
import { CheckoutTokenService } from '@/modules/checkout/checkout-token.service';
import { CheckoutService } from '@/modules/checkout/checkout.service';
import { CouponAttemptsService } from '@/modules/checkout/coupon-attempts.service';
import { CouponFinderService } from '@/modules/checkout/coupon-finder.service';
import { sellerTermsHash } from '@/modules/checkout/coupon-terms';
import type { CheckoutRequest } from '@/modules/checkout/checkout.types';
import { UserCheckoutService } from '@/modules/user/checkout/user-checkout.service';
import { CheckoutPreviewResource } from '@/modules/user/checkout/checkout.resource';
import { MyOrderDetailResource } from '@/modules/user/orders/orders.resource';
import { UserOrdersService } from '@/modules/user/orders/orders.service';
import { OrderCancellationService } from './order-cancellation.service';
import { OrderExpiryService } from './order-expiry.service';
import {
  OrderPlacementService,
  PlaceOrderRequest,
} from './order-placement.service';
import { inTransaction, isRetryable } from './transactions';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The whole flow on a small in-memory database: preview → order → cancel → expiry. It checks what
 * the services decide and write, and that a failed transaction leaves nothing. It says nothing
 * about two requests at once: that is test/checkout.pg.cjs, on a real PostgreSQL.
 */

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const USER = uid(1);
const OTHER_USER = uid(2);
const ADDRESS = uid(3);
const SHIRT = uid(20);
const JEANS = uid(21);
const SHOES = uid(22);
const CART_SHIRT = uid(30);
const CART_SHOES = uid(31);
const JAIPUR = uid(40);
const DELHI = uid(41);
const KOTA = uid(42);
const COUPON = uid(50);
const ADMIN = uid(60);
const KEY = 'key-0000-0000-0001';

/** Wednesday 16 December 2026, 11:00 in India. */
const NOW = new Date('2026-12-16T11:00:00+05:30');

// ------------------------------------------------------------------ database

type Row = Record<string, any>;
type Tables = Record<string, Row[]>;

const isPlain = (v: unknown): v is Row =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

function matches(where: Row | undefined, row: Row): boolean {
  return Object.entries(where ?? {}).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === 'OR') return want.some((w: Row) => matches(w, row));
    if (key === 'AND') return want.every((w: Row) => matches(w, row));
    const value = row[key] ?? null; // a column that was not written is NULL
    if (!isPlain(want))
      return (
        value === want ||
        (want instanceof Date && value instanceof Date && +value === +want)
      );
    if ('in' in want) return want.in.includes(value);
    if ('not' in want) return value !== want.not;
    if ('none' in want)
      return !(value ?? []).some((v: Row) => matches(want.none, v));
    if ('lte' in want) return value !== null && value <= want.lte;
    if ('gt' in want) return value !== null && value > want.gt;
    if ('some' in want)
      return (value ?? []).some((v: Row) => matches(want.some, v));
    if ('isEmpty' in want) return (value ?? []).length === 0;
    if ('has' in want) return (value ?? []).includes(want.has);
    if ('hasSome' in want)
      return (value ?? []).some((v: unknown) => want.hasSome.includes(v));
    return isPlain(value) && matches(want, value);
  });
}

function write(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    // Amounts are exact in PostgreSQL; here they are rounded to paise.
    const add = (by: unknown) =>
      (row[key] = Math.round((Number(row[key] ?? 0) + Number(by)) * 100) / 100);
    if (isPlain(value) && 'increment' in value) add(value.increment);
    else if (isPlain(value) && 'decrement' in value) add(-value.decrement);
    else row[key] = value;
  }
  return row;
}

const UNIQUE: Record<string, string[][]> = {
  orderIdempotencyKey: [['userId', 'key']],
  nodeCapacity: [['warehouseId', 'date', 'deliveryType']],
  couponBudget: [['couponId', 'key']],
  couponBudgetAlert: [['budgetId', 'percent']],
  couponRedemption: [['orderId']],
  order: [['checkoutTokenId'], ['orderNumber']],
};

class FakeDb {
  tables: Tables = {};
  failOn: string | null = null;
  private ids = 1000;

  constructor(seed: Tables) {
    for (const name of [
      'user',
      'userAddress',
      'cart',
      'cartItem',
      'sellerListing',
      'checkoutPricingRule',
      'deliverySetting',
      'taxRule',
      'nodeServiceArea',
      'nodeCapacity',
      'inventoryBalance',
      'inventoryMovement',
      'coupon',
      'couponRedemption',
      'order',
      'fulfillmentOrder',
      'orderItem',
      'orderEvent',
      'orderDiscountAllocation',
      'orderDiscountContribution',
      'couponBudget',
      'couponBudgetAlert',
      'couponAttempt',
      'cartCoupon',
      'fulfillmentCapacityReservation',
      'orderIdempotencyKey',
      'payment',
      'refund',
      'shipment',
    ])
      this.tables[name] = seed[name] ?? [];
  }

  /** What Prisma's include / select would join. */
  private join(table: string, row: Row): Row {
    const of = (name: string, field: string) =>
      this.tables[name].filter((r) => r[field] === row.id);
    if (table === 'order')
      return {
        ...row,
        mrpTotal: new Prisma.Decimal(row.mrpTotal),
        grandTotal: new Prisma.Decimal(row.grandTotal),
        fulfillmentOrders: of('fulfillmentOrder', 'orderId').map((f) => ({
          ...f,
          seller: this.tables.sellerListing.find(
            (l) => l.sellerId === f.sellerId,
          )?.seller,
        })),
        payments: of('payment', 'orderId'),
        refunds: of('refund', 'orderId'),
        items: of('orderItem', 'orderId'),
        events: of('orderEvent', 'orderId'),
      };
    if (table === 'coupon')
      return {
        ...row,
        budgets: of('couponBudget', 'couponId'),
      };
    if (table === 'cartCoupon')
      return {
        ...row,
        cart: this.tables.cart.find((c) => c.id === row.cartId),
        coupon: this.tables.coupon.find((c) => c.id === row.couponId),
      };
    if (table === 'orderDiscountAllocation')
      return {
        ...row,
        contributions: of('orderDiscountContribution', 'allocationId'),
      };
    if (table === 'couponRedemption')
      return {
        ...row,
        coupon: this.tables.coupon.find((c) => c.id === row.couponId),
      };
    if (table === 'fulfillmentCapacityReservation')
      return {
        ...row,
        nodeCapacity: this.tables.nodeCapacity.find(
          (c) => c.id === row.nodeCapacityId,
        ),
      };
    if (table === 'nodeServiceArea')
      return {
        ...row,
        warehouse: {
          ...row.warehouse,
          inventory: this.tables.inventoryBalance.filter(
            (b) => b.warehouseId === row.warehouse.id,
          ),
          capacities: this.tables.nodeCapacity.filter(
            (c) => c.warehouseId === row.warehouse.id,
          ),
        },
      };
    return { ...row };
  }

  private insert(table: string, data: Row, skip = false): Row | null {
    if (this.failOn === table) throw new Error(`insert into ${table} failed`);
    const clash = (UNIQUE[table] ?? []).some((fields) =>
      this.tables[table].some((r) =>
        fields.every(
          (f) => data[f] != null && String(r[f]) === String(data[f]),
        ),
      ),
    );
    if (clash && skip) return null;
    if (clash) throw new Error(`unique violation on ${table}`);
    const row = {
      id: uid(this.ids++),
      createdAt: new Date(),
      ...(table === 'nodeCapacity' ? { bookedOrders: 0 } : {}),
      ...(table === 'orderItem' ? { status: 'CONFIRMED' } : {}),
      ...(table === 'couponBudget'
        ? { reserved: 0, confirmed: 0, reversed: 0 }
        : {}),
      ...(/Allocation|Contribution|Redemption/.test(table)
        ? { reversedAmount: 0, reversedUnits: 0 }
        : {}),
      ...data,
    };
    this.tables[table].push(row);
    return row;
  }

  client(): PrismaService {
    const model = (table: string) => {
      const rows = () => this.tables[table];
      const key = (where: Row) =>
        Object.values(where).length === 1 && isPlain(Object.values(where)[0])
          ? (Object.values(where)[0] as Row)
          : where;
      const find = (where: Row) => rows().find((r) => matches(where, r));
      const found = (row?: Row) => (row ? this.join(table, row) : null);
      return {
        findUnique: async ({ where }: Row) => found(find(key(where))),
        findUniqueOrThrow: async ({ where }: Row) =>
          found(find(key(where))) ??
          (() => {
            throw new Error(`${table} not found`);
          })(),
        findFirst: async ({ where }: Row) =>
          found(
            rows()
              .filter((r) => matches(where, this.join(table, r)))
              .at(-1),
          ),
        findMany: async ({ where, take }: Row = {}) =>
          rows()
            .map((r) => this.join(table, r))
            // Areas: the pincode is enough here, the rest of the filter is Prisma's.
            .filter((r) =>
              matches(
                table === 'nodeServiceArea'
                  ? { pincode: where.pincode }
                  : where,
                r,
              ),
            )
            .slice(0, take ?? Infinity),
        count: async ({ where }: Row = {}) =>
          rows().filter((r) => matches(where, this.join(table, r))).length,
        groupBy: async ({ where }: Row) => {
          const groups = new Map<string, number>();
          for (const r of rows().filter((x) => matches(where, x)))
            groups.set(r.couponId, (groups.get(r.couponId) ?? 0) + 1);
          const total = (couponId: string, field: string) =>
            rows()
              .filter((x) => x.couponId === couponId && matches(where, x))
              .reduce((n, x) => n + Number(x[field]), 0);
          return [...groups].map(([couponId, n]) => ({
            couponId,
            _count: { _all: n },
            _sum: {
              discountAmount: total(couponId, 'discountAmount'),
              reversedAmount: total(couponId, 'reversedAmount'),
            },
          }));
        },
        create: async ({ data }: Row) => this.insert(table, data),
        createMany: async ({ data, skipDuplicates }: Row) => ({
          count: data.filter((d: Row) => this.insert(table, d, skipDuplicates))
            .length,
        }),
        update: async ({ where, data }: Row) => write(find(key(where))!, data),
        upsert: async ({ where, create, update }: Row) => {
          const row = find(key(where));
          return row ? write(row, update) : this.insert(table, create);
        },
        updateMany: async ({ where, data }: Row) => {
          const hit = rows().filter((r) => matches(where, r));
          hit.forEach((r) => write(r, data));
          return { count: hit.length };
        },
        deleteMany: async ({ where }: Row) => {
          const before = rows().length;
          this.tables[table] = rows().filter(
            (r) => !matches(where, this.join(table, r)),
          );
          return { count: before - this.tables[table].length };
        },
      };
    };
    const raw = async (parts: TemplateStringsArray, ...values: any[]) => {
      const sql = parts.join('?');
      if (/UPDATE inventory_balances/.test(sql)) {
        const [units, , id] = values;
        const b = this.tables.inventoryBalance.find((r) => r.id === id)!;
        if (b.onHand - b.reserved - b.safetyStock < units) return 0;
        b.reserved += units;
        return 1;
      }
      if (/UPDATE node_capacity/.test(sql)) {
        const [, warehouseId] = values;
        const c = this.tables.nodeCapacity.find(
          (r) => r.warehouseId === warehouseId && r.bookedOrders < r.maxOrders,
        );
        if (!c) return [];
        c.bookedOrders++;
        return [{ id: c.id }];
      }
      if (/UPDATE coupons/.test(sql)) {
        const c = this.tables.coupon.find((r) => r.id === values[1])!;
        if (!c.isActive || (c.usageLimit && c.usedCount >= c.usageLimit))
          return 0;
        if (c.version !== values[2]) return 0;
        c.usedCount++;
        return 1;
      }
      if (/UPDATE coupon_budgets/.test(sql)) {
        // column, column, amount, now, coupon, key, amount
        const [column, , amount, , couponId, key] = values;
        const b = this.tables.couponBudget.find(
          (r) => r.couponId === couponId && r.key === key,
        )!;
        const used = b.reserved + b.confirmed - b.reversed + Number(amount);
        if (b.limitAmount !== null && used > Number(b.limitAmount) + 1e-9)
          return [];
        write(b, { [column.sql]: { increment: amount } });
        return [
          { id: b.id, used: used.toFixed(2), limit_amount: b.limitAmount },
        ];
      }
      if (/INSERT INTO coupon_attempts/.test(sql)) {
        const row = this.tables.couponAttempt.find(
          (r) => r.userId === values[0],
        );
        if (row) row.failures++;
        else
          this.tables.couponAttempt.push({
            userId: values[0],
            failures: 1,
            windowStart: new Date(),
          });
        return 1;
      }
      if (/FROM orders/.test(sql))
        return this.tables.order
          .filter((o) => o.id === values[0])
          .map((o) => ({ id: o.id, user_id: o.userId }));
      if (/SELECT reserved/.test(sql))
        return this.tables.inventoryBalance.filter((b) => b.id === values[0]);
      return []; // locks
    };
    const client: Row = {
      $queryRaw: raw,
      $executeRaw: raw,
      $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
        const before = structuredClone(this.tables);
        try {
          return await work(client);
        } catch (error) {
          this.tables = before;
          throw error;
        }
      },
    };
    for (const table of Object.keys(this.tables)) client[table] = model(table);
    return client as unknown as PrismaService;
  }
}

// ------------------------------------------------------------------ fixtures

const seller = (n: number, name: string) => ({
  id: uid(n),
  displayName: name,
  legalName: `${name} Pvt Ltd`,
  accountStatus: 'ACTIVE',
  onboardingStatus: 'APPROVED',
  deletedAt: null,
  sellerBrands: [
    { brandId: uid(11), approvalStatus: 'APPROVED', validUntil: null },
  ],
  sellerCategories: [{ categoryId: uid(13) }],
});
const A = seller(5, 'Urban Threads');
const B = seller(6, 'Shoe Street');

const listing = (
  id: string,
  owner: typeof A,
  title: string,
  price: number,
) => ({
  id,
  sellerId: owner.id,
  sellerSku: `SKU-${title}`,
  mrp: '999.00',
  sellingPrice: price.toFixed(2),
  listingStatus: 'ACTIVE',
  deletedAt: null,
  seller: owner,
  inventory: [{ onHand: 10, reserved: 0, safetyStock: 0 }],
  productVariant: {
    id: id.replace('-7000-', '-7001-'),
    size: 'M',
    variantCode: `AD2-${title}`,
    isActive: true,
    catalogProduct: {
      id: id.replace('-7000-', '-7002-'),
      title,
      baseColour: 'Blue',
      gender: 'MEN',
      hsnCode: '6105',
      catalogStatus: 'ACTIVE',
      deletedAt: null,
      brandId: uid(11),
      brand: {
        id: uid(11),
        name: 'Roadster',
        isActive: true,
        ownerSellerId: null,
      },
      category: {
        id: uid(12),
        isActive: true,
        parentId: uid(13),
        parent: { id: uid(13), isActive: true, parentId: null, parent: null },
      },
      media: [{ id: uid(14), fileKey: 'products/private-key.jpg' }],
    },
  },
});

const area = (
  n: number,
  warehouseId: string,
  owner: typeof A,
  deliveryType: DeliveryType,
  over: Row = {},
) => ({
  id: uid(n),
  pincode: '302001',
  deliveryType,
  tatHours: deliveryType === 'SAME_DAY' ? 3 : 48,
  partnerCode: 'PIDGE',
  codAllowed: true,
  fulfillmentCost: null,
  isActive: true,
  ...over,
  warehouse: {
    id: warehouseId,
    sellerId: owner.id,
    name: 'Private warehouse name',
    code: `W-${n}`,
    city: 'Jaipur',
    state: 'Rajasthan',
    stateCode: '08',
    pincode: '302001',
    openTime: '10:00',
    closeTime: '20:00',
    weeklyOffDays: [],
    handlingDays: 1,
    sameDayStatus: 'APPROVED',
    sameDayCutoff: '15:00',
    sameDayHandlingMinutes: 60,
    sameDayDailyCapacity: 1,
    gstRegistration: {
      id: uid(70),
      type: 'REGULAR',
      gstin: '08ABCDE1234F1Z5',
      stateCode: '08',
      verificationStatus: 'VERIFIED',
    },
    ...over.warehouse,
  },
});

const balance = (
  n: number,
  sellerListingId: string,
  warehouseId: string,
  onHand: number,
  safetyStock = 0,
) => ({
  id: uid(n),
  sellerListingId,
  warehouseId,
  onHand,
  reserved: 0,
  safetyStock,
  damaged: 0,
});

const RULE = {
  id: uid(51),
  name: 'Test rule',
  standardDeliveryFee: '49.00',
  sameDayDeliveryFee: '99.00',
  feeGstPercent: '18.00',
  pricesIncludeGst: true,
  sellerDiscountReducesTax: true,
  platformDiscountReducesTax: false,
  allowNonGstSellers: false,
  limitsAfterCoupon: true,
  codEnabled: true,
  codFee: '40.00',
  codMinOrderValue: null,
  codMaxOrderValue: null,
  prepaidEnabled: true,
  reservationMinutes: 20,
  refundFeesOnPartialCancel: true,
  effectiveFrom: new Date('2026-01-01'),
  effectiveTo: null,
};

const coupon = (over: Row = {}) => ({
  id: COUPON,
  code: 'SAVE100',
  title: '₹100 off',
  discountType: 'FIXED',
  discountValue: '100',
  maxDiscount: null,
  minOrderValue: null,
  fundedBy: 'PLATFORM',
  startsAt: new Date('2026-01-01'),
  endsAt: null,
  usageLimit: null,
  usageLimitPerCustomer: null,
  usedCount: 0,
  firstOrderOnly: false,
  paymentMethods: [],
  deliveryTypes: [],
  restoreOnCancel: true,
  isListed: true,
  isActive: true,
  targets: [],
  version: 1,
  totalBudget: null,
  dailyBudget: null,
  maxDiscountPerCustomer: null,
  restoreLimitPerCustomer: null,
  alertPercents: [50, 75, 90, 100],
  funders: [{ type: 'PLATFORM', sharePercent: '100', budget: null }],
  agreements: [],
  ...over,
});

/** Both sellers pay 60 % of it, and agreed to these terms up to `most` rupees each. */
const sharedCoupon = (over: Row = {}, most = '1000') => {
  const row = coupon({
    fundedBy: 'SHARED',
    funders: [
      { type: 'SELLER', sharePercent: '60', budget: null },
      { type: 'PLATFORM', sharePercent: '40', budget: null },
    ],
    targets: [A.id, B.id].map((sellerId) => ({
      sellerId,
      brandId: null,
      categoryId: null,
    })),
    ...over,
  });
  return {
    ...row,
    agreements: [A, B].map((s, i) => ({
      id: uid(55 + i),
      sellerId: s.id,
      termsHash: sellerTermsHash(row as never),
      maxCommitment: most,
    })),
  };
};

const address = (over: Row = {}) => ({
  id: ADDRESS,
  userId: USER,
  label: 'HOME',
  name: 'Asha Verma',
  phone: '9876543210',
  addressLine1: '12 MI Road',
  addressLine2: null,
  landmark: null,
  city: 'Jaipur',
  state: 'Rajasthan',
  stateCode: '08',
  pincode: '302001',
  country: 'IN',
  latitude: null,
  longitude: null,
  deletedAt: null,
  ...over,
});

function setup(change: (seed: Tables) => void = () => undefined) {
  const cart = { userId: USER };
  const seed: Tables = {
    user: [
      { id: USER, status: 'ACTIVE', deletedAt: null },
      { id: OTHER_USER, status: 'ACTIVE', deletedAt: null },
    ],
    userAddress: [address()],
    cart: [{ id: uid(29), userId: USER }],
    cartItem: [
      { id: CART_SHIRT, sellerListingId: SHIRT, quantity: 2, cart },
      { id: CART_SHOES, sellerListingId: SHOES, quantity: 1, cart },
    ],
    sellerListing: [
      listing(SHIRT, A, 'Shirt', 499),
      listing(JEANS, A, 'Jeans', 799),
      listing(SHOES, B, 'Shoes', 899),
    ],
    checkoutPricingRule: [{ ...RULE }],
    taxRule: [
      {
        id: uid(52),
        hsnPrefix: '61',
        minUnitPrice: null,
        maxUnitPrice: null,
        gstRatePercent: '5',
        effectiveFrom: new Date('2026-01-01'),
        effectiveTo: null,
      },
    ],
    nodeServiceArea: [
      area(80, JAIPUR, A, 'STANDARD'),
      area(81, JAIPUR, A, 'SAME_DAY'),
      area(82, DELHI, B, 'STANDARD'),
    ],
    inventoryBalance: [
      balance(90, SHIRT, JAIPUR, 5),
      balance(91, JEANS, JAIPUR, 5),
      balance(92, SHOES, DELHI, 5),
    ],
  };
  change(seed);
  const db = new FakeDb(seed);
  const prisma = db.client();
  const env = { getOrThrow: () => 'test-secret', get: () => undefined };
  const config = new CheckoutConfigService(env as unknown as ConfigService);
  const tokens = new CheckoutTokenService(env as unknown as ConfigService);
  const gateway = new PrepaidGateway();
  const finder = new CouponFinderService();
  const attempts = new CouponAttemptsService(prisma);
  const checkout = new CheckoutService(config, gateway, finder);
  const cancellation = new OrderCancellationService();
  const audit = { record: jest.fn() };
  const previews = new UserCheckoutService(
    prisma,
    checkout,
    tokens,
    config,
    finder,
    attempts,
  );
  const orders = new OrderPlacementService(prisma, checkout, tokens, config);
  const mine = new UserOrdersService(prisma, cancellation);
  const admin = new AdminOrdersService(
    prisma,
    audit as unknown as AdminAuditService,
    cancellation,
  );
  const expiry = new OrderExpiryService(prisma, cancellation);

  const request = (over: Partial<CheckoutRequest> = {}): CheckoutRequest => ({
    source: CheckoutSource.CART,
    addressId: ADDRESS,
    deliveryType: 'STANDARD',
    paymentMethod: 'COD',
    ...over,
  });
  const preview = (over: Partial<CheckoutRequest> = {}) =>
    previews.preview(USER, request(over));
  /** Preview, then order exactly that. */
  const order = async (over: Partial<CheckoutRequest> = {}, key = KEY) => {
    const { checkoutToken, issues } = await preview(over);
    if (!checkoutToken) throw new Error(JSON.stringify(issues));
    const body = { ...request(over), checkoutToken } as PlaceOrderRequest;
    return { body, placed: await orders.place(USER, key, body) };
  };
  return {
    db,
    get t() {
      return db.tables;
    },
    gateway,
    audit,
    previews,
    orders,
    mine,
    admin,
    expiry,
    request,
    preview,
    order,
  };
}

const buyNow = (listingId: string, quantity = 1) => ({
  source: CheckoutSource.BUY_NOW,
  items: [{ listingId, quantity }],
});
const codes = (view: { issues: { code: string }[] }) =>
  view.issues.map((i) => i.code);
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'no error',
    (e: AppError) => e.code ?? e.message,
  );

beforeEach(() => jest.useFakeTimers({ now: NOW, doNotFake: ['setTimeout'] }));
afterEach(() => jest.useRealTimers());

// --------------------------------------------------------------------- tests

describe('checkout preview', () => {
  it('previews the whole cart, split by seller, with one token', async () => {
    const view = await setup().preview();
    expect(view).toMatchObject({
      canPlaceOrder: true,
      source: 'CART',
      issues: [],
      pricing: {
        currency: 'INR',
        totalMrp: 2997,
        productDiscount: 1100,
        itemsTotal: 1897,
        couponDiscount: 0,
        shippingFee: 49,
        codFee: 40,
        grandTotal: 1986,
        totalSavings: 1100,
      },
    });
    expect(view.checkoutToken).toEqual(expect.any(String));
    expect(view.fulfillments.map((f) => f.seller.name)).toEqual([
      'Urban Threads',
      'Shoe Street',
    ]);
    expect(view.expiresAt).toEqual(new Date(NOW.getTime() + 15 * 60_000));
  });

  it('previews selected cart items only', async () => {
    const view = await setup().preview({ cartItemIds: [CART_SHOES] });
    expect(view.items.map((i) => i.cartItemId)).toEqual([CART_SHOES]);
    expect(view.pricing.itemsTotal).toBe(899);
  });

  it('previews Buy Now without the cart', async () => {
    const view = await setup().preview(buyNow(JEANS, 3));
    expect(view).toMatchObject({
      source: 'BUY_NOW',
      canPlaceOrder: true,
      pricing: { itemsTotal: 2397 },
    });
    expect(view.items[0].cartItemId).toBeNull();
  });

  it('mixes delivery types item by item', async () => {
    const view = await setup().preview({
      deliverySelections: [
        { cartItemId: CART_SHIRT, deliveryType: 'SAME_DAY' },
      ],
    });
    expect(view.canPlaceOrder).toBe(true);
    expect(view.fulfillments.map((f) => f.deliveryType).sort()).toEqual([
      'SAME_DAY',
      'STANDARD',
    ]);
    expect(view.pricing.shippingFee).toBe(49 + 99);
  });

  describe('with same-day delivery switched off', () => {
    const off = (s: Tables) =>
      (s.deliverySetting = [
        {
          deliveryType: 'SAME_DAY',
          isEnabled: false,
          minOrderValue: null,
          freeDeliveryAbove: null,
        },
      ]);
    const mixed = {
      deliverySelections: [
        { cartItemId: CART_SHIRT, deliveryType: 'SAME_DAY' as const },
      ],
    };

    it('offers standard delivery alone, and it can still be ordered', async () => {
      const on = await setup().preview();
      expect(on.deliveryOptions.map((o) => o.deliveryType).sort()).toEqual([
        'SAME_DAY',
        'STANDARD',
      ]);
      const s = setup(off);
      const view = await s.preview();
      expect(view.deliveryOptions.map((o) => o.deliveryType)).toEqual([
        'STANDARD',
      ]);
      for (const item of view.items)
        expect(item.deliveryOptions.map((o) => o.deliveryType)).toEqual([
          'STANDARD',
        ]);
      await s.order();
      expect(s.t.order).toHaveLength(1);
    });

    it('refuses a same-day choice and says why', async () => {
      const view = await setup(off).preview(mixed);
      expect(view.canPlaceOrder).toBe(false);
      expect(view.issues[0]).toMatchObject({
        code: 'DELIVERY_UNAVAILABLE',
        reason: 'TURNED_OFF',
        cartItemId: CART_SHIRT,
      });
    });

    it('refuses an order that was previewed before it was switched off', async () => {
      const s = setup();
      const { checkoutToken } = await s.preview(mixed);
      off(s.t);
      const body = {
        ...s.request(mixed),
        checkoutToken,
      } as PlaceOrderRequest;
      expect(await code(s.orders.place(USER, KEY, body))).toBe(
        'DELIVERY_UNAVAILABLE',
      );
      expect(s.t.order).toHaveLength(0);
    });
  });

  it('shows an item that has to come from two places as two packages', async () => {
    const s = setup((seed) => {
      seed.nodeServiceArea.push(area(83, KOTA, A, 'STANDARD'));
      seed.inventoryBalance[0].onHand = 1;
      seed.inventoryBalance.push(balance(93, SHIRT, KOTA, 1));
    });
    const view = await s.preview({ cartItemIds: [CART_SHIRT] });
    expect(view.fulfillments).toHaveLength(2);
    expect(view.fulfillments.map((f) => f.items[0].quantity)).toEqual([1, 1]);
    expect(view.pricing.shippingFee).toBe(49);
  });

  it('never shows warehouses, keys or GST numbers', async () => {
    const view = CheckoutPreviewResource.transform(await setup().preview());
    expect(JSON.stringify(view)).not.toMatch(
      /Private warehouse|private-key|08ABCDE|PIDGE|Pvt Ltd/,
    );
  });

  it.each<[string, (seed: Tables) => void, Partial<CheckoutRequest>]>([
    [
      'PRODUCT_UNAVAILABLE',
      (s) => (s.sellerListing[0].listingStatus = 'PAUSED'),
      {},
    ],
    [
      'PRODUCT_UNAVAILABLE',
      (s) => (s.sellerListing[0].productVariant.isActive = false),
      {},
    ],
    [
      'PRODUCT_UNAVAILABLE',
      (s) => (s.sellerListing[0].seller = { ...A, accountStatus: 'SUSPENDED' }),
      {},
    ],
    [
      'PRODUCT_UNAVAILABLE',
      (s) => (s.sellerListing[0].seller = { ...A, sellerBrands: [] }),
      {},
    ],
    [
      'PRODUCT_UNAVAILABLE',
      (s) =>
        (s.sellerListing[0].seller = {
          ...A,
          sellerBrands: [
            { ...A.sellerBrands[0], validUntil: new Date('2026-12-15') },
          ],
        }),
      {},
    ],
    [
      'PRODUCT_UNAVAILABLE',
      (s) => (s.sellerListing[0].seller = { ...A, sellerCategories: [] }),
      {},
    ],
    [
      'PRODUCT_UNAVAILABLE',
      (s) => (s.sellerListing[0].sellingPrice = '1000.00'),
      {},
    ],
    [
      'INSUFFICIENT_STOCK',
      (s) =>
        Object.assign(s.inventoryBalance[0], { onHand: 3, safetyStock: 2 }),
      {},
    ],
    ['DELIVERY_UNAVAILABLE', (s) => (s.userAddress[0].pincode = '110001'), {}],
    [
      'ADDRESS_INCOMPLETE',
      (s) => Object.assign(s.userAddress[0], { state: 'X', stateCode: null }),
      {},
    ],
    ['CHECKOUT_CONFIGURATION_MISSING', (s) => (s.checkoutPricingRule = []), {}],
    ['CHECKOUT_CONFIGURATION_MISSING', (s) => (s.taxRule = []), {}],
    [
      'CHECKOUT_CONFIGURATION_MISSING',
      (s) => (s.checkoutPricingRule[0].standardDeliveryFee = null),
      {},
    ],
    [
      'CHECKOUT_CONFIGURATION_MISSING',
      (s) => (s.nodeServiceArea[0].warehouse.gstRegistration = null),
      {},
    ],
    [
      'MIN_ORDER_VALUE',
      (s) =>
        (s.deliverySetting = [
          {
            deliveryType: 'STANDARD',
            minOrderValue: '2000',
            freeDeliveryAbove: null,
          },
        ]),
      {},
    ],
    [
      'PAYMENT_METHOD_UNAVAILABLE',
      (s) => (s.nodeServiceArea[2].codAllowed = false),
      {},
    ],
    [
      'PAYMENT_METHOD_UNAVAILABLE',
      (s) => (s.checkoutPricingRule[0].codMaxOrderValue = '1000'),
      {},
    ],
    [
      'PAYMENT_METHOD_UNAVAILABLE',
      () => undefined,
      { paymentMethod: 'PREPAID' },
    ],
    ['PAYMENT_METHOD_REQUIRED', () => undefined, { paymentMethod: undefined }],
    ['COUPON_NOT_APPLICABLE', () => undefined, { couponCode: 'NOPE' }],
  ])('gives no token: %s', async (expected, change, over) => {
    const view = await setup(change).preview(over);
    expect(codes(view)).toContain(expected);
    expect(view.canPlaceOrder).toBe(false);
    expect(view.checkoutToken).toBeNull();
  });

  it('leaves unknown prices empty instead of guessing them', async () => {
    const view = await setup((s) => (s.taxRule = [])).preview();
    expect(view.pricing).toMatchObject({
      itemsTotal: 1897,
      shippingFee: null,
      tax: null,
      grandTotal: null,
    });
  });

  it('keeps same-day when it is not possible, and says why', async () => {
    jest.setSystemTime(new Date('2026-12-16T16:00:00+05:30'));
    const view = await setup().preview({
      ...buyNow(SHIRT),
      deliveryType: 'SAME_DAY',
    });
    expect(view.issues[0]).toMatchObject({
      code: 'DELIVERY_UNAVAILABLE',
      reason: 'CUTOFF_PASSED',
    });
    expect(view.items[0].deliveryType).toBe('SAME_DAY');
    expect(view.fulfillments).toEqual([]);
    expect(
      view.deliveryOptions.map((o) => [o.deliveryType, o.isAvailable]),
    ).toEqual([
      ['STANDARD', true],
      ['SAME_DAY', false],
    ]);
  });

  it('charges IGST to another state, CGST and SGST inside one', async () => {
    const inside = (await setup().preview(buyNow(SHIRT))).pricing.tax!;
    expect(inside.igst).toBe(0);
    expect(inside.cgst).toBe(inside.sgst);
    const outside = (
      await setup((s) => (s.userAddress[0].stateCode = '07')).preview(
        buyNow(SHIRT),
      )
    ).pricing.tax!;
    expect(outside.cgst + outside.sgst).toBe(0);
    expect(outside.total).toBe(outside.igst);
  });

  it('lets sellers without GST sell only when a rule allows it, in their state', async () => {
    const enrolled = (allow: boolean, stateCode = '08') =>
      setup((s) => {
        s.checkoutPricingRule[0].allowNonGstSellers = allow;
        s.userAddress[0].stateCode = stateCode;
        s.taxRule = [];
        Object.assign(s.nodeServiceArea[0].warehouse.gstRegistration, {
          type: 'UNREGISTERED_ENROLLED',
        });
      }).preview(buyNow(SHIRT));
    expect(codes(await enrolled(false))).toEqual([
      'CHECKOUT_CONFIGURATION_MISSING',
    ]);
    expect((await enrolled(true)).canPlaceOrder).toBe(true);
    expect((await enrolled(true, '07')).issues[0].reason).toBe('OTHER_STATE');
  });

  it("hides other shoppers' addresses and cart items", async () => {
    const s = setup((seed) => {
      seed.userAddress.push(address({ id: uid(4), userId: OTHER_USER }));
      seed.cartItem.push({
        id: uid(32),
        sellerListingId: JEANS,
        quantity: 1,
        cart: { userId: OTHER_USER },
      });
    });
    expect(await code(s.preview({ addressId: uid(4) }))).toBe(
      'ADDRESS_NOT_FOUND',
    );
    expect(await code(s.preview({ cartItemIds: [uid(32)] }))).toBe(
      'CART_ITEM_NOT_FOUND',
    );
  });

  it.each<[string, (seed: Tables) => void, Partial<CheckoutRequest>]>([
    ['ADDRESS_NOT_FOUND', (s) => (s.userAddress[0].deletedAt = NOW), {}],
    ['ACCOUNT_INACTIVE', (s) => (s.user[0].status = 'BLOCKED'), {}],
    ['CART_EMPTY', (s) => (s.cartItem = []), {}],
    ['CHECKOUT_INPUT_INVALID', () => undefined, { deliveryType: undefined }],
    ['CHECKOUT_INPUT_INVALID', () => undefined, { source: 'BUY_NOW' }],
    [
      'CHECKOUT_INPUT_INVALID',
      () => undefined,
      { items: [{ listingId: SHIRT, quantity: 1 }] },
    ],
    [
      'CHECKOUT_INPUT_INVALID',
      () => undefined,
      { ...buyNow(SHIRT), cartItemIds: [CART_SHIRT] },
    ],
    [
      'CHECKOUT_INPUT_INVALID',
      () => undefined,
      { deliverySelections: [{ listingId: JEANS, deliveryType: 'SAME_DAY' }] },
    ],
  ])('refuses the request: %s', async (expected, change, over) => {
    expect(await code(setup(change).preview(over))).toBe(expected);
  });

  it('lists coupons for these items, the usable ones first', async () => {
    const s = setup((seed) => {
      seed.coupon = [
        coupon({ id: uid(53), code: 'BIG', minOrderValue: '5000' }),
        coupon(),
      ];
    });
    const { data: rows, meta } = await s.previews.coupons(USER, {
      source: 'BUY_NOW',
      items: [`${SHIRT}:2`],
      deliveryType: 'STANDARD',
    });
    expect(
      rows.map((r) => [r.code, r.isApplicable, r.savings, r.missingAmount]),
    ).toEqual([
      ['SAVE100', true, 100, null],
      ['BIG', false, 0, 4002],
    ]);
    expect(rows.map((r) => r.isRecommended)).toEqual([true, false]);
    expect(meta.total_items).toBe(2);
    for (const items of [['x:1'], [`${SHIRT}:0`], [`${SHIRT}:99`], [SHIRT]])
      expect(
        await code(
          s.previews.coupons(USER, {
            source: 'BUY_NOW',
            items,
            deliveryType: 'STANDARD',
          }),
        ),
      ).toBe('CHECKOUT_INPUT_INVALID');
  });
});

describe('placing an order', () => {
  it('writes one order with a part per seller, and reserves without touching on hand', async () => {
    const s = setup();
    const { placed } = await s.order();
    expect(placed).toMatchObject({
      status: 'CONFIRMED',
      paymentStatus: 'COD_PENDING',
      grandTotal: 1986,
      reservationExpiresAt: null,
    });
    expect(placed.orderNumber).toMatch(/^AD261216-[2-9A-HJ-NP-Z]{8}$/);
    expect(s.t.order).toHaveLength(1);
    expect(s.t.fulfillmentOrder.map((f) => f.status)).toEqual([
      'CREATED',
      'CREATED',
    ]);
    expect(s.t.inventoryBalance.map((b) => [b.onHand, b.reserved])).toEqual([
      [5, 2],
      [5, 0],
      [5, 1],
    ]);
    expect(
      s.t.inventoryMovement.map((m) => [
        m.movementType,
        m.reservedDelta,
        s.t.orderItem.some((i) => i.id === m.orderItemId),
      ]),
    ).toEqual([
      ['ORDER_RESERVED', 2, true],
      ['ORDER_RESERVED', 1, true],
    ]);
    expect(s.t.payment).toEqual([]);
  });

  it('keeps totals, parts and lines in step', async () => {
    const s = setup((seed) => (seed.coupon = [coupon()]));
    await s.order({ couponCode: 'save100' });
    const add = (rows: Row[], field: string) =>
      rows.reduce((n, r) => n + Math.round(Number(r[field]) * 100), 0);
    const [order] = s.t.order;
    const total = add([order], 'grandTotal');
    expect(add(s.t.fulfillmentOrder, 'payableTotal')).toBe(total);
    expect(add(s.t.orderItem, 'discountAmount')).toBe(10000);
    expect(add(s.t.orderDiscountAllocation, 'amount')).toBe(10000);
    expect(s.t.orderDiscountAllocation[0].fundedBy).toBe('PLATFORM');
    expect(
      add(s.t.orderItem, 'lineTotal') +
        add([order], 'shippingFee') +
        add([order], 'codFee'),
    ).toBe(total);
    expect(s.t.couponRedemption).toMatchObject([
      { status: 'REDEEMED', userId: USER, orderId: order.id },
    ]);
    expect(s.t.coupon[0].usedCount).toBe(1);
  });

  it('keeps a picture of the product, seller, address and settings', async () => {
    const s = setup();
    await s.order();
    expect(s.t.orderItem[0]).toMatchObject({
      productTitle: 'Shirt',
      brandName: 'Roadster',
      sellerSku: 'SKU-Shirt',
      hsnCode: '6105',
      unitSellingPrice: '499.00',
      gstRatePercent: '5',
    });
    expect(s.t.order[0].shippingAddress).toMatchObject({
      name: 'Asha Verma',
      pincode: '302001',
    });
    expect(s.t.order[0].pricingSnapshot).toMatchObject({
      version: 1,
      rule: { id: RULE.id, refundFeesOnPartialCancel: true },
    });
    expect(s.t.fulfillmentOrder[0].snapshot).toMatchObject({
      seller: { displayName: 'Urban Threads' },
      gst: { gstin: '08ABCDE1234F1Z5' },
    });
  });

  it('removes only what was bought from the cart', async () => {
    const s = setup();
    await s.order({ cartItemIds: [CART_SHIRT] });
    expect(s.t.cartItem.map((i) => i.id)).toEqual([CART_SHOES]);
  });

  it('leaves the cart alone for Buy Now', async () => {
    const s = setup();
    await s.order(buyNow(SHIRT));
    expect(s.t.cartItem).toHaveLength(2);
  });

  it('takes one same-day slot per package and opens the day with the daily limit', async () => {
    const s = setup();
    await s.order({ ...buyNow(SHIRT), deliveryType: 'SAME_DAY' });
    expect(s.t.nodeCapacity).toMatchObject([
      { warehouseId: JAIPUR, maxOrders: 1, bookedOrders: 1 },
    ]);
    expect(s.t.nodeCapacity[0].date.toISOString()).toBe(
      '2026-12-16T00:00:00.000Z',
    );
    expect(s.t.fulfillmentCapacityReservation).toHaveLength(1);
    const next = await s.preview({
      ...buyNow(SHIRT),
      deliveryType: 'SAME_DAY',
    });
    expect(codes(next)).toEqual(['WAREHOUSE_CAPACITY_FULL']);
  });

  it('gives a repeated request the first answer, even after the token expired', async () => {
    const s = setup();
    const { body, placed } = await s.order();
    jest.setSystemTime(new Date(NOW.getTime() + 24 * 3_600_000));
    expect(await s.orders.place(USER, KEY, body)).toEqual(placed);
    expect(s.t.order).toHaveLength(1);
  });

  it('refuses the same key for something else', async () => {
    const s = setup();
    const { body } = await s.order();
    expect(
      await code(
        s.orders.place(USER, KEY, { ...body, deliveryType: 'SAME_DAY' }),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('places one order per token, whatever the key', async () => {
    const s = setup();
    const { body, placed } = await s.order(buyNow(SHIRT));
    await expect(
      s.orders.place(USER, 'key-0000-0000-0002', body),
    ).rejects.toMatchObject({
      code: 'CHECKOUT_ALREADY_USED',
      details: { orderId: placed.orderId },
    });
  });

  it("does not see another shopper's key", async () => {
    const s = setup((seed) => {
      seed.userAddress.push(address({ id: uid(4), userId: OTHER_USER }));
    });
    await s.order(buyNow(SHIRT));
    const body = s.request({ ...buyNow(JEANS), addressId: uid(4) });
    const { checkoutToken } = await s.previews.preview(OTHER_USER, body);
    await s.orders.place(OTHER_USER, KEY, {
      ...body,
      checkoutToken,
    } as PlaceOrderRequest);
    expect(s.t.order).toHaveLength(2);
  });

  it('refuses an expired token, and one of another shopper or request', async () => {
    const s = setup();
    const { checkoutToken } = await s.preview();
    const body = { ...s.request(), checkoutToken } as PlaceOrderRequest;
    expect(
      await code(s.orders.place(USER, KEY, { ...body, couponCode: 'X' })),
    ).toBe('CHECKOUT_INPUT_INVALID');
    jest.setSystemTime(new Date(NOW.getTime() + 15 * 60_000));
    expect(await code(s.orders.place(USER, KEY, body))).toBe(
      'CHECKOUT_EXPIRED',
    );
    expect(s.t.orderIdempotencyKey).toEqual([]);
  });

  it.each<[string, (t: Tables) => void]>([
    ['CART_CHANGED', (t) => (t.cartItem[0].quantity = 1)],
    ['CART_CHANGED', (t) => t.cartItem.pop()],
    [
      'CHECKOUT_PRICE_CHANGED',
      (t) => (t.sellerListing[0].sellingPrice = '489.00'),
    ],
    ['CHECKOUT_PRICE_CHANGED', (t) => (t.checkoutPricingRule[0].codFee = '10')],
    ['DELIVERY_OPTION_CHANGED', (t) => (t.nodeServiceArea[0].tatHours = 96)],
    ['DELIVERY_OPTION_CHANGED', (t) => (t.userAddress[0].name = 'Ravi')],
    ['INSUFFICIENT_STOCK', (t) => (t.inventoryBalance[0].reserved = 4)],
    ['PRODUCT_UNAVAILABLE', (t) => (t.sellerListing[0].deletedAt = NOW)],
  ])(
    'orders nothing when it changed since the preview: %s',
    async (expected, change) => {
      const s = setup();
      const { checkoutToken } = await s.preview();
      change(s.t);
      const body = { ...s.request(), checkoutToken } as PlaceOrderRequest;
      expect(await code(s.orders.place(USER, KEY, body))).toBe(expected);
      expect(s.t.order).toEqual([]);
      expect(s.t.orderIdempotencyKey).toEqual([]);
    },
  );

  it.each([
    'order',
    'orderItem',
    'inventoryMovement',
    'couponRedemption',
    'orderEvent',
  ])('leaves nothing behind when writing %s fails', async (table) => {
    const s = setup((seed) => (seed.coupon = [coupon()]));
    const before = structuredClone(s.t);
    s.db.failOn = table;
    await expect(s.order({ couponCode: 'SAVE100' })).rejects.toThrow(
      `insert into ${table} failed`,
    );
    expect(s.t).toEqual(before);
    s.db.failOn = null;
    await s.order({ couponCode: 'SAVE100' }); // the key is free again
    expect(s.t.order).toHaveLength(1);
  });

  it('does not let a client choose the price or the seller', async () => {
    const s = setup();
    const { checkoutToken } = await s.preview(buyNow(SHIRT));
    const placed = await s.orders.place(USER, KEY, {
      ...s.request(buyNow(SHIRT)),
      checkoutToken,
      grandTotal: 1,
      price: 1,
      sellerId: B.id,
    } as unknown as PlaceOrderRequest);
    expect(placed.grandTotal).toBe(588);
    expect(s.t.orderItem[0].sellerId).toBe(A.id);
  });

  it('keeps prepaid closed until a gateway is ready', async () => {
    const s = setup();
    expect(new PrepaidGateway().isReady).toBe(false);
    s.gateway.isReady = true;
    const { body } = await (async () => {
      const { checkoutToken } = await s.preview({ paymentMethod: 'PREPAID' });
      return {
        body: {
          ...s.request({ paymentMethod: 'PREPAID' }),
          checkoutToken,
        } as PlaceOrderRequest,
      };
    })();
    s.gateway.isReady = false;
    expect(await code(s.orders.place(USER, KEY, body))).toBe(
      'PAYMENT_METHOD_UNAVAILABLE',
    );
  });
});

describe('cancelling', () => {
  const reserved = (t: Tables) => t.inventoryBalance.map((b) => b.reserved);

  it('cancels a whole order once: stock, slot, coupon and what is owed', async () => {
    const s = setup((seed) => (seed.coupon = [coupon()]));
    const { placed } = await s.order({
      deliverySelections: [
        { cartItemId: CART_SHIRT, deliveryType: 'SAME_DAY' },
      ],
      couponCode: 'SAVE100',
    });
    const { data } = await s.mine.cancel(USER, placed.orderId, {});
    expect(data).toMatchObject({ status: 'CANCELLED', canCancel: false });
    expect(reserved(s.t)).toEqual([0, 0, 0]);
    expect(s.t.nodeCapacity[0].bookedOrders).toBe(0);
    expect(s.t.coupon[0].usedCount).toBe(0);
    expect(s.t.couponRedemption[0].status).toBe('RELEASED');
    expect(s.t.order[0].payableTotal).toBe(0);
    expect(s.t.refund).toEqual([]); // COD was never collected
    expect(s.t.orderItem.every((i) => i.status === 'CANCELLED')).toBe(true);

    expect(await code(s.mine.cancel(USER, placed.orderId, {}))).toBe(
      'ORDER_NOT_CANCELLABLE',
    );
    expect(reserved(s.t)).toEqual([0, 0, 0]);
    expect(
      s.t.inventoryMovement.filter((m) => m.movementType === 'ORDER_RELEASED'),
    ).toHaveLength(2);
  });

  it('keeps the coupon used when it is not restored', async () => {
    const s = setup(
      (seed) => (seed.coupon = [coupon({ restoreOnCancel: false })]),
    );
    const { placed } = await s.order({ couponCode: 'SAVE100' });
    await s.mine.cancel(USER, placed.orderId, {});
    expect(s.t.coupon[0].usedCount).toBe(1);
    expect(s.t.couponRedemption[0].status).toBe('REDEEMED');
  });

  it('follows the terms of the order, not what the coupon says later', async () => {
    const s = setup((seed) => (seed.coupon = [coupon()]));
    const { placed } = await s.order({ couponCode: 'SAVE100' });
    s.t.coupon[0].restoreOnCancel = false;
    s.t.coupon[0].discountValue = '5';
    await s.mine.cancel(USER, placed.orderId, {});
    expect(s.t.coupon[0].usedCount).toBe(0);
    expect(s.t.couponRedemption[0]).toMatchObject({
      status: 'RELEASED',
      releasedFrom: 'REDEEMED',
      reversedAmount: 100,
    });
  });

  it('gives a use back only as often as the coupon allows', async () => {
    const s = setup((seed) => {
      seed.coupon = [
        coupon({ restoreLimitPerCustomer: 1, usageLimitPerCustomer: 1 }),
      ];
    });
    const round = async (n: number) => {
      const { placed } = await s.order(
        { ...buyNow(SHIRT), couponCode: 'SAVE100' },
        `key-0000-0000-000${n}`,
      );
      await s.mine.cancel(USER, placed.orderId, {});
    };
    await round(1);
    await round(2); // given back once, so it worked again; this time it stays used
    const third = await s.preview({ ...buyNow(SHIRT), couponCode: 'SAVE100' });
    expect(third.coupon).toMatchObject({
      isApplied: false,
      reason: 'ALREADY_USED',
    });
  });

  it.each([
    [true, 'gives back', 1986 - (998 + 998 / 1897)],
    [false, 'keeps', 1986 - 998],
  ])(
    'cancels one package and, with refundFees %s, %s its fees',
    async (refundFees) => {
      const s = setup((seed) => {
        seed.checkoutPricingRule[0].refundFeesOnPartialCancel = refundFees;
      });
      const { placed } = await s.order();
      const [shirt, shoes] = s.t.fulfillmentOrder;
      const own = Number(shirt.payableTotal);
      const fees = Number(shirt.shippingFee) + Number(shirt.codFee);
      await s.mine.cancelPart(USER, placed.orderId, shirt.id, {});

      const left = refundFees ? 1986 - own : 1986 - (own - fees);
      const [order] = s.t.order;
      expect(order.status).toBe('CONFIRMED');
      expect(Number(order.payableTotal)).toBeCloseTo(left, 2);
      expect(Number(order.grandTotal)).toBe(1986);
      // The open packages still add up to what the order owes.
      const now = (id: string) =>
        Number(s.t.fulfillmentOrder.find((f) => f.id === id)!.payableTotal);
      expect(now(shirt.id)).toBe(0);
      expect(now(shoes.id)).toBeCloseTo(left, 2);
      expect(reserved(s.t)).toEqual([0, 0, 1]);

      await s.mine.cancelPart(USER, placed.orderId, shoes.id, {});
      expect(s.t.order[0]).toMatchObject({
        status: 'CANCELLED',
        payableTotal: 0,
      });
      expect(reserved(s.t)).toEqual([0, 0, 0]);
    },
  );

  it('stops shoppers once a package is packed; admins may still cancel it', async () => {
    const s = setup();
    const { placed } = await s.order();
    const [part] = s.t.fulfillmentOrder;
    part.status = 'PACKED';
    expect(await code(s.mine.cancel(USER, placed.orderId, {}))).toBe(
      'ORDER_NOT_CANCELLABLE',
    );
    expect(
      await code(s.mine.cancelPart(USER, placed.orderId, part.id, {})),
    ).toBe('FULFILLMENT_NOT_CANCELLABLE');
    await s.admin.cancel({ userId: ADMIN }, placed.orderId, {
      reason: 'Damaged',
    });
    expect(s.t.order[0].status).toBe('CANCELLED');
    expect(reserved(s.t)).toEqual([0, 0, 0]);
    expect(s.audit.record).toHaveBeenCalledWith(
      { userId: ADMIN },
      expect.objectContaining({ action: 'ORDER_CANCELLED' }),
      expect.anything(),
    );
  });

  it('keeps admin answers: shipped parts are refused with the same codes', async () => {
    const s = setup();
    const { placed } = await s.order();
    s.t.fulfillmentOrder[0].status = 'IN_TRANSIT';
    const cancel = () =>
      s.admin.cancel({ userId: ADMIN }, placed.orderId, { reason: 'x' });
    expect(await code(cancel())).toBe('ORDER_ALREADY_SHIPPED');
    s.t.order[0].status = 'COMPLETED';
    expect(await code(cancel())).toBe('ORDER_NOT_CANCELLABLE');
  });

  it("answers for someone else's order as if it did not exist", async () => {
    const s = setup();
    const { placed } = await s.order();
    const id = placed.orderId;
    const part = s.t.fulfillmentOrder[0].id;
    expect(await code(s.mine.detail(OTHER_USER, id))).toBe('ORDER_NOT_FOUND');
    expect(await code(s.mine.cancel(OTHER_USER, id, {}))).toBe(
      'ORDER_NOT_FOUND',
    );
    expect(await code(s.mine.cancelPart(OTHER_USER, id, part, {}))).toBe(
      'ORDER_NOT_FOUND',
    );
    expect(s.t.order[0].status).toBe('CONFIRMED');
  });

  describe('a paid order', () => {
    const paid = async () => {
      const s = setup();
      s.gateway.isReady = true;
      const { placed } = await s.order({ paymentMethod: 'PREPAID' });
      Object.assign(s.t.order[0], {
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
      });
      s.t.payment.push({
        id: uid(99),
        orderId: placed.orderId,
        status: 'CAPTURED',
        amount: placed.grandTotal,
        createdAt: NOW,
        capturedAt: NOW,
      });
      return { s, placed };
    };

    it('raises one pending refund of everything', async () => {
      const { s, placed } = await paid();
      const { message } = await s.mine.cancel(USER, placed.orderId, {});
      expect(message).toContain('1,946.00');
      expect(s.t.refund).toMatchObject([
        { amount: '1946.00', status: 'PENDING', mode: 'SOURCE' },
      ]);
      await code(s.mine.cancel(USER, placed.orderId, {}));
      expect(s.t.refund).toHaveLength(1);
    });

    it('refunds each package once, and all of them add up to what was paid', async () => {
      const { s, placed } = await paid();
      for (const part of [...s.t.fulfillmentOrder])
        await s.mine.cancelPart(USER, placed.orderId, part.id, {});
      const refunded = s.t.refund.reduce((n, r) => n + Number(r.amount), 0);
      expect(s.t.refund).toHaveLength(2);
      expect(refunded).toBeCloseTo(1946, 2);
    });

    it('never refunds more than is left', async () => {
      const { s, placed } = await paid();
      s.t.refund.push({
        id: uid(98),
        orderId: placed.orderId,
        amount: '1900.00',
        status: 'PROCESSED',
        createdAt: NOW,
      });
      await s.mine.cancel(USER, placed.orderId, {});
      expect(s.t.refund[1].amount).toBe('46.00');
    });
  });
});

describe('a coupon with several funders', () => {
  const add = (rows: Row[], field: string) =>
    rows.reduce((n, r) => n + Math.round(Number(r[field]) * 100), 0);
  const budget = (t: Tables, key: string) =>
    t.couponBudget.find((b) => b.key === key);

  it('writes one redemption, and who pays what for every unit', async () => {
    const s = setup((seed) => {
      seed.coupon = [
        sharedCoupon({
          discountValue: '100.01',
          totalBudget: '200',
          dailyBudget: '150',
        }),
      ];
    });
    await s.order({ couponCode: 'SAVE100' });
    const { t } = s;
    expect(t.fulfillmentOrder).toHaveLength(2);
    expect(t.couponRedemption).toHaveLength(1);
    expect(t.coupon[0].usedCount).toBe(1);
    expect(t.couponRedemption[0]).toMatchObject({
      discountAmount: '100.01',
      eligibleAmount: '1897.00',
      couponVersion: 1,
      restoreOnCancel: true,
    });

    expect(add(t.orderDiscountAllocation, 'amount')).toBe(10001);
    expect(add(t.orderDiscountContribution, 'amount')).toBe(10001);
    for (const a of t.orderDiscountAllocation) {
      const own = t.orderDiscountContribution.filter(
        (c) => c.allocationId === a.id,
      );
      expect(add(own, 'amount')).toBe(Math.round(Number(a.amount) * 100));
      a.unitAmounts.forEach((unit: number, i: number) =>
        expect(own.reduce((n, c) => n + c.unitAmounts[i], 0)).toBe(unit),
      );
    }
    const sellers = t.orderDiscountContribution.filter(
      (c) => c.funderType === FunderType.SELLER,
    );
    expect(sellers.map((c) => [c.sellerId, c.agreementId])).toEqual([
      [A.id, uid(55)],
      [B.id, uid(56)],
    ]);
    expect(sellers.every((c) => c.reducesTax)).toBe(true);

    const confirmed = (key: string) => budget(t, key)!.confirmed;
    expect(confirmed('TOTAL')).toBe(100.01);
    expect(confirmed('DAILY:2026-12-16')).toBe(100.01);
    expect(
      confirmed('FUNDER:SELLER') + confirmed('FUNDER:PLATFORM'),
    ).toBeCloseTo(100.01, 2);
    expect(
      confirmed(`SELLER:${A.id}`) + confirmed(`SELLER:${B.id}`),
    ).toBeCloseTo(confirmed('FUNDER:SELLER'), 2);
    // 100.01 of 200 is half of the campaign, and two thirds of the day.
    expect(t.couponBudgetAlert.map((a) => a.percent)).toEqual([50, 50]);
  });

  it('takes exactly one package out of the books, then the rest', async () => {
    const s = setup((seed) => (seed.coupon = [sharedCoupon()]));
    const { placed } = await s.order({ couponCode: 'SAVE100' });
    const [shirts, shoes] = s.t.fulfillmentOrder;
    await s.mine.cancelPart(USER, placed.orderId, shirts.id, {});
    const own = s.t.orderDiscountAllocation.find((a) =>
      s.t.orderItem.some(
        (i) => i.id === a.orderItemId && i.fulfillmentOrderId === shirts.id,
      ),
    )!;
    expect(budget(s.t, 'TOTAL')!.reversed).toBe(Number(own.amount));
    expect(budget(s.t, `SELLER:${B.id}`)!.reversed).toBe(0);
    // The order goes on, so its one use of the coupon stays.
    expect(s.t.couponRedemption[0].status).toBe('REDEEMED');
    expect(s.t.coupon[0].usedCount).toBe(1);

    await s.mine.cancelPart(USER, placed.orderId, shoes.id, {});
    for (const b of s.t.couponBudget) expect(b.reversed).toBe(b.confirmed);
    expect(s.t.couponRedemption[0]).toMatchObject({
      status: 'RELEASED',
      reversedAmount: 100,
    });
    expect(add(s.t.orderDiscountContribution, 'reversedAmount')).toBe(10000);
  });

  it('adds up as docs/coupons.md shows it', async () => {
    const s = setup((seed) => (seed.coupon = [sharedCoupon()]));
    const { placed } = await s.order({ couponCode: 'SAVE100' });
    const numbers = (row: Row, ...fields: string[]) =>
      fields.map((f) => Number(row[f]));
    expect(
      s.t.orderItem.map((i) =>
        numbers(i, 'discountAmount', 'lineTotal', 'taxableValue', 'cgstAmount'),
      ),
    ).toEqual([
      [52.61, 945.39, 920.41, 23.01],
      [47.39, 851.61, 829.11, 20.73],
    ]);
    expect(
      s.t.fulfillmentOrder.map((f) =>
        numbers(f, 'shippingFee', 'codFee', 'payableTotal'),
      ),
    ).toEqual([
      [25.78, 21.04, 992.21],
      [23.22, 18.96, 893.79],
    ]);
    expect(Number(s.t.order[0].grandTotal)).toBe(1886);

    await s.mine.cancelPart(
      USER,
      placed.orderId,
      s.t.fulfillmentOrder[1].id,
      {},
    );
    expect(numbers(s.t.order[0], 'grandTotal', 'payableTotal')).toEqual([
      1886, 992.21,
    ]);
    expect(
      s.t.couponBudget.map((b) => [b.key, b.confirmed, b.reversed]),
    ).toEqual([
      ['FUNDER:PLATFORM', 40, 18.96],
      ['FUNDER:SELLER', 60, 28.43],
      [`SELLER:${A.id}`, 31.57, 0],
      [`SELLER:${B.id}`, 28.43, 28.43],
      ['TOTAL', 100, 47.39],
    ]);
  });

  it('takes returned units back one by one, and never twice', async () => {
    const s = setup((seed) => {
      seed.coupon = [sharedCoupon({ discountValue: '33.33' })];
    });
    const { placed } = await s.order({
      cartItemIds: [CART_SHIRT],
      couponCode: 'SAVE100',
    });
    const [line] = s.t.orderItem;
    const back = () => Number(budget(s.t, 'TOTAL')!.reversed);
    const cancellation = new OrderCancellationService();
    const give = () =>
      cancellation.returnUnits(
        s.db.client() as any,
        placed.orderId,
        line.id,
        1,
      );
    await give();
    expect(back()).toBe(16.67);
    await give();
    expect(back()).toBe(33.33);
    await give();
    expect(back()).toBe(33.33);
  });

  it('holds the money of an unpaid order and lets it go again', async () => {
    const s = setup((seed) => {
      seed.coupon = [sharedCoupon({ totalBudget: '100' })];
    });
    s.gateway.isReady = true;
    await s.order({ paymentMethod: 'PREPAID', couponCode: 'SAVE100' });
    expect(budget(s.t, 'TOTAL')).toMatchObject({ reserved: 100, confirmed: 0 });
    const next = await s.preview({ couponCode: 'SAVE100' });
    expect(next.coupon?.reason).toBe('BUDGET_USED_UP');
    await s.expiry.expireDue(new Date(NOW.getTime() + 3_600_000));
    expect(budget(s.t, 'TOTAL')).toMatchObject({
      reserved: 0,
      confirmed: 0,
      reversed: 0,
    });
  });

  it('orders nothing when the budget goes in between', async () => {
    const s = setup((seed) => {
      seed.coupon = [sharedCoupon({ totalBudget: '150' })];
    });
    const { checkoutToken } = await s.preview({ couponCode: 'SAVE100' });
    s.t.couponBudget.push({
      id: uid(57),
      couponId: COUPON,
      kind: 'TOTAL',
      key: 'TOTAL',
      limitAmount: '150',
      reserved: 0,
      confirmed: 60,
      reversed: 0,
    });
    expect(
      await code(
        s.orders.place(USER, KEY, {
          ...s.request({ couponCode: 'SAVE100' }),
          checkoutToken,
        } as PlaceOrderRequest),
      ),
    ).toBe('COUPON_NOT_APPLICABLE');
    expect(s.t.order).toEqual([]);
    expect(s.t.coupon[0].usedCount).toBe(0);
    expect(budget(s.t, 'TOTAL')!.confirmed).toBe(60);
  });

  it('frees the delivery, records it per package, and keeps the total right', async () => {
    const s = setup((seed) => {
      seed.coupon = [
        coupon({ discountType: 'FREE_SHIPPING', discountValue: '100' }),
      ];
    });
    const view = await s.preview({ couponCode: 'SAVE100' });
    expect(view.pricing).toMatchObject({
      couponDiscount: 0,
      shippingFee: 0,
      shippingDiscount: 49,
      grandTotal: 1937,
      totalSavings: 1149,
    });
    await s.order({ couponCode: 'SAVE100' });
    expect(s.t.couponRedemption[0]).toMatchObject({
      discountAmount: '49.00',
      shippingDiscount: '49.00',
    });
    expect(
      s.t.orderDiscountAllocation.map((a) => [
        a.orderItemId,
        a.unitAmounts.length,
      ]),
    ).toEqual([
      [null, 1],
      [null, 1],
    ]);
    expect(Number(s.t.order[0].shippingFee)).toBe(0);
    expect(Number(s.t.order[0].discountTotal)).toBe(0);
  });
});

describe('one coupon per cart', () => {
  const two = (seed: Tables) => {
    seed.coupon = [
      coupon(),
      coupon({ id: uid(53), code: 'SAVE50', discountValue: '50' }),
      coupon({ id: uid(54), code: 'BIG', minOrderValue: '5000' }),
    ];
  };

  it('replaces the coupon; there are never two', async () => {
    const s = setup(two);
    await s.previews.applyCartCoupon(USER, { code: 'save50' });
    await s.previews.applyCartCoupon(USER, { code: 'SAVE100' });
    expect(s.t.cartCoupon).toHaveLength(1);
    expect(await s.previews.cartCoupon(USER, {})).toMatchObject({
      code: 'SAVE100',
      isApplicable: true,
      discount: 100,
    });
  });

  it.each([
    ['BIG', 'MIN_ORDER_VALUE'],
    ['NOPE', 'NOT_FOUND'],
  ])('keeps the old one when %s does not apply', async (next, reason) => {
    const s = setup(two);
    await s.previews.applyCartCoupon(USER, { code: 'SAVE100' });
    await expect(
      s.previews.applyCartCoupon(USER, { code: next }),
    ).rejects.toMatchObject({
      code: 'COUPON_NOT_APPLICABLE',
      details: { reason, currentCode: 'SAVE100' },
    });
    expect((await s.previews.cartCoupon(USER, {}))?.code).toBe('SAVE100');
  });

  it('is judged again whenever the cart changed', async () => {
    const s = setup((seed) => {
      seed.coupon = [coupon({ minOrderValue: '1500' })];
    });
    await s.previews.applyCartCoupon(USER, { code: 'SAVE100' });
    s.t.cartItem.pop();
    expect(await s.previews.cartCoupon(USER, {})).toMatchObject({
      code: 'SAVE100',
      isApplicable: false,
      reason: 'MIN_ORDER_VALUE',
      missingAmount: 502,
    });
  });

  it('ends with the order of the cart, but not with Buy Now', async () => {
    const s = setup(two);
    await s.previews.applyCartCoupon(USER, { code: 'SAVE100' });
    await s.order(buyNow(JEANS));
    expect(s.t.cartCoupon).toHaveLength(1);
    expect(s.t.couponRedemption).toEqual([]);
    await s.order({ couponCode: 'SAVE100' }, 'key-0000-0000-0002');
    expect(s.t.cartCoupon).toEqual([]);
  });

  it('can be removed, also twice', async () => {
    const s = setup(two);
    await s.previews.applyCartCoupon(USER, { code: 'SAVE100' });
    await s.previews.removeCartCoupon(USER);
    await s.previews.removeCartCoupon(USER);
    expect(await s.previews.cartCoupon(USER, {})).toBeNull();
  });

  it('stops somebody who tries codes', async () => {
    const s = setup(two);
    for (let i = 0; i < 10; i++)
      expect(
        await code(s.previews.applyCartCoupon(USER, { code: `GUESS${i}` })),
      ).toBe('COUPON_NOT_APPLICABLE');
    const next = () => s.previews.applyCartCoupon(USER, { code: 'SAVE100' });
    expect(await code(next())).toBe('TOO_MANY_REQUESTS');
    expect(await code(s.preview({ couponCode: 'SAVE100' }))).toBe(
      'TOO_MANY_REQUESTS',
    );
    expect((await s.preview()).canPlaceOrder).toBe(true); // ordering still works
    jest.setSystemTime(new Date(NOW.getTime() + 15 * 60_000));
    expect((await next()).code).toBe('SAVE100');
  });

  it('is chosen by the checkout only when that is switched on and asked for', async () => {
    const on = (seed: Tables) => {
      two(seed);
      seed.checkoutPricingRule[0].autoApplyCoupons = true;
    };
    const auto = { autoApplyCoupon: true };
    expect((await setup(two).preview(auto)).coupon).toBeNull();
    expect((await setup(on).preview()).coupon).toBeNull();
    expect((await setup(on).preview(auto)).coupon).toMatchObject({
      code: 'SAVE100',
      isApplied: true,
      isAutomatic: true,
    });
    // A coupon the shopper picked stays, also when another one would save more.
    expect(
      (await setup(on).preview({ ...auto, couponCode: 'SAVE50' })).coupon,
    ).toMatchObject({ code: 'SAVE50', isAutomatic: false });
    const s = setup(on);
    await s.order(auto);
    expect(s.t.order[0].couponCode).toBe('SAVE100');
  });
});

describe('unpaid orders', () => {
  const unpaid = async () => {
    const s = setup((seed) => {
      seed.coupon = [coupon({ restoreOnCancel: false })];
    });
    s.gateway.isReady = true;
    const { placed } = await s.order({
      paymentMethod: 'PREPAID',
      couponCode: 'SAVE100',
    });
    return { s, placed };
  };
  const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

  it('wait for the payment: stock held, cart kept, coupon reserved', async () => {
    const { s, placed } = await unpaid();
    expect(placed).toMatchObject({
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
      placedAt: null,
      reservationExpiresAt: later(20).toISOString(),
    });
    expect(s.t.cartItem).toHaveLength(2);
    expect(s.t.couponRedemption[0].status).toBe('RESERVED');
    expect(s.t.payment).toEqual([]);
  });

  it('expire once, and give everything back', async () => {
    const { s } = await unpaid();
    expect(await s.expiry.expireDue(later(19))).toBe(0);
    expect(await s.expiry.expireDue(later(20))).toBe(1);
    expect(await s.expiry.expireDue(later(21))).toBe(0);
    expect(s.t.order[0]).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'FAILED',
    });
    expect(s.t.inventoryBalance.map((b) => b.reserved)).toEqual([0, 0, 0]);
    expect(s.t.coupon[0].usedCount).toBe(0); // never paid, so always given back
    expect(s.t.orderEvent.at(-1)).toMatchObject({
      eventType: 'ORDER_CANCELLED',
      actorType: 'SYSTEM',
    });
  });

  it('do not expire once money is on its way', async () => {
    const { s, placed } = await unpaid();
    s.t.payment.push({ orderId: placed.orderId, status: 'AUTHORIZED' });
    expect(await s.expiry.expireDue(later(60))).toBe(0);
    expect(s.t.order[0].status).toBe('PENDING_PAYMENT');
  });
});

describe('what a shopper sees of an order', () => {
  it('shows prices, packages and a timeline without internal notes', async () => {
    const s = setup();
    const { placed } = await s.order();
    s.t.orderEvent.push(
      {
        id: uid(97),
        orderId: placed.orderId,
        eventType: 'NOTE',
        note: 'Internal: suspicious customer',
        createdAt: NOW,
      },
      {
        id: uid(96),
        orderId: placed.orderId,
        eventType: 'REFUND_FAILED',
        note: 'Bank said no',
        createdAt: NOW,
      },
    );
    const view = MyOrderDetailResource.transform(
      await s.mine.detail(USER, placed.orderId),
    );
    expect(view).toMatchObject({
      orderNumber: placed.orderNumber,
      itemCount: 3,
      canCancel: true,
      address: { name: 'Asha Verma' },
      pricing: { totalMrp: 2997, productDiscount: 1100, grandTotal: 1986 },
      timeline: [{ type: 'ORDER_PLACED', title: 'Order placed', note: null }],
    });
    expect(JSON.stringify(view)).not.toMatch(
      /suspicious|Bank said|Private warehouse|private-key|08ABCDE|PIDGE|snapshot/i,
    );
  });
});

describe('transactions', () => {
  const error = (errorCode: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError('x', {
      code: errorCode,
      clientVersion: '6',
      meta,
    });

  it('knows which failures may be tried again', () => {
    expect(isRetryable(error('P2034'))).toBe(true);
    expect(isRetryable(error('P2010', { code: '40P01' }))).toBe(true);
    expect(isRetryable(error('P2002', { target: ['order_number'] }))).toBe(
      true,
    );
    expect(isRetryable(error('P2002', { target: ['checkout_token_id'] }))).toBe(
      false,
    );
    expect(isRetryable(new AppError('CART_CHANGED'))).toBe(false);
  });

  it('tries a conflict at most three times, then asks the client to wait', async () => {
    const run = jest.fn().mockRejectedValue(error('P2034'));
    const prisma = { $transaction: run } as unknown as PrismaService;
    await expect(inTransaction(prisma, async () => 1)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('does not repeat a refusal', async () => {
    const run = jest.fn().mockRejectedValue(new AppError('CART_CHANGED'));
    const prisma = { $transaction: run } as unknown as PrismaService;
    await expect(inTransaction(prisma, async () => 1)).rejects.toMatchObject({
      code: 'CART_CHANGED',
    });
    expect(run).toHaveBeenCalledTimes(1);
  });
});
