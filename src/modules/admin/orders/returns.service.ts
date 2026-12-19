import { allocate, sum } from '@/modules/checkout/money';
import { reverseDemoReturn } from '@/modules/settlements/demo-ledger';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { Injectable } from '@nestjs/common';
import {
  ActorType,
  OrderItemStatus,
  Prisma,
  ReturnStatus,
  ReturnType,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { RETURN_STATUS_LABEL } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { OrderCancellationService } from '@/modules/orders/order-cancellation.service';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  CancelOrderDto,
  ReturnDecisionDto,
  ReturnListQueryDto,
  ReturnQcDto,
} from './dto';
import {
  RETURN_CANCELLABLE,
  RETURN_DECIDABLE,
  RETURN_QC_FROM,
  formatRupees,
  lineRefundPaise,
  paidPaise,
  refundTotals,
} from './order-rules';
import { AdminOrdersService, sellerRef, userRef } from './orders.service';

type Tx = Prisma.TransactionClient;

const returnInclude = {
  user: userRef,
  seller: sellerRef,
  orderItem: {
    select: {
      id: true,
      orderId: true,
      productTitle: true,
      brandName: true,
      size: true,
      colour: true,
      sellerSku: true,
      quantity: true,
      unitSellingPrice: true,
      lineTotal: true,
      status: true,
      order: {
        select: {
          id: true,
          orderNumber: true,
          paymentMethod: true,
          paymentStatus: true,
        },
      },
    },
  },
  exchangeVariant: { select: { id: true, size: true, variantCode: true } },
  shipments: {
    include: { events: { orderBy: [{ occurredAt: 'desc' }] } },
    orderBy: [{ createdAt: 'asc' }],
  },
  refunds: { orderBy: [{ createdAt: 'asc' }] },
} satisfies Prisma.ReturnRequestInclude;

export type ReturnRow = Prisma.ReturnRequestGetPayload<{
  include: typeof returnInclude;
}>;

/**
 * Returns and exchanges for the operations team (permission order.manage): approve / reject a
 * request, record the quality check, cancel. Pickup and delivery statuses come from the courier.
 * A passed check of a RETURN raises a PENDING refund for the returned units, which finance
 * approves; restocking and the seller's ledger reversal happen when the seller receives the item.
 * The schema has no field for a decision reason, so it goes on the order timeline (order_events),
 * which the customer app shows.
 */
