import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { DemoAccountResource } from './settlements.resource';

type Db = Prisma.TransactionClient;
export const revisionOf = (data: unknown) =>
  createHash('sha256').update(JSON.stringify(data)).digest('hex');
const money = (paise: bigint) => Number(paise) / 100;

export async function demoAccount(
  db: Db,
  sellerId: string,
  now = new Date(),
): Promise<DemoAccountResource> {
  const seller = await db.seller.findUniqueOrThrow({
    where: { id: sellerId },
    select: {
      id: true,
      displayName: true,
      accountStatus: true,
      deletedAt: true,
    },
  });
  const bank = await db.sellerBankAccount.findFirst({
    where: {
      sellerId,
      isPrimary: true,
      verificationStatus: 'VERIFIED',
      supersededAt: null,
      OR: [{ payoutsEnabledFrom: null }, { payoutsEnabledFrom: { lte: now } }],
    },
    select: { id: true },
  });
  const rows = await db.demoSettlementEntry.findMany({
    where: { sellerId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: {
      orderItem: {
        select: {
          productTitle: true,
          order: { select: { orderNumber: true } },
        },
      },
    },
  });
  const released = new Set(
    rows.filter((r) => r.kind === 'RELEASE').map((r) => r.orderItemId),
  );
  const returned = new Map<string, { units: number; amount: bigint }>();
  let paid = 0n,
    reversed = 0n,
    pending = 0n,
    eligible = 0n;
  for (const row of rows) {
    if (row.kind === 'PAYOUT') paid += row.amount;
    if (row.kind !== 'RETURN' || !row.orderItemId) continue;
    reversed += row.amount;
    const previous = returned.get(row.orderItemId);
    returned.set(row.orderItemId, {
      units: row.units + (previous?.units ?? 0),
      amount: row.amount + (previous?.amount ?? 0n),
    });
  }
  const entries = rows.map((row) => {
    const sale = row.kind === 'SALE';
    const reversedLine =
      sale && row.orderItemId ? returned.get(row.orderItemId) : undefined;
    const remaining = sale ? row.units - (reversedLine?.units ?? 0) : 0;
    const held = !!(
      remaining &&
      row.eligibleAt &&
      row.eligibleAt > now &&
      !released.has(row.orderItemId)
    );
    if (sale) {
      const earned = row.amount - (reversedLine?.amount ?? 0n);
      if (held) pending += earned;
      else eligible += earned;
    }
    return {
      id: row.id,
      kind: row.kind,
      itemId: row.orderItemId,
      title: row.orderItem?.productTitle ?? null,
      orderNumber: row.orderItem?.order.orderNumber ?? null,
      amount: money(row.amount),
      gross: money(row.gross),
      commission: money(row.commission),
      fee: money(row.fee),
      feeTax: money(row.feeTax),
      tcs: money(row.tcs),
      tds: money(row.tds),
      note: row.note,
      units: row.units,
      createdAt: row.createdAt,
      eligibleAt: row.eligibleAt,
      remaining,
      pending: held,
    };
  });
  const balance = eligible - paid;
  return {
    sellerId,
    sellerName: seller.displayName,
    bankReady: !!bank && !seller.deletedAt && seller.accountStatus === 'ACTIVE',
    revision: revisionOf([
      sellerId,
      bank?.id,
      entries.map((e) => [e.id, e.pending]),
    ]),
    pending: money(pending),
    available: money(balance > 0n ? balance : 0n),
    paid: money(paid),
    reversed: money(reversed),
    recovery: money(balance < 0n ? -balance : 0n),
    entries,
  };
}

export async function demoRules(db: Db) {
  const rows = await db.demoSettlementPolicy.findMany({
    where: { archived: false },
    orderBy: { id: 'asc' },
    include: { seller: { select: { displayName: true } } },
  });
  const rules = rows.map((row) => ({
    id: row.id,
    name: row.name,
    sellerId: row.sellerId,
    sellerName: row.seller?.displayName ?? null,
    active: row.active,
    commissionPercent: Number(row.commissionPercent),
    fixedFee: Number(row.fixedFee),
    feeTaxPercent: Number(row.feeTaxPercent),
    holdDays: row.holdDays,
  }));
  return { rules, revision: revisionOf(rules) };
}
