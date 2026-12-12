import { Injectable } from '@nestjs/common';
import { ActorType, Prisma, RefundStatus, ReturnStatus } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { REFUND_STATUS_LABEL } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  MarkRefundFailedDto,
  MarkRefundProcessedDto,
  RefundListQueryDto,
} from './dto';
import {
  paidPaise,
  paymentStatusAfterRefund,
  refundTotals,
} from './order-rules';
import { userRef } from './orders.service';

type Tx = Prisma.TransactionClient;

const refundInclude = {
  order: {
    select: {
      id: true,
      orderNumber: true,
      paymentMethod: true,
      paymentStatus: true,
      grandTotal: true,
      user: userRef,
    },
  },
  orderItem: {
    select: { id: true, productTitle: true, size: true, sellerSku: true },
  },
  returnRequest: { select: { id: true, returnNumber: true, status: true } },
  payment: {
    select: { id: true, gateway: true, gatewayPaymentId: true, method: true },
  },
} satisfies Prisma.RefundInclude;

export type RefundRow = Prisma.RefundGetPayload<{
  include: typeof refundInclude;
}>;

/**
 * Refund approval for the finance team (permission refund.approve). Operations raise refunds
 * (order cancel, return quality check, or by hand); finance approves (PENDING → PROCESSING) and
 * records the result: PROCESSED with the gateway / bank reference, or FAILED with a reason.
 * There is no payment-gateway integration yet: approving does not call Razorpay / Cashfree, the
 * money is sent outside this API and the outcome is recorded here.
 */
@Injectable()
export class AdminRefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  list(query: RefundListQueryDto) {
    return paginate<RefundRow>(
      this.prisma.refund,
      {
        where: { status: query.status, orderId: query.orderId },
        include: refundInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  async detail(id: string): Promise<RefundRow> {
    const row = await this.prisma.refund.findUnique({
      where: { id },
      include: refundInclude,
    });
    if (!row) throw new AppError('REFUND_NOT_FOUND');
    return row;
  }

  async approve(admin: AdminContext, id: string) {
    const refund = await this.detail(id);
    await this.prisma.$transaction(async (tx) => {
      await this.move(tx, refund, [RefundStatus.PENDING], {
        status: RefundStatus.PROCESSING,
      });
      await this.timeline(
        tx,
        admin,
        refund,
        'REFUND_APPROVED',
        RefundStatus.PROCESSING,
      );
      await this.audit.record(
        admin,
        { action: 'REFUND_APPROVED', entityType: 'refund', entityId: id },
        tx,
      );
    });
    return this.detail(id);
  }

  /**
   * The money reached the customer. Updates the order's payment status (partly / fully refunded)
   * and completes the return the refund belongs to.
   */
  async markProcessed(
    admin: AdminContext,
    id: string,
    dto: MarkRefundProcessedDto,
  ) {
    const refund = await this.detail(id);
    const note = dto.note?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${refund.orderId}::uuid FOR UPDATE`;
      const now = new Date();
      await this.move(tx, refund, [RefundStatus.PROCESSING], {
        status: RefundStatus.PROCESSED,
        processedAt: now,
        gatewayRefundId: dto.gatewayRefundId?.trim() || refund.gatewayRefundId,
      });

      const order = await tx.order.findUniqueOrThrow({
        where: { id: refund.orderId },
        include: { payments: true, refunds: true },
      });
      const paid = paidPaise(order, order.payments);
      const { refunded } = refundTotals(paid, order.refunds);
      const paymentStatus = paymentStatusAfterRefund(
        order.paymentStatus,
        paid,
        refunded,
      );
      if (paymentStatus !== order.paymentStatus)
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus },
        });
      if (refund.returnRequestId)
        await tx.returnRequest.updateMany({
          where: {
            id: refund.returnRequestId,
            status: ReturnStatus.REFUND_INITIATED,
          },
          data: { status: ReturnStatus.COMPLETED, completedAt: now },
        });

      await this.timeline(
        tx,
        admin,
        refund,
        'REFUND_PROCESSED',
        RefundStatus.PROCESSED,
        note,
      );
      await this.audit.record(
        admin,
        {
          action: 'REFUND_PROCESSED',
          entityType: 'refund',
          entityId: id,
          reason: note,
          changes: {
            gatewayRefundId: dto.gatewayRefundId ?? null,
            paymentStatus,
          },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Not approved, or the transfer bounced. Raise a new refund to try again. */
  async markFailed(admin: AdminContext, id: string, dto: MarkRefundFailedDto) {
    const refund = await this.detail(id);
    const reason = dto.reason.trim();
    await this.prisma.$transaction(async (tx) => {
      await this.move(
        tx,
        refund,
        [RefundStatus.PENDING, RefundStatus.PROCESSING],
        { status: RefundStatus.FAILED, failureReason: reason },
      );
      await this.timeline(
        tx,
        admin,
        refund,
        'REFUND_FAILED',
        RefundStatus.FAILED,
        reason,
      );
      await this.audit.record(
        admin,
        { action: 'REFUND_FAILED', entityType: 'refund', entityId: id, reason },
        tx,
      );
    });
    return this.detail(id);
  }

  // ----------------------------------------------------------------- helpers

  private async move(
    tx: Tx,
    refund: RefundRow,
    from: RefundStatus[],
    data: Prisma.RefundUpdateManyMutationInput,
  ) {
    if (!from.includes(refund.status))
      throw new AppError('REFUND_STATUS_NOT_ALLOWED', {
        params: { status: REFUND_STATUS_LABEL[refund.status] },
      });
    const { count } = await tx.refund.updateMany({
      where: { id: refund.id, status: refund.status },
      data,
    });
    if (!count) throw new AppError('STATUS_CHANGED');
  }

  private timeline(
    tx: Tx,
    admin: AdminContext,
    refund: RefundRow,
    eventType: string,
    to: RefundStatus,
    note?: string | null,
  ) {
    return tx.orderEvent.create({
      data: {
        orderId: refund.orderId,
        eventType,
        fromStatus: refund.status,
        toStatus: to,
        actorType: ActorType.PLATFORM,
        actorId: admin.userId,
        note: note ?? null,
      },
    });
  }
}
