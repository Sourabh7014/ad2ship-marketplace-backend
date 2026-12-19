import { PaymentGateway } from '@prisma/client';
import {
  authenticate,
  check,
  Delivery,
  identifier,
  many,
  object,
  Observation,
  payload,
  Provider,
  RefundRequest,
  RefundResult,
  request,
  Start,
} from './provider';

export class Razorpay implements Provider {
  readonly gateway = PaymentGateway.RAZORPAY;
  constructor(
    private readonly key: string,
    private readonly secret: string,
    private readonly webhookSecret: string,
  ) {}

  private call(path: string, body?: object, headers = {}) {
    check(/^rzp_test_[A-Za-z0-9]+$/.test(this.key));
    return request(
      'https://api.razorpay.com/v1/' + path,
      {
        Authorization:
          'Basic ' +
          Buffer.from(this.key + ':' + this.secret).toString('base64'),
        ...headers,
      },
      body,
    );
  }

  async probe() {
    return Array.isArray(object(await this.call('orders?count=1')).items);
  }

  async create(input: Start) {
    const row = object(
      await this.call('orders', {
        amount: input.amount,
        currency: 'INR',
        receipt: input.id,
        partial_payment: false,
      }),
    );
    check(
      row.receipt === input.id &&
        row.currency === 'INR' &&
        row.amount === input.amount &&
        row.status === 'created',
    );
    return this.resume(identifier(row.id));
  }

  async resume(orderId: string) {
    return { gatewayOrderId: orderId, keyId: this.key };
  }

  verify(orderId: string, paymentId?: string, signature?: string) {
    authenticate(
      this.secret,
      Buffer.from(orderId + '|' + identifier(paymentId)),
      signature ?? '',
    );
  }

  async payments(orderId: string, amount: number): Promise<Observation[]> {
    const rows = many(
      object(await this.call('orders/' + identifier(orderId) + '/payments'))
        .items,
    );
    return rows.map((row) => {
      check(
        row.order_id === orderId &&
          row.currency === 'INR' &&
          row.amount === amount,
      );
      const id = identifier(row.id);
      const method =
        typeof row.method === 'string' ? row.method.slice(0, 30) : undefined;
      if (row.status === 'captured') {
        check(
          row.captured === true &&
            (row.amount_captured == null || row.amount_captured === amount),
        );
        return { id, method, status: 'CAPTURED' };
      }
      if (row.status === 'authorized')
        return { id, method, status: 'AUTHORIZED' };
      if (row.status === 'failed') return { id, method, status: 'FAILED' };
      // Includes created and refunded. Neither can confirm a new order.
      return { id, method, status: 'PENDING' };
    });
  }

  webhook(raw: Buffer, signature: string): Delivery {
    authenticate(this.webhookSecret, raw, signature);
    const data = object(payload(raw).payload);
    if (data.refund) {
      const row = object(object(data.refund).entity);
      return {
        refundId: identifier(row.id),
        reference: row.receipt ? identifier(row.receipt) : undefined,
      };
    }
    if (data.payment)
      return {
        orderId: identifier(object(object(data.payment).entity).order_id),
      };
    if (data.order)
      return { orderId: identifier(object(object(data.order).entity).id) };
    return {};
  }

  async refund(input: RefundRequest): Promise<RefundResult> {
    const row = object(
      input.gatewayRefundId
        ? await this.call('refunds/' + identifier(input.gatewayRefundId))
        : await this.call(
            'payments/' + identifier(input.paymentId) + '/refund',
            { amount: input.amount, receipt: input.id, speed: 'normal' },
            { 'X-Refund-Idempotency': input.id },
          ),
    );
    check(
      row.payment_id === input.paymentId &&
        row.amount === input.amount &&
        row.currency === 'INR' &&
        row.receipt === input.id &&
        (!input.gatewayRefundId || row.id === input.gatewayRefundId),
    );
    return {
      id: identifier(row.id),
      status:
        row.status === 'processed'
          ? 'PROCESSED'
          : row.status === 'failed'
            ? 'FAILED'
            : 'PROCESSING',
    };
  }
}
