import { createHmac, timingSafeEqual } from 'node:crypto';
import { PaymentGateway } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';

export interface Start {
  id: string;
  userId: string;
  phone: string;
  amount: number; // paise
  expiresAt: Date;
}

export interface Session {
  gatewayOrderId: string;
  keyId?: string;
  paymentSessionId?: string;
}

export interface Observation {
  id: string;
  status: 'CAPTURED' | 'AUTHORIZED' | 'PENDING' | 'FAILED';
  method?: string;
}

export interface RefundRequest {
  id: string;
  orderId: string;
  paymentId: string;
  amount: number;
  gatewayRefundId: string | null;
}

export interface RefundResult {
  id: string;
  status: 'PROCESSED' | 'FAILED' | 'PROCESSING';
}

export interface Delivery {
  orderId?: string;
  refundId?: string;
  reference?: string;
}

export interface Provider {
  gateway: PaymentGateway;
  probe(): Promise<boolean>;
  create(input: Start): Promise<Session>;
  resume(orderId: string, amount: number): Promise<Session>;
  payments(orderId: string, amount: number): Promise<Observation[]>;
  terminal?(orderId: string, amount: number): Promise<boolean>;
  verify(orderId: string, paymentId?: string, signature?: string): void;
  webhook(raw: Buffer, signature: string, timestamp?: string): Delivery;
  refund(input: RefundRequest): Promise<RefundResult>;
}

export function check(ok: unknown): asserts ok {
  if (!ok) throw new AppError('PAYMENT_VERIFICATION_FAILED');
}

export function identifier(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value))
    value = String(value);
  check(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value));
  return value;
}

export function object(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

export function many(value: unknown) {
  check(Array.isArray(value));
  return value.map(object);
}

export function authenticate(
  secret: string,
  raw: Buffer,
  signature: string,
  timestamp?: string,
) {
  const hmac = createHmac('sha256', secret);
  if (timestamp !== undefined) hmac.update(timestamp);
  const expected = Buffer.from(
    hmac.update(raw).digest(timestamp === undefined ? 'hex' : 'base64'),
  );
  const supplied = Buffer.from(signature || '');
  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  )
    throw new AppError('PAYMENT_SIGNATURE_INVALID');
}

export function payload(raw: Buffer) {
  try {
    return object(JSON.parse(raw.toString('utf8')));
  } catch {
    throw new AppError('PAYMENT_VERIFICATION_FAILED');
  }
}

// Fixed provider URLs only. Never forward auth on a redirect or log provider bodies.
export async function request(
  url: string,
  headers: Record<string, string>,
  body?: object,
): Promise<unknown> {
  try {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error();
    return await response.json();
  } catch {
    throw new AppError('PAYMENT_UNAVAILABLE');
  }
}
