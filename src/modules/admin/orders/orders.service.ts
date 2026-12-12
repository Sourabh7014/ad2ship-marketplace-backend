import { Injectable } from '@nestjs/common';
import {
  ActorType,
  FulfillmentOrder,
  FulfillmentStatus,
  InventoryMovementType,
  OrderItemStatus,
  OrderStatus,
  PaymentAttemptStatus,
  PaymentMethod,
  Prisma,
  RefundMode,
  RefundStatus,
  ShipmentStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import {
  FULFILLMENT_STATUS_LABEL,
  ORDER_STATUS_LABEL,
} from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  CancelOrderDto,
  CreateRefundDto,
  OrderListQueryDto,
  OrderNoteDto,
} from './dto';
import {
  CANCELLABLE_FULFILLMENT,
  formatRupees,
  istDateRange,
  paidPaise,
  paiseToAmount,
  refundTotals,
  reservedByBalance,
} from './order-rules';

type Tx = Prisma.TransactionClient;

export const userRef = {
  select: { id: true, name: true, phone: true, email: true },
} as const;

export const sellerRef = {
  select: { id: true, displayName: true, legalName: true },
} as const;

const orderListInclude = {
  user: userRef,
  fulfillmentOrders: {
    select: {
      id: true,
      fulfillmentNumber: true,
      status: true,
      deliveryType: true,
      seller: sellerRef,
    },
    orderBy: [{ createdAt: 'asc' }],
  },
  _count: { select: { items: true } },
} satisfies Prisma.OrderInclude;

export type OrderListRow = Prisma.OrderGetPayload<{
  include: typeof orderListInclude;
}>;

const orderDetailInclude = {
  user: userRef,
  items: { include: { seller: sellerRef }, orderBy: [{ createdAt: 'asc' }] },
  fulfillmentOrders: {
    include: {
      seller: sellerRef,
      warehouse: {
        select: {
          id: true,
          name: true,
          code: true,
          city: true,
          state: true,
          pincode: true,
        },
      },
      shipments: {
        include: { events: { orderBy: [{ occurredAt: 'desc' }] } },
        orderBy: [{ createdAt: 'asc' }],
      },
    },
    orderBy: [{ createdAt: 'asc' }],
  },
  payments: { orderBy: [{ createdAt: 'asc' }] },
  refunds: { orderBy: [{ createdAt: 'asc' }] },
  events: { orderBy: [{ createdAt: 'asc' }] },
} satisfies Prisma.OrderInclude;

/**
 * Customer orders for the operations team (permission order.manage): search, see everything about
 * one order, cancel it (whole, or one seller part) and raise refunds for the finance team to
 * approve. Courier bookings live in the ad2ship logistics platform: cancelling here marks the local
 * shipment rows cancelled, the booking itself must be cancelled there.
 */
