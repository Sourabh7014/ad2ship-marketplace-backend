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
