/// <reference types="jest" />

import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { AppError } from '@/common/messages/app-error';
import type { PrismaService } from '@/database/prisma.service';
import { CheckoutConfigService } from '@/modules/checkout/checkout-config.service';
import { CheckoutPreviewDto } from '@/modules/user/checkout/checkout.dto';
import { PlaceOrderDto } from '@/modules/user/orders/orders.dto';
import type { AdminAuditService } from '../audit/admin-audit.service';
import {
  ADMIN_PERMISSION,
  effectiveAdminPermissions,
} from '../admin-permissions';
import { CheckoutRuleResource } from '../checkout-rules/checkout-rules.resource';
import { CheckoutRulesService } from '../checkout-rules/checkout-rules.service';
import { CreateCheckoutRuleDto } from '../checkout-rules/dto';
import {
  CouponAgreementsService,
  CouponWithTerms,
} from '@/modules/coupons/coupon-agreements.service';
import type { CouponEconomicsService } from '@/modules/coupons/coupon-economics.service';
import { toCsv } from '@/modules/coupons/coupon-reports.service';
import { sellerTermsHash } from '@/modules/checkout/coupon-terms';
import { CouponsService } from './coupons.service';
import { CreateCouponDto, UpdateCouponDto } from './dto';

/* eslint-disable @typescript-eslint/no-explicit-any */

const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = { userId: uid(1) };
const NOW = new Date('2026-12-16T11:00:00+05:30');

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'no error',
    (e: AppError) => e.code ?? e.message,
  );
const problems = async (type: new () => object, body: object) =>
  (await validate(plainToInstance(type, body), { whitelist: true })).map(
    (e) => e.property,
  );

beforeEach(() => jest.useFakeTimers({ now: NOW }));
afterEach(() => jest.useRealTimers());

const FEES = {
  name: 'Winter',
  standardDeliveryFee: 49,
  sameDayDeliveryFee: 99,
  feeGstPercent: 18,
  pricesIncludeGst: true,
  sellerDiscountReducesTax: true,
  platformDiscountReducesTax: false,
  allowNonGstSellers: false,
  limitsAfterCoupon: true,
  codEnabled: true,
  codFee: 40,
  prepaidEnabled: false,
  reservationMinutes: 15,
  refundFeesOnPartialCancel: true,
};