@Injectable()
export class AdminReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: AdminOrdersService,
    private readonly audit: AdminAuditService,
    private readonly cancellation: OrderCancellationService,
  ) {}

  list(query: ReturnListQueryDto) {
    const where: Prisma.ReturnRequestWhereInput = {
      status: query.status,
      type: query.type,
      sellerId: query.sellerId,
      userId: query.userId,
    };
    if (query.q) {
      const q = query.q.trim();
      where.OR = [
        { returnNumber: { contains: q, mode: 'insensitive' } },
        {
          orderItem: {
            order: { orderNumber: { contains: q, mode: 'insensitive' } },
          },
        },
      ];
    }
    return paginate<ReturnRow>(
      this.prisma.returnRequest,
      {
        where,
        include: returnInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  async detail(id: string): Promise<ReturnRow> {
    const row = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: returnInclude,
    });
    if (!row) throw new AppError('RETURN_NOT_FOUND');
    return row;
  }

  /** Only a REQUESTED return. Rejecting puts the line back to DELIVERED. */
  async decide(
    admin: AdminContext,
    id: string,
    dto: ReturnDecisionDto,
  ): Promise<MessageResult<ReturnRow>> {
    const ret = await this.detail(id);
    this.assertStatus(ret.status, RETURN_DECIDABLE);
    const approve = dto.status === 'APPROVED';
    const reason = dto.reason?.trim() || null;
    if (!approve && !reason)
      throw new AppError('CUSTOMER_REASON_REQUIRED', { field: 'reason' });
    const to = approve ? ReturnStatus.APPROVED : ReturnStatus.REJECTED;

    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, ret, to, { decidedAt: new Date() });
      if (!approve) await this.backToDelivered(tx, ret);
      await this.timeline(tx, admin, ret, `RETURN_${to}`, to, reason);
      await this.audit.record(
        admin,
        {
          action: `RETURN_${to}`,
          entityType: 'return_request',
          entityId: id,
          reason,
        },
        tx,
      );
    });
    return {
      message: successText(approve ? 'RETURN_APPROVED' : 'RETURN_REJECTED'),
      data: await this.detail(id),
    };
  }

  /**
   * After pickup. FAILED: the line is DELIVERED again (the item goes back to the customer).
   * PASSED: an exchange waits for dispatch; a return raises a PENDING refund for the returned
   * units (capped at what is left to refund) and the line becomes RETURNED.
   */
  async qualityCheck(
    admin: AdminContext,
    id: string,
    dto: ReturnQcDto,
  ): Promise<MessageResult<ReturnRow>> {
    const ret = await this.detail(id);
    this.assertStatus(ret.status, RETURN_QC_FROM);
    const passed = dto.result === 'PASSED';
    const notes = dto.notes?.trim() || null;
    if (!passed && !notes)
      throw new AppError('CUSTOMER_REASON_REQUIRED', { field: 'notes' });

    const refund = await this.prisma.$transaction(async (tx) => {
      let refundPaise = 0;
      let to: ReturnStatus = passed
        ? ReturnStatus.QC_PASSED
        : ReturnStatus.QC_FAILED;

      if (passed && ret.type === ReturnType.RETURN) {
        const order = await this.lockOrder(tx, ret.orderItem.orderId);
        const { refundable } = refundTotals(
          paidPaise(order, order.payments),
          order.refunds,
        );
        // Reverse the same units as the ledger. An average would refund a
        // free reward as though it had been purchased at half price.
        const allocation = await tx.orderDiscountAllocation.findFirst({
          where: { orderItemId: ret.orderItemId },
          include: { contributions: true },
        });
        let due = lineRefundPaise(
          ret.orderItem.lineTotal,
          ret.orderItem.quantity,
          ret.quantity,
        );
        if (allocation?.unitAmounts.length) {
          const start = allocation.reversedUnits;
          if (start + ret.quantity > allocation.unitAmounts.length)
            throw new AppError('STATUS_CHANGED');
          const price = toPaise(ret.orderItem.unitSellingPrice);
          const net = allocation.unitAmounts.map((off) => price - off);
          const tax = toPaise(ret.orderItem.lineTotal) - sum(net);
          const weights = net.map(
            (_, i) =>
              price -
              sum(
                allocation.contributions.map((c) =>
                  c.reducesTax ? c.unitAmounts[i] : 0,
                ),
              ),
          );
          const gst = allocate(tax, weights);
          due = sum(
            net.map((n, i) => n + gst[i]).slice(start, start + ret.quantity),
          );
        }
        refundPaise = Math.min(due, refundable);
        if (refundPaise > 0) {
          await this.orders.createRefundTx(tx, admin, order, {
            amount: refundPaise,
            reason: `Return ${ret.returnNumber}`,
            orderItemId: ret.orderItemId,
            returnRequestId: ret.id,
          });
          to = ReturnStatus.REFUND_INITIATED;
        }
        await this.cancellation.returnUnits(
          tx,
          ret.orderItem.orderId,
          ret.orderItemId,
          ret.quantity,
        );
        await reverseDemoReturn(tx, ret.orderItemId, ret.quantity, ret.id);
        await tx.orderItem.updateMany({
          where: {
            id: ret.orderItemId,
            status: OrderItemStatus.RETURN_REQUESTED,
          },
          data: { status: OrderItemStatus.RETURNED },
        });
      }
      if (!passed) await this.backToDelivered(tx, ret);

      await this.move(tx, ret, to, { qcNotes: notes });
      await this.timeline(
        tx,
        admin,
        ret,
        passed ? 'RETURN_QC_PASSED' : 'RETURN_QC_FAILED',
        to,
        notes,
      );
      await this.audit.record(
        admin,
        {
          action: passed ? 'RETURN_QC_PASSED' : 'RETURN_QC_FAILED',
          entityType: 'return_request',
          entityId: id,
          reason: notes,
          changes: { status: to, refund: refundPaise / 100 },
        },
        tx,
      );
      return refundPaise;
    });

    return {
      message:
        refund > 0
          ? successText('RETURN_QC_PASSED_REFUND', {
              amount: formatRupees(refund),
            })
          : successText(passed ? 'RETURN_QC_PASSED' : 'RETURN_QC_FAILED'),
      data: await this.detail(id),
    };
  }

  /** Before pickup only. The line is DELIVERED again. */
  async cancel(
    admin: AdminContext,
    id: string,
    dto: CancelOrderDto,
  ): Promise<ReturnRow> {
    const ret = await this.detail(id);
    this.assertStatus(ret.status, RETURN_CANCELLABLE);
    const reason = dto.reason.trim();
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, ret, ReturnStatus.CANCELLED, {
        completedAt: new Date(),
      });
      await this.backToDelivered(tx, ret);
      await this.timeline(
        tx,
        admin,
        ret,
        'RETURN_CANCELLED',
        ReturnStatus.CANCELLED,
        reason,
      );
      await this.audit.record(
        admin,
        {
          action: 'RETURN_CANCELLED',
          entityType: 'return_request',
          entityId: id,
          reason,
        },
        tx,
      );
    });
    return this.detail(id);
  }

  // ----------------------------------------------------------------- helpers

  private assertStatus(status: ReturnStatus, allowed: ReturnStatus[]) {
    if (!allowed.includes(status))
      throw new AppError('RETURN_STATUS_NOT_ALLOWED', {
        params: { status: RETURN_STATUS_LABEL[status] },
      });
  }

  /** Changes the status only if nobody else changed it since it was read. */
  private async move(
    tx: Tx,
    ret: ReturnRow,
    to: ReturnStatus,
    data: Prisma.ReturnRequestUpdateManyMutationInput = {},
  ) {
    const { count } = await tx.returnRequest.updateMany({
      where: { id: ret.id, status: ret.status },
      data: { ...data, status: to },
    });
    if (!count) throw new AppError('STATUS_CHANGED');
  }

  private backToDelivered(tx: Tx, ret: ReturnRow) {
    return tx.orderItem.updateMany({
      where: { id: ret.orderItemId, status: OrderItemStatus.RETURN_REQUESTED },
      data: { status: OrderItemStatus.DELIVERED },
    });
  }

  private timeline(
    tx: Tx,
    admin: AdminContext,
    ret: ReturnRow,
    eventType: string,
    to: ReturnStatus,
    note: string | null,
  ) {
    return tx.orderEvent.create({
      data: {
        orderId: ret.orderItem.orderId,
        eventType,
        fromStatus: ret.status,
        toStatus: to,
        actorType: ActorType.PLATFORM,
        actorId: admin.userId,
        note: note ? `${ret.returnNumber}: ${note}` : ret.returnNumber,
      },
    });
  }

  private async lockOrder(tx: Tx, orderId: string) {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { payments: true, refunds: true },
    });
  }
}
