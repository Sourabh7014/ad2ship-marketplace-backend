/// <reference types="jest" />

import {
  CommissionScope,
  PaymentAttemptStatus,
  PaymentMethod,
  PaymentStatus,
  PayoutStatus,
  RefundStatus,
} from '@prisma/client';
import {
  formatRupees,
  istDateRange,
  lineRefundPaise,
  paidPaise,
  paiseToAmount,
  paymentStatusAfterRefund,
  refundTotals,
  reservedByBalance,
} from './orders/order-rules';
import { PAYOUT_FROM, ledgerSummary } from './payouts/ledger-rules';
import {
  commissionPaise,
  dateOnly,
  dateRangesOverlap,
  periodsOverlap,
  pickCommissionRule,
  pickTaxRule,
  priceRangesOverlap,
} from './settings/settings-rules';

describe('order money rules', () => {
  const prepaid = {
    paymentMethod: PaymentMethod.PREPAID,
    paymentStatus: PaymentStatus.PAID,
    grandTotal: '1048.00',
  };

  it('prepaid: only captured payments count as paid', () => {
    expect(
      paidPaise(prepaid, [
        { status: PaymentAttemptStatus.FAILED, amount: '1048.00' },
        { status: PaymentAttemptStatus.CAPTURED, amount: '1048.00' },
      ]),
    ).toBe(104800);
  });

  it('COD: paid only once the cash is collected (also after refunds)', () => {
    const cod = { ...prepaid, paymentMethod: PaymentMethod.COD };
    expect(
      paidPaise({ ...cod, paymentStatus: PaymentStatus.COD_PENDING }, []),
    ).toBe(0);
    expect(
      paidPaise({ ...cod, paymentStatus: PaymentStatus.COD_COLLECTED }, []),
    ).toBe(104800);
    expect(
      paidPaise(
        { ...cod, paymentStatus: PaymentStatus.PARTIALLY_REFUNDED },
        [],
      ),
    ).toBe(104800);
  });

  it('failed refunds free the amount again; pending ones are already promised', () => {
    expect(
      refundTotals(104800, [
        { status: RefundStatus.PROCESSED, amount: '100.00' },
        { status: RefundStatus.PENDING, amount: '200.00' },
        { status: RefundStatus.PROCESSING, amount: '50.00' },
        { status: RefundStatus.FAILED, amount: '600.00' },
      ]),
    ).toEqual({ refunded: 10000, inProgress: 25000, refundable: 69800 });
    expect(
      refundTotals(1000, [{ status: RefundStatus.PROCESSED, amount: '20.00' }])
        .refundable,
    ).toBe(0);
  });

  it('payment status after refunds', () => {
    expect(paymentStatusAfterRefund(PaymentStatus.PAID, 1000, 0)).toBe(
      PaymentStatus.PAID,
    );
    expect(paymentStatusAfterRefund(PaymentStatus.PAID, 1000, 400)).toBe(
      PaymentStatus.PARTIALLY_REFUNDED,
    );
    expect(
      paymentStatusAfterRefund(PaymentStatus.COD_COLLECTED, 1000, 1000),
    ).toBe(PaymentStatus.REFUNDED);
  });

  it('a returned unit gets its share of the line total', () => {
    expect(lineRefundPaise('998.00', 2, 1)).toBe(49900);
    expect(lineRefundPaise('100.00', 3, 1)).toBe(3333);
    expect(lineRefundPaise('100.00', 3, 5)).toBe(10000); // never more than the line
  });

  it('net reserved units per balance from the movement ledger', () => {
    const net = reservedByBalance([
      { inventoryBalanceId: 'a', reservedDelta: 3 },
      { inventoryBalanceId: 'a', reservedDelta: -1 },
      { inventoryBalanceId: 'b', reservedDelta: 2 },
      { inventoryBalanceId: 'b', reservedDelta: -2 },
    ]);
    expect([...net]).toEqual([['a', 2]]);
  });

  it('formats money', () => {
    expect(paiseToAmount(104800)).toBe('1048.00');
    expect(formatRupees(12345678)).toBe('1,23,456.78');
  });

  it('date filters use Indian days, both ends included', () => {
    expect(istDateRange('2026-12-01', '2026-12-01')).toEqual({
      gte: new Date('2026-11-30T18:30:00.000Z'),
      lt: new Date('2026-12-01T18:30:00.000Z'),
    });
    expect(istDateRange()).toBeUndefined();
  });
});

describe('seller ledger', () => {
  it('pays out only eligible credits, debits count at once', () => {
    expect(
      ledgerSummary({
        credits: 150000,
        eligibleCredits: 100000,
        debits: 10000,
      }),
    ).toEqual({ balance: 140000, payable: 90000, onHold: 50000 });
    expect(
      ledgerSummary({ credits: 1000, eligibleCredits: 0, debits: 5000 })
        .payable,
    ).toBe(0);
  });

  it('payout moves', () => {
    expect(PAYOUT_FROM.paid).toContain(PayoutStatus.PROCESSING);
    expect(PAYOUT_FROM.initiate).not.toContain(PayoutStatus.ON_HOLD);
    expect(PAYOUT_FROM.failed).toContain(PayoutStatus.ON_HOLD);
  });
});