@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  list(query: OrderListQueryDto) {
    const where: Prisma.OrderWhereInput = {
      status: query.status,
      paymentStatus: query.paymentStatus,
      paymentMethod: query.paymentMethod,
      userId: query.userId,
      createdAt: istDateRange(query.from, query.to),
    };
    if (query.sellerId)
      where.fulfillmentOrders = { some: { sellerId: query.sellerId } };
    if (query.q) {
      const q = query.q.trim();
      where.OR = [
        { orderNumber: { contains: q, mode: 'insensitive' } },
        { user: { phone: { contains: q } } },
        {
          fulfillmentOrders: {
            some: { fulfillmentNumber: { contains: q, mode: 'insensitive' } },
          },
        },
        {
          fulfillmentOrders: {
            some: {
              shipments: {
                some: { awbNumber: { contains: q, mode: 'insensitive' } },
              },
            },
          },
        },
      ];
    }
    return paginate<OrderListRow>(
      this.prisma.order,
      {
        where,
        include: orderListInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** The order with its lines, seller parts, shipments, payments, refunds, timeline and money. */
  async detail(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: orderDetailInclude,
    });
    if (!order) throw new AppError('ORDER_NOT_FOUND');
    const paid = paidPaise(order, order.payments);
    const totals = refundTotals(paid, order.refunds);
    return {
      ...order,
      amounts: {
        paid: paiseToAmount(paid),
        refunded: paiseToAmount(totals.refunded),
        refundInProgress: paiseToAmount(totals.inProgress),
        refundable: paiseToAmount(totals.refundable),
      },
    };
  }

  /**
   * Cancels every seller part that is not handed to the courier yet (none may be past PACKED),
   * releases reserved stock, and raises a PENDING refund of everything paid and not yet refunded.
   */
  async cancel(admin: AdminContext, id: string, dto: CancelOrderDto) {
    const reason = dto.reason.trim();
    const refund = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, id);
      if (
        order.status === OrderStatus.CANCELLED ||
        order.status === OrderStatus.COMPLETED
      )
        throw new AppError('ORDER_NOT_CANCELLABLE', {
          params: { status: ORDER_STATUS_LABEL[order.status].toLowerCase() },
        });
      const open = order.fulfillmentOrders.filter(
        (f) => f.status !== FulfillmentStatus.CANCELLED,
      );
      if (open.some((f) => !CANCELLABLE_FULFILLMENT.includes(f.status)))
        throw new AppError('ORDER_ALREADY_SHIPPED');

      const now = new Date();
      await tx.order.update({
        where: { id },
        data: {
          status: OrderStatus.CANCELLED,
          cancelledAt: now,
          cancelReason: reason,
        },
      });
      for (const f of open)
        await this.cancelFulfillmentTx(tx, admin, f, reason, now);
      await tx.orderEvent.create({
        data: {
          orderId: id,
          eventType: 'ORDER_CANCELLED',
          fromStatus: order.status,
          toStatus: OrderStatus.CANCELLED,
          actorType: ActorType.PLATFORM,
          actorId: admin.userId,
          note: reason,
        },
      });
      const refundPaise = refundTotals(
        paidPaise(order, order.payments),
        order.refunds,
      ).refundable;
      if (refundPaise > 0)
        await this.createRefundTx(tx, admin, order, {
          amount: refundPaise,
          reason: `Order cancelled: ${reason}`,
        });
      await this.audit.record(
        admin,
        {
          action: 'ORDER_CANCELLED',
          entityType: 'order',
          entityId: id,
          reason,
          changes: {
            fulfillments: open.map((f) => f.id),
            refund: paiseToAmount(refundPaise),
          },
        },
        tx,
      );
      return refundPaise;
    });
    return this.answer(id, refund, 'ORDER_CANCELLED');
  }

  /**
   * Cancels one seller part. Its lines are refunded (PENDING refund); when it was the last open
   * part, the whole order is cancelled and everything left is refunded.
   */
  async cancelFulfillment(
    admin: AdminContext,
    orderId: string,
    fulfillmentId: string,
    dto: CancelOrderDto,
  ) {
    const reason = dto.reason.trim();
    const refund = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      const part = order.fulfillmentOrders.find((f) => f.id === fulfillmentId);
      if (!part) throw new AppError('FULFILLMENT_NOT_FOUND');
      if (!CANCELLABLE_FULFILLMENT.includes(part.status))
        throw new AppError('FULFILLMENT_NOT_CANCELLABLE', {
          params: { status: FULFILLMENT_STATUS_LABEL[part.status] },
        });

      const now = new Date();
      const lines = await tx.orderItem.findMany({
        where: {
          fulfillmentOrderId: part.id,
          status: OrderItemStatus.CONFIRMED,
        },
        select: { lineTotal: true },
      });
      await this.cancelFulfillmentTx(tx, admin, part, reason, now);

      const lastOpen = !order.fulfillmentOrders.some(
        (f) => f.id !== part.id && f.status !== FulfillmentStatus.CANCELLED,
      );
      if (
        lastOpen &&
        (order.status === OrderStatus.PENDING_PAYMENT ||
          order.status === OrderStatus.CONFIRMED)
      ) {
        await tx.order.update({
          where: { id: orderId },
          data: {
            status: OrderStatus.CANCELLED,
            cancelledAt: now,
            cancelReason: reason,
          },
        });
        await tx.orderEvent.create({
          data: {
            orderId,
            eventType: 'ORDER_CANCELLED',
            fromStatus: order.status,
            toStatus: OrderStatus.CANCELLED,
            actorType: ActorType.PLATFORM,
            actorId: admin.userId,
            note: reason,
          },
        });
      }

      const { refundable } = refundTotals(
        paidPaise(order, order.payments),
        order.refunds,
      );
      const linesPaise = lines.reduce((n, l) => n + toPaise(l.lineTotal), 0);
      const refundPaise = lastOpen
        ? refundable
        : Math.min(linesPaise, refundable);
      if (refundPaise > 0)
        await this.createRefundTx(tx, admin, order, {
          amount: refundPaise,
          reason: `Seller part ${part.fulfillmentNumber} cancelled: ${reason}`,
        });
      await this.audit.record(
        admin,
        {
          action: 'FULFILLMENT_CANCELLED',
          entityType: 'fulfillment_order',
          entityId: part.id,
          reason,
          changes: { orderId, refund: paiseToAmount(refundPaise) },
        },
        tx,
      );
      return refundPaise;
    });
    return this.answer(orderId, refund, 'FULFILLMENT_CANCELLED');
  }

  /** A refund raised by hand (goodwill, price difference …); finance approves it. */
  async createRefund(
    admin: AdminContext,
    orderId: string,
    dto: CreateRefundDto,
  ) {
    const amount = toPaise(dto.amount);
    const refund = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, orderId);
      if (dto.orderItemId) {
        const item = await tx.orderItem.findFirst({
          where: { id: dto.orderItemId, orderId },
          select: { id: true },
        });
        if (!item)
          throw new AppError('ORDER_ITEM_NOT_FOUND', { field: 'orderItemId' });
      }
      const row = await this.createRefundTx(tx, admin, order, {
        amount,
        reason: dto.reason.trim(),
        mode: dto.mode ? RefundMode[dto.mode] : undefined,
        orderItemId: dto.orderItemId,
        strict: true,
      });
      await this.audit.record(
        admin,
        {
          action: 'REFUND_CREATED',
          entityType: 'refund',
          entityId: row.id,
          reason: row.reason,
          changes: { orderId, amount: paiseToAmount(amount), mode: row.mode },
        },
        tx,
      );
      return row;
    });
    return {
      message: successText('REFUND_CREATED', { amount: formatRupees(amount) }),
      data: refund,
    };
  }

  /** An internal note on the order timeline (actor: Ad2Ship team). */
  async addNote(admin: AdminContext, orderId: string, dto: OrderNoteDto) {
    const exists = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true },
    });
    if (!exists) throw new AppError('ORDER_NOT_FOUND');
    await this.prisma.orderEvent.create({
      data: {
        orderId,
        eventType: 'NOTE',
        actorType: ActorType.PLATFORM,
        actorId: admin.userId,
        note: dto.note.trim(),
      },
    });
    return this.detail(orderId);
  }

  // ----------------------------------------------------------------- helpers

  /**
   * Locks the order row for the transaction (so two admins cannot cancel / refund it at the same
   * time) and loads what the money rules need.
   */
  private async lockOrder(tx: Tx, id: string) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked.length) throw new AppError('ORDER_NOT_FOUND');
    return tx.order.findUniqueOrThrow({
      where: { id },
      include: { fulfillmentOrders: true, payments: true, refunds: true },
    });
  }

  /**
   * Cancels one seller part inside the caller's transaction: its open lines, the stock still
   * reserved for them (one ORDER_RELEASED movement per balance), and local shipments not picked up.
   */
  private async cancelFulfillmentTx(
    tx: Tx,
    admin: AdminContext,
    part: FulfillmentOrder,
    reason: string,
    now: Date,
  ) {
    const { count } = await tx.fulfillmentOrder.updateMany({
      where: { id: part.id, status: { in: CANCELLABLE_FULFILLMENT } },
      data: {
        status: FulfillmentStatus.CANCELLED,
        cancelledAt: now,
        cancelledBy: ActorType.PLATFORM,
        cancelReason: reason,
      },
    });
    if (!count) throw new AppError('STATUS_CHANGED');

    const items = await tx.orderItem.findMany({
      where: { fulfillmentOrderId: part.id, status: OrderItemStatus.CONFIRMED },
      select: { id: true },
    });
    const itemIds = items.map((i) => i.id);
    if (itemIds.length) {
      await tx.orderItem.updateMany({
        where: { id: { in: itemIds } },
        data: { status: OrderItemStatus.CANCELLED },
      });
      const movements = await tx.inventoryMovement.findMany({
        where: { orderItemId: { in: itemIds } },
        select: {
          orderItemId: true,
          inventoryBalanceId: true,
          reservedDelta: true,
        },
      });
      for (const itemId of itemIds) {
        const reserved = reservedByBalance(
          movements.filter((m) => m.orderItemId === itemId),
        );
        for (const [balanceId, units] of reserved)
          await this.releaseStock(tx, admin, balanceId, itemId, units);
      }
    }

    await tx.shipment.updateMany({
      where: {
        fulfillmentOrderId: part.id,
        status: {
          in: [ShipmentStatus.CREATED, ShipmentStatus.PICKUP_SCHEDULED],
        },
      },
      data: { status: ShipmentStatus.CANCELLED },
    });
    await tx.orderEvent.create({
      data: {
        orderId: part.orderId,
        fulfillmentOrderId: part.id,
        eventType: 'FULFILLMENT_CANCELLED',
        fromStatus: part.status,
        toStatus: FulfillmentStatus.CANCELLED,
        actorType: ActorType.PLATFORM,
        actorId: admin.userId,
        note: reason,
      },
    });
  }

  /** Gives reserved units back (never below 0), with the matching ledger row. */
  private async releaseStock(
    tx: Tx,
    admin: AdminContext,
    balanceId: string,
    orderItemId: string,
    units: number,
  ) {
    const balance = await tx.inventoryBalance.findUnique({
      where: { id: balanceId },
      select: { reserved: true },
    });
    const release = Math.min(units, balance?.reserved ?? 0);
    if (release <= 0) return;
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
        actorId: admin.userId,
        note: 'Order cancelled by the Ad2Ship team',
      },
    });
  }

  /**
   * A PENDING refund on a locked order. `strict` (a refund typed by an admin) checks the amount
   * against what is left and the mode against the payment method; the cancel flows pass amounts
   * they already capped.
   */
  async createRefundTx(
    tx: Tx,
    admin: AdminContext,
    order: Prisma.OrderGetPayload<{
      include: { payments: true; refunds: true };
    }>,
    input: {
      amount: number;
      reason: string;
      mode?: RefundMode;
      orderItemId?: string | null;
      returnRequestId?: string | null;
      strict?: boolean;
    },
  ) {
    const isCod = order.paymentMethod === PaymentMethod.COD;
    const mode =
      input.mode ?? (isCod ? RefundMode.BANK_TRANSFER : RefundMode.SOURCE);
    if (input.strict) {
      const paid = paidPaise(order, order.payments);
      const { refundable } = refundTotals(paid, order.refunds);
      if (paid <= 0 || refundable <= 0) throw new AppError('NOTHING_TO_REFUND');
      if (isCod && mode === RefundMode.SOURCE)
        throw new AppError('REFUND_MODE_INVALID', { field: 'mode' });
      if (input.amount > refundable)
        throw new AppError('REFUND_AMOUNT_TOO_HIGH', {
          params: { amount: formatRupees(refundable) },
          field: 'amount',
        });
    }
    const payment =
      mode === RefundMode.SOURCE
        ? [...order.payments]
            .filter((p) => p.status === PaymentAttemptStatus.CAPTURED)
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
        actorType: ActorType.PLATFORM,
        actorId: admin.userId,
        note: `₹${formatRupees(input.amount)}: ${input.reason}`.slice(0, 1000),
      },
    });
    return row;
  }

  private async answer(
    orderId: string,
    refundPaise: number,
    plain: 'ORDER_CANCELLED' | 'FULFILLMENT_CANCELLED',
  ): Promise<MessageResult<Awaited<ReturnType<AdminOrdersService['detail']>>>> {
    return {
      message:
        refundPaise > 0
          ? successText('CANCELLED_WITH_REFUND', {
              amount: formatRupees(refundPaise),
            })
          : successText(plain),
      data: await this.detail(orderId),
    };
  }
}
