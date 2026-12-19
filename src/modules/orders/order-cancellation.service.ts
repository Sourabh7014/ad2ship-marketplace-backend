import { Injectable } from '@nestjs/common';
import {
  ActorType,
  FulfillmentOrder,
  FulfillmentStatus,
  OrderItemStatus,
  OrderStatus,
  PaymentAttemptStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RefundMode,
  RefundStatus,
  ShipmentStatus,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import {
  formatRupees,
  paidPaise,
  paiseToAmount,
  refundTotals,
} from '@/modules/admin/orders/order-rules';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { partCancellation, refundsFees } from './order-money';
import { returnCoupon, reverseCoupon } from './coupon-ledger';
import { releaseSlots, releaseStock } from './reservations';
import { completeDemoOrder, deliveryDemoEnabled } from './delivery-demo';

type Tx = Prisma.TransactionClient;

const LOCKED_INCLUDE = {
  fulfillmentOrders: { orderBy: { fulfillmentNumber: 'asc' } },
  payments: true,
  refunds: true,
} satisfies Prisma.OrderInclude;

/** An order read while its row is locked. */
export type LockedOrder = Prisma.OrderGetPayload<{
  include: typeof LOCKED_INCLUDE;
}>;

/** Who cancels, and what is written down about it. */
export interface Cancellation {
  actor: { type: ActorType; id: string | null };
  reason: string;
  /** Statuses a part may be cancelled from. */
  from: FulfillmentStatus[];
  /** On the stock movement, which sellers see. */
  stockNote: string;
  now: Date;
}

export interface RefundInput {
  amount: number;
  reason: string;
  mode?: RefundMode;
  orderItemId?: string | null;
  returnRequestId?: string | null;
}

/**
 * Cancelling, for everyone: shoppers (modules/user/orders), admins (modules/admin/orders) and the
 * expiry of unpaid orders. The order's row lock makes them take turns, and each one checks the
 * statuses again after getting it, so stock, slot, coupon and refund are handled once.
 *
 * Callers decide whether cancelling is allowed for them and hold the transaction.
 */
@Injectable()
export class OrderCancellationService {
  /** Locks the order for the transaction. `userId`: only if it is this shopper's. */
  async lock(tx: Tx, id: string, userId?: string): Promise<LockedOrder> {
    const locked = await tx.$queryRaw<{ user_id: string }[]>`
      SELECT user_id::text AS user_id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked.length || (userId && locked[0].user_id !== userId))
      throw new AppError('ORDER_NOT_FOUND');
    return tx.order.findUniqueOrThrow({
      where: { id },
      include: LOCKED_INCLUDE,
    });
  }

  /** The whole order: every part that is not cancelled yet. Answers the refund raised, in paise. */
  async cancelOrder(
    tx: Tx,
    order: LockedOrder,
    by: Cancellation,
  ): Promise<number> {
    const open = order.fulfillmentOrders.filter(
      (f) => f.status !== FulfillmentStatus.CANCELLED,
    );
    await this.closeOrder(tx, order, by);
    await this.closeParts(tx, open, by, true);
    await returnCoupon(tx, order.id, by.now);
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        eventType: 'ORDER_CANCELLED',
        fromStatus: order.status,
        toStatus: OrderStatus.CANCELLED,
        actorType: by.actor.type,
        actorId: by.actor.id,
        note: by.reason,
      },
    });
    const { refundable } = refundTotals(
      paidPaise(order, order.payments),
      order.refunds,
    );
    if (refundable > 0)
      await this.createRefund(tx, by.actor, order, {
        amount: refundable,
        reason: `Order cancelled: ${by.reason}`,
      });
    return refundable;
  }

  /**
   * One part. Its lines are refunded, and its delivery fees too where the order's pricing rule
   * says so; what a COD courier collects goes down by the same amount. When it was the last open
   * part, the whole order is cancelled and everything left is refunded.
   */
  async cancelPart(
    tx: Tx,
    order: LockedOrder,
    part: FulfillmentOrder,
    by: Cancellation,
  ): Promise<number> {
    const others = order.fulfillmentOrders.filter(
      (f) => f.id !== part.id && f.status !== FulfillmentStatus.CANCELLED,
    );
    const lines = await tx.orderItem.findMany({
      where: {
        fulfillmentOrderId: part.id,
        status: OrderItemStatus.CONFIRMED,
      },
      select: { lineTotal: true },
    });
    const refundFees = refundsFees(order.pricingSnapshot);
    const money = partCancellation({
      lines: lines.map((l) => toPaise(l.lineTotal)),
      part,
      refundFees,
    });

    if (
      !others.length &&
      (order.status === OrderStatus.PENDING_PAYMENT ||
        order.status === OrderStatus.CONFIRMED)
    ) {
      await this.closeOrder(tx, order, by);
      await this.closeParts(tx, [part], by, true);
      await returnCoupon(tx, order.id, by.now);
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          eventType: 'ORDER_CANCELLED',
          fromStatus: order.status,
          toStatus: OrderStatus.CANCELLED,
          actorType: by.actor.type,
          actorId: by.actor.id,
          note: by.reason,
        },
      });
    } else {
      await this.closeParts(tx, [part], by, refundFees);
      if (order.payableTotal !== null && !collected(order)) {
        await tx.order.update({
          where: { id: order.id },
          data: {
            payableTotal: paiseToAmount(
              Math.max(0, toPaise(order.payableTotal) - money.cancelled),
            ),
          },
        });
        // A fee that is kept is collected with the next open part, so the parts still add up.
        if (money.kept > 0 && others[0]?.payableTotal)
          await tx.fulfillmentOrder.update({
            where: { id: others[0].id },
            data: {
              payableTotal: paiseToAmount(
                toPaise(others[0].payableTotal) + money.kept,
              ),
            },
          });
      }
    }

    const { refundable } = refundTotals(
      paidPaise(order, order.payments),
      order.refunds,
    );
    // The final pending package may be cancelled after the other demo deliveries.
    if (
      others.length &&
      others.every((p) => p.status === FulfillmentStatus.DELIVERED) &&
      deliveryDemoEnabled(order)
    )
      await completeDemoOrder(tx, order.id);
    const refund = others.length
      ? Math.min(money.cancelled, refundable)
      : refundable;
    if (refund > 0)
      await this.createRefund(tx, by.actor, order, {
        amount: refund,
        reason: `Seller part ${part.fulfillmentNumber} cancelled: ${by.reason}`,
      });
    return refund;
  }

  /**
   * Units of a delivered line that came back (modules/admin/orders/returns.service.ts): their
   * share of the coupon is taken back from the funders. The caller holds the order's lock.
   */
  async returnUnits(
    tx: Tx,
    orderId: string,
    orderItemId: string,
    units: number,
  ) {
    await reverseCoupon(tx, orderId, {
      orderItems: [{ id: orderItemId, units }],
      fulfillmentIds: [],
    });
  }

  /** A PENDING refund on a locked order, for the finance team to approve. The caller checked the amount. */
  async createRefund(
    tx: Tx,
    actor: Cancellation['actor'],
    order: Pick<LockedOrder, 'id' | 'paymentMethod' | 'payments'>,
    input: RefundInput,
  ) {
    const mode =
      input.mode ??
      (order.paymentMethod === PaymentMethod.COD
        ? RefundMode.BANK_TRANSFER
        : RefundMode.SOURCE);
    const payment =
      mode === RefundMode.SOURCE
        ? [...order.payments]
            .filter(
              (p) => !p.excess && p.status === PaymentAttemptStatus.CAPTURED,
            )
            .sort(
              (a, b) =>
                (b.capturedAt ?? b.createdAt).getTime() -
                (a.capturedAt ?? a.createdAt).getTime(),
            )[0]
        : undefined;
    const row = await tx.refund.create({
      data: {
        orderId: order.id,
        paymentId: payment?.id ?? null,
        orderItemId: input.orderItemId ?? null,
        returnRequestId: input.returnRequestId ?? null,
        amount: paiseToAmount(input.amount),
        mode,
        status: RefundStatus.PENDING,
        reason: input.reason,
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        eventType: 'REFUND_CREATED',
        toStatus: RefundStatus.PENDING,
        actorType: actor.type,
        actorId: actor.id,
        note: `₹${formatRupees(input.amount)}: ${input.reason}`.slice(0, 1000),
      },
    });
    return row;
  }

  // ----------------------------------------------------------------- helpers

  private async closeOrder(tx: Tx, order: LockedOrder, by: Cancellation) {
    if (
      order.status === OrderStatus.PENDING_PAYMENT &&
      order.payments.some((p) => p.sandbox)
    ) {
      // Keep the mapping and polling schedule so late captures still reach finance.
      await tx.payment.updateMany({
        where: {
          orderId: order.id,
          sandbox: true,
          status: { in: ['CREATED', 'AUTHORIZED'] },
        },
        data: {
          status: 'FAILED',
          failureReason: 'Order closed before capture',
        },
      });
    }
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.CANCELLED,
        ...(order.status === OrderStatus.PENDING_PAYMENT
          ? { paymentStatus: PaymentStatus.FAILED }
          : {}),
        cancelledAt: by.now,
        cancelReason: by.reason,
        ...(order.payableTotal !== null && !collected(order)
          ? { payableTotal: 0 }
          : {}),
      },
    });
  }

  /**
   * The parts, their open lines, their share of the coupon, their stock and slots, and shipments
   * that were not picked up. `withFees`: their delivery fees are given back too.
   */
  private async closeParts(
    tx: Tx,
    parts: FulfillmentOrder[],
    by: Cancellation,
    withFees: boolean,
  ) {
    if (!parts.length) return;
    const ids = parts.map((p) => p.id);
    const { count } = await tx.fulfillmentOrder.updateMany({
      where: { id: { in: ids }, status: { in: by.from } },
      data: {
        status: FulfillmentStatus.CANCELLED,
        cancelledAt: by.now,
        cancelledBy: by.actor.type,
        cancelReason: by.reason,
      },
    });
    if (count !== ids.length) throw new AppError('STATUS_CHANGED');
    const priced = parts.filter((p) => p.payableTotal !== null);
    if (priced.length)
      await tx.fulfillmentOrder.updateMany({
        where: { id: { in: priced.map((p) => p.id) } },
        data: { payableTotal: 0 },
      });

    const items = await tx.orderItem.findMany({
      where: {
        fulfillmentOrderId: { in: ids },
        status: OrderItemStatus.CONFIRMED,
      },
      select: { id: true },
    });
    const itemIds = items.map((i) => i.id);
    if (itemIds.length)
      await tx.orderItem.updateMany({
        where: { id: { in: itemIds } },
        data: { status: OrderItemStatus.CANCELLED },
      });
    await reverseCoupon(tx, parts[0].orderId, {
      orderItems: itemIds.map((id) => ({ id })),
      fulfillmentIds: withFees ? ids : [],
    });
    await releaseStock(tx, itemIds, {
      actorId: by.actor.id,
      note: by.stockNote,
    });
    await releaseSlots(tx, ids, by.now);

    await tx.shipment.updateMany({
      where: {
        fulfillmentOrderId: { in: ids },
        status: {
          in: [ShipmentStatus.CREATED, ShipmentStatus.PICKUP_SCHEDULED],
        },
      },
      data: { status: ShipmentStatus.CANCELLED },
    });
    await tx.orderEvent.createMany({
      data: parts.map((part) => ({
        orderId: part.orderId,
        fulfillmentOrderId: part.id,
        eventType: 'FULFILLMENT_CANCELLED',
        fromStatus: part.status,
        toStatus: FulfillmentStatus.CANCELLED,
        actorType: by.actor.type,
        actorId: by.actor.id,
        note: by.reason,
      })),
    });
  }
}

/**
 * The cash of a COD order is in: payable_total is now what was collected, and stays. (Prepaid
 * orders count their captured payments, so theirs may go down.)
 */
const collected = (
  order: Pick<LockedOrder, 'paymentMethod' | 'paymentStatus'>,
) =>
  order.paymentMethod === PaymentMethod.COD &&
  order.paymentStatus !== PaymentStatus.COD_PENDING;
