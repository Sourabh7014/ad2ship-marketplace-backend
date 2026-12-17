// Loaded only by checkout.pg.cjs after it verifies the local test database.
// Exercise real services and row locks with a completely in-memory provider.
const { createHmac } = require('node:crypto');

module.exports = async ({
  load,
  get,
  prisma,
  PrepaidGateway,
  eq,
  check,
  codeOf,
  unique,
  actor,
  customer,
  shop,
  item,
  ready,
  newCoupon,
  activate,
  balanceOf,
  budgetOf,
  movementsOf,
  adminOrders,
  mine,
  expiry,
}) => {
  const { PaymentService } = load('modules/payments/payment.service');
  const { GatewayRefundService } = load('modules/payments/refund.service');
  const { AdminRefundsService } = load('modules/admin/orders/refunds.service');
  const { Razorpay } = load('modules/payments/razorpay');
  const service = get(PaymentService);
  const finance = get(AdminRefundsService);
  const refunds = get(GatewayRefundService);
  const gateways = get(PrepaidGateway);
  const provider = new Razorpay(
    'rzp_test_synthetic',
    'test-secret',
    'test-hook',
  );
  const saved = [gateways.active, gateways.get];
  gateways.active = gateways.get = () => provider;
  const fetchBefore = global.fetch;
  const rows = new Map();
  const issued = new Map();
  let timeout = false,
    refundTimeout = false,
    refundDone = false;
  global.fetch = async (address, options) => {
    const path = new URL(address).pathname.slice(4);
    const body = options.body && JSON.parse(options.body);
    const reply = (value) => ({ ok: true, json: async () => value });
    if (path === 'orders') {
      if (timeout) throw new Error('synthetic timeout');
      const id = 'order_' + unique();
      rows.set(id, []);
      return reply({ ...body, id, status: 'created' });
    }
    if (/^orders\/.+\/payments$/.test(path))
      return reply({ items: rows.get(path.split('/')[1]) });
    if (path.startsWith('payments/')) {
      const key = options.headers['X-Refund-Idempotency'];
      const id = 'rfnd_' + key;
      if (!issued.has(id))
        issued.set(id, {
          ...body,
          id,
          payment_id: path.split('/')[1],
          currency: 'INR',
          status: 'pending',
        });
      if (refundTimeout) throw new Error('synthetic timeout after acceptance');
      return reply(issued.get(id));
    }
    if (path.startsWith('refunds/')) {
      const data = issued.get(path.split('/')[1]);
      return reply({ ...data, status: refundDone ? 'processed' : 'pending' });
    }
    throw new Error('Unexpected test call');
  };
  const setup = async (cart = false) => {
    const who = await customer();
    const it = await item(await shop(), 20);
    const coupon = await newCoupon({ totalBudget: 1000, dailyBudget: 500 });
    await activate(coupon);
    const choices = {
      couponCode: coupon.code,
      paymentMethod: 'PREPAID',
      deliveryType: 'SAME_DAY',
    };
    let line;
    if (cart) {
      const other = await item(await shop(), 10);
      const basket = await prisma.cart.create({
        data: {
          userId: who.userId,
          items: {
            create: [
              { sellerListingId: it.listingId, quantity: 2 },
              { sellerListingId: other.listingId, quantity: 1 },
            ],
          },
        },
        include: { items: true },
      });
      line = basket.items.find((i) => i.sellerListingId === it.listingId);
      Object.assign(choices, {
        source: 'CART',
        cartItemIds: [line.id],
        items: undefined,
      });
    }
    const place = await ready(who, [[it, 2]], choices);
    const order = await place();
    const args = [order.orderId, who.userId];
    const state = () => service.status(...args);
    const events = (eventType) =>
      prisma.orderEvent.count({ where: { orderId: order.orderId, eventType } });
    const slot = () =>
      prisma.fulfillmentCapacityReservation.findUniqueOrThrow({
        where: { fulfillmentOrderId: order.fulfillments[0].id },
      });
    return { args, line, order, it, coupon, state, events, slot };
  };
  const sign = (secret, value) =>
    createHmac('sha256', secret).update(value).digest('hex');
  const payment = (session, status = 'captured') => ({
    id: 'pay_' + unique(),
    order_id: session.gatewayOrderId,
    currency: 'INR',
    amount: session.amountPaise,
    status,
    captured: status === 'captured',
    method: 'upi',
  });
  const send = (data) => {
    const raw = Buffer.from(
      JSON.stringify({ payload: { payment: { entity: data } } }, null, 2),
    );
    return service.webhook('RAZORPAY', raw, sign('test-hook', raw));
  };
  const expectError = async (name, job, expected) =>
    eq(name, await job.then(() => null, codeOf), expected);
  try {
    const a = await setup(true);
    await expectError(
      'payment requires ownership',
      service.start(a.args[0], (await customer()).userId),
      'ORDER_NOT_FOUND',
    );
    timeout = true;
    await expectError(
      'gateway timeout',
      service.start(...a.args),
      'PAYMENT_UNAVAILABLE',
    );
    timeout = false;
    const s = await service.start(...a.args, true);
    eq(
      'resume does not create another payment',
      (await service.start(...a.args)).attemptId,
      s.attemptId,
    );
    eq(
      'charge from order',
      s.amountPaise,
      Math.round(a.order.grandTotal * 100),
    );
    const capture = payment(s);
    const proof = {
      attemptId: s.attemptId,
      paymentId: capture.id,
      signature: sign('test-secret', capture.order_id + '|' + capture.id),
    };
    await expectError(
      'bad client signature',
      service.verify(...a.args, { ...proof, signature: 'fake' }),
      'PAYMENT_SIGNATURE_INVALID',
    );
    rows.set(s.gatewayOrderId, [{ ...capture, amount: capture.amount - 1 }]);
    await expectError(
      'amount mismatch',
      send(capture),
      'PAYMENT_VERIFICATION_FAILED',
    );
    rows.set(s.gatewayOrderId, [
      { ...capture, status: 'authorized', captured: false },
    ]);
    await service.verify(...a.args, proof);
    eq(
      'authorization alone is not paid',
      (await a.state()).status,
      'PENDING_PAYMENT',
    );
    await prisma.cartItem.update({
      where: { id: a.line.id },
      data: { quantity: 5 },
    });
    rows.set(s.gatewayOrderId, [capture]);
    await Promise.all([
      send(capture),
      send(capture),
      service.verify(...a.args, proof),
    ]);
    await send(capture);
    eq('one confirmation', await a.events('PAYMENT_CONFIRMED'), 1);
    eq(
      'one delivery stored',
      await prisma.gatewayNotification.count({ where: { orderId: s.orderId } }),
      1,
    );
    eq('paid order', (await a.state()).paymentStatus, 'PAID');
    eq(
      'only purchased units removed',
      (await prisma.cartItem.findMany({ where: { cartId: a.line.cartId } }))
        .map((i) => i.quantity)
        .sort(),
      [1, 3],
    );
    eq(
      'same-day capacity and stock retained',
      [(await a.slot()).releasedAt, (await balanceOf(a.it)).reserved],
      [null, 2],
    );
    const budgets = await prisma.couponBudget.findMany({
      where: { couponId: a.coupon.id },
    });
    check(
      'coupon total, daily and funder confirmed once',
      budgets.length === 3 &&
        budgets.every(
          (b) => Number(b.reserved) === 0 && Number(b.confirmed) === 100,
        ),
    );
    eq(
      'redemption confirmed',
      (
        await prisma.couponRedemption.findUnique({
          where: { orderId: s.orderId },
        })
      ).status,
      'REDEEMED',
    );
    const failure = payment(s, 'failed');
    rows.set(s.gatewayOrderId, [failure]);
    await send(failure);
    eq(
      'failure after success is ignored',
      (await a.state()).paymentStatus,
      'PAID',
    );
    const { data: r } = await adminOrders.createRefund(actor, s.orderId, {
      amount: 123.45,
      reason: 'Synthetic partial refund',
    });
    await expectError(
      'approval required',
      refunds.sync(r.id),
      'PAYMENT_NOT_OPEN',
    );
    await finance.approve(actor, r.id);
    await expectError(
      'manual bypass blocked',
      finance.markProcessed(actor, r.id, {}),
      'GATEWAY_REFUND_MANAGED',
    );
    refundTimeout = true;
    await expectError(
      'uncertain refund',
      refunds.sync(r.id),
      'PAYMENT_UNAVAILABLE',
    );
    refundTimeout = false;
    await refunds.sync(r.id);
    eq('retry uses same refund key', issued.size, 1);
    eq('refund amount in paise', [...issued.values()][0].amount, 12345);
    refundDone = true;
    const refundRaw = Buffer.from(
      JSON.stringify({
        payload: { refund: { entity: [...issued.values()][0] } },
      }),
    );
    const refundHook = () =>
      service.webhook('RAZORPAY', refundRaw, sign('test-hook', refundRaw));
    await Promise.all([refundHook(), refundHook(), refunds.sync(r.id)]);
    eq('partial refund', (await a.state()).paymentStatus, 'PARTIALLY_REFUNDED');
    eq('one processed event', await a.events('REFUND_PROCESSED'), 1);
    await mine.cancel(a.args[1], s.orderId, {});
    const rest = await prisma.refund.findFirstOrThrow({
      where: { orderId: s.orderId, status: 'PENDING' },
    });
    eq(
      'only remainder on cancellation',
      Math.round(Number(rest.amount) * 100),
      s.amountPaise - 12345,
    );
    await finance.approve(actor, rest.id);
    await refunds.sync(rest.id);
    await refunds.sync(rest.id);
    eq('full refund', (await a.state()).paymentStatus, 'REFUNDED');

    const b = await setup();
    const first = await service.start(...b.args);
    const fail = payment(first, 'failed');
    rows.set(first.gatewayOrderId, [fail]);
    await send(fail);
    const retry = await service.start(...b.args, true);
    check('new retry', retry.attemptId !== first.attemptId);
    await send({ ...fail, reason: 'old failure' });
    eq('pending retry keeps hold', (await balanceOf(b.it)).reserved, 2);
    const paid = payment(retry);
    rows.set(retry.gatewayOrderId, [paid]);
    await service.reconcile(b.args[0]);
    const duplicate = payment(first);
    rows.set(first.gatewayOrderId, [duplicate]);
    await Promise.all([send(duplicate), send(duplicate)]);
    eq('second capture flagged', await b.events('DUPLICATE_CAPTURE'), 1);
    eq(
      'excess refund queued',
      await prisma.refund.count({
        where: { orderId: first.orderId, excess: true, status: 'PENDING' },
      }),
      1,
    );
    eq('no second fulfillment', await b.events('PAYMENT_CONFIRMED'), 1);
    const c = await setup();
    const late = await service.start(...c.args);
    await prisma.order.update({
      where: { id: late.orderId },
      data: { reservationExpiresAt: new Date(Date.now() - 1000) },
    });
    await Promise.all([expiry.expireDue(), expiry.expireDue()]);
    const arrived = payment(late);
    rows.set(late.gatewayOrderId, [arrived]);
    await send(arrived);
    eq(
      'late capture never revives expired order',
      (await c.state()).status,
      'CANCELLED',
    );
    eq(
      'late refund once',
      await prisma.refund.count({ where: { orderId: late.orderId } }),
      1,
    );
    eq('only one stock release', await movementsOf(c.it, 'ORDER_RELEASED'), 1);
    check('capacity released', !!(await c.slot()).releasedAt);
    eq(
      'coupon released',
      Number((await budgetOf(c.coupon.id, 'TOTAL')).reserved),
      0,
    );
    const d = await setup();
    const race = await service.start(...d.args);
    const success = payment(race);
    rows.set(race.gatewayOrderId, [success]);
    await Promise.all([
      mine.cancel(d.args[1], race.orderId, {}),
      send(success),
      send(success),
    ]);
    eq('race ends cancelled', (await d.state()).status, 'CANCELLED');
    eq(
      'race refund once',
      await prisma.refund.count({ where: { orderId: race.orderId } }),
      1,
    );
    eq('race releases once', await movementsOf(d.it, 'ORDER_RELEASED'), 1);
    check('race releases same-day capacity', !!(await d.slot()).releasedAt);
    const e = await setup();
    const auth = await service.start(...e.args);
    const onlyAuth = payment(auth, 'authorized');
    rows.set(auth.gatewayOrderId, [onlyAuth]);
    await send(onlyAuth);
    await prisma.order.update({
      where: { id: auth.orderId },
      data: { reservationExpiresAt: new Date(Date.now() - 1000) },
    });
    await expiry.expireDue();
    eq(
      'uncaptured authorization expires',
      (await e.state()).status,
      'CANCELLED',
    );
    eq('uncaptured stock back', (await balanceOf(e.it)).reserved, 0);

    // A terminal failure can only close an order if no other attempt is open.
    const f = await setup();
    const old = await service.start(...f.args);
    const oldFailure = payment(old, 'failed');
    rows.set(old.gatewayOrderId, [oldFailure]);
    await send(oldFailure);
    const current = await service.start(...f.args, true);
    provider.terminal = async () => true;
    await send({ ...oldFailure, reason: 'expired at provider' });
    eq(
      'final failure with open peer keeps reservation',
      (await f.state()).status,
      'PENDING_PAYMENT',
    );
    const finalFailure = payment(current, 'failed');
    rows.set(current.gatewayOrderId, [finalFailure]);
    await send(finalFailure);
    await send(finalFailure);
    eq('final failure closes once', await f.events('ORDER_CANCELLED'), 1);
    eq(
      'final failure releases stock once',
      await movementsOf(f.it, 'ORDER_RELEASED'),
      1,
    );
    check('final failure releases capacity', !!(await f.slot()).releasedAt);
    eq(
      'final failure releases coupon budget',
      Number((await budgetOf(f.coupon.id, 'TOTAL')).reserved),
      0,
    );
  } finally {
    global.fetch = fetchBefore;
    [gateways.active, gateways.get] = saved;
  }
};
