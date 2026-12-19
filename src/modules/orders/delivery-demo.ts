import type { Payment, PaymentMethod, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import type { DeliveryDemoDto } from '@/modules/admin/orders/dto';
import { formatRupees } from '@/modules/admin/orders/order-rules';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import type { LockedOrder } from './order-cancellation.service';
import { localDemoEnabled } from '@/modules/settlements/local-demo';
import { creditDemoPackage } from '@/modules/settlements/demo-ledger';

type Tx = Prisma.TransactionClient;
type DemoOrder = {
  paymentMethod: PaymentMethod;
  payments: Pick<Payment, 'sandbox' | 'status'>[];
};

const SCAN = {
  IN_TRANSIT: { part: 'HANDED_OVER', shipment: 'PICKED_UP' },
  OUT_FOR_DELIVERY: { part: 'IN_TRANSIT', shipment: 'IN_TRANSIT' },
  DELIVERED: { part: 'OUT_FOR_DELIVERY', shipment: 'OUT_FOR_DELIVERY' },
} as const;
const DEMO_SCAN = 'Local delivery demo';

/** The server is authoritative. A production or remote database never accepts simulated scans. */
export function deliveryDemoEnabled(order: DemoOrder) {
  if (!localDemoEnabled()) return false;
  if (order.payments.some((p) => !p.sandbox)) return false;
  return (
    order.paymentMethod === 'COD' ||
    order.payments.some((p) => p.status === 'CAPTURED')
  );
}

/** Called inside the same order lock as seller dispatch and cancellation. */
export async function simulateScan(
  tx: Tx,
  order: LockedOrder,
  fulfillmentId: string,
  adminId: string,
  dto: DeliveryDemoDto,
) {
  if (!deliveryDemoEnabled(order)) throw new AppError('FORBIDDEN');
  const part = order.fulfillmentOrders.find((p) => p.id === fulfillmentId);
  if (!part) throw new AppError('FULFILLMENT_NOT_FOUND');
  const { shipmentId, status, codCollected } = dto;
  const from = SCAN[status];
  if (
    order.status !== 'CONFIRMED' ||
    !order.placedAt ||
    !from ||
    part.status !== from.part
  )
    throw new AppError('STATUS_CHANGED');

  const shipment = await tx.shipment.findFirst({
    where: {
      id: shipmentId,
      fulfillmentOrderId: part.id,
      direction: 'FORWARD',
      status: from.shipment,
      pickedUpAt: { not: null },
      ad2shipReference: null,
      trackingUrl: null,
      deliveredAt: null,
    },
    select: { codAmount: true },
  });
  if (!shipment) throw new AppError('STATUS_CHANGED');

  const delivered = status === 'DELIVERED';
  const cod = order.paymentMethod === 'COD';
  const amount =
    shipment.codAmount === null ? null : toPaise(shipment.codAmount);
  if (
    cod &&
    (order.paymentStatus !== 'COD_PENDING' ||
      amount === null ||
      part.payableTotal === null ||
      amount !== toPaise(part.payableTotal))
  )
    throw new AppError('DEMO_COD_MISMATCH');
  if (cod && delivered) {
    if (codCollected == null || toPaise(codCollected) !== amount)
      throw new AppError('DEMO_COD_MISMATCH');
  } else if (codCollected != null) throw new AppError('DEMO_COD_MISMATCH');

  const now = new Date();
  const deliveredAt = delivered ? now : undefined;
  const scan = await tx.shipment.updateMany({
    where: {
      id: shipmentId,
      fulfillmentOrderId: part.id,
      status: from.shipment,
    },
    data: { status, deliveredAt },
  });
  const progress = await tx.fulfillmentOrder.updateMany({
    where: { id: part.id, orderId: order.id, status: from.part },
    data: { status, deliveredAt },
  });
  if (scan.count !== 1 || progress.count !== 1)
    throw new AppError('STATUS_CHANGED');
  if (delivered) {
    const items = await tx.orderItem.updateMany({
      where: {
        orderId: order.id,
        fulfillmentOrderId: part.id,
        status: 'CONFIRMED',
      },
      data: { status: 'DELIVERED' },
    });
    if (!items.count) throw new AppError('STATUS_CHANGED');
  }
  const collectedPaise = cod && delivered ? amount : null;
  await tx.shipmentEvent.create({
    data: {
      shipmentId,
      status,
      occurredAt: now,
      rawStatus: DEMO_SCAN,
      payload: { demo: true, collectedPaise },
    },
  });
  await tx.orderEvent.create({
    data: {
      orderId: order.id,
      fulfillmentOrderId: part.id,
      eventType: `DEMO_${status}`,
      fromStatus: part.status,
      toStatus: status,
      actorType: 'PLATFORM',
      actorId: adminId,
      note:
        collectedPaise === null
          ? part.fulfillmentNumber
          : `${part.fulfillmentNumber} · Simulated COD ₹${formatRupees(collectedPaise)}`,
    },
  });
  if (delivered) {
    await completeDemoOrder(tx, order.id);
    await creditDemoPackage(tx, part.id);
  }
}

/** A split order closes only once all remaining packages have a simulated delivery receipt. */
export async function completeDemoOrder(tx: Tx, orderId: string) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      status: true,
      payableTotal: true,
      grandTotal: true,
      paymentMethod: true,
      paymentStatus: true,
      payments: { select: { sandbox: true, status: true } },
      fulfillmentOrders: {
        where: { status: { not: 'CANCELLED' } },
        select: {
          status: true,
          shipments: {
            where: { direction: 'FORWARD', status: 'DELIVERED' },
            select: {
              events: {
                where: { status: 'DELIVERED', rawStatus: DEMO_SCAN },
                select: { payload: true },
              },
            },
          },
        },
      },
    },
  });
  const parts = order.fulfillmentOrders;
  if (
    order.status !== 'CONFIRMED' ||
    !deliveryDemoEnabled(order) ||
    !parts.length ||
    parts.some((part) => part.status !== 'DELIVERED')
  )
    return;
  const cod = order.paymentMethod === 'COD';
  let total = 0;
  for (const part of parts) {
    const receipts = part.shipments[0]?.events;
    if (part.shipments.length !== 1 || receipts?.length !== 1) return;
    const data = receipts[0].payload;
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      data.demo !== true
    )
      return;
    if (cod) {
      if (typeof data.collectedPaise !== 'number')
        throw new AppError('DEMO_COD_MISMATCH');
      total += data.collectedPaise;
    }
  }
  if (
    cod &&
    (order.paymentStatus !== 'COD_PENDING' ||
      total !== toPaise(order.payableTotal ?? order.grandTotal))
  )
    throw new AppError('DEMO_COD_MISMATCH');

  await tx.order.update({
    where: { id: orderId },
    data: {
      status: 'COMPLETED',
      paymentStatus: cod ? 'COD_COLLECTED' : undefined,
    },
  });
  if (cod)
    await tx.orderEvent.create({
      data: {
        orderId,
        eventType: 'DEMO_COD_COLLECTED',
        actorType: 'SYSTEM',
        fromStatus: 'COD_PENDING',
        toStatus: 'COD_COLLECTED',
        note: `₹${formatRupees(total)}`,
      },
    });
  await tx.orderEvent.create({
    data: {
      orderId,
      eventType: 'DEMO_ORDER_COMPLETED',
      actorType: 'SYSTEM',
      fromStatus: 'CONFIRMED',
      toStatus: 'COMPLETED',
    },
  });
}