describe('checkout rules', () => {
  const rule = (over: Record<string, unknown> = {}) => ({
    ...FEES,
    id: uid(10),
    codMinOrderValue: null,
    codMaxOrderValue: null,
    effectiveFrom: new Date('2026-12-01T00:00:00+05:30'),
    effectiveTo: null as Date | null,
    ...over,
  });

  function setup(rows: ReturnType<typeof rule>[] = []) {
    const audit = { record: jest.fn() };
    const table: Record<string, any> = {
      fields: {},
      findMany: jest.fn(async ({ where }: any) =>
        rows.filter((r) => r.id !== where?.id?.not),
      ),
      findUnique: jest.fn(
        async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null,
      ),
      findFirst: jest.fn(async () => rows[0] ?? null),
      create: jest.fn(async ({ data }: any) => ({ id: uid(11), ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: uid(10), ...data })),
    };
    const prisma: Record<string, any> = {
      checkoutPricingRule: table,
      deliverySetting: {
        findMany: async () => [
          {
            deliveryType: 'STANDARD',
            minOrderValue: null,
            freeDeliveryAbove: '999',
          },
        ],
      },
      taxRule: { findMany: async () => [] },
    };
    prisma.$transaction = (work: any) => work(prisma);
    const config = new CheckoutConfigService({ get: () => undefined } as any);
    const service = new CheckoutRulesService(
      prisma as unknown as PrismaService,
      audit as unknown as AdminAuditService,
      config,
    );
    return { service, table, audit };
  }

  it('has no default for anything that decides money or tax', async () => {
    const missing = await problems(CreateCheckoutRuleDto, { name: 'x' });
    expect(missing.sort()).toEqual(
      [
        'allowNonGstSellers',
        'codEnabled',
        'codFee',
        'feeGstPercent',
        'limitsAfterCoupon',
        'platformDiscountReducesTax',
        'prepaidEnabled',
        'pricesIncludeGst',
        'refundFeesOnPartialCancel',
        'reservationMinutes',
        'sellerDiscountReducesTax',
      ].sort(),
    );
    expect(await problems(CreateCheckoutRuleDto, FEES)).toEqual([]);
  });

  it('writes the rule and the audit log together', async () => {
    const { service, table, audit } = setup();
    await service.create(ADMIN, { ...FEES, effectiveFrom: '2027-01-01' });
    expect(table.create.mock.calls[0][0].data).toMatchObject({
      standardDeliveryFee: 49,
      effectiveFrom: new Date('2027-01-01T00:00:00+05:30'),
      effectiveTo: null,
      createdById: ADMIN.userId,
    });
    expect(audit.record).toHaveBeenCalledWith(
      ADMIN,
      expect.objectContaining({ action: 'CHECKOUT_RULE_CREATED' }),
      expect.anything(),
    );
  });

  it('refuses two rules at the same time, but lets one follow the other', async () => {
    expect(await code(setup([rule()]).service.create(ADMIN, FEES))).toBe(
      'CHECKOUT_RULE_OVERLAP',
    );
    const ending = rule({ effectiveTo: new Date('2027-01-01T00:00:00+05:30') });
    expect(
      await code(
        setup([ending]).service.create(ADMIN, {
          ...FEES,
          effectiveFrom: '2027-01-01',
        }),
      ),
    ).toBe('no error');
  });

  it('answers the same when the database finds the overlap', async () => {
    const { service, table } = setup();
    table.create.mockRejectedValue(
      new Error('conflicting key value violates exclusion constraint "x"'),
    );
    expect(await code(service.create(ADMIN, FEES))).toBe(
      'CHECKOUT_RULE_OVERLAP',
    );
  });

  it('never edits a rule that has started, and never ends one in the past', async () => {
    const { service } = setup([rule()]);
    expect(await code(service.update(ADMIN, uid(10), { codFee: 1 }))).toBe(
      'RULE_ALREADY_STARTED',
    );
    expect(
      await code(service.end(ADMIN, uid(10), { effectiveTo: '2026-12-10' })),
    ).toBe('DATE_RANGE_INVALID');
    const ended = await service.end(ADMIN, uid(10), {});
    expect(ended.effectiveTo).toEqual(NOW);
  });

  it('calls off a rule that has not started', async () => {
    const start = new Date('2027-01-01T00:00:00+05:30');
    const { service } = setup([rule({ effectiveFrom: start })]);
    const row = await service.end(ADMIN, uid(10), {});
    expect(row.effectiveTo).toEqual(start);
    expect(
      CheckoutRuleResource.transform({ ...row, effectiveFrom: start }).state,
    ).toBe('ENDED');
    const off = rule({ effectiveFrom: start, effectiveTo: start });
    expect(
      await code(
        setup([off]).service.create(ADMIN, {
          ...FEES,
          effectiveFrom: '2026-12-20',
        }),
      ),
    ).toBe('no error');
  });

  it('checks the COD limits together with the ones already saved', async () => {
    const { service } = setup([
      rule({
        effectiveFrom: new Date('2027-01-01'),
        codMinOrderValue: new Prisma.Decimal(500),
      }),
    ]);
    expect(
      await code(service.update(ADMIN, uid(10), { codMaxOrderValue: 400 })),
    ).toBe('PRICE_RANGE_INVALID');
  });

  it('previews charges with the delivery limits of the homepage settings', async () => {
    const { service } = setup([rule()]);
    const body = { gstPercent: 5, paymentMethod: 'COD' as const };
    expect(
      await service.preview({ ...body, standardItemsTotal: 998 }),
    ).toMatchObject({ shippingFee: 49, codFee: 40, grandTotal: 1087 });
    expect(
      await service.preview({ ...body, standardItemsTotal: 999 }),
    ).toMatchObject({ shippingFee: 0, grandTotal: 1039, codProblem: null });
    expect(await code(service.preview(body))).toBe('CHECKOUT_INPUT_INVALID');
  });
});

