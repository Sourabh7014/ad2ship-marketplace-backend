import { toPaise } from '@/modules/seller/products/catalog-rules';

/**
 * Exact money for checkout. Every amount is a whole number of paise; products are worked out with
 * BigInt, so nothing is lost to floating point however large an order is.
 */

export type Money = number | string | { toString(): string };

/** a × b ÷ c, rounded half up (all of them ≥ 0, c > 0). */
export function mulDiv(a: number, b: number, c: number): number {
  const divisor = BigInt(c);
  return Number((BigInt(a) * BigInt(b) * 2n + divisor) / (divisor * 2n));
}

/** Percent of an amount, rounded down: a discount is never more than promised. */
export function percentOf(amount: number, percent: Money): number {
  return Number((BigInt(amount) * BigInt(toPaise(percent))) / 10_000n);
}

/**
 * Splits `total` over `weights` so the parts add up to it exactly: each part gets its share
 * rounded down, and the paise left over go to the largest remainders, the earlier part first.
 * A part never gets more than its weight while total ≤ the sum of the weights.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  let parts = weights.map(BigInt);
  let sum = parts.reduce((a, b) => a + b, 0n);
  if (sum === 0n) {
    parts = weights.map(() => 1n);
    sum = BigInt(weights.length);
  }
  const amount = BigInt(total);
  const shares = parts.map((w, i) => ({
    i,
    share: (amount * w) / sum,
    rest: (amount * w) % sum,
  }));
  let left = Number(amount - shares.reduce((a, s) => a + s.share, 0n));
  const out = shares.map((s) => Number(s.share));
  for (const s of [...shares].sort((a, b) =>
    a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1,
  )) {
    if (left-- <= 0) break;
    out[s.i] += 1;
  }
  return out;
}

/**
 * Fills a table whose rows add up to `rows` and whose columns add up to `columns` (both totals are
 * the same), as evenly as whole paise allow. Used to share a discount over items and over the
 * funders who pay for it at once, so that neither side is a paisa off.
 */
export function splitMatrix(rows: number[], columns: number[]): number[][] {
  const left = [...columns];
  return rows.map((row) => {
    const parts = allocate(row, left);
    parts.forEach((p, i) => (left[i] -= p));
    return parts;
  });
}

export interface GstSplit {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  /** cgst + sgst + igst. */
  gst: number;
}

/**
 * GST on an amount. `inclusive`: the amount already contains it (taxable + gst = amount);
 * otherwise it comes on top. Inside one state it is split into equal CGST and SGST halves;
 * between states it is all IGST.
 */
export function gstSplit(
  amount: number,
  ratePercent: Money,
  inclusive: boolean,
  sameState: boolean,
): GstSplit {
  const rate = toPaise(ratePercent); // hundredths of a percent
  if (inclusive) {
    const gst = amount - mulDiv(amount, 10_000, 10_000 + rate);
    if (!sameState)
      return { taxable: amount - gst, cgst: 0, sgst: 0, igst: gst, gst };
    const half = Math.floor(gst / 2);
    return {
      taxable: amount - 2 * half,
      cgst: half,
      sgst: half,
      igst: 0,
      gst: 2 * half,
    };
  }
  if (!sameState) {
    const gst = mulDiv(amount, rate, 10_000);
    return { taxable: amount, cgst: 0, sgst: 0, igst: gst, gst };
  }
  const half = mulDiv(amount, rate, 20_000);
  return { taxable: amount, cgst: half, sgst: half, igst: 0, gst: 2 * half };
}

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
