import { FulfillmentOrder, PaymentMethod, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { DispatchSellerPackageDto } from './orders.resource';

type Tx = Prisma.TransactionClient;

/** Ship the reservations of these exact lines, in the same lock order as checkout. */
async function shipStock(tx: Tx, part: FulfillmentOrder, actorId: string) {
  const items = await tx.orderItem.findMany({
    where: { fulfillmentOrderId: part.id },
    select: {
      id: true,
      sellerId: true,
      sellerListingId: true,
      quantity: true,
      status: true,
    },
  });
  if (
    !items.length ||
    items.some((i) => i.sellerId !== part.sellerId || i.status !== 'CONFIRMED')
  )
    throw new AppError('DISPATCH_STOCK_MISMATCH');

  const byItem = new Map(items.map((i) => [i.id, i]));
  const held = await tx.inventoryMovement.groupBy({
    by: ['inventoryBalanceId', 'orderItemId'],
    where: { orderItemId: { in: items.map((i) => i.id) } },
    _sum: { reservedDelta: true },
    orderBy: [{ inventoryBalanceId: 'asc' }, { orderItemId: 'asc' }],
  });
  // Checkout splits quantities into one order item per warehouse.
  for (const row of held) {
    const quantity = row._sum.reservedDelta ?? 0;
    if (!quantity) continue;
    const item = row.orderItemId && byItem.get(row.orderItemId);
    if (!item || quantity !== item.quantity || quantity < 1)
      throw new AppError('DISPATCH_STOCK_MISMATCH');
    const { count } = await tx.inventoryBalance.updateMany({
      where: {
        id: row.inventoryBalanceId,
        warehouseId: part.warehouseId,
        sellerListingId: item.sellerListingId,
        reserved: { gte: quantity },
        onHand: { gte: quantity },
      },
      data: {
        reserved: { decrement: quantity },
        onHand: { decrement: quantity },
      },
    });
    if (count !== 1) throw new AppError('DISPATCH_STOCK_MISMATCH');
    await tx.inventoryMovement.create({
      data: {
        inventoryBalanceId: row.inventoryBalanceId,
        orderItemId: item.id,
        movementType: 'ORDER_SHIPPED',
        reservedDelta: -quantity,
        onHandDelta: -quantity,
        actorId,
        note: `Dispatched ${part.fulfillmentNumber}`,
      },
    });
    byItem.delete(item.id);
  }
  if (byItem.size) throw new AppError('DISPATCH_STOCK_MISMATCH');
}

/** Record an actual pickup. No courier booking or payment is performed here. */
export async function recordPickup(
  tx: Tx,
  part: FulfillmentOrder,
  paymentMethod: PaymentMethod,
  actorId: string,
  dto: DispatchSellerPackageDto,
  now: Date,
) {
  const partnerCode = dto.partnerCode.trim().replace(/ +/g, ' ').toUpperCase();
  const awbNumber = dto.awbNumber.trim().toUpperCase();
  const cod = paymentMethod === PaymentMethod.COD;
  if (cod && part.payableTotal === null) throw new AppError('STATUS_CHANGED');

  // Different orders have different row locks. Serialise claims on the same tracking number.
  const key = `dispatch:${partnerCode}:${awbNumber}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}::text))`;
  const active = {
    direction: 'FORWARD',
    status: { not: 'CANCELLED' },
  } as const;
  const existing = await tx.shipment.findFirst({
    where: {
      ...active,
      OR: [{ fulfillmentOrderId: part.id }, { partnerCode, awbNumber }],
    },
    select: { fulfillmentOrderId: true },
  });
  if (existing)
    throw new AppError(
      existing.fulfillmentOrderId === part.id
        ? 'DISPATCH_ALREADY_BOOKED'
        : 'DISPATCH_AWB_IN_USE',
    );

  await shipStock(tx, part, actorId);
  await tx.shipment.create({
    data: {
      fulfillmentOrderId: part.id,
      direction: 'FORWARD',
      partnerCode,
      awbNumber,
      status: 'PICKED_UP',
      pickedUpAt: now,
      codAmount: cod ? part.payableTotal : null,
      events: { create: { status: 'PICKED_UP', occurredAt: now } },
    },
  });
  return `${partnerCode} · AWB ${awbNumber}`;
}