describe('coupons', () => {
  const FIELDS: CreateCouponDto = {
    code: 'save-10',
    title: '10% off',
    discountType: 'PERCENT',
    discountValue: 10,
    maxDiscount: 200,
    fundedBy: 'PLATFORM',
    startsAt: NOW,
    restoreOnCancel: true,
  };
  const row = (over: Record<string, unknown> = {}) => ({
    ...FIELDS,
    id: uid(20),
    code: 'SAVE-10',
    discountValue: new Prisma.Decimal(10),
    maxDiscount: new Prisma.Decimal(200),
    endsAt: null,
    usedCount: 0,
    version: 1,
    minOrderValue: null,
    usageLimit: null,
    usageLimitPerCustomer: null,
    maxDiscountPerCustomer: null,
    restoreLimitPerCustomer: null,
    totalBudget: null,
    dailyBudget: null,
    firstOrderOnly: false,
    paymentMethods: [],
    deliveryTypes: [],
    targets: [] as object[],
    funders: [
      { type: 'PLATFORM', sharePercent: new Prisma.Decimal(100), budget: null },
    ] as object[],
    ...over,
  });
  /** One seller pays for it. */
  const ofSeller = (over: Record<string, unknown> = {}) =>
    row({
      fundedBy: 'SELLER',
      targets: [{ sellerId: uid(5), brandId: null, categoryId: null }],
      funders: [
        { type: 'SELLER', sharePercent: new Prisma.Decimal(100), budget: null },
      ],
      ...over,
    });

  function setup(
    options: { coupon?: object; redemptions?: number; agreed?: number } = {},
  ) {
    const audit = { record: jest.fn() };
    const agreements = { sync: jest.fn(), invite: jest.fn() };
    const coupon = options.coupon ?? row();
    const prisma: Record<string, any> = {
      coupon: {
        findUnique: jest.fn(async () => coupon),
        create: jest.fn(async ({ data }: any) => ({ id: uid(20), ...data })),
        update: jest.fn(async ({ data }: any) => {
          const sentValues = Object.entries(data).filter(
            ([, v]) => v !== undefined,
          );
          return { ...coupon, ...Object.fromEntries(sentValues) };
        }),
      },
      couponTarget: { deleteMany: jest.fn(), createMany: jest.fn() },
      couponFunder: { deleteMany: jest.fn(), createMany: jest.fn() },
      couponBudget: { updateMany: jest.fn() },
      couponAgreement: { count: jest.fn(async () => options.agreed ?? 0) },
      couponRedemption: { count: async () => options.redemptions ?? 0 },
      seller: { count: async ({ where }: any) => where.id.in.length },
      brand: { count: async () => 0 },
      category: { count: async ({ where }: any) => where.id.in.length },
      $queryRaw: jest.fn(),
    };
    prisma.$transaction = (work: any) => work(prisma);
    const service = new CouponsService(
      prisma as unknown as PrismaService,
      audit as unknown as AdminAuditService,
      agreements as unknown as CouponAgreementsService,
      {} as CouponEconomicsService,
    );
    return { service, prisma, audit, agreements };
  }

  it('stores the code in capitals and starts switched off', async () => {
    const { service, prisma, audit } = setup();
    await service.create(ADMIN, { ...FIELDS, sellerIds: [uid(5), uid(5)] });
    const { data } = prisma.coupon.create.mock.calls[0][0];
    expect(data.code).toBe('SAVE-10');
    expect(data.isActive).toBeUndefined(); // the column defaults to false
    expect(data.targets.create).toEqual([{ sellerId: uid(5) }]);
    expect(audit.record).toHaveBeenCalled();
  });

  it.each<[string, Partial<CreateCouponDto>]>([
    ['COUPON_CODE_INVALID', { code: 'SAVE 10%' }],
    ['COUPON_PERCENT_INVALID', { discountValue: 101 }],
    ['COUPON_SELLER_REQUIRED', { fundedBy: 'SELLER' }],
    ['COUPON_SELLER_REQUIRED', { fundedBy: 'SHARED', sellerSharePercent: 50 }],
    ['COUPON_ONE_SELLER', { fundedBy: 'SELLER', sellerIds: [uid(5), uid(6)] }],
    ['COUPON_SHARE_REQUIRED', { fundedBy: 'SHARED', sellerIds: [uid(5)] }],
    [
      'COUPON_SHIPPING_FUNDING',
      {
        discountType: 'FREE_SHIPPING',
        discountValue: 100,
        fundedBy: 'SELLER',
        sellerIds: [uid(5)],
      },
    ],
    ['DATE_RANGE_INVALID', { endsAt: NOW }],
    ['BRAND_NOT_FOUND', { brandIds: [uid(9)] }],
  ])('refuses: %s', async (expected, over) => {
    expect(
      await code(setup().service.create(ADMIN, { ...FIELDS, ...over })),
    ).toBe(expected);
  });

  it('splits the funding and asks the sellers', async () => {
    const { service, prisma, agreements } = setup();
    await service.create(ADMIN, {
      ...FIELDS,
      fundedBy: 'SHARED',
      sellerIds: [uid(5), uid(6)],
      sellerSharePercent: 33.33,
      sellerBudget: 5000,
    });
    expect(prisma.coupon.create.mock.calls[0][0].data.funders.create).toEqual([
      { type: 'SELLER', sharePercent: 33.33, budget: 5000 },
      { type: 'PLATFORM', sharePercent: 66.67, budget: null },
    ]);
    expect(agreements.sync).toHaveBeenCalledTimes(1);
  });

  it('does not turn on a coupon no seller agreed to pay for', async () => {
    const coupon = ofSeller();
    expect(await code(setup({ coupon }).service.activate(ADMIN, uid(20)))).toBe(
      'COUPON_NO_AGREEMENT',
    );
    const { service, prisma } = setup({ coupon, agreed: 1 });
    expect(await code(service.activate(ADMIN, uid(20)))).toBe('no error');
    // Only consent to the present terms counts.
    expect(prisma.couponAgreement.count.mock.calls[0][0].where).toMatchObject({
      status: 'ACCEPTED',
      termsHash: sellerTermsHash(coupon as never),
    });
  });

  it('makes a new version and asks again when the terms change, not for a title', async () => {
    const changed = setup({ coupon: ofSeller() });
    await changed.service.update(ADMIN, uid(20), { minOrderValue: 500 });
    expect(changed.prisma.coupon.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { version: { increment: 1 } } }),
    );
    expect(changed.agreements.sync).toHaveBeenCalledTimes(1);

    const same = setup({ coupon: ofSeller() });
    await same.service.update(ADMIN, uid(20), { title: 'New title' });
    expect(same.prisma.coupon.update).toHaveBeenCalledTimes(1);
    expect(same.agreements.sync).not.toHaveBeenCalled();
  });

  it('moves a changed budget to where orders check it', async () => {
    const { service, prisma } = setup();
    await service.update(ADMIN, uid(20), {
      totalBudget: 900,
      dailyBudget: null,
    });
    const limits = prisma.couponBudget.updateMany.mock.calls.map(
      ([{ where, data }]: any) => [where.kind ?? where.key, data.limitAmount],
    );
    expect(limits).toEqual([
      ['TOTAL', 900],
      ['DAILY', null],
      ['FUNDER:PLATFORM', null],
    ]);
  });

  it('says that a code is taken', async () => {
    const { service, prisma } = setup();
    prisma.coupon.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('x', {
        code: 'P2002',
        clientVersion: '6',
      }),
    );
    expect(await code(service.create(ADMIN, FIELDS))).toBe('COUPON_CODE_TAKEN');
  });

  it.each<[string, UpdateCouponDto]>([
    ['code', { code: 'OTHER' }],
    ['discount', { discountValue: 20 }],
    ['maximum', { maxDiscount: null }],
    ['funding', { fundedBy: 'SELLER', sellerIds: [uid(5)] }],
    [
      'shares',
      { fundedBy: 'SHARED', sellerIds: [uid(5)], sellerSharePercent: 40 },
    ],
    ['targets', { categoryIds: [uid(6)] }],
  ])('fixes the %s of a used coupon', async (_name, dto) => {
    const { service, prisma } = setup({ redemptions: 1 });
    expect(await code(service.update(ADMIN, uid(20), dto))).toBe(
      'COUPON_ALREADY_USED',
    );
    expect(prisma.coupon.update).not.toHaveBeenCalled();
    expect(await code(setup().service.update(ADMIN, uid(20), dto))).toBe(
      'no error',
    );
  });

  it('accepts the same values back, with new dates and limits', async () => {
    const { service } = setup({ redemptions: 1 });
    expect(
      await code(
        service.update(ADMIN, uid(20), {
          code: 'save-10',
          discountValue: 10,
          maxDiscount: 200,
          sellerIds: [],
          endsAt: new Date('2027-01-01'),
          usageLimit: 50,
        }),
      ),
    ).toBe('no error');
  });

  it('does not lower the limit below what was used', async () => {
    const { service } = setup({ coupon: row({ usedCount: 8 }) });
    expect(await code(service.update(ADMIN, uid(20), { usageLimit: 7 }))).toBe(
      'COUPON_USAGE_TOO_LOW',
    );
  });

  it('does not turn an expired coupon on', async () => {
    const { service } = setup({ coupon: row({ endsAt: NOW }) });
    expect(await code(service.activate(ADMIN, uid(20)))).toBe('COUPON_EXPIRED');
  });
});