describe('commission rules', () => {
  const at = new Date('2027-01-15T10:00:00Z');
  const base = {
    categoryId: null,
    brandId: null,
    sellerId: null,
    minSellingPrice: null,
    maxSellingPrice: null,
    fixedFee: '0',
    priority: 0,
    effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    effectiveTo: null,
  };
  const rules = [
    {
      ...base,
      id: 'default',
      scope: CommissionScope.DEFAULT,
      commissionPercent: '10',
    },
    {
      ...base,
      id: 'master',
      scope: CommissionScope.CATEGORY,
      categoryId: 'apparel',
      commissionPercent: '12',
    },
    {
      ...base,
      id: 'type',
      scope: CommissionScope.CATEGORY,
      categoryId: 'tshirts',
      commissionPercent: '15',
    },
    {
      ...base,
      id: 'brand',
      scope: CommissionScope.BRAND,
      brandId: 'b1',
      commissionPercent: '9',
    },
    {
      ...base,
      id: 'seller-cheap',
      scope: CommissionScope.SELLER,
      sellerId: 's1',
      maxSellingPrice: '499.99',
      commissionPercent: '5',
    },
    {
      ...base,
      id: 'old',
      scope: CommissionScope.SELLER,
      sellerId: 's1',
      commissionPercent: '1',
      effectiveTo: new Date('2026-06-01T00:00:00Z'),
    },
  ];
  const chain = ['tshirts', 'topwear', 'apparel'];

  it('the closest category beats its parents and the default', () => {
    expect(
      pickCommissionRule(rules, { categoryChain: chain, sellingPrice: 499, at })
        ?.id,
    ).toBe('type');
    expect(
      pickCommissionRule(rules, {
        categoryChain: ['jeans', 'bottomwear', 'apparel'],
        sellingPrice: 499,
        at,
      })?.id,
    ).toBe('master');
  });

  it('seller > brand > category, within its price range and period', () => {
    const ctx = { sellerId: 's1', brandId: 'b1', categoryChain: chain, at };
    expect(pickCommissionRule(rules, { ...ctx, sellingPrice: 499 })?.id).toBe(
      'seller-cheap',
    );
    expect(pickCommissionRule(rules, { ...ctx, sellingPrice: 999 })?.id).toBe(
      'brand',
    );
  });

  it('priority breaks ties', () => {
    const tie = [
      { ...rules[0], id: 'low' },
      { ...rules[0], id: 'high', priority: 5 },
    ];
    expect(
      pickCommissionRule(tie, { categoryChain: [], sellingPrice: 10, at })?.id,
    ).toBe('high');
  });

  it('commission amount', () => {
    expect(
      commissionPaise({ commissionPercent: '15', fixedFee: '0' }, 499),
    ).toBe(7485);
    expect(
      commissionPaise({ commissionPercent: '8', fixedFee: '5' }, 499),
    ).toBe(4492);
  });

  it('overlaps', () => {
    expect(
      priceRangesOverlap(
        { min: null, max: '1000' },
        { min: '1000.01', max: null },
      ),
    ).toBe(false);
    expect(
      priceRangesOverlap(
        { min: null, max: '1000' },
        { min: '1000', max: null },
      ),
    ).toBe(true);
    const d = (s: string) => new Date(s);
    expect(
      periodsOverlap(
        { from: d('2027-01-01'), to: d('2027-02-01') },
        { from: d('2027-02-01'), to: null },
      ),
    ).toBe(false);
    expect(
      dateRangesOverlap(
        { from: d('2027-01-01'), to: d('2027-02-01') },
        { from: d('2027-02-01'), to: null },
      ),
    ).toBe(true);
  });
});

describe('GST rules', () => {
  const day = dateOnly('2027-01-15');
  const rule = (hsnPrefix: string, rate: string, extra: object = {}) => ({
    hsnPrefix,
    gstRatePercent: rate,
    minUnitPrice: null,
    maxUnitPrice: null,
    effectiveFrom: dateOnly('2025-01-01'),
    effectiveTo: null,
    ...extra,
  });
  const rules = [
    rule('61', '5', { maxUnitPrice: '1000' }),
    rule('61', '12', { minUnitPrice: '1000.01' }),
    rule('6109', '18', { effectiveFrom: dateOnly('2027-02-01') }),
  ];

  it('picks the price slab', () => {
    expect(pickTaxRule(rules, '6109', 499, day)?.gstRatePercent).toBe('5');
    expect(pickTaxRule(rules, '6109', 1500, day)?.gstRatePercent).toBe('12');
  });

  it('a longer HSN prefix wins once it applies; the last day is included', () => {
    expect(
      pickTaxRule(rules, '6109', 499, dateOnly('2027-02-01'))?.gstRatePercent,
    ).toBe('18');
    const ended = [rule('61', '5', { effectiveTo: dateOnly('2027-01-15') })];
    expect(pickTaxRule(ended, '6109', 10, day)).not.toBeNull();
    expect(pickTaxRule(ended, '6109', 10, dateOnly('2027-01-16'))).toBeNull();
  });
});
