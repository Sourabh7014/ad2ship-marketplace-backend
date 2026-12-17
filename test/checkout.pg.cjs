/**
 * Orders placed and cancelled at the same moment, on a real PostgreSQL. Mocks cannot show this.
 *
 *   CHECKOUT_TEST_DATABASE_URL=postgresql://…@localhost:5432/ad2ship_checkout_test pnpm test:checkout
 *
 * Needs its own throw-away database with all migrations applied; it makes neither. It refuses to
 * run unless the database is on this computer and named ad2ship_checkout_test, never reads
 * DATABASE_URL or .env, and leaves its made-up rows there.
 *
 * Each race holds the row everyone needs, waits until every request is queued behind it, and then
 * lets go. So the requests really do overlap, and the result does not depend on luck.
 */
const path = require('path');
const { randomBytes, randomUUID } = require('crypto');

const stop = (why) => {
  console.error(`Not running: ${why}`);
  process.exit(1);
};
const target = process.env.CHECKOUT_TEST_DATABASE_URL;
if (!target) stop('CHECKOUT_TEST_DATABASE_URL is not set.');
let url;
try {
  url = new URL(target);
} catch {
  stop('CHECKOUT_TEST_DATABASE_URL is not a URL.');
}
const dbName = decodeURIComponent(url.pathname.slice(1));
if (!['localhost', '127.0.0.1'].includes(url.hostname))
  stop('the database is not on this computer.');
if (!/^ad2ship_checkout_test(?:_[0-9]{8})?$/.test(dbName) || url.searchParams.has('host'))
  stop('expected the local ad2ship_checkout_test database.');
url.searchParams.set('connection_limit', '30');
url.searchParams.set('pool_timeout', '30');

process.chdir(__dirname); // no .env here
Object.assign(process.env, {
  NODE_ENV: 'test',
  PAYMENT_MODE: 'disabled',
  OTP_DEV_MODE: 'false',
  DATABASE_URL: url.toString(),
  JWT_SECRET: randomBytes(32).toString('hex'),
  DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
});

delete process.env.SELLER_COUPON_AUTO_MAX_BUDGET;
delete process.env.SELLER_COUPON_AUTO_MAX_DISCOUNT;
const { Test } = require('@nestjs/testing');
const B = path.join(__dirname, '..', 'build', 'openapi', 'src') + path.sep;
const load = (file) => require(B + file.split('/').join(path.sep));
const { AppModule } = load('app.module');
const { PrismaService } = load('database/prisma.service');
const { PrepaidGateway } = load('modules/checkout/checkout-config.service');
const { UserCheckoutService } = load(
  'modules/user/checkout/user-checkout.service',
);
const { UserOrdersService } = load('modules/user/orders/orders.service');
const { OrderPlacementService } = load(
  'modules/orders/order-placement.service',
);
const { OrderExpiryService } = load('modules/orders/order-expiry.service');
const { AdminOrdersService } = load('modules/admin/orders/orders.service');
const { CouponsService } = load('modules/admin/coupons/coupons.service');
const { CouponAgreementsService } = load(
  'modules/coupons/coupon-agreements.service',
);
const { CouponReportsService } = load('modules/coupons/coupon-reports.service');

// ------------------------------------------------------------------- checks

let pass = 0;
const failures = [];
const check = (name, ok, extra) => {
  if (ok) return void pass++;
  failures.push(name);
  console.log(
    '  FAIL',
    name,
    extra === undefined ? '' : JSON.stringify(extra).slice(0, 900),
  );
};
const eq = (name, got, want) =>
  check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const skipped = [];
const codeOf = (error) => error?.code ?? error?.message ?? String(error);
const split = (results) => ({
  won: results.filter((r) => r.status === 'fulfilled').map((r) => r.value),
  lost: results
    .filter((r) => r.status === 'rejected')
    .map((r) => codeOf(r.reason)),
});

/** Different in every run, so the script can run again on the same database. */
const RUN = randomBytes(4).toString('hex');
let counter = 0;
const unique = () => `${RUN}${(++counter).toString(36).padStart(3, '0')}`;

