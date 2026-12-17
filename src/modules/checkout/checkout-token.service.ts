import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';
import { isUuid, newId } from '@/common/utils/ids';

/** What a preview promised, as short fingerprints: what they were made from cannot be read back. */
export interface CheckoutSeal {
  /** Customer, source, address, delivery, payment and coupon choices. */
  request: string;
  /** Items and quantities. */
  items: string;
  /** Shipments, delivery days and the address text. */
  delivery: string;
  /** Every amount shown, and the settings behind them. */
  price: string;
}

export interface CheckoutToken extends CheckoutSeal {
  id: string;
  expiresAt: Date;
}

/** The same content gives the same text, whatever order its keys were written in. */
export function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value ?? null);
}

export const sha256 = (value: unknown) =>
  createHash('sha256').update(canonical(value)).digest('hex');

const fingerprint = (value: unknown) => sha256(value).slice(0, 32);

export const seal = (
  parts: Record<keyof CheckoutSeal, unknown>,
): CheckoutSeal => ({
  request: fingerprint(parts.request),
  items: fingerprint(parts.items),
  delivery: fingerprint(parts.delivery),
  price: fingerprint(parts.price),
});

/**
 * The signed checkout token. It holds an id, an expiry and fingerprints, no personal data and no
 * prices, so it says nothing to anyone who reads it and cannot be changed or reused by another
 * customer. The signing key is derived from JWT_SECRET for this purpose only.
 */
@Injectable()
export class CheckoutTokenService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    this.key = createHmac('sha256', config.getOrThrow<string>('JWT_SECRET'))
      .update('ad2ship-checkout-token-v1')
      .digest();
  }

  issue(content: CheckoutSeal, expiresAt: Date): string {
    const body = Buffer.from(
      JSON.stringify([
        newId(),
        expiresAt.getTime(),
        content.request,
        content.items,
        content.delivery,
        content.price,
      ]),
    ).toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  /** CHECKOUT_INPUT_INVALID when it is not one of ours, CHECKOUT_EXPIRED when it is too old. */
  read(token: string, now: Date): CheckoutToken {
    const [body = '', signature = '', ...rest] = token.split('.');
    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(signature);
    if (
      rest.length ||
      given.length !== expected.length ||
      !timingSafeEqual(given, expected)
    )
      throw this.invalid();
    const [id, expiry, request, items, delivery, price] = JSON.parse(
      Buffer.from(body, 'base64url').toString(),
    ) as [string, number, string, string, string, string];
    if (!isUuid(id)) throw this.invalid();
    if (now.getTime() >= expiry) throw new AppError('CHECKOUT_EXPIRED');
    return {
      id,
      expiresAt: new Date(expiry),
      request,
      items,
      delivery,
      price,
    };
  }

  private sign(body: string) {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }

  private invalid() {
    return new AppError('CHECKOUT_INPUT_INVALID', {
      params: {
        detail: 'Open the checkout again and place the order from it.',
      },
      field: 'checkoutToken',
    });
  }
}
