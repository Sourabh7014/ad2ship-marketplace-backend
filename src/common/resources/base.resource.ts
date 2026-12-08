import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';

/**
 * Prisma values → JSON-safe values, before a resource picks its fields:
 * - BigInt  → string (ids stay exact; the seller panel already reads ids as strings)
 * - Decimal → number
 * - Date stays a Date, so a resource can still format it; JSON sends it as an ISO string.
 *
 * ad2ship-theme-backend's BaseResource sends ids as numbers and dates as unix seconds.
 * This API already has clients reading string ids and ISO dates, so it keeps that contract.
 */
function toPlain(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (Prisma.Decimal.isDecimal(value)) return Number(value.toString());
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = toPlain(item);
    return out;
  }
  return value;
}

/**
 * Same API as ad2ship-theme-backend's BaseResource: a resource lists the fields a response
 * may contain (@Expose) — everything else on the row (hashes, encrypted values, internal ids)
 * is dropped. @Transform computes labels, legacy codes and renamed fields; @Type maps nested
 * rows with their own resource.
 *
 *   ResponseBuilder.success(WarehouseResource.transform(row))
 *   ResponseBuilder.success(WarehouseResource.collection(rows))
 */
export abstract class BaseResource {
  static transform<T extends BaseResource>(
    this: new () => T,
    data: unknown,
  ): T {
    return plainToInstance(this, toPlain(data), {
      excludeExtraneousValues: true,
    });
  }

  static collection<T extends BaseResource>(
    this: new () => T,
    data: unknown[],
  ): T[] {
    return plainToInstance(this, toPlain(data) as unknown[], {
      excludeExtraneousValues: true,
    });
  }
}

export type ResourceClass<T extends BaseResource> = new () => T & {
  collection(data: unknown[]): T[];
  transform(data: unknown): T;
};
