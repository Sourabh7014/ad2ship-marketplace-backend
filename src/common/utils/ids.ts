import { AppError } from '@/common/messages/app-error';

/** Parse a positive BigInt id from a route param / body value, or answer "This link is not valid." */
export function parseId(value: unknown, field = 'id'): bigint {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    return BigInt(value);
  if (typeof value === 'string' && /^[1-9][0-9]{0,17}$/.test(value))
    return BigInt(value);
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