describe('seller agreements', () => {
  const SELLER = uid(5);
  const coupon = {
    id: uid(20),
    code: 'SHOP',
    version: 3,
    title: 'Shop',
    discountType: 'PERCENT',
    discountValue: '10',
    maxDiscount: null,
    minOrderValue: null,
    startsAt: NOW,
    endsAt: null as Date | null,
    usageLimit: null,
    usageLimitPerCustomer: null,
    maxDiscountPerCustomer: null,
    firstOrderOnly: false,
    paymentMethods: [],
    deliveryTypes: [],
    restoreOnCancel: true,
    restoreLimitPerCustomer: null,
    funders: [{ type: 'SELLER', sharePercent: '100' }],
    targets: [{ sellerId: SELLER, brandId: null, categoryId: null }],
  };
  const hash = sellerTermsHash(coupon as never);

  function setup(over: Record<string, unknown> = {}, spent = 0) {
    const agreement: Record<string, any> = {
      id: uid(30),
      couponId: coupon.id,
      sellerId: SELLER,
      status: 'INVITED',
      termsHash: hash,
      ...over,
    };
    const prisma: Record<string, any> = {
      $queryRaw: jest.fn(),
      coupon: { findUniqueOrThrow: async () => coupon },
      couponAgreement: {
        findFirst: async ({ where }: any) =>
          where.sellerId === SELLER ? agreement : null,
        findUniqueOrThrow: async () => agreement,
        findMany: async () => [agreement],
        count: async () => 1,
        update: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(async () => ({ id: uid(31) })),
        createMany: jest.fn(),
      },
      couponBudget: {
        findUnique: async () => ({
          reserved: 0,
          confirmed: spent,
          reversed: 0,
        }),
        upsert: jest.fn(),
      },
    };
    prisma.$transaction = (work: any) => work(prisma);
    const service = new CouponAgreementsService(
      prisma as unknown as PrismaService,
    );
    const accept = (input: object = {}, seller = SELLER) =>
      service.accept(seller, uid(40), uid(30), {
        maxCommitment: 1000,
        termsHash: hash,
        ...input,
      });
    return { service, prisma, accept };
  }

  it('records who agreed, when, to what, and up to how much', async () => {
    const { prisma, accept } = setup();
    expect(await accept()).toBe(uid(30));
    expect(prisma.couponAgreement.update).toHaveBeenCalledWith({
      where: { id: uid(30) },
      data: {
        status: 'ACCEPTED',
        maxCommitment: '1000.00',
        respondedById: uid(40),
        respondedAt: NOW,
      },
    });
    expect(prisma.couponBudget.upsert.mock.calls[0][0]).toMatchObject({
      create: { kind: 'SELLER', limitAmount: '1000.00' },
      update: { limitAmount: '1000.00' },
    });
  });

  it('never edits an agreement: another commitment is a new one', async () => {
    const { prisma, accept } = setup({ status: 'ACCEPTED' });
    expect(await accept({ maxCommitment: 2000 })).toBe(uid(31));
    expect(prisma.couponAgreement.update.mock.calls[0][0].data.status).toBe(
      'ENDED',
    );
    expect(prisma.couponAgreement.create.mock.calls[0][0].data).toMatchObject({
      status: 'ACCEPTED',
      maxCommitment: '2000.00',
      termsHash: hash,
      couponVersion: 3,
    });
  });

  it.each([
    ['CAMPAIGN_TERMS_CHANGED', { termsHash: 'f'.repeat(64) }, {}, 0],
    ['CAMPAIGN_TERMS_CHANGED', {}, { termsHash: 'old' }, 0],
    ['CAMPAIGN_NOT_OPEN', {}, { status: 'ENDED' }, 0],
    ['CAMPAIGN_NOT_OPEN', {}, { status: 'DECLINED' }, 0],
    ['CAMPAIGN_COMMITMENT_TOO_LOW', {}, { status: 'ACCEPTED' }, 1000.01],
  ])('does not agree: %s', async (expected, input, over, spent) => {
    const { prisma, accept } = setup(over, spent);
    expect(await code(accept(input))).toBe(expected);
    expect(prisma.couponAgreement.update).not.toHaveBeenCalled();
  });

  it("does not show another seller's campaign", async () => {
    expect(await code(setup().accept({}, uid(6)))).toBe(
      'SELLER_CAMPAIGN_NOT_FOUND',
    );
  });

  it('ends consent to old terms and asks again', async () => {
    const { service, prisma } = setup({ termsHash: 'old' });
    await service.sync(
      prisma as any,
      coupon as unknown as CouponWithTerms,
      NOW,
    );
    expect(prisma.couponAgreement.updateMany.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ status: 'ENDED' }),
    );
    expect(
      prisma.couponAgreement.createMany.mock.calls[0][0].data,
    ).toMatchObject([{ sellerId: SELLER, termsHash: hash }]);
  });

  it('leaves consent alone that still fits', async () => {
    const { service, prisma } = setup({ status: 'ACCEPTED' });
    await service.sync(
      prisma as any,
      coupon as unknown as CouponWithTerms,
      NOW,
    );
    expect(prisma.couponAgreement.updateMany).not.toHaveBeenCalled();
    expect(prisma.couponAgreement.createMany).not.toHaveBeenCalled();
  });
});

