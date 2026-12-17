import { DeliveryType, InventoryMovementType, Prisma } from '@prisma/client';

/**
 * Stock and same-day slots: taken when an order is placed, given back when it is cancelled or
 * expires. Every change is one conditional UPDATE, so the last unit or slot goes to exactly one
 * order however many arrive at once, and giving back twice changes nothing.
 *
 * Lock order, the same everywhere so that transactions wait for each other instead of deadlocking:
 * customer or order → coupon → its budgets by key (coupon-ledger.ts) → stock rows by id → same-day
 * rows by warehouse.
 *
 * Raw SQL writes updated_at in UTC, as Prisma does (the columns have no time zone).
 */

type Tx = Prisma.TransactionClient;

const UTC_NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

const byText = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

// ------------------------------------------------------------------- stock

/**
 * available = on_hand − reserved − safety_stock must cover the units. on_hand does not change:
 * the goods are still on the shelf. Answers the first stock row that had too few, or null.
 */
export async function reserveStock(
  tx: Tx,
  wanted: { balanceId: string; units: number }[],
): Promise<string | null> {
  for (const { balanceId, units } of [...wanted].sort((a, b) =>
    byText(a.balanceId, b.balanceId),
  )) {
    const changed = await tx.$executeRaw`
      UPDATE inventory_balances
      SET reserved = reserved + ${units}::int, updated_at = ${UTC_NOW}
      WHERE id = ${balanceId}::uuid
        AND on_hand - reserved - safety_stock >= ${units}::int`;
    if (changed !== 1) return balanceId;
  }
  return null;
}

/**
 * Gives back what these order lines still hold, worked out from their stock movements, with one
 * ORDER_RELEASED movement each. The caller holds the order's row lock.
 */
export async function releaseStock(
  tx: Tx,
  orderItemIds: string[],
  by: { actorId: string | null; note: string },
): Promise<void> {
  if (!orderItemIds.length) return;
  const movements = await tx.inventoryMovement.findMany({
    where: { orderItemId: { in: orderItemIds } },
    select: {
      orderItemId: true,
      inventoryBalanceId: true,
      reservedDelta: true,
    },
  });
  const held = new Map<string, number>();
  for (const m of movements) {
    const key = `${m.inventoryBalanceId}|${m.orderItemId}`;
    held.set(key, (held.get(key) ?? 0) + m.reservedDelta);
  }
  for (const key of [...held.keys()].sort(byText)) {
    const units = held.get(key)!;
    if (units <= 0) continue;
    const [balanceId, orderItemId] = key.split('|');
    const rows = await tx.$queryRaw<{ reserved: number }[]>`
      SELECT reserved FROM inventory_balances
      WHERE id = ${balanceId}::uuid FOR UPDATE`;
    // Never below 0, even if the row was corrected by hand.
    const release = Math.min(units, rows[0]?.reserved ?? 0);
    if (release <= 0) continue;
    await tx.inventoryBalance.update({
      where: { id: balanceId },
      data: { reserved: { decrement: release } },
    });
    await tx.inventoryMovement.create({
      data: {
        inventoryBalanceId: balanceId,
        movementType: InventoryMovementType.ORDER_RELEASED,
        reservedDelta: -release,
        orderItemId,
        actorId: by.actorId,
        note: by.note,
      },
    });
  }
}

// ---------------------------------------------------------- same-day slots

/** `day`: the Indian date as a DATE column stores it (UTC midnight). */
export interface SlotRequest {
  warehouseId: string;
  day: Date;
  /** The warehouse's daily limit, for the first order of the day. */
  dailyLimit: number | null;
}

/**
 * Takes one slot per request. Answers the node_capacity ids in the order of `wanted`, or the
 * warehouse that is full. A day without a limit anywhere is never opened.
 */
export async function reserveSlots(
  tx: Tx,
  wanted: SlotRequest[],
): Promise<{ ids: string[] } | { full: string }> {
  const ids = new Array<string>(wanted.length);
  const order = wanted
    .map((w, i) => ({ ...w, i }))
    .sort((a, b) => byText(a.warehouseId, b.warehouseId) || a.i - b.i);
  for (const { warehouseId, day, dailyLimit, i } of order) {
    if (dailyLimit !== null)
      await tx.nodeCapacity.createMany({
        data: [
          {
            warehouseId,
            date: day,
            deliveryType: DeliveryType.SAME_DAY,
            maxOrders: dailyLimit,
          },
        ],
        skipDuplicates: true,
      });
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE node_capacity
      SET booked_orders = booked_orders + 1, updated_at = ${UTC_NOW}
      WHERE warehouse_id = ${warehouseId}::uuid
        AND date = ${day.toISOString().slice(0, 10)}::date
        AND delivery_type = 'SAME_DAY'
        AND booked_orders < max_orders
      RETURNING id::text AS id`;
    if (!rows.length) return { full: warehouseId };
    ids[i] = rows[0].id;
  }
  return { ids };
}

/** released_at is set once, and only then is the slot given back. */
export async function releaseSlots(
  tx: Tx,
  fulfillmentIds: string[],
  now: Date,
): Promise<void> {
  const held = await tx.fulfillmentCapacityReservation.findMany({
    where: { fulfillmentOrderId: { in: fulfillmentIds }, releasedAt: null },
    select: {
      id: true,
      nodeCapacityId: true,
      nodeCapacity: { select: { warehouseId: true } },
    },
  });
  held.sort((a, b) =>
    byText(a.nodeCapacity.warehouseId, b.nodeCapacity.warehouseId),
  );
  for (const row of held) {
    const { count } = await tx.fulfillmentCapacityReservation.updateMany({
      where: { id: row.id, releasedAt: null },
      data: { releasedAt: now },
    });
    if (count)
      await tx.nodeCapacity.updateMany({
        where: { id: row.nodeCapacityId, bookedOrders: { gt: 0 } },
        data: { bookedOrders: { decrement: 1 } },
      });
  }
}
