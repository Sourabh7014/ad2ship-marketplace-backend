import { AttributeInputType, CatalogStatus } from '@prisma/client';
import { FieldError } from '@/common/messages/app-error';

/**
 * Catalog rules the database does not enforce (no CHECK constraint or partial index for them).
 * Pure functions — no Nest / Prisma client — so they are easy to unit test.
 */

// ---------------------------------------------------------------- status

/**
 * As in Shopify, the seller alone moves a product between DRAFT (hidden) and ACTIVE (live);
 * admins do not check products. QC_PENDING, QC_REJECTED and PAUSED are left over from the old
 * admin check and count as drafts. ARCHIVED is never set by the seller API and is locked.
 */
export const DRAFT_STATUSES: CatalogStatus[] = [
  CatalogStatus.DRAFT,
  CatalogStatus.QC_PENDING,
  CatalogStatus.QC_REJECTED,
  CatalogStatus.PAUSED,
];

/** The status a seller sees: DRAFT, ACTIVE or ARCHIVED. */
export function sellerStatus(status: CatalogStatus): CatalogStatus {
  return DRAFT_STATUSES.includes(status) ? CatalogStatus.DRAFT : status;
}

// ------------------------------------------------------------------ codes

/** HSN for goods: 4, 6 or 8 digits (column is VarChar(8)). */
export const HSN_REGEX = /^[0-9]{4}(?:[0-9]{2}){0,2}$/;

/** EAN-8 / UPC-A / EAN-13 / GTIN-14. */
export const BARCODE_REGEX = /^[0-9]{8,14}$/;

/** Style group codes are shared by the colours of one design: letters, digits, - and _. */
export const STYLE_GROUP_REGEX = /^[A-Z0-9][A-Z0-9_-]{0,59}$/;

export const COUNTRY_CODE_REGEX = /^[A-Z]{2}$/;

/** product_variants.variant_code is VarChar(60); the code below is at most 4 + 12 + 1 + 20 = 37. */
export const VARIANT_CODE_MAX = 60;

/**
 * Platform SKU of one size, e.g. "AD2-8F3A1C9B0D2E-M".
 * The middle part is the last 12 hex digits of the product's UUIDv7, which are random, so the code
 * stays short and unique without a counter. Never put the whole UUID in: 36 characters plus the
 * prefix and the size overflow small columns (the warehouse-code "value too long" bug).
 */
export function variantCode(productId: string, sizeCode: string): string {
  const id = productId.replace(/-/g, '').slice(-12).toUpperCase();
  return `AD2-${id}-${sizeToken(sizeCode)}`;
}

/** "UK 8" → "UK-8", "Free Size" → "FREE-SIZE", "3-4Y" → "3-4Y". At most 20 characters. */
export function sizeToken(size: string): string {
  const token = size
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20)
    .replace(/-+$/g, '');
  return token || 'OS';
}

