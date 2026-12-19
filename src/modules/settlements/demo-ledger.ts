import { Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import {
  addDays,
  commissionPaise,
  pickCommissionRule,
} from '@/modules/admin/settings/settings-rules';
import { allocate, sum } from '@/modules/checkout/money';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { localDemoEnabled } from './local-demo';

type Tx = Prisma.TransactionClient;
export async function demoPolicy(db: Tx, sellerId: string) {
  const active = await db.demoSettlementPolicy.findMany({
    where: {
      active: true,
      archived: false,
      OR: [{ sellerId }, { sellerId: null }],
    },
  });
  const row = active.find((rule) => rule.sellerId === sellerId) ?? active[0];
  if (!row) throw new AppError('DEMO_RULE_REQUIRED');
  return { ...row, feeTaxPercent: Number(row.feeTaxPercent) };
}

// A return, early release and payout for the same seller must see each other's writes.
export async function lockDemoSeller(tx: Tx, sellerId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'demo-settlement:' + sellerId}::text))`;
}

const percent = (base: number, rate: number) =>
  Number((BigInt(base) * BigInt(Math.round(rate * 1000)) + 50000n) / 100000n);

/** Snapshots earnings once, at the actual demo delivery time. Customer shipping and COD are excluded. */
export async function creditDemoPackage(tx: Tx, id: string) {
  if (!localDemoEnabled()) return;
  const part = await tx.fulfillmentOrder.findFirst({
    where: {
      id,
      status: 'DELIVERED',
      events: { some: { eventType: 'DEMO_DELIVERED' } },
      order: { payments: { none: { sandbox: false } } },
    },
    select: {
      sellerId: true,
      deliveredAt: true,
      items: {
        where: { status: { not: 'CANCELLED' } },
        select: {
          id: true,
          sellerId: true,
          unitSellingPrice: true,
          lineTotal: true,
          taxableValue: true,
          quantity: true,
          productVariant: {
            select: {
              catalogProduct: {
                select: {
                  brandId: true,
                  category: {
                    select: {
                      id: true,
                      parentId: true,
                      parent: { select: { parentId: true } },
                    },
                  },
                },
              },
            },
          },
          discountAllocations: { include: { contributions: true } },
          returnRequests: {
            where: {
              type: 'RETURN',
              status: { in: ['QC_PASSED', 'REFUND_INITIATED', 'COMPLETED'] },
            },
            select: { id: true, quantity: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
  });
  if (!part?.deliveredAt) return;
  const at = part.deliveredAt;
  const day = new Date(
    new Date(at.getTime() + 19800000).toISOString().slice(0, 10) + 'T00:00:00Z',
  );
  await lockDemoSeller(tx, part.sellerId);
  const policy = await demoPolicy(tx, part.sellerId);
  const rules = await tx.commissionRule.findMany({
    where: { effectiveFrom: { lte: at } },
    orderBy: { id: 'asc' },
  });
  const rates = await tx.statutoryRate.findMany({
    where: {
      effectiveFrom: { lte: day },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });
  const rate = (code: 'GST_TCS' | 'TDS_194O') =>
    Number(rates.find((r) => r.code === code)?.ratePercent ?? 0);
  for (const item of part.items) {
    if (item.sellerId !== part.sellerId) throw new AppError('STATUS_CHANGED');
    const { category, brandId } = item.productVariant.catalogProduct;
    const rule = policy.sellerId
      ? null
      : pickCommissionRule(rules, {
          sellerId: part.sellerId,
          brandId,
          at,
          sellingPrice: item.unitSellingPrice,
          categoryChain: [
            category.id,
            category.parentId,
            category.parent?.parentId,
          ].filter((v): v is string => !!v),
        });
    const plan = rule ?? policy;
    const price = toPaise(item.unitSellingPrice);
    const allocation = item.discountAllocations[0];
    // Add back externally funded discounts. Only seller contributions reduce the seller's proceeds.
    const original = Array.from(
      { length: item.quantity },
      (_, i) => price - (allocation?.unitAmounts[i] ?? 0),
    );
    const extraTax = allocate(
      Math.max(0, toPaise(item.lineTotal) - sum(original)),
      original,
    );
    const proceeds = original.map(
      (value, i) =>
        value +
        extraTax[i] +
        sum(
          (allocation?.contributions ?? [])
            .filter((c) => c.funderType !== 'SELLER')
            .map((c) => c.unitAmounts[i] ?? 0),
        ),
    );
    const gross = sum(proceeds);
    const taxable = allocate(toPaise(item.taxableValue), proceeds);
    const fixed = toPaise(plan.fixedFee);
    const pct = commissionPaise(plan, item.unitSellingPrice) - fixed;
    let commission = 0,
      fee = 0,
      feeTax = 0,
      tcs = 0,
      tds = 0;
    const unitNet = proceeds.map((unit, i) => {
      // A demo deduction cannot exceed this unit's proceeds.
      let left = unit;
      function charge(n: number) {
        const paid = Math.min(left, n);
        left -= paid;
        return paid;
      }
      const c = charge(pct),
        f = charge(fixed);
      commission += c;
      fee += f;
      feeTax += charge(percent(c + f, policy.feeTaxPercent));
      tcs += charge(percent(taxable[i], rate('GST_TCS')));
      tds += charge(percent(taxable[i], rate('TDS_194O')));
      return BigInt(left);
    });
    await tx.demoSettlementEntry.createMany({
      skipDuplicates: true,
      data: [
        {
          key: 'sale:' + item.id,
          kind: 'SALE',
          sellerId: part.sellerId,
          orderItemId: item.id,
          amount: BigInt(gross - commission - fee - feeTax - tcs - tds),
          gross: BigInt(gross),
          commission: BigInt(commission),
          fee: BigInt(fee),
          feeTax: BigInt(feeTax),
          tcs: BigInt(tcs),
          tds: BigInt(tds),
          units: item.quantity,
          unitNet,
          createdAt: at,
          eligibleAt: addDays(at, policy.holdDays),
          note: `${rule ? rule.scope.toLowerCase() + ' rule' : policy.name} · ${plan.commissionPercent}% commission · ₹${Number(plan.fixedFee).toFixed(2)} per unit`,
        },
      ],
    });
    for (const ret of item.returnRequests)
      await reverseDemoReturn(tx, item.id, ret.quantity, ret.id);
  }
}

/** Simulated returns and approved returns share the original unit amounts. Never reverse twice. */
export async function reverseDemoReturn(
  tx: Tx,
  itemId: string,
  qty: number,
  returnId: string,
  manual?: { sellerId: string; reason: string },
) {
  if (!localDemoEnabled()) return;
  const sale = await tx.demoSettlementEntry.findUnique({
    where: { key: 'sale:' + itemId },
  });
  if (!sale || (manual && manual.sellerId !== sale.sellerId)) {
    if (manual) throw new AppError('STATUS_CHANGED');
    return;
  }
  await lockDemoSeller(tx, sale.sellerId);
  const key = 'return:' + returnId;
  if (await tx.demoSettlementEntry.findUnique({ where: { key } })) return;
  const { _sum } = await tx.demoSettlementEntry.aggregate({
    where: { orderItemId: itemId, kind: 'RETURN' },
    _sum: { units: true },
  });
  const start = _sum.units ?? 0;
  const units = Math.min(qty, sale.units - start);
  if (manual && (units !== qty || units <= 0))
    throw new AppError('STATUS_CHANGED');
  if (units <= 0) return;
  const amount = sale.unitNet
    .slice(start, start + units)
    .reduce((a, b) => a + b, 0n);
  await tx.demoSettlementEntry.create({
    data: {
      key,
      kind: 'RETURN',
      sellerId: sale.sellerId,
      orderItemId: itemId,
      amount,
      units,
      note: manual
        ? 'Demo return · ' + manual.reason
        : 'Return approved after quality check',
    },
  });
}