(async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  // compile() without init(): the expiry timer does not start, this script calls it itself.
  const get = (type) => module.get(type, { strict: false });
  const prisma = get(PrismaService);
  const [{ name: connected }] =
    await prisma.$queryRaw`SELECT current_database() AS name
      WHERE inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet)`;
  if (connected !== dbName)
    stop(`connected to "${connected}", not to "${dbName}".`);

  const previews = get(UserCheckoutService);
  const placement = get(OrderPlacementService);
  const mine = get(UserOrdersService);
  const adminOrders = get(AdminOrdersService);
  const coupons = get(CouponsService);
  const agreements = get(CouponAgreementsService);
  const reports = get(CouponReportsService);
  const expiry = get(OrderExpiryService);
  get(PrepaidGateway).isReady = true; // only here: unpaid orders are needed for the expiry tests

  const deadlocks = async () => {
    const [row] = await prisma.$queryRaw`
      SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`;
    return row.n;
  };
  const deadlocksBefore = await deadlocks();

  /**
   * Starts all jobs while `hold` keeps a row locked, and lets go once `expected` of them wait.
   */
  const together = async (name, hold, jobs, expected = jobs.length) => {
    let running;
    let waiting = 0;
    await prisma.$transaction(
      async (tx) => {
        await hold(tx);
        running = Promise.allSettled(jobs.map((job) => job()));
        for (let i = 0; i < 200 && waiting < expected; i++) {
          await new Promise((done) => setTimeout(done, 50));
          // pg_stat_activity can keep the first sample for the entire transaction,
          // including a stale list of backends when the pool is still growing.
          await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
          const [row] = await tx.$queryRaw`
            SELECT COUNT(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
          waiting = row.n;
        }
      },
      { timeout: 30_000 },
    );
    check(`${name}: ${expected} requests waited at once`, waiting >= expected, {
      waiting,
    });
    return split(await running);
  };

  // ---------------------------------------------------------------- fixtures

  const code = unique();
  const role = await prisma.adminRole.create({
    data: { code: `T${code}`, name: 'Checkout test' },
  });
  const admin = await prisma.admin.create({
    data: {
      roleId: role.id,
      name: 'Checkout Test',
      email: `${code}@example.invalid`,
      password: '-',
    },
  });
  const actor = { userId: admin.id };
  const sellerRole = await prisma.sellerRole.create({
    data: { code: `T${code}`, name: 'Checkout test' },
  });
  const master = await prisma.category.create({
    data: {
      level: 'MASTER',
      name: `Apparel ${code}`,
      slug: `apparel-${code}`,
      path: `apparel-${code}`,
    },
  });
  const type = await prisma.category.create({
    data: {
      parentId: master.id,
      level: 'ARTICLE_TYPE',
      name: `Shirts ${code}`,
      slug: `shirts-${code}`,
      path: `apparel-${code}/shirts-${code}`,
    },
  });
  const brand = await prisma.brand.create({
    data: { name: `Brand ${code}`, slug: `brand-${code}` },
  });

  const HSN = '61099098';
  const taxRule = await prisma.taxRule.findFirst({ where: { hsnPrefix: HSN } });
  if (!taxRule)
    await prisma.taxRule.create({
      data: {
        hsnPrefix: HSN,
        gstRatePercent: '5',
        effectiveFrom: new Date('2020-01-01'),
      },
    });
  const RULE = 'checkout.pg.cjs';
  const active = await prisma.checkoutPricingRule.findFirst({
    where: {
      effectiveFrom: { lte: new Date() },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
    },
  });
  if (active && active.name !== RULE)
    stop('this database has another checkout rule: use an empty one.');
  if (!active)
    await prisma.checkoutPricingRule.create({
      data: {
        name: RULE,
        standardDeliveryFee: '49',
        sameDayDeliveryFee: '99',
        feeGstPercent: '18',
        pricesIncludeGst: true,
        sellerDiscountReducesTax: true,
        platformDiscountReducesTax: false,
        allowNonGstSellers: false,
        limitsAfterCoupon: true,
        codEnabled: true,
        codFee: '40',
        prepaidEnabled: true,
        reservationMinutes: 20,
        refundFeesOnPartialCancel: true,
        effectiveFrom: new Date(Date.now() - 60_000),
      },
    });

  /** A seller with one warehouse in Jaipur that is always open. */
  const shop = async ({ sameDayOrders = 1000 } = {}) => {
    const id = unique();
    const seller = await prisma.seller.create({
      data: {
        legalName: `Shop ${id} Pvt Ltd`,
        displayName: `Shop ${id}`,
        slug: `shop-${id}`,
        email: `${id}@example.invalid`,
        phone: '9000000000',
        onboardingStatus: 'APPROVED',
        sellerBrands: {
          create: { brandId: brand.id, approvalStatus: 'APPROVED' },
        },
        sellerCategories: {
          create: { categoryId: master.id, approvalStatus: 'APPROVED' },
        },
      },
    });
    const user = await prisma.sellerUser.create({
      data: {
        sellerId: seller.id,
        roleId: sellerRole.id,
        name: 'Owner',
        email: `owner-${id}@example.invalid`,
        password: '-',
      },
    });
    const gst = await prisma.sellerGstRegistration.create({
      data: {
        sellerId: seller.id,
        type: 'REGULAR',
        gstin: `08${id.toUpperCase().padEnd(13, 'X').slice(0, 13)}`,
        stateCode: '08',
        verificationStatus: 'VERIFIED',
      },
    });
    const warehouse = await prisma.warehouse.create({
      data: {
        sellerId: seller.id,
        gstRegistrationId: gst.id,
        status: 'ACTIVE',
        name: `Warehouse ${id}`,
        code: `W-${id}`,
        contactName: 'Test',
        contactPhone: '9000000000',
        addressLine1: 'Test road 1',
        city: 'Jaipur',
        state: 'Rajasthan',
        stateCode: '08',
        pincode: '302001',
        openTime: '00:00',
        closeTime: '23:59',
        sameDayStatus: 'APPROVED',
        sameDayCutoff: '23:59',
        sameDayHandlingMinutes: 0,
        sameDayDailyCapacity: sameDayOrders,
        serviceAreas: {
          create: ['STANDARD', 'SAME_DAY'].map((deliveryType) => ({
            pincode: '302001',
            deliveryType,
            tatHours: deliveryType === 'SAME_DAY' ? 1 : 48,
            codAllowed: true,
          })),
        },
      },
    });
    return { seller, user, warehouse };
  };

  /** A live item of the shop at ₹500, with stock. */
  const item = async ({ seller, warehouse }, onHand, price = '500.00') => {
    const id = unique();
    const product = await prisma.catalogProduct.create({
      data: {
        brandId: brand.id,
        categoryId: type.id,
        title: `Shirt ${id}`,
        gender: 'MEN',
        baseColour: 'Blue',
        hsnCode: HSN,
        manufacturerDetails: 'Test',
        catalogStatus: 'ACTIVE',
        firstPublishedAt: new Date(),
        media: { create: { fileKey: `test/${id}.jpg` } },
        variants: { create: { variantCode: `V-${id}`, size: 'M' } },
      },
      include: { variants: true },
    });
    const listing = await prisma.sellerListing.create({
      data: {
        sellerId: seller.id,
        productVariantId: product.variants[0].id,
        sellerSku: `SKU-${id}`,
        mrp: '999.00',
        sellingPrice: price,
        listingStatus: 'ACTIVE',
      },
    });
    const balance = await prisma.inventoryBalance.create({
      data: { sellerListingId: listing.id, warehouseId: warehouse.id, onHand },
    });
    return { listingId: listing.id, balanceId: balance.id };
  };

  const customer = async () => {
    const user = await prisma.user.create({
      data: {
        phone: `9${String(Date.now()).slice(-6)}${String(++counter).padStart(4, '0')}`,
      },
    });
    const address = await prisma.userAddress.create({
      data: {
        userId: user.id,
        name: 'Test Shopper',
        phone: '9000000000',
        addressLine1: 'Test road 2',
        city: 'Jaipur',
        state: 'Rajasthan',
        stateCode: '08',
        pincode: '302001',
      },
    });
    return { userId: user.id, addressId: address.id };
  };
  const customers = (n) => Promise.all(Array.from({ length: n }, customer));

  /** Looks at the checkout and answers a function that places exactly that order. */
  const ready = async (who, items, over = {}) => {
    const choices = {
      source: 'BUY_NOW',
      addressId: who.addressId,
      items: items.map(([it, quantity]) => ({
        listingId: it.listingId,
        quantity,
      })),
      deliveryType: 'STANDARD',
      paymentMethod: 'COD',
      ...over,
    };
    const view = await previews.preview(who.userId, choices);
    if (!view.checkoutToken)
      throw new Error(
        `Preview cannot be ordered: ${JSON.stringify(view.issues)}`,
      );
    const body = { ...choices, checkoutToken: view.checkoutToken };
    const place = (key = randomUUID()) =>
      placement.place(who.userId, key, body);
    return Object.assign(place, { who, body, view });
  };

  const newCoupon = async (over = {}) => {
    const row = await coupons.create(actor, {
      code: `C${unique()}`.toUpperCase(),
      title: '₹100 off',
      discountType: 'FIXED',
      discountValue: 100,
      fundedBy: 'PLATFORM',
      startsAt: new Date(Date.now() - 60_000),
      restoreOnCancel: true,
      ...over,
    });
    return row;
  };
  const activate = (row) => coupons.activate(actor, row.id);

  const holdRow = (table, id) => (tx) =>
    tx.$queryRawUnsafe(
      `SELECT id FROM ${table} WHERE id = $1::uuid FOR UPDATE`,
      id,
    );
  const balanceOf = (it) =>
    prisma.inventoryBalance.findUniqueOrThrow({ where: { id: it.balanceId } });
  const movementsOf = (it, movementType) =>
    prisma.inventoryMovement.count({
      where: { inventoryBalanceId: it.balanceId, movementType },
    });
  const budgetOf = (couponId, key) =>
    prisma.couponBudget.findUnique({
      where: { couponId_key: { couponId, key } },
    });
  const spent = (b) =>
    Number(b.reserved) + Number(b.confirmed) - Number(b.reversed);

  // ---------------------------------------------------------------- the races

  const scenarios = {
    'sandbox payment lifecycle': async () =>
      require('./payments.pg.cjs')({
        load, get, prisma, PrepaidGateway, eq, check, codeOf, unique, actor,
        customer, shop, item, ready, newCoupon, activate, balanceOf, budgetOf,
        movementsOf, adminOrders, mine, expiry,
      }),
    'last unit in stock': async (name) => {
      const it = await item(await shop(), 1);
      const jobs = await Promise.all(
        (await customers(8)).map((c) => ready(c, [[it, 1]])),
      );
      const { won, lost } = await together(
        name,
        holdRow('inventory_balances', it.balanceId),
        jobs.map((j) => () => j()),
      );
      eq(`${name}: one order`, won.length, 1);
      eq(
        `${name}: the others are told`,
        [...new Set(lost)],
        ['INSUFFICIENT_STOCK'],
      );
      const b = await balanceOf(it);
      eq(`${name}: reserved`, [b.onHand, b.reserved], [1, 1]);
      eq(`${name}: one movement`, await movementsOf(it, 'ORDER_RESERVED'), 1);
      eq(
        `${name}: nothing else was written`,
        await prisma.orderItem.count({
          where: { sellerListingId: it.listingId },
        }),
        1,
      );
    },

    'last same-day slot': async (name) => {
      const store = await shop({ sameDayOrders: 1 });
      const it = await item(store, 50);
      const people = await customers(6);
      const view = await previews.preview(people[0].userId, {
        source: 'BUY_NOW',
        addressId: people[0].addressId,
        items: [{ listingId: it.listingId, quantity: 1 }],
        deliveryType: 'SAME_DAY',
        paymentMethod: 'COD',
      });
      if (!view.checkoutToken) {
        // After 23:00 in India nothing can arrive on the same day.
        skipped.push(
          `${name} (${view.issues.map((i) => i.reason ?? i.code).join()})`,
        );
        return;
      }
      const jobs = await Promise.all(
        people.map((c) => ready(c, [[it, 1]], { deliveryType: 'SAME_DAY' })),
      );
      // They queue at the stock row: it comes before the slot in the lock order.
      const { won, lost } = await together(
        name,
        holdRow('inventory_balances', it.balanceId),
        jobs.map((j) => () => j()),
      );
      eq(`${name}: one order`, won.length, 1);
      eq(
        `${name}: the others are told`,
        [...new Set(lost)],
        ['WAREHOUSE_CAPACITY_FULL'],
      );
      const day = await prisma.nodeCapacity.findMany({
        where: { warehouseId: store.warehouse.id },
      });
      eq(
        `${name}: booked`,
        day.map((d) => [d.maxOrders, d.bookedOrders]),
        [[1, 1]],
      );
      eq(
        `${name}: stock of the others went back`,
        (await balanceOf(it)).reserved,
        1,
      );

      const order = await prisma.order.findUniqueOrThrow({
        where: { id: won[0].orderId },
      });
      await mine.cancel(order.userId, order.id, {});
      const [after] = await prisma.nodeCapacity.findMany({
        where: { warehouseId: store.warehouse.id },
      });
      eq(`${name}: free again after cancelling`, after.bookedOrders, 0);
    },

    'last use of a coupon': async (name) => {
      const it = await item(await shop(), 50);
      const coupon = await newCoupon({ usageLimit: 1 });
      await activate(coupon);
      const jobs = await Promise.all(
        (await customers(8)).map((c) =>
          ready(c, [[it, 1]], { couponCode: coupon.code }),
        ),
      );
      const { won, lost } = await together(
        name,
        holdRow('coupons', coupon.id),
        jobs.map((j) => () => j()),
      );
      eq(`${name}: one order`, won.length, 1);
      eq(
        `${name}: the others are told`,
        [...new Set(lost)],
        ['COUPON_NOT_APPLICABLE'],
      );
      eq(`${name}: used once`, (await coupons.detail(coupon.id)).usedCount, 1);
      eq(
        `${name}: one redemption`,
        await prisma.couponRedemption.count({ where: { couponId: coupon.id } }),
        1,
      );
      eq(
        `${name}: no stock kept for the others`,
        (await balanceOf(it)).reserved,
        1,
      );
    },

    'campaign, daily and Ad2Ship budget': async (name) => {
      for (const [limit, key] of [
        ['totalBudget', 'TOTAL'],
        ['dailyBudget', null],
        ['platformBudget', 'FUNDER:PLATFORM'],
      ]) {
        const it = await item(await shop(), 50);
        const coupon = await newCoupon({ [limit]: 250 }); // room for two discounts of ₹100
        await activate(coupon);
        const jobs = await Promise.all(
          (await customers(6)).map((c) =>
            ready(c, [[it, 1]], { couponCode: coupon.code }),
          ),
        );
        const { won, lost } = await together(
          `${name} ${limit}`,
          holdRow('coupons', coupon.id),
          jobs.map((j) => () => j()),
        );
        eq(
          `${name} ${limit}: two orders`,
          [won.length, [...new Set(lost)]],
          [2, ['COUPON_NOT_APPLICABLE']],
        );
        const budget = key
          ? await budgetOf(coupon.id, key)
          : await prisma.couponBudget.findFirst({
              where: { couponId: coupon.id, kind: 'DAILY' },
            });
        eq(`${name} ${limit}: spent`, spent(budget), 200);
        eq(
          `${name} ${limit}: alerts`,
          (
            await prisma.couponBudgetAlert.findMany({
              where: { budgetId: budget.id },
              orderBy: { percent: 'asc' },
            })
          ).map((a) => a.percent),
          [50, 75],
        );
      }
    },

    "a seller's commitment": async (name) => {
      const [a, b] = [await shop(), await shop()];
      const [itemA, itemB] = [await item(a, 50), await item(b, 50)];
      const coupon = await newCoupon({
        fundedBy: 'SHARED',
        sellerSharePercent: 50,
        sellerIds: [a.seller.id, b.seller.id],
      });
      for (const [store, most] of [
        [a, 100],
        [b, 1000],
      ]) {
        const invited = await prisma.couponAgreement.findFirstOrThrow({
          where: {
            couponId: coupon.id,
            sellerId: store.seller.id,
            status: 'INVITED',
          },
        });
        await agreements.accept(store.seller.id, store.user.id, invited.id, {
          maxCommitment: most,
          termsHash: invited.termsHash,
        });
      }
      await activate(coupon);
      // Only items of seller A: ₹50 of each discount is A's, so ₹100 are enough for two orders.
      const jobs = await Promise.all(
        (await customers(6)).map((c) =>
          ready(c, [[itemA, 1]], { couponCode: coupon.code }),
        ),
      );
      const { won, lost } = await together(
        name,
        holdRow('coupons', coupon.id),
        jobs.map((j) => () => j()),
      );
      eq(
        `${name}: two orders`,
        [won.length, [...new Set(lost)]],
        [2, ['COUPON_NOT_APPLICABLE']],
      );
      eq(
        `${name}: never above it`,
        spent(await budgetOf(coupon.id, `SELLER:${a.seller.id}`)),
        100,
      );
      eq(
        `${name}: Ad2Ship paid its half`,
        spent(await budgetOf(coupon.id, 'FUNDER:PLATFORM')),
        100,
      );

      // A is exhausted: its items leave the campaign, B's still get the whole discount.
      const order = await ready(
        (await customers(1))[0],
        [
          [itemA, 1],
          [itemB, 1],
        ],
        { couponCode: coupon.code },
      );
      eq(
        `${name}: only B's item still gets it`,
        order.view.items
          .map((i) => [i.listingId === itemB.listingId, i.couponDiscount])
          .sort(),
        [
          [false, 0],
          [true, 100],
        ],
      );
      const placed = await order();
      const contributions = await prisma.orderDiscountContribution.findMany({
        where: { allocation: { orderId: placed.orderId } },
      });
      eq(
        `${name}: A pays nothing for it`,
        contributions
          .map((c) => [
            c.funderType,
            c.sellerId === b.seller.id,
            Number(c.amount),
          ])
          .sort(),
        [
          ['PLATFORM', false, 50],
          ['SELLER', true, 50],
        ],
      );

      const report = await reports.seller(a.seller.id, {});
      eq(
        `${name}: A's report`,
        report.data.map((r) => [
          r.code,
          r.orders,
          r.sellerFunded,
          r.platformFunded,
          r.netSellerFunded,
        ]),
        [[coupon.code, 2, 100, 100, 100]],
      );
    },

    'the same order sent ten times': async (name) => {
      const it = await item(await shop(), 50);
      const coupon = await newCoupon();
      await activate(coupon);
      const place = await ready((await customers(1))[0], [[it, 2]], {
        couponCode: coupon.code,
      });
      const key = randomUUID();
      const hold = (tx) => tx.$queryRaw`
        SELECT id FROM users WHERE id = ${place.who.userId}::uuid FOR NO KEY UPDATE`;
      const { won, lost } = await together(
        name,
        hold,
        Array.from({ length: 10 }, () => () => place(key)),
      );
      eq(`${name}: everyone gets the answer`, [won.length, lost], [10, []]);
      eq(`${name}: one order`, new Set(won.map((w) => w.orderId)).size, 1);
      eq(
        `${name}: in the database too`,
        await prisma.order.count({ where: { userId: place.who.userId } }),
        1,
      );
      eq(`${name}: stock once`, (await balanceOf(it)).reserved, 2);
      eq(
        `${name}: coupon once`,
        (await coupons.detail(coupon.id)).usedCount,
        1,
      );
      check(
        `${name}: again later`,
        (await place(key)).orderId === won[0].orderId,
      );

      const other = await ready(place.who, [[it, 1]]);
      const reused = await placement
        .place(place.who.userId, key, other.body)
        .then(() => 'placed', codeOf);
      eq(
        `${name}: the key cannot carry another order`,
        reused,
        'IDEMPOTENCY_CONFLICT',
      );
    },

    'one preview, different keys': async (name) => {
      const it = await item(await shop(), 50);
      const place = await ready((await customers(1))[0], [[it, 1]]);
      const hold = (tx) => tx.$queryRaw`
        SELECT id FROM users WHERE id = ${place.who.userId}::uuid FOR NO KEY UPDATE`;
      const { won, lost } = await together(
        name,
        hold,
        Array.from({ length: 5 }, () => () => place()),
      );
      eq(
        `${name}: one order`,
        [won.length, [...new Set(lost)]],
        [1, ['CHECKOUT_ALREADY_USED']],
      );
      eq(`${name}: stock once`, (await balanceOf(it)).reserved, 1);
    },

    'once per customer': async (name) => {
      const it = await item(await shop(), 50);
      const coupon = await newCoupon({ usageLimitPerCustomer: 1 });
      await activate(coupon);
      const [who] = await customers(1);
      const jobs = [];
      for (let i = 0; i < 4; i++)
        jobs.push(await ready(who, [[it, i + 1]], { couponCode: coupon.code }));
      const hold = (tx) => tx.$queryRaw`
        SELECT id FROM users WHERE id = ${who.userId}::uuid FOR NO KEY UPDATE`;
      const { won, lost } = await together(
        name,
        hold,
        jobs.map((j) => () => j()),
      );
      eq(
        `${name}: one of four different orders`,
        [won.length, [...new Set(lost)]],
        [1, ['COUPON_NOT_APPLICABLE']],
      );
    },

    'concurrent first order with different coupons': async (name) => {
      const it = await item(await shop(), 5);
      const who = await customer();
      const jobs = [];
      for (let i = 0; i < 3; i++) {
        const coupon = await newCoupon({ firstOrderOnly: true });
        await activate(coupon);
        jobs.push(await ready(who, [[it, 1]], { couponCode: coupon.code }));
      }
      const hold = (tx) => tx.$queryRaw`
        SELECT id FROM users WHERE id = ${who.userId}::uuid FOR NO KEY UPDATE`;
      const { won, lost } = await together(
        name,
        hold,
        jobs.map((j) => () => j()),
      );
      eq(
        name,
        [won.length, lost],
        [1, ['COUPON_NOT_APPLICABLE', 'COUPON_NOT_APPLICABLE']],
      );
      eq(
        name + ' redeemed once',
        await prisma.couponRedemption.count({ where: { userId: who.userId } }),
        1,
      );
    },

    'customer and admin cancel together': async (name) => {
      const it = await item(await shop(), 50);
      const coupon = await newCoupon({ totalBudget: 1000 });
      await activate(coupon);
      const place = await ready((await customers(1))[0], [[it, 2]], {
        couponCode: coupon.code,
      });
      const { orderId } = await place();
      const { won, lost } = await together(name, holdRow('orders', orderId), [
        () =>
          mine.cancel(place.who.userId, orderId, { reason: 'Changed my mind' }),
        () => adminOrders.cancel(actor, orderId, { reason: 'Asked by phone' }),
        () => mine.cancel(place.who.userId, orderId, {}),
      ]);
      eq(`${name}: one of them did it`, won.length, 1);
      check(
        `${name}: the others are told`,
        lost.every((c) => /^(ORDER|STATUS|FULFILLMENT)_/.test(c)),
        lost,
      );
      eq(
        `${name}: stock back once`,
        [
          (await balanceOf(it)).reserved,
          await movementsOf(it, 'ORDER_RELEASED'),
        ],
        [0, 1],
      );
      eq(
        `${name}: coupon back once`,
        (await coupons.detail(coupon.id)).usedCount,
        0,
      );
      eq(`${name}: budget back`, spent(await budgetOf(coupon.id, 'TOTAL')), 0);
      eq(
        `${name}: one event`,
        await prisma.orderEvent.count({
          where: { orderId, eventType: 'ORDER_CANCELLED' },
        }),
        1,
      );
    },

    'partial cancellation keeps the other shipment, paise and coupon': async (
      name,
    ) => {
      const a = await item(await shop(), 5, '499.99'),
        b = await item(await shop(), 5, '899.00');
      const c = await newCoupon({
        discountValue: 100.01,
        totalBudget: 1000,
        dailyBudget: 200,
      });
      await activate(c);
      const who = await customer();
      const order = await (
        await ready(
          who,
          [
            [a, 2],
            [b, 1],
          ],
          { couponCode: c.code },
        )
      )();
      const before = await prisma.order.findUniqueOrThrow({
        where: { id: order.orderId },
      });
      const line = await prisma.orderItem.findFirstOrThrow({
        where: { orderId: order.orderId, sellerListingId: b.listingId },
      });
      const part = await prisma.fulfillmentOrder.findUniqueOrThrow({
        where: { id: line.fulfillmentOrderId },
      });
      await mine.cancelPart(who.userId, order.orderId, part.id, {});
      const after = await prisma.order.findUniqueOrThrow({
        where: { id: order.orderId },
        include: { couponRedemption: true },
      });
      eq(
        name + ' kept total',
        after.grandTotal.toString(),
        before.grandTotal.toString(),
      );
      eq(
        name + ' remaining payable',
        after.payableTotal.toFixed(2),
        before.grandTotal.minus(part.payableTotal).toFixed(2),
      );
      eq(
        name + ' discount only on cancelled line',
        after.couponRedemption.reversedAmount.toFixed(2),
        line.discountAmount.toFixed(2),
      );
      eq(name + ' one redemption', after.couponRedemption.status, 'REDEEMED');
      eq(
        name + ' budget net',
        Math.round(spent(await budgetOf(c.id, 'TOTAL')) * 100),
        10001 - Math.round(Number(line.discountAmount) * 100),
      );
      eq(
        name + ' reservations',
        [(await balanceOf(a)).reserved, (await balanceOf(b)).reserved],
        [2, 0],
      );
    },
    'two parts cancelled together': async (name) => {
      const [a, b] = [await item(await shop(), 5), await item(await shop(), 5)];
      const coupon = await newCoupon();
      await activate(coupon);
      const place = await ready(
        (await customers(1))[0],
        [
          [a, 1],
          [b, 1],
        ],
        { couponCode: coupon.code },
      );
      const { orderId, fulfillments } = await place();
      const { won, lost } = await together(
        name,
        holdRow('orders', orderId),
        fulfillments.map(
          (f) => () => mine.cancelPart(place.who.userId, orderId, f.id, {}),
        ),
      );
      eq(`${name}: both`, [won.length, lost], [2, []]);
      const order = await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { couponRedemption: true },
      });
      eq(
        `${name}: the order is cancelled, nothing to pay`,
        [order.status, Number(order.payableTotal)],
        ['CANCELLED', 0],
      );
      eq(
        `${name}: the whole discount is back`,
        [
          Number(order.couponRedemption.reversedAmount),
          order.couponRedemption.status,
        ],
        [100, 'RELEASED'],
      );
      eq(
        `${name}: stock back`,
        [(await balanceOf(a)).reserved, (await balanceOf(b)).reserved],
        [0, 0],
      );
    },

    'expiry against cancelling': async (name) => {
      const it = await item(await shop(), 50);
      const coupon = await newCoupon({ totalBudget: 5000 });
      await activate(coupon);
      const people = await customers(12);
      const orders = [];
      for (const who of people) {
        const place = await ready(who, [[it, 1]], {
          couponCode: coupon.code,
          paymentMethod: 'PREPAID',
        });
        orders.push({ who, ...(await place()) });
      }
      const budget = await budgetOf(coupon.id, 'TOTAL');
      eq(
        `${name}: held, not spent`,
        [Number(budget.reserved), Number(budget.confirmed)],
        [1200, 0],
      );
      const later = new Date(Date.now() + 60 * 60_000);
      // Two servers run the expiry while every customer presses cancel.
      const results = await Promise.allSettled([
        expiry.expireDue(later),
        expiry.expireDue(later),
        ...orders.map((o) => mine.cancel(o.who.userId, o.orderId, {})),
      ]);
      await expiry.expireDue(later); // what a cancelling customer held was skipped, not lost
      const rows = await prisma.order.findMany({
        where: { id: { in: orders.map((o) => o.orderId) } },
      });
      check(
        `${name}: all cancelled`,
        rows.every((o) => o.status === 'CANCELLED'),
        split(results).lost,
      );
      eq(
        `${name}: stock back once each`,
        [
          (await balanceOf(it)).reserved,
          await movementsOf(it, 'ORDER_RELEASED'),
        ],
        [0, 12],
      );
      eq(
        `${name}: coupon uses back`,
        (await coupons.detail(coupon.id)).usedCount,
        0,
      );
      const after = await budgetOf(coupon.id, 'TOTAL');
      eq(
        `${name}: budget never touched`,
        [after.reserved, after.confirmed, after.reversed].map(Number),
        [0, 0, 0],
      );
    },

    'opposite item order': async (name) => {
      const store = await shop();
      const [a, b] = [await item(store, 100), await item(store, 100)];
      const people = await customers(20);
      const jobs = await Promise.all(
        people.map((c, i) =>
          ready(
            c,
            i % 2
              ? [
                  [a, 1],
                  [b, 1],
                ]
              : [
                  [b, 1],
                  [a, 1],
                ],
          ),
        ),
      );
      const { won, lost } = split(
        await Promise.allSettled(jobs.map((j) => j())),
      );
      eq(`${name}: all twenty`, [won.length, lost], [20, []]);
      eq(
        `${name}: stock`,
        [(await balanceOf(a)).reserved, (await balanceOf(b)).reserved],
        [20, 20],
      );
    },

    'a failure after everything was reserved': async (name) => {
      const store = await shop({ sameDayOrders: 5 });
      const it = await item(store, 5);
      const coupon = await newCoupon({ totalBudget: 1000 });
      await activate(coupon);
      const place = await ready((await customers(1))[0], [[it, 1]], {
        couponCode: coupon.code,
      });
      const key = randomUUID();
      const real = placement.prisma;
      placement.prisma = new Proxy(real, {
        get: (t, k) =>
          k === '$transaction'
            ? (work, options) =>
                t.$transaction(async (tx) => {
                  await work(tx);
                  throw new Error('BROKEN');
                }, options)
            : t[k],
      });
      const answer = await place(key).then(() => 'placed', codeOf);
      placement.prisma = real;
      eq(`${name}: it failed`, answer, 'BROKEN');
      eq(
        `${name}: no order`,
        await prisma.order.count({ where: { userId: place.who.userId } }),
        0,
      );
      eq(
        `${name}: no stock, use or budget kept`,
        [
          (await balanceOf(it)).reserved,
          (await coupons.detail(coupon.id)).usedCount,
          await budgetOf(coupon.id, 'TOTAL').then((b) => (b ? spent(b) : 0)),
          await prisma.orderIdempotencyKey.count({
            where: { userId: place.who.userId },
          }),
        ],
        [0, 0, 0, 0],
      );
      check(
        `${name}: the same key works afterwards`,
        !!(await place(key)).orderId,
      );
    },
    'seller and admin HTTP workflow, rewards and returns': async (name) => {
      const { JwtService } = require('@nestjs/jwt');
      const { Reflector } = require('@nestjs/core');
      const { ValidationPipe } = require('@nestjs/common');
      const { TransformInterceptor } = load(
        'common/interceptors/transform.interceptor',
      );
      const { HttpExceptionFilter } = load(
        'common/filters/http-exception.filter',
      );
      const { validationExceptionFactory } = load(
        'common/validation/validation-exception.factory',
      );
      const { hashToken } = load('modules/user/auth/auth.service');
      const { AdminReturnsService } = load(
        'modules/admin/orders/returns.service',
      );
      const {
        JWT_ISSUER,
        ADMIN_JWT_AUDIENCE,
        SELLER_JWT_AUDIENCE,
        CUSTOMER_JWT_AUDIENCE,
      } = load('common/auth/jwt.constants');
      const jwt = new JwtService({ secret: process.env.JWT_SECRET });
      const token = (sub, audience) =>
        jwt.sign({ sub }, { issuer: JWT_ISSUER, audience, expiresIn: '10m' });
      const a = await shop(),
        b = await shop();
      const it = await item(a, 20, '499.99');
      const listing = await prisma.sellerListing.findUniqueOrThrow({
        where: { id: it.listingId },
        include: { productVariant: true },
      });
      const same = await prisma.sellerListing.create({
        data: {
          sellerId: b.seller.id,
          productVariantId: listing.productVariantId,
          sellerSku: unique(),
          mrp: 999,
          sellingPrice: 300,
          listingStatus: 'ACTIVE',
          inventory: { create: { warehouseId: b.warehouse.id, onHand: 10 } },
        },
      });
      const collection = await prisma.collection.create({
        data: {
          title: 'Test',
          slug: unique(),
          type: 'MANUAL',
          items: {
            create: {
              productId: listing.productVariant.catalogProductId,
              sortOrder: 1,
            },
          },
        },
      });
      const seller = token(a.user.id, SELLER_JWT_AUDIENCE),
        other = token(b.user.id, SELLER_JWT_AUDIENCE),
        reviewer = token(admin.id, ADMIN_JWT_AUDIENCE);
      await prisma.refreshToken.create({
        data: {
          adminId: admin.id,
          tokenHash: hashToken(reviewer),
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      const app = module.createNestApplication({ logger: false, rawBody: true });
      app.useGlobalPipes(
        new ValidationPipe({
          transform: true,
          whitelist: true,
          exceptionFactory: validationExceptionFactory,
        }),
      );
      app.useGlobalInterceptors(new TransformInterceptor(app.get(Reflector)));
      app.useGlobalFilters(new HttpExceptionFilter());
      await app.listen(0, '127.0.0.1');
      const base = await app.getUrl();
      const { Razorpay } = load('modules/payments/razorpay');
      const gateways = get(PrepaidGateway);
      const original = gateways.get;
      gateways.get = () => new Razorpay('rzp_test_example','fake','synthetic');
      try {
        const body = '{ "payload": {} }';
        const signature = require('node:crypto').createHmac('sha256','synthetic').update(body).digest('hex');
        const postWebhook = async (raw) => (await fetch(base + '/webhooks/payments/razorpay',{
          method:'POST',body:raw,headers:{'Content-Type':'application/json','x-razorpay-signature':signature},
        })).status;
        eq('HTTP signature preserves whitespace',await postWebhook(body),200);
        eq('HTTP signature rejects rewritten bytes',await postWebhook('{"payload":{}}'),401);
      } finally { gateways.get=original; }
      async function call(
        auth,
        route,
        body,
        status = 200,
        method = body ? 'POST' : 'GET',
      ) {
        const res = await fetch(base + route, {
          method,
          headers: {
            Authorization: 'Bearer ' + auth,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        const reply = await res.json();
        if (res.status !== status)
          throw Error(
            method +
              ' ' +
              route +
              ' expected ' +
              status +
              ' got ' +
              res.status +
              ' ' +
              JSON.stringify(reply).slice(0, 440),
          );
        check(method + ' ' + route, true);
        return reply.data;
      }
      const path = '/seller/coupons';
      await call(seller, path, undefined, 403);
      const permission = await prisma.sellerPermission.upsert({
        where: { code: 'coupons.manage' },
        create: { code: 'coupons.manage', description: 'Checkout test' },
        update: {},
      });
      await prisma.sellerRolePermission.create({
        data: { roleId: sellerRole.id, permissionId: permission.id },
      });
      const draft = {
        code: 'S' + unique(),
        title: 'Rewards',
        discountType: 'BUY_X_GET_Y',
        discountValue: 100,
        buyQuantity: 1,
        rewardQuantity: 1,
        repeatLimit: 1,
        totalBudget: 2000,
        dailyBudget: 1000,
        startsAt: new Date(Date.now() - 60000),
        targetMode: 'SELECTED',
        listingIds: [it.listingId],
        productIds: [listing.productVariant.catalogProductId],
        variantIds: [listing.productVariantId],
        collectionIds: [collection.id],
        brandIds: [brand.id],
        categoryIds: [master.id],
        restoreOnCancel: true,
      };
      await call(seller, path, { ...draft, listingIds: [same.id] }, 400);
      await call(seller, path, { ...draft, listingIds: [] }, 400);
      const c = await call(
        seller,
        path,
        { ...draft, fundedBy: 'PLATFORM', sellerIds: [b.seller.id] },
        201,
      );
      eq(
        name + ' seller only',
        [c.fundedBy, c.ownerSellerId, c.status],
        ['SELLER', a.seller.id, 'DRAFT'],
      );
      const url = path + '/' + c.id,
        adminUrl = '/admin/coupons/' + c.id;
      const v = { version: 1 },
        submit = { ...v, maxCommitment: 2000 },
        reason = { ...v, reason: 'Review fixture' };
      const items = { items: [{ listingId: it.listingId, quantity: 3 }] };
      await call(other, url, undefined, 404);
      await call(other, url + '/report', undefined, 404);
      await call(other, url + '/preview', items, 404);
      await call(other, url, { ...v, title: 'other' }, 404, 'PATCH');
      for (const action of ['submit', 'pause', 'resume', 'archive'])
        await call(other, url + '/' + action, submit, 404);
      await call(
        seller,
        url + '/preview',
        { items: [{ listingId: same.id, quantity: 2 }] },
        400,
      );
      eq(
        name + ' draft preview',
        (await call(seller, url + '/preview', items)).discount,
        499.99,
      );
      await call(
        seller,
        url + '/submit',
        { ...submit, maxCommitment: 2500 },
        409,
      );
      eq(
        name + ' manual review',
        (await call(seller, url + '/submit', submit)).review,
        'PENDING_REVIEW',
      );
      await call(reviewer, adminUrl + '/approve', reason, 403);
      for (const code of ['coupon.review', 'coupon.manage', 'coupon.read']) {
        const p = await prisma.adminPermission.upsert({
          where: { code },
          create: { code, description: 'Checkout test' },
          update: {},
        });
        await prisma.adminRolePermission.create({
          data: { roleId: role.id, permissionId: p.id },
        });
      }
      await call(reviewer, adminUrl + '/activate', {}, 409);
      await call(reviewer, adminUrl + '/reject', reason);
      const next = await call(
        seller,
        url,
        { ...v, title: 'Updated' },
        200,
        'PATCH',
      );
      eq(name + ' fresh review', [next.version, next.review], [2, 'DRAFT']);
      await call(seller, url + '/submit', submit, 409);
      await call(seller, url + '/submit', { ...submit, version: 2 });
      await call(reviewer, adminUrl + '/approve', reason, 409);
      reason.version = 2;
      await call(reviewer, adminUrl + '/approve', reason);
      await call(reviewer, adminUrl + '/suspend', reason);
      await call(seller, url + '/resume', { version: 2 }, 409);
      await call(seller, url, { version: 2, title: 'Reset' }, 409, 'PATCH');
      await call(reviewer, adminUrl + '/approve', reason);
      await call(seller, url + '/pause', { version: 2 });
      await call(seller, url + '/resume', { version: 2 });
      eq(
        name + ' listed',
        (await call(seller, path)).coupons[0].status,
        'ACTIVE',
      );
      const who = await customer();
      const shopper = token(who.userId, CUSTOMER_JWT_AUDIENCE);
      await prisma.refreshToken.create({
        data: {
          userId: who.userId,
          tokenHash: hashToken(shopper),
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      await prisma.cart.create({
        data: {
          userId: who.userId,
          items: { create: { sellerListingId: it.listingId, quantity: 3 } },
        },
      });
      const cart = '/user/cart/coupon';
      eq(
        name + ' customer reward',
        (await call(shopper, cart, { code: c.code })).coupon.discount,
        499.99,
      );
      await call(shopper, cart, { code: 'N' + unique() }, 400);
      eq(
        name + ' bad replacement preserves choice',
        (await call(shopper, cart)).coupon.code,
        c.code,
      );
      const replacement = await newCoupon({ discountValue: 20 });
      await activate(replacement);
      await call(shopper, cart, { code: replacement.code });
      eq(
        name + ' cart always has one code',
        (await call(shopper, cart)).coupon.code,
        replacement.code,
      );
      await call(shopper, cart, undefined, 200, 'DELETE');
      eq(name + ' removed', (await call(shopper, cart)).coupon, null);
      const order = await (
        await ready(
          who,
          [
            [it, 3],
            [{ listingId: same.id }, 2],
          ],
          { couponCode: c.code },
        )
      )();
      const rows = await prisma.orderItem.findMany({
        where: { orderId: order.orderId },
        include: { discountAllocations: true },
      });
      const own = rows.find((r) => r.sellerId === a.seller.id);
      eq(
        name + ' other seller unaffected',
        Number(rows.find((r) => r.sellerId === b.seller.id).discountAmount),
        0,
      );
      eq(
        name + ' reward snapshot',
        own.discountAllocations[0].unitAmounts,
        [49999, 0, 0],
      );
      eq(
        name + ' day budget',
        spent(
          await budgetOf(
            c.id,
            'DAILY:' +
              new Date(Date.now() + 19800000).toISOString().slice(0, 10),
          ),
        ),
        499.99,
      );
      eq(
        name + ' report',
        (await call(seller, url + '/report')).sellerFunded,
        499.99,
      );
      await call(seller, url + '/archive', { version: 2 });
      await prisma.order.update({
        where: { id: order.orderId },
        data: { paymentStatus: 'COD_COLLECTED', status: 'COMPLETED' },
      });
      await prisma.orderItem.update({
        where: { id: own.id },
        data: { status: 'RETURN_REQUESTED' },
      });
      const ret = await prisma.returnRequest.create({
        data: {
          returnNumber: unique(),
          orderItemId: own.id,
          userId: who.userId,
          sellerId: a.seller.id,
          type: 'RETURN',
          quantity: 2,
          reasonCode: 'OTHER',
          status: 'PICKED_UP',
        },
      });
      const qc = () =>
        get(AdminReturnsService).qualityCheck(actor, ret.id, {
          result: 'PASSED',
        });
      const results = split(await Promise.allSettled([qc(), qc()]));
      eq(
        name + ' repeated refund event',
        [results.won.length, results.lost.length],
        [1, 1],
      );
      eq(
        name + ' refund only one paid unit',
        (
          await prisma.refund.findMany({ where: { returnRequestId: ret.id } })
        ).map((r) => Number(r.amount)),
        [499.99],
      );
      eq(
        name + ' reward reversed once',
        (await call(seller, url + '/report')).reversedSellerFunded,
        499.99,
      );
      eq(name + ' budget restored', spent(await budgetOf(c.id, 'TOTAL')), 0);
      check(
        name + ' both agreements preserved',
        (await prisma.couponAgreement.count({ where: { couponId: c.id } })) ===
          2,
      );
      check(
        name + ' audit',
        (await prisma.adminAuditLog.count({ where: { entityId: c.id } })) === 4,
      );
      await call(reviewer, '/admin/coupon-reports?couponId=' + c.id);
      await call(shopper, '/user/orders/' + order.orderId);
      await call(shopper, '/user/orders');
      await call(seller, path + '/targets?kind=LISTING');
      await call(seller, path + '/targets?kind=COLLECTION');
      process.env.SELLER_COUPON_AUTO_MAX_BUDGET = '2000';
      process.env.SELLER_COUPON_AUTO_MAX_DISCOUNT = '100';
      try {
        const auto = await call(
          seller,
          path,
          { ...draft, code: 'U' + unique(), maxDiscount: 100 },
          201,
        );
        const autoPath = path + '/' + auto.id;
        eq(
          name + ' auto-approval within limits',
          (await call(seller, autoPath + '/submit', submit)).review,
          'APPROVED',
        );
        const edited = await call(
          seller,
          autoPath,
          { version: 1, maxDiscount: 100.01 },
          200,
          'PATCH',
        );
        eq(
          name + ' material edit turns off',
          [edited.review, edited.isActive],
          ['DRAFT', false],
        );
        eq(
          name + ' outside auto limit',
          (await call(seller, autoPath + '/submit', { ...submit, version: 2 }))
            .review,
          'PENDING_REVIEW',
        );
        eq(
          name + ' admin cancellation',
          (
            await call(
              reviewer,
              '/admin/coupons/' + auto.id + '/cancel',
              reason,
            )
          ).review,
          'CANCELLED',
        );
      } finally {
        delete process.env.SELLER_COUPON_AUTO_MAX_BUDGET;
        delete process.env.SELLER_COUPON_AUTO_MAX_DISCOUNT;
      }
    },
  };

  for (const [name, run] of Object.entries(scenarios)) {
    const before = failures.length;
    const start = Date.now();
    try {
      await run(name);
    } catch (error) {
      check(`${name}: runs`, false, error?.stack ?? String(error));
    }
    console.log(
      failures.length === before ? 'ok  ' : 'FAIL',
      name,
      `${Date.now() - start} ms`,
    );
  }

  // ------------------------------------------------------- the books add up

  const none = async (name, rows) =>
    check(name, !rows.length, rows.slice(0, 3));
  await none(
    'books: reserved stock is what the movements say, and never more than there is',
    await prisma.$queryRaw`
      SELECT b.id::text, b.reserved, COALESCE(SUM(m.reserved_delta), 0)::int AS moved
      FROM inventory_balances b LEFT JOIN inventory_movements m ON m.inventory_balance_id = b.id
      GROUP BY b.id
      HAVING b.reserved <> COALESCE(SUM(m.reserved_delta), 0) OR b.reserved > b.on_hand OR b.reserved < 0`,
  );
  await none(
    'books: a coupon is used as often as it has open redemptions',
    await prisma.$queryRaw`
      SELECT c.code, c.used_count, COUNT(r.id)::int AS open
      FROM coupons c LEFT JOIN coupon_redemptions r ON r.coupon_id = c.id AND r.status <> 'RELEASED'
      GROUP BY c.id HAVING c.used_count <> COUNT(r.id)`,
  );
  await none(
    "books: the items' discounts add up to the order's",
    await prisma.$queryRaw`
      SELECT r.order_id::text FROM coupon_redemptions r
      LEFT JOIN order_discount_allocations a ON a.order_id = r.order_id
      GROUP BY r.id
      HAVING r.discount_amount <> COALESCE(SUM(a.amount), 0)
          OR r.reversed_amount <> COALESCE(SUM(a.reversed_amount), 0)`,
  );
  await none(
    "books: the funders' parts add up to each discount",
    await prisma.$queryRaw`
      SELECT a.id::text FROM order_discount_allocations a
      LEFT JOIN order_discount_contributions c ON c.allocation_id = a.id
      GROUP BY a.id
      HAVING a.amount <> COALESCE(SUM(c.amount), 0)
          OR a.reversed_amount <> COALESCE(SUM(c.reversed_amount), 0)`,
  );
  await none(
    'books: every campaign budget is what its orders cost',
    await prisma.$queryRaw`
      SELECT b.coupon_id::text, b.reserved + b.confirmed - b.reversed AS budget, SUM(r.discount_amount - r.reversed_amount) AS orders
      FROM coupon_budgets b JOIN coupon_redemptions r ON r.coupon_id = b.coupon_id
      WHERE b.key = 'TOTAL'
      GROUP BY b.id HAVING b.reserved + b.confirmed - b.reversed <> SUM(r.discount_amount - r.reversed_amount)`,
  );
  await none(
    'books: no budget is above its limit',
    await prisma.$queryRaw`
      SELECT key FROM coupon_budgets WHERE reserved + confirmed - reversed > limit_amount`,
  );

  await none(
    'books: order grand totals, item discounts and shipping reconcile',
    await prisma.$queryRaw`
    SELECT o.id FROM orders o JOIN order_items i ON i.order_id=o.id
    GROUP BY o.id HAVING o.grand_total<>SUM(i.line_total)+o.shipping_fee+o.cod_fee
      OR o.discount_total<>SUM(i.discount_amount) OR o.items_total<>SUM(i.unit_selling_price*i.quantity)`,
  );
  await none(
    'books: original and reversed unit allocations match',
    await prisma.$queryRaw`
    SELECT a.id FROM order_discount_allocations a WHERE
    a.amount*100<>(SELECT SUM(n) FROM unnest(a.unit_amounts) n)
    OR a.reversed_amount*100<>COALESCE((SELECT SUM(n) FROM unnest(a.unit_amounts[1:a.reversed_units]) n),0)
    OR EXISTS (SELECT 1 FROM generate_subscripts(a.unit_amounts,1) i WHERE a.unit_amounts[i]<>(SELECT SUM(c.unit_amounts[i]) FROM order_discount_contributions c WHERE c.allocation_id=a.id))`,
  );
  await none(
    'books: every daily budget reconciles',
    await prisma.$queryRaw`
    SELECT b.id FROM coupon_budgets b LEFT JOIN coupon_redemptions r ON r.coupon_id=b.coupon_id
      AND b.key='DAILY:'||to_char(r.budget_day,'YYYY-MM-DD') WHERE b.kind='DAILY'
    GROUP BY b.id HAVING b.reserved+b.confirmed-b.reversed<>COALESCE(SUM(r.discount_amount-r.reversed_amount),0)`,
  );
  // --------------------------------------------------------------- reports

  const all = await reports.coupons({}, 1, 100);
  const days = await reports.days({});
  check(
    'reports: balanced',
    all.totals.isBalanced && all.data.every((r) => r.isBalanced),
    all.totals,
  );
  const [sums] = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS uses, SUM(discount_amount)::float AS gross, SUM(reversed_amount)::float AS reversed
    FROM coupon_redemptions WHERE status = 'REDEEMED' OR released_from = 'REDEEMED'`;
  eq(
    'reports: totals are the confirmed redemptions',
    [all.totals.uses, all.totals.grossDiscount, all.totals.reversed],
    [sums.uses, sums.gross, sums.reversed],
  );
  const cents = (rows, field) =>
    rows.reduce((n, r) => n + Math.round(r[field] * 100), 0) / 100;
  eq(
    'reports: the days add up to the totals',
    cents(days, 'grossDiscount'),
    all.totals.grossDiscount,
  );

  await new Promise((done) => setTimeout(done, 1500)); // the statistics arrive a little later
  eq('no deadlock happened', await deadlocks(), deadlocksBefore);

  await module.close();
  for (const name of skipped) console.log('SKIPPED', name);
  console.log(
    `\n${pass} checks passed, ${failures.length} failed, ${skipped.length} skipped.`,
  );
  process.exit(failures.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
