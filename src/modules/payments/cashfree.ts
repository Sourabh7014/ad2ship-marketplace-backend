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
import { AppError } from '@/common/messages/app-error';

function exact(rupees: unknown, amount: number) {
  return typeof rupees === 'number' && rupees === amount / 100;
}

export class Cashfree implements Provider {
  readonly gateway = PaymentGateway.CASHFREE;
  constructor(
    private readonly appId: string,
    private readonly secret: string,
    private readonly probeId: string,
  ) {}

  private call(path: string, body?: object, key?: string) {
    return request(
      'https://sandbox.cashfree.com/pg/orders' + path,
      {
        'x-client-id': this.appId,
        'x-client-secret': this.secret,
        'x-api-version': '2026-01-01',
        ...(key ? { 'x-idempotency-key': key } : {}),
      },
      body,
    );
  }

  async probe() {
    const row = object(await this.call('/' + identifier(this.probeId)));
    return row.order_id === this.probeId && row.order_currency === 'INR';
  }

  private session(data: unknown, orderId: string, amount: number) {
    const row = object(data);
    check(
      row.order_id === orderId &&
        row.order_currency === 'INR' &&
        exact(row.order_amount, amount),
    );
    check(
      row.order_status === 'ACTIVE' &&
        typeof row.payment_session_id === 'string' &&
        row.payment_session_id,
    );
    return {
      gatewayOrderId: orderId,
      paymentSessionId: row.payment_session_id,
    };
  }

  async create(input: Start) {
    const orderId = input.id.replace(/-/g, '');
    const row = await this.call(
      '',
      {
        order_id: orderId,
        order_amount: input.amount / 100,
        order_currency: 'INR',
        customer_details: {
          customer_id: input.userId.replace(/-/g, ''),
          customer_phone: input.phone.slice(-10),
        },
        order_expiry_time: input.expiresAt
          .toISOString()
          .replace(/\.\d{3}Z$/, '+00:00'),
      },
      input.id,
    );
    return this.session(row, orderId, input.amount);
  }

  async resume(orderId: string, amount: number) {
    return this.session(
      await this.call('/' + identifier(orderId)),
      orderId,
      amount,
    );
  }

  async terminal(orderId: string, amount: number) {
    const row = object(await this.call('/' + identifier(orderId)));
    check(
      row.order_id === orderId &&
        row.order_currency === 'INR' &&
        exact(row.order_amount, amount),
    );
    return row.order_status === 'EXPIRED' || row.order_status === 'TERMINATED';
  }

  // SDK completion has no proof of payment. It can only request a server lookup.
  verify(_orderId: string, paymentId?: string, signature?: string) {
    check(!paymentId && !signature);
  }

  async payments(orderId: string, amount: number): Promise<Observation[]> {
    const rows = many(await this.call('/' + identifier(orderId) + '/payments'));
    return rows.map((row) => {
      check(
        row.order_id === orderId &&
          row.payment_currency === 'INR' &&
          row.order_currency === 'INR' &&
          exact(row.payment_amount, amount) &&
          exact(row.order_amount, amount),
      );
      const id = identifier(row.cf_payment_id);
      const method =
        typeof row.payment_group === 'string'
          ? row.payment_group.slice(0, 30)
          : undefined;
      if (row.payment_status === 'SUCCESS') {
        if (row.is_captured === false)
          return { id, method, status: 'AUTHORIZED' };
        check(row.is_captured === true);
        if (row.authorization) {
          const auth = object(row.authorization);
          if (auth.captured_amount != null)
            check(exact(auth.captured_amount, amount));
        }
        return { id, method, status: 'CAPTURED' };
      }
      if (
        ['FAILED', 'USER_DROPPED', 'CANCELLED', 'VOID'].includes(
          String(row.payment_status),
        )
      )
        return { id, method, status: 'FAILED' };
      return { id, method, status: 'PENDING' };
    });
  }

  webhook(raw: Buffer, signature: string, timestamp?: string): Delivery {
    if (!timestamp || !/^\d{13}$/.test(timestamp))
      throw new AppError('PAYMENT_SIGNATURE_INVALID');
    authenticate(this.secret, raw, signature, timestamp);
    const data = object(payload(raw).data);
    if (data.refund) {
      const row = object(data.refund);
      return { refundId: identifier(row.refund_id) };
    }
    if (data.order) return { orderId: identifier(object(data.order).order_id) };
    return {};
  }

  async refund(input: RefundRequest): Promise<RefundResult> {
    const path = '/' + identifier(input.orderId) + '/refunds';
    const id = input.id.replace(/-/g, '');
    const result = input.gatewayRefundId
      ? await this.call(path + '/' + identifier(input.gatewayRefundId))
      : await this.call(
          path,
          { refund_amount: input.amount / 100, refund_id: id },
          input.id,
        );
    const row = Array.isArray(result)
      ? many(result).find((r) => r.refund_id === id)
      : object(result);
    check(
      row &&
        row.order_id === input.orderId &&
        identifier(row.cf_payment_id) === input.paymentId &&
        row.refund_currency === 'INR' &&
        exact(row.refund_amount, input.amount) &&
        row.refund_id === id &&
        (!input.gatewayRefundId || input.gatewayRefundId === id),
    );
    return {
      id,
      status:
        row.refund_status === 'SUCCESS'
          ? 'PROCESSED'
          : ['CANCELLED', 'REJECTED', 'FAILED'].includes(
                String(row.refund_status),
              )
            ? 'FAILED'
            : 'PROCESSING',
    };
  }
}
