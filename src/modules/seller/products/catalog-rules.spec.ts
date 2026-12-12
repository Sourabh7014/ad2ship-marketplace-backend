/// <reference types="jest" />

import { AttributeInputType } from '@prisma/client';
import {
  AttributeDef,
  HSN_REGEX,
  VARIANT_CODE_MAX,
  availableUnits,
  checkAttributes,
  checkMeasurements,
  isValidPrice,
  istToday,
  liveBlockers,
  retiredSku,
  sizeKey,
  slugify,
  variantCode,
} from './catalog-rules';

const PRODUCT_ID = '0193f2a4-5b6c-7d8e-9f01-23456789abcd';

const defs: AttributeDef[] = [
  {
    code: 'fabric',
    label: 'Fabric',
    inputType: AttributeInputType.SELECT,
    allowedValues: ['Cotton', 'Linen'],
    isMandatory: true,
  },
  {
    code: 'occasion',
    label: 'Occasion',
    inputType: AttributeInputType.MULTI_SELECT,
    allowedValues: ['Casual', 'Party'],
    isMandatory: false,
  },
  {
    code: 'gsm',
    label: 'GSM',
    inputType: AttributeInputType.NUMBER,
    allowedValues: [],
    isMandatory: false,
  },
  {
    code: 'pockets',
    label: 'Has pockets',
    inputType: AttributeInputType.BOOLEAN,
    allowedValues: [],
    isMandatory: false,
  },
  {
    code: 'wash_care',
    label: 'Wash Care',
    inputType: AttributeInputType.TEXT,
    allowedValues: [],
    isMandatory: false,
  },
];

describe('variant code (product_variants.variant_code is VarChar(60))', () => {
  it('is AD2-<12 hex of the product id>-<size>', () => {
    expect(variantCode(PRODUCT_ID, 'M')).toBe('AD2-23456789ABCD-M');
    expect(variantCode(PRODUCT_ID, 'UK 8')).toBe('AD2-23456789ABCD-UK-8');
    expect(variantCode(PRODUCT_ID, 'Free Size')).toBe(
      'AD2-23456789ABCD-FREE-SIZE',
    );
  });

  it('never gets near the column limit, even for the longest size code', () => {
    const code = variantCode(PRODUCT_ID, 'X'.repeat(20));
    expect(code.length).toBeLessThanOrEqual(37);
    expect(code.length).toBeLessThan(VARIANT_CODE_MAX);
    expect(code).not.toContain(PRODUCT_ID); // the full UUID never goes in
  });

  it('matches sizes however they are typed', () => {
    expect(sizeKey('uk 8')).toBe(sizeKey('UK-8'));
    expect(sizeKey('3-4Y')).toBe('34Y');
  });
});

describe('price rule 0 < selling price ≤ MRP (not a DB CHECK)', () => {
  it.each([
    [999, 499, true],
    [999, 999, true],
    [999, 999.01, false],
    [999, 0, false],
    [999, -1, false],
    ['1299.00', '1299', true],
    [0.3, 0.1 + 0.2, true], // no floating-point surprise
  ])('mrp %p, selling %p → %p', (mrp, sp, ok) => {
    expect(isValidPrice(mrp, sp)).toBe(ok);
  });
});

describe('stock', () => {
  it('available = on hand − reserved − safety stock, never below 0', () => {
    expect(availableUnits({ onHand: 10, reserved: 3, safetyStock: 2 })).toBe(5);
    expect(availableUnits({ onHand: 2, reserved: 1, safetyStock: 5 })).toBe(0);
  });
});

describe('product attributes against category_attributes', () => {
  it('cleans values: canonical choice spelling, numbers, booleans', () => {
    const r = checkAttributes(
      {
        fabric: 'cotton',
        occasion: ['party', 'Casual', 'party'],
        gsm: '180',
        pockets: 'yes',
        wash_care: '  Machine wash ',
      },
      defs,
      true,
    );
    expect(r.errors).toEqual([]);
    expect(r.value).toEqual({
      fabric: 'Cotton',
      occasion: ['Party', 'Casual'],
      gsm: 180,
      pockets: true,
      wash_care: 'Machine wash',
    });
  });

  it('rejects unknown codes and values outside the allowed list', () => {
    const r = checkAttributes(
      { fabric: 'Silk', colourway: 'x', gsm: 'heavy' },
      defs,
      false,
    );
    expect(r.invalid.map((e) => e.field).sort()).toEqual([
      'attributes.colourway',
      'attributes.fabric',
      'attributes.gsm',
    ]);
  });

  it('lets a draft skip mandatory fields, but not an active product', () => {
    expect(checkAttributes({}, defs, false).errors).toEqual([]);
    const strict = checkAttributes({}, defs, true);
    expect(strict.missing).toEqual(['Fabric']);
    expect(strict.errors).toEqual([
      { field: 'attributes.fabric', message: 'Fabric is required.' },
    ]);
  });

  it('lists what stops a product from becoming active', () => {
    expect(
      liveBlockers({
        imageCount: 0,
        activeSizeCount: 0,
        attributes: checkAttributes({ fabric: 'Silk' }, defs, true),
      }),
    ).toEqual([
      'at least one image',
      'at least one size',
      'valid values for product details',
    ]);
    expect(
      liveBlockers({
        imageCount: 1,
        activeSizeCount: 1,
        attributes: checkAttributes({}, defs, true),
      }),
    ).toEqual(['product details (Fabric)']);
  });
});

describe('size chart measurements', () => {
  it('keeps the standard size spelling and rejects repeats / unknown sizes', () => {
    const ok = checkMeasurements(
      [
        { size: 'm', chest: 40 },
        { size: 'L', chest: 42, length: '29' },
      ],
      ['S', 'M', 'L'],
    );
    expect(ok).toEqual({
      ok: true,
      rows: [
        { size: 'M', chest: 40 },
        { size: 'L', chest: 42, length: '29' },
      ],
    });
    expect(
      checkMeasurements([{ size: 'M' }, { size: 'm' }], ['M']),
    ).toMatchObject({ ok: false });
    expect(checkMeasurements([{ size: 'XXXL' }], ['M'])).toMatchObject({
      ok: false,
    });
    expect(checkMeasurements([], ['M'])).toMatchObject({ ok: false });
    expect(
      checkMeasurements([{ size: 'M', 'bad key': 1 }], ['M']),
    ).toMatchObject({ ok: false });
  });
});

describe('small helpers', () => {
  it('HSN is 4, 6 or 8 digits', () => {
    expect(['6109', '610910', '61091000'].every((c) => HSN_REGEX.test(c))).toBe(
      true,
    );
    expect(
      ['610', '61091', '6109100', 'ABCD'].some((c) => HSN_REGEX.test(c)),
    ).toBe(false);
  });

  it('slugs brand names', () => {
    expect(slugify('Lakmé Absolute')).toBe('lakme-absolute');
    expect(slugify('H&M')).toBe('h-and-m');
  });

  it('frees a seller SKU without overflowing VarChar(120)', () => {
    const sku = retiredSku('S'.repeat(120), PRODUCT_ID);
    expect(sku.length).toBe(120);
    expect(sku.endsWith('~del-6789abcd')).toBe(true);
  });

  it("uses India's date for valid-until checks", () => {
    // 20:00 UTC on 31 Mar = 01:30 IST on 1 Apr
    expect(istToday(new Date('2027-03-31T20:00:00Z')).toISOString()).toBe(
      '2027-04-01T00:00:00.000Z',
    );
  });
});