describe('the report as a file', () => {
  it('never becomes a formula, and quotes what has to be quoted', () => {
    const csv = toCsv(
      [
        { key: 'title', title: 'Title' },
        { key: 'net', title: 'Net' },
      ],
      [
        { title: '=HYPERLINK("http://x")', net: -5 },
        { title: 'Shirts, "blue"', net: 10.5 },
        { title: null, net: 0 },
      ],
    );
    expect(csv.split('\r\n')).toEqual([
      'Title,Net',
      '"\'=HYPERLINK(""http://x"")",-5',
      '"Shirts, ""blue""",10.5',
      ',0',
    ]);
  });
});

describe('permissions', () => {
  const codes = [
    ADMIN_PERMISSION.CHECKOUT_READ,
    ADMIN_PERMISSION.CHECKOUT_MANAGE,
    ADMIN_PERMISSION.COUPON_READ,
    ADMIN_PERMISSION.COUPON_MANAGE,
  ];

  it('gives the money rules to the super admin only', () => {
    expect(effectiveAdminPermissions('SUPER_ADMIN', [])).toEqual(
      expect.arrayContaining(codes),
    );
    const content = effectiveAdminPermissions('CONTENT_MANAGER', [
      'homepage.read',
    ]);
    expect(content.filter((c) => (codes as string[]).includes(c))).toEqual([]);
  });
});