/** Compare sizes the way people type them: "uk 8", "UK-8" and "UK8" are the same size. */
export function sizeKey(size: string): string {
  return size.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** "Lakmé Absolute" → "lakme-absolute" (brands.slug is VarChar(170)). */
export function slugify(text: string, max = 170): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** Collapse spaces: "  Blue   Tokai " → "Blue Tokai". */
export function cleanName(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** "pen~del-1a2b3c4d": frees a seller SKU when its listing is deleted (seller_sku is unique per seller). */
export function retiredSku(sku: string, listingId: string): string {
  const suffix = `~del-${listingId.replace(/-/g, '').slice(-8)}`;
  return sku.slice(0, 120 - suffix.length) + suffix;
}

// ----------------------------------------------------------------- prices

/** Rupees → paise, so prices are compared without floating-point surprises. */
export function toPaise(
  amount: number | string | { toString(): string },
): number {
  return Math.round(Number(amount.toString()) * 100);
}

/** seller_listings rule (only a comment in the schema): 0 < selling_price <= mrp. */
export function isValidPrice(
  mrp: number | string | { toString(): string },
  sellingPrice: number | string | { toString(): string },
): boolean {
  const m = toPaise(mrp);
  const s = toPaise(sellingPrice);
  return Number.isFinite(m) && Number.isFinite(s) && s > 0 && s <= m;
}

// ---------------------------------------------------------------- stock

/** available = on_hand - reserved - safety_stock, never below 0. */
export function availableUnits(balance: {
  onHand: number;
  reserved: number;
  safetyStock: number;
}): number {
  return Math.max(0, balance.onHand - balance.reserved - balance.safetyStock);
}

// ------------------------------------------------------------ attributes

export interface AttributeDef {
  code: string;
  label: string;
  inputType: AttributeInputType;
  allowedValues: string[];
  isMandatory: boolean;
}

export type AttributeValue = string | number | boolean | string[];

export interface AttributeCheck {
  /** Cleaned values: canonical spelling of choices, numbers as numbers, empty values dropped. */
  value: Record<string, AttributeValue>;
  /** Every field error: `invalid`, plus missing mandatory ones when they were required. */
  errors: FieldError[];
  /** Unknown codes and values of the wrong type / not in the allowed list. */
  invalid: FieldError[];
  /** Labels of mandatory attributes that are not filled in. */
  missing: string[];
}

const MAX_TEXT_ATTRIBUTE = 500;

const isBlank = (v: unknown) =>
  v === undefined ||
  v === null ||
  (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0);

/**
 * Checks product attributes against the article type's CategoryAttribute rows:
 * unknown codes, input type, allowed values, and (when `requireMandatory`) missing mandatory ones.
 * A draft may leave mandatory attributes empty; an active product may not.
 */
export function checkAttributes(
  input: Record<string, unknown>,
  defs: AttributeDef[],
  requireMandatory: boolean,
): AttributeCheck {
  const byCode = new Map(defs.map((d) => [d.code, d]));
  const value: Record<string, AttributeValue> = {};
  const invalid: FieldError[] = [];
  const missing: { code: string; label: string }[] = [];
  const fail = (code: string, message: string) =>
    invalid.push({ field: `attributes.${code}`, message });

  for (const code of Object.keys(input)) {
    if (!byCode.has(code))
      fail(code, `"${code}" is not a detail of this product type.`);
  }

  for (const def of defs) {
    const raw = input[def.code];
    if (isBlank(raw)) {
      if (def.isMandatory) missing.push({ code: def.code, label: def.label });
      continue;
    }
    const allowed = new Map(
      def.allowedValues.map((v) => [v.trim().toLowerCase(), v]),
    );
    const pick = (v: unknown): string | null => {
      if (typeof v !== 'string' && typeof v !== 'number') return null;
      const text = String(v).trim();
      if (!allowed.size) return text;
      return allowed.get(text.toLowerCase()) ?? null;
    };

    switch (def.inputType) {
      case AttributeInputType.TEXT: {
        if (typeof raw !== 'string' && typeof raw !== 'number') {
          fail(def.code, `${def.label} must be text.`);
          break;
        }
        const text = String(raw).trim();
        if (text.length > MAX_TEXT_ATTRIBUTE) {
          fail(
            def.code,
            `${def.label} can be at most ${MAX_TEXT_ATTRIBUTE} characters.`,
          );
          break;
        }
        value[def.code] = text;
        break;
      }
      case AttributeInputType.NUMBER: {
        const n = typeof raw === 'string' ? Number(raw.trim()) : raw;
        if (typeof n !== 'number' || !Number.isFinite(n)) {
          fail(def.code, `${def.label} must be a number.`);
          break;
        }
        value[def.code] = n;
        break;
      }
      case AttributeInputType.BOOLEAN: {
        const b =
          typeof raw === 'boolean'
            ? raw
            : typeof raw === 'string'
              ? (
                  { true: true, yes: true, false: false, no: false } as Record<
                    string,
                    boolean
                  >
                )[raw.trim().toLowerCase()]
              : undefined;
        if (b === undefined) {
          fail(def.code, `${def.label} must be yes or no.`);
          break;
        }
        value[def.code] = b;
        break;
      }
      case AttributeInputType.SELECT: {
        const choice = pick(raw);
        if (choice === null) {
          fail(def.code, `Select a valid option for ${def.label}.`);
          break;
        }
        value[def.code] = choice;
        break;
      }
      case AttributeInputType.MULTI_SELECT: {
        const list = Array.isArray(raw) ? raw : [raw];
        const picked = list.map(pick);
        if (picked.some((p) => p === null)) {
          fail(def.code, `Select valid options for ${def.label}.`);
          break;
        }
        value[def.code] = [...new Set(picked as string[])];
        break;
      }
    }
  }

  const errors = [
    ...invalid,
    ...(requireMandatory
      ? missing.map((m) => ({
          field: `attributes.${m.code}`,
          message: `${m.label} is required.`,
        }))
      : []),
  ];
  return { value, errors, invalid, missing: missing.map((m) => m.label) };
}

/**
 * What still stops a product from becoming active, as short phrases for
 * "Please complete these…: at least one image and at least one size."
 */
export function liveBlockers(input: {
  imageCount: number;
  activeSizeCount: number;
  attributes: AttributeCheck;
}): string[] {
  const blockers: string[] = [];
  if (input.imageCount < 1) blockers.push('at least one image');
  if (input.activeSizeCount < 1) blockers.push('at least one size');
  if (input.attributes.missing.length)
    blockers.push(`product details (${input.attributes.missing.join(', ')})`);
  if (input.attributes.invalid.length)
    blockers.push('valid values for product details');
  return blockers;
}

/** The stored attributes JSON as an object (it is `{}` by default, but JSON can hold anything). */
export function attributesObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// ------------------------------------------------------------ size charts

export interface SizeChartRow {
  size: string;
  [measure: string]: string | number | null;
}

const MEASURE_KEY_REGEX = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const MAX_CHART_ROWS = 60;
const MAX_MEASURES_PER_ROW = 30;

/**
 * measurements = [{ "size": "M", "chest": 40, "length": 28 }]. Returns the cleaned rows, or the
 * reason they are not valid. When `sizeNames` is given (the article type's sizes), every row's
 * size must be one of them and is stored with its standard spelling.
 */
export function checkMeasurements(
  raw: unknown,
  sizeNames?: string[],
): { ok: true; rows: SizeChartRow[] } | { ok: false; reason: string } {
  if (!Array.isArray(raw) || raw.length === 0)
    return { ok: false, reason: 'add at least one row with a size.' };
  if (raw.length > MAX_CHART_ROWS)
    return { ok: false, reason: `it can have at most ${MAX_CHART_ROWS} rows.` };

  const known = sizeNames?.length
    ? new Map(sizeNames.map((n) => [sizeKey(n), n]))
    : null;
  const seen = new Set<string>();
  const rows: SizeChartRow[] = [];

  for (const [i, item] of raw.entries()) {
    const at = `row ${i + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item))
      return { ok: false, reason: `${at} must be an object.` };
    const entries = Object.entries(item as Record<string, unknown>);
    const sizeRaw = (item as Record<string, unknown>).size;
    if (
      (typeof sizeRaw !== 'string' && typeof sizeRaw !== 'number') ||
      String(sizeRaw).trim() === ''
    )
      return { ok: false, reason: `${at} needs a size.` };
    let size = String(sizeRaw).trim();
    if (size.length > 20)
      return {
        ok: false,
        reason: `${at}: the size can be at most 20 characters.`,
      };
    if (known) {
      const match = known.get(sizeKey(size));
      if (!match)
        return {
          ok: false,
          reason: `${size} is not a size for this product type.`,
        };
      size = match;
    }
    if (seen.has(sizeKey(size)))
      return { ok: false, reason: `size ${size} is repeated.` };
    seen.add(sizeKey(size));

    if (entries.length - 1 > MAX_MEASURES_PER_ROW)
      return {
        ok: false,
        reason: `${at} can have at most ${MAX_MEASURES_PER_ROW} measurements.`,
      };
    const row: SizeChartRow = { size };
    for (const [key, v] of entries) {
      if (key === 'size') continue;
      if (!MEASURE_KEY_REGEX.test(key))
        return {
          ok: false,
          reason: `"${key}" is not a valid measurement name (letters, digits and _ only).`,
        };
      if (v === null || v === '') {
        row[key] = null;
      } else if (typeof v === 'number') {
        if (!Number.isFinite(v) || v < 0 || v > 10000)
          return {
            ok: false,
            reason: `${at}: ${key} must be a number from 0 to 10000.`,
          };
        row[key] = v;
      } else if (typeof v === 'string' && v.trim().length <= 40) {
        row[key] = v.trim();
      } else {
        return {
          ok: false,
          reason: `${at}: ${key} must be a number or a short text.`,
        };
      }
    }
    rows.push(row);
  }
  return { ok: true, rows };
}

// ----------------------------------------------------------------- dates

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Today's date in India, as a Date at 00:00 UTC — the form Prisma uses for @db.Date columns. */
export function istToday(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()),
  );
}

/** "31 Mar 2027" for messages. */
export function displayDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
