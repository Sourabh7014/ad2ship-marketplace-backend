/**
 * India-specific identifiers: PAN, GSTIN, IFSC, pincode, phone, GST state codes.
 * Pure functions — no Nest / Prisma imports, so they are easy to unit test.
 */

/** GST state codes (first two digits of a GSTIN). */
export const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh (old)',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

const normalizeStateName = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\(old\)/g, '')
    .replace(/[^a-z]/g, '');

const STATE_NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(GST_STATE_CODES)
    .filter(([code]) => code !== '28') // "Andhra Pradesh" must resolve to 37
    .map(([code, name]) => [normalizeStateName(name), code]),
);
// Common spellings
STATE_NAME_TO_CODE[normalizeStateName('NCT of Delhi')] = '07';
STATE_NAME_TO_CODE[normalizeStateName('New Delhi')] = '07';
STATE_NAME_TO_CODE[normalizeStateName('Orissa')] = '21';
STATE_NAME_TO_CODE[normalizeStateName('Pondicherry')] = '34';
STATE_NAME_TO_CODE[normalizeStateName('J&K')] = '01';

export function isKnownStateCode(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(GST_STATE_CODES, code);
}

export function stateCodeFromName(
  stateName: string | null | undefined,
): string | null {
  if (!stateName) return null;
  return STATE_NAME_TO_CODE[normalizeStateName(stateName)] ?? null;
}

export function stateName(stateCode: string | null | undefined): string | null {
  return stateCode ? (GST_STATE_CODES[stateCode] ?? null) : null;
}

export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
export const TIME_HHMM_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** 15th character of a GSTIN is a mod-36 checksum of the first 14. */
export function gstinChecksumChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = GSTIN_CHARSET.indexOf(first14[i]);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARSET[(36 - (sum % 36)) % 36];
}

export function normalizeId(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/** Failure codes match the message catalog (src/common/messages/catalog.ts). */
export type GstinCheck =
  | { ok: true; gstin: string; stateCode: string; pan: string }
  | {
      ok: false;
      code:
        | 'GSTIN_INVALID_FORMAT'
        | 'GSTIN_INVALID_STATE'
        | 'GSTIN_CHECKSUM_FAILED';
    };

export function validateGstin(raw: string): GstinCheck {
  const gstin = normalizeId(raw);
  if (!GSTIN_REGEX.test(gstin))
    return { ok: false, code: 'GSTIN_INVALID_FORMAT' };
  const stateCode = gstin.slice(0, 2);
  if (!isKnownStateCode(stateCode))
    return { ok: false, code: 'GSTIN_INVALID_STATE' };
  if (gstinChecksumChar(gstin.slice(0, 14)) !== gstin[14])
    return { ok: false, code: 'GSTIN_CHECKSUM_FAILED' };
  return { ok: true, gstin, stateCode, pan: gstin.slice(2, 12) };
}

/** Indian mobile → 10 digits (strips +91 / 0 / spaces). Returns null when not a valid mobile. */
export function normalizeIndianMobile(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, '');
  const ten =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits;
  return /^[6-9][0-9]{9}$/.test(ten) ? ten : null;
}

/** Aadhaar numbers must never be stored in full — keep only the last 4 digits. */
export function maskIfAadhaar(
  documentNumber: string | null | undefined,
): string | null {
  if (!documentNumber) return null;
  const digits = documentNumber.replace(/[\s-]/g, '');
  if (/^[2-9][0-9]{11}$/.test(digits)) return `XXXXXXXX${digits.slice(-4)}`;
  return documentNumber.trim();
}

/** Rough 0–100 similarity of two person / business names (token overlap). */
export function nameMatchScore(a: string, b: string): number {
  const tokens = (s: string) =>
    new Set(
      s
        .toUpperCase()
        .replace(
          /\b(M\/S|MS|MR|MRS|SHRI|SMT|PVT|PRIVATE|LTD|LIMITED|LLP)\b/g,
          ' ',
        )
        .replace(/[^A-Z0-9 ]/g, ' ')
        .split(/\s+/)
        .filter(Boolean),
    );
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  ta.forEach((t) => tb.has(t) && common++);
  return Math.round((common / Math.max(ta.size, tb.size)) * 100);
}
