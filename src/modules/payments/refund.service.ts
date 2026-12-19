import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PaymentGateway, Prisma, Refund } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import {
  paidPaise,
  paymentStatusAfterRefund,
  refundTotals,
} from '@/modules/admin/orders/order-rules';
import { OrderCancellationService } from '@/modules/orders/order-cancellation.service';
import { inTransaction } from '@/modules/orders/transactions';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { acceptOnce, event } from './payment-ledger';
import { PrepaidGateway } from './prepaid-gateway';
import { check, Delivery } from './provider';

// Both manual transfers and verified provider refunds finish under the order lock.
export async function completeRefund(
  tx: Prisma.TransactionClient,
  refund: Refund,
  now: Date,
) {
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
      where: { id: refund.returnRequestId, status: 'REFUND_INITIATED' },
      data: { status: 'COMPLETED', completedAt: now },
    });
  return paymentStatus;
}

@Injectable()
export class GatewayRefundService {
  private readonly logger = new Logger(GatewayRefundService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: PrepaidGateway,
    private readonly cancellation: OrderCancellationService,
  ) {}

  async notification(
    gateway: PaymentGateway,
    delivery: Delivery,
    digest: string,
  ) {
    const reference =
      gateway === 'CASHFREE' ? delivery.refundId : delivery.reference;
    const id = reference?.replace(/-/g, '');
    const row = await this.prisma.refund.findFirst({
      where: {
        payment: { gateway, sandbox: true },
        gatewayStartedAt: { not: null },
        OR: [
          { gatewayRefundId: delivery.refundId },
          ...(id && /^[0-9a-f]{32}$/i.test(id) ? [{ id }] : []),
        ],
      },
    });
    if (
      !row ||
      (row.gatewayRefundId && row.gatewayRefundId !== delivery.refundId)
    )
      throw new AppError('PAYMENT_VERIFICATION_FAILED');
    await this.sync(row.id, digest, delivery.refundId);
  }

  async sync(id: string, digest?: string, notificationId?: string) {
    const row = await this.prisma.refund.findUnique({
      where: { id },
      include: { payment: true },
    });
    if (!row) throw new AppError('REFUND_NOT_FOUND');
    const p = row.payment;
    if (
      !row.gatewayStartedAt ||
      row.mode !== 'SOURCE' ||
      !p?.sandbox ||
      !p.gatewayPaymentId ||
      p.status !== 'CAPTURED' ||
      p.orderId !== row.orderId ||
      p.excess !== row.excess
    )
      throw new AppError('PAYMENT_NOT_OPEN');
    if (row.status !== 'PROCESSING') return;
    const amount = toPaise(row.amount);
    const promised = await this.prisma.refund.aggregate({
      where: { paymentId: p.id, status: { not: 'FAILED' } },
      _sum: { amount: true },
    });
    check(
      amount > 0 && toPaise(promised._sum.amount ?? 0) <= toPaise(p.amount),
    );
    // Approval persisted the refund UUID. It is the provider idempotency key even after timeout.
    const result = await this.gateways.get(p.gateway).refund({
      id,
      orderId: p.gatewayOrderId,
      paymentId: p.gatewayPaymentId,
      amount,
      gatewayRefundId: row.gatewayRefundId ?? notificationId ?? null,
    });
    await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, row.orderId);
      const current = order.refunds.find((r) => r.id === id);
      check(
        current &&
          current.paymentId === p.id &&
          (!current.gatewayRefundId || current.gatewayRefundId === result.id),
      );
      if (!(await acceptOnce(tx, p, digest)) || current.status !== 'PROCESSING')
        return;
      const now = new Date();
      await tx.refund.update({
        where: { id },
        data: {
          gatewayRefundId: result.id,
          status: result.status,
          processedAt: result.status === 'PROCESSED' ? now : null,
          failureReason:
            result.status === 'FAILED' ? 'Provider rejected the refund' : null,
        },
      });
      if (result.status === 'PROCESSED') await completeRefund(tx, current, now);
      if (!current.gatewayRefundId || current.status !== result.status)
        await event(tx, p.orderId, 'REFUND_' + result.status, id);
    });
  }

  private polling = false;
  @Cron('* * * * *', { name: 'sandbox-refunds' })
  async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      await this.runBatch();
    } finally {
      this.polling = false;
    }
  }

  private async runBatch() {
    if (!this.gateways.configured) return;
    const rows = await this.prisma.refund.findMany({
      where: {
        status: 'PROCESSING',
        gatewayStartedAt: { not: null },
        payment: { sandbox: true },
      },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take: 50,
    });
    for (const row of rows) {
      try {
        await this.sync(row.id);
      } catch {
        this.logger.warn('Refund lookup failed for ' + row.id);
        await this.prisma.refund.updateMany({
          where: { id: row.id, status: 'PROCESSING' },
          data: { updatedAt: new Date() },
        });
      }
    }
  }
}
