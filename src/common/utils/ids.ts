import { randomBytes } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';

/** Every table id is a UUID (v7 from Prisma); any case is accepted, ids are compared lower-case. */
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_REGEX.test(value);

/** Parse a UUID id from a route param / body value, or answer "This link is not valid." */
export function parseId(value: unknown, field = 'id'): string {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (isUuid(raw)) return raw.toLowerCase();
  throw new AppError('INVALID_ID', { field });
}

/** Enum input in any case / spacing: "sole proprietorship" → "SOLE_PROPRIETORSHIP". */
export const toUpperEnumInput = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_')
    : value;

/**
 * A UUIDv7 like the ones Prisma writes (time first, so new rows sort last), for rows that point at
 * each other and are inserted together.
 */
export function newId(now = Date.now()): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(now, 0, 6);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes
    .toString('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
