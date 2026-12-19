import { Injectable } from '@nestjs/common';
import {
  ActorType,
  FulfillmentStatus,
  OrderStatus,
  PaymentMethod,
  Prisma,
  RefundMode,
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
import { OrderCancellationService } from '@/modules/orders/order-cancellation.service';
import {
  deliveryDemoEnabled,
  simulateScan,
} from '@/modules/orders/delivery-demo';
import { inTransaction } from '@/modules/orders/transactions';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  CancelOrderDto,
  CreateRefundDto,
  DeliveryDemoDto,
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
  events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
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
    private readonly cancellation: OrderCancellationService,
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
      deliveryDemoEnabled: deliveryDemoEnabled(order),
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
    const refund = await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, id);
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

      const refundPaise = await this.cancellation.cancelOrder(
        tx,
        order,
        this.byAdmin(admin, reason),
      );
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
   * Cancels one seller part. Its lines are refunded (PENDING refund), with its delivery fees where
   * the order's checkout rule says so; when it was the last open part, the whole order is
   * cancelled and everything left is refunded.
   */
  async cancelFulfillment(
    admin: AdminContext,
    orderId: string,
    fulfillmentId: string,
    dto: CancelOrderDto,
  ) {
    const reason = dto.reason.trim();
    const refund = await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, orderId);
      const part = order.fulfillmentOrders.find((f) => f.id === fulfillmentId);
      if (!part) throw new AppError('FULFILLMENT_NOT_FOUND');
      if (!CANCELLABLE_FULFILLMENT.includes(part.status))
        throw new AppError('FULFILLMENT_NOT_CANCELLABLE', {
          params: { status: FULFILLMENT_STATUS_LABEL[part.status] },
        });

      const refundPaise = await this.cancellation.cancelPart(
        tx,
        order,
        part,
        this.byAdmin(admin, reason),
      );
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
      const order = await this.cancellation.lock(tx, orderId);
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

  async deliveryDemo(
    admin: AdminContext,
    orderId: string,
    fulfillmentId: string,
    dto: DeliveryDemoDto,
  ) {
    await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, orderId);
      await simulateScan(tx, order, fulfillmentId, admin.userId, dto);
      await this.audit.record(
        admin,
        {
          action: 'DELIVERY_DEMO_SCAN',
          entityType: 'order',
          entityId: orderId,
          changes: {
            fulfillmentId,
            shipmentId: dto.shipmentId,
            status: dto.status,
            codCollected: dto.codCollected,
          },
        },
        tx,
      );
    });
    return this.detail(orderId);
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

  /** Admins may also cancel a packed part, as long as the courier does not have it. */
  private byAdmin(admin: AdminContext, reason: string) {
    return {
      actor: { type: ActorType.PLATFORM, id: admin.userId },
      reason,
      from: CANCELLABLE_FULFILLMENT,
      stockNote: 'Order cancelled by the Ad2Ship team',
      now: new Date(),
    };
  }

  /**
   * A PENDING refund on a locked order. `strict` (a refund typed by an admin) checks the amount
   * against what is left and the mode against the payment method; other callers pass amounts they
   * already capped.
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
    return this.cancellation.createRefund(
      tx,
      { type: ActorType.PLATFORM, id: admin.userId },
      order,
      { ...input, mode },
    );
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