describe('checkout requests', () => {
  const body = {
    source: 'cart',
    addressId: uid(1),
    deliveryType: 'same day',
    paymentMethod: 'cod',
  };

  it('reads choices in any case', async () => {
    const dto = plainToInstance(CheckoutPreviewDto, body);
    expect(await validate(dto)).toEqual([]);
    expect(dto).toMatchObject({
      source: 'CART',
      deliveryType: 'SAME_DAY',
      paymentMethod: 'COD',
    });
  });

  it('refuses an empty selection: it must not mean the whole cart', async () => {
    expect(
      await problems(CheckoutPreviewDto, { ...body, cartItemIds: [] }),
    ).toEqual(['cartItemIds']);
    expect(
      await problems(CheckoutPreviewDto, { ...body, cartItemIds: null }),
    ).toEqual([]);
  });

  it('drops prices and sellers that a client adds', async () => {
    const dto = plainToInstance(CheckoutPreviewDto, {
      ...body,
      grandTotal: 1,
      sellerId: uid(2),
    });
    await validate(dto, { whitelist: true });
    expect(Object.keys(dto)).not.toEqual(
      expect.arrayContaining(['grandTotal']),
    );
  });

  it('limits quantities', async () => {
    const buy = (quantity: unknown) =>
      problems(CheckoutPreviewDto, {
        ...body,
        source: 'BUY_NOW',
        items: [{ listingId: uid(3), quantity }],
      });
    expect(await buy(10)).toEqual([]);
    for (const bad of [0, 11, 1.5, -1])
      expect(await buy(bad)).toEqual(['items']);
  });

  it('needs a token and a payment method to place an order', async () => {
    const without = { ...body, paymentMethod: undefined };
    expect((await problems(PlaceOrderDto, without)).sort()).toEqual([
      'checkoutToken',
      'paymentMethod',
    ]);
  });
});
