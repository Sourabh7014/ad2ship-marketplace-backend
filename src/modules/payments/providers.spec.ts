import { createHmac, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/database/prisma.service';
import { Cashfree } from './cashfree';
import { Razorpay } from './razorpay';
import { PrepaidGateway } from './prepaid-gateway';

const razor = new Razorpay('rzp_test_123', 'test-secret', 'test-webhook');
const cf = new Cashfree('app', 'secret', 'probe');
const mismatch = { code: 'PAYMENT_VERIFICATION_FAILED' };
const signatureError = { code: 'PAYMENT_SIGNATURE_INVALID' };
const input = {
  id: randomUUID(),
  userId: randomUUID(),
  phone: '9999999999',
  amount: 12345,
  expiresAt: new Date(),
};
const order = input.id.replace(/-/g, '');
const paid = {
  order_id: order,
  cf_payment_id: '10001',
  payment_group: 'upi',
  payment_amount: 123.45,
  payment_currency: 'INR',
  order_amount: 123.45,
  order_currency: 'INR',
  is_captured: true,
  payment_status: 'SUCCESS',
};
const response = (body: unknown) =>
  ({ ok: true, json: async () => body }) as Response;

describe('hosted sandbox payments', () => {
  const original = global.fetch;
  const mock = jest.fn();
  beforeEach(() => {
    global.fetch = mock.mockReset();
  });
  afterEach(() => {
    global.fetch = original;
  });
  it('fails closed until an authenticated sandbox probe and schema check succeed', async () => {
    const values: Record<string, string> = {
      NODE_ENV: 'test',
      PAYMENT_MODE: 'sandbox',
      PAYMENT_GATEWAY: 'RAZORPAY',
      PAYMENT_WEBHOOK_READY: 'true',
      RAZORPAY_KEY_ID: 'rzp_test_abc',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'hook',
    };
    const config = { get: (key: string) => values[key] } as ConfigService;
    const db = {
      gatewayNotification: { findFirst: jest.fn() },
    } as unknown as PrismaService;
    const gateway = new PrepaidGateway(config, db);
    expect(gateway.isReady).toBe(false);
    mock.mockResolvedValueOnce(response({ items: [] }));
    await gateway.refresh();
    expect(gateway.active().gateway).toEqual('RAZORPAY');
    mock.mockRejectedValueOnce(new Error('timeout'));
    await gateway.refresh();
    expect(gateway.isReady).toBe(false);
    await expect(
      new Razorpay('rzp_live_bad', 'x', 'y').probe(),
    ).rejects.toMatchObject(mismatch);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('uses only sandbox URLs and sends Cashfree the server order amount in rupees', async () => {
    mock.mockResolvedValueOnce(
      response({
        order_id: order,
        order_status: 'ACTIVE',
        order_currency: 'INR',
        order_amount: 123.45,
        payment_session_id: 'session',
      }),
    );
    expect(await cf.create(input)).toEqual({
      gatewayOrderId: order,
      paymentSessionId: 'session',
    });
    const [url, opts] = mock.mock.calls[0];
    expect(url).toBe('https://sandbox.cashfree.com/pg/orders');
    expect(opts.headers['x-idempotency-key']).toBe(input.id);
    expect(JSON.parse(opts.body)).toMatchObject({
      order_id: order,
      order_currency: 'INR',
      order_amount: 123.45,
    });
    mock.mockResolvedValueOnce(response([paid]));
    await expect(cf.payments(order, input.amount)).resolves.toEqual([
      { id: '10001', method: 'upi', status: 'CAPTURED' },
    ]);
  });

  it.each([
    { payment_currency: 'USD' },
    { order_currency: 'USD' },
    { order_id: 'different' },
    { payment_amount: 123.44 },
    { order_amount: 123.46 },
    { authorization: { captured_amount: 100 } },
    { is_captured: null },
  ])('rejects Cashfree mismatch %j', async (change) => {
    mock.mockResolvedValueOnce(response([{ ...paid, ...change }]));
    await expect(cf.payments(order, input.amount)).rejects.toMatchObject(
      mismatch,
    );
  });

  it('pending and abandoned payments do not override an authorization', async () => {
    mock.mockResolvedValueOnce(
      response([
        { ...paid, is_captured: false },
        { ...paid, payment_status: 'PENDING' },
        { ...paid, payment_status: 'USER_DROPPED' },
      ]),
    );
    expect(
      (await cf.payments(order, input.amount)).map((p) => p.status),
    ).toEqual(['AUTHORIZED', 'PENDING', 'FAILED']);
  });

  it('verifies Cashfree timestamp and original bytes, including insignificant whitespace', () => {
    const timestamp = '1730000000000';
    const raw = Buffer.from('{ "data":{"order":{"order_id":"ord"}} }');
    const sig = createHmac('sha256', 'secret')
      .update(timestamp)
      .update(raw)
      .digest('base64');
    expect(cf.webhook(raw, sig, timestamp)).toEqual({ orderId: 'ord' });
    expect(() => cf.webhook(raw, sig, '1730000000001')).toThrow(
      expect.objectContaining(signatureError),
    );
    expect(() =>
      cf.webhook(
        Buffer.from(JSON.stringify(JSON.parse(raw.toString()))),
        sig,
        timestamp,
      ),
    ).toThrow(expect.objectContaining(signatureError));
    expect(() => cf.webhook(raw, sig)).toThrow(
      expect.objectContaining(signatureError),
    );
  });

  it('distinguishes Razorpay checkout signatures from raw webhook signatures', () => {
    const raw = Buffer.from(
      '{"payload":{"payment":{"entity":{"order_id":"ord"}}}}',
    );
    const signature = createHmac('sha256', 'test-webhook')
      .update(raw)
      .digest('hex');
    expect(razor.webhook(raw, signature)).toEqual({ orderId: 'ord' });
    expect(() => razor.verify('ord', 'pay', signature)).toThrow(
      expect.objectContaining(signatureError),
    );
    const proof = createHmac('sha256', 'test-secret')
      .update('ord|pay')
      .digest('hex');
    expect(() => razor.verify('ord', 'pay', proof)).not.toThrow();
    expect(() => razor.verify('other', 'pay', proof)).toThrow(
      expect.objectContaining(signatureError),
    );
    expect(() => razor.webhook(raw, proof)).toThrow(
      expect.objectContaining(signatureError),
    );
  });

  it.each([
    { order_id: 'other' },
    { amount: 12400 },
    { currency: 'USD' },
    { captured: false },
    { amount_captured: 0 },
  ])('rejects Razorpay mismatch %j', async (change) => {
    mock.mockResolvedValueOnce(
      response({
        items: [
          {
            order_id: order,
            id: 'pay',
            amount: 12345,
            currency: 'INR',
            status: 'captured',
            captured: true,
            ...change,
          },
        ],
      }),
    );
    await expect(razor.payments(order, input.amount)).rejects.toMatchObject(
      mismatch,
    );
  });

  it('Cashfree refund is bound to the exact capture, merchant refund ID and amount', async () => {
    const request = {
      id: randomUUID(),
      orderId: order,
      paymentId: '10001',
      amount: 101,
      gatewayRefundId: null,
    };
    const id = request.id.replace(/-/g, '');
    const refund = {
      order_id: order,
      refund_id: id,
      refund_currency: 'INR',
      refund_amount: 1.01,
      cf_payment_id: '10001',
    };
    mock.mockResolvedValueOnce(
      response([{ ...refund, refund_status: 'PENDING' }]),
    );
    expect(await cf.refund(request)).toEqual({ id, status: 'PROCESSING' });
    expect(mock.mock.calls[0][1].headers['x-idempotency-key']).toBe(request.id);
    mock.mockResolvedValueOnce(
      response({ ...refund, refund_status: 'SUCCESS' }),
    );
    expect(await cf.refund({ ...request, gatewayRefundId: id })).toEqual({
      id,
      status: 'PROCESSED',
    });
    mock.mockResolvedValueOnce(
      response({
        ...refund,
        refund_status: 'SUCCESS',
        cf_payment_id: 'unrelated',
      }),
    );
    await expect(
      cf.refund({ ...request, gatewayRefundId: id }),
    ).rejects.toMatchObject(mismatch);
  });
});
