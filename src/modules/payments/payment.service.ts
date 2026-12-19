import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Payment, PaymentGateway } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import {
  LockedOrder,
  OrderCancellationService,
} from '@/modules/orders/order-cancellation.service';
import { inTransaction } from '@/modules/orders/transactions';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { PrepaidGateway } from './prepaid-gateway';
import { check, object, Session } from './provider';
import { event, PaymentLedger } from './payment-ledger';
import { GatewayRefundService } from './refund.service';

const local = (p: Payment) => p.gatewayOrderId.startsWith('local_');
const minute = 60000;

function eligible(order: LockedOrder) {
  if (
    order.paymentMethod !== 'PREPAID' ||
    order.status !== 'PENDING_PAYMENT' ||
    order.paymentStatus !== 'PENDING' ||
    !order.reservationExpiresAt ||
    order.reservationExpiresAt.getTime() <= Date.now() ||
    toPaise(order.payableTotal ?? order.grandTotal) < 100 ||
    order.payments.some((p) => p.status === 'CAPTURED')
  )
    throw new AppError('PAYMENT_NOT_OPEN');
  return order.reservationExpiresAt;
}

@Injectable()
export class PaymentService {
  private readonly log = new Logger(PaymentService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: PrepaidGateway,
    private readonly cancellation: OrderCancellationService,
    private readonly ledger: PaymentLedger,
    private readonly refunds: GatewayRefundService,
  ) {}

  async status(orderId: string, userId?: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        reservationExpiresAt: true,
        paymentMethod: true,
        payments: {
          where: { sandbox: true },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            status: true,
            gateway: true,
            amount: true,
            excess: true,
          },
        },
      },
    });
    if (!order) throw new AppError('ORDER_NOT_FOUND');
    if (order.paymentMethod !== 'PREPAID')
      throw new AppError('PAYMENT_NOT_OPEN');
    return {
      orderId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      reservationExpiresAt: order.reservationExpiresAt,
      attempts: order.payments.map(({ amount, ...p }) => ({
        ...p,
        amountPaise: toPaise(amount),
      })),
    };
  }

  async start(orderId: string, userId: string, retry = false) {
    if (retry) await this.reconcile(orderId, userId);
    // Claim under a short lock. Never expose a session before its durable mapping exists.
    const claim = await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, orderId, userId);
      const expiresAt = eligible(order);
      const provider = this.gateways.active();
      const open = order.payments.find((p) => p.status !== 'FAILED');
      if (open) {
        if (
          !open.sandbox ||
          open.status !== 'CREATED' ||
          local(open) ||
          open.gateway !== provider.gateway
        )
          throw new AppError('PAYMENT_IN_PROGRESS');
        return { p: open, provider, expiresAt };
      }
      const id = randomUUID();
      const p = await tx.payment.create({
        data: {
          id,
          orderId,
          gateway: provider.gateway,
          gatewayOrderId: 'local_' + id,
          sandbox: true,
          amount: order.payableTotal ?? order.grandTotal,
          nextCheckAt: new Date(Date.now() + minute),
        },
      });
      await event(tx, orderId, 'PAYMENT_INITIATED', id);
      const phone = object(order.shippingAddress).phone;
      check(typeof phone === 'string');
      return { p, provider, expiresAt, phone };
    });
    const { p, provider, expiresAt } = claim;
    const amountPaise = toPaise(p.amount);
    let session: Session;
    try {
      session = local(p)
        ? await provider.create({
            id: p.id,
            userId,
            phone: claim.phone!,
            amount: amountPaise,
            expiresAt,
          })
        : await provider.resume(p.gatewayOrderId, amountPaise);
    } catch (error) {
      if (local(p)) await this.failClaim(p);
      throw error;
    }
    await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, orderId, userId);
      eligible(order);
      const current = order.payments.find((row) => row.id === p.id);
      if (
        !current ||
        current.status !== 'CREATED' ||
        current.gatewayOrderId !== p.gatewayOrderId
      )
        throw new AppError('PAYMENT_IN_PROGRESS');
      if (local(p)) {
        await tx.payment.update({
          where: { id: p.id },
          data: { gatewayOrderId: session.gatewayOrderId },
        });
        await event(tx, orderId, 'GATEWAY_ORDER_CREATED', p.id);
      }
    });
    return {
      orderId,
      attemptId: p.id,
      gateway: p.gateway,
      amountPaise,
      currency: 'INR',
      expiresAt,
      ...session,
    };
  }

  private async failClaim(p: Payment) {
    await inTransaction(this.prisma, async (tx) => {
      await this.cancellation.lock(tx, p.orderId);
      const { count } = await tx.payment.updateMany({
        where: {
          id: p.id,
          status: { in: ['CREATED', 'FAILED'] },
          gatewayOrderId: p.gatewayOrderId,
        },
        data: {
          status: 'FAILED',
          failureReason: 'Session was not issued',
          nextCheckAt: null,
        },
      });
      if (count) await event(tx, p.orderId, 'PAYMENT_SESSION_FAILED', p.id);
    });
  }

  async verify(
    orderId: string,
    userId: string,
    proof: { attemptId: string; paymentId?: string; signature?: string },
  ) {
    const p = await this.prisma.payment.findFirst({
      where: { id: proof.attemptId, orderId, order: { userId }, sandbox: true },
    });
    if (!p || local(p)) throw new AppError('ORDER_NOT_FOUND');
    this.gateways
      .get(p.gateway)
      .verify(p.gatewayOrderId, proof.paymentId, proof.signature);
    await this.sync(p, undefined, proof.paymentId);
    return this.status(orderId, userId);
  }

  private async sync(p: Payment, digest?: string, paymentId?: string) {
    const provider = this.gateways.get(p.gateway);
    const amount = toPaise(p.amount);
    try {
      const rows = await provider.payments(p.gatewayOrderId, amount);
      if (paymentId) check(rows.some((row) => row.id === paymentId));
      const terminal =
        rows.every((r) => r.status === 'FAILED') &&
        (await provider.terminal?.(p.gatewayOrderId, amount));
      await this.ledger.apply(p, rows, digest, terminal);
    } catch (err) {
      if (err instanceof AppError && err.code === 'PAYMENT_VERIFICATION_FAILED')
        await event(this.prisma, p.orderId, 'PAYMENT_MISMATCH', p.id);
      throw err;
    }
  }

  async reconcile(orderId: string, userId?: string) {
    await this.status(orderId, userId);
    const payments = await this.prisma.payment.findMany({
      where: { orderId, sandbox: true },
    });
    const seen = new Set<string>();
    for (const p of payments) {
      if (local(p) || seen.has(p.gatewayOrderId)) continue;
      seen.add(p.gatewayOrderId);
      await this.sync(p);
    }
    return this.status(orderId, userId);
  }

  async webhook(
    gateway: PaymentGateway,
    raw: Buffer | undefined,
    signature: string,
    timestamp?: string,
  ) {
    if (!raw) throw new AppError('PAYMENT_SIGNATURE_INVALID');
    const delivery = this.gateways
      .get(gateway)
      .webhook(raw, signature, timestamp);
    const digest = createHash('sha256')
      .update(gateway)
      .update(raw)
      .digest('hex');
    if (await this.prisma.gatewayNotification.findUnique({ where: { digest } }))
      return;
    if (delivery.refundId) {
      await this.refunds.notification(gateway, delivery, digest);
    } else if (delivery.orderId) {
      const p = await this.prisma.payment.findFirst({
        where: { gateway, gatewayOrderId: delivery.orderId, sandbox: true },
      });
      if (!p || local(p)) throw new AppError('PAYMENT_VERIFICATION_FAILED');
      await this.sync(p, digest);
    }
  }

  private polling = false;
  @Cron('* * * * *', { name: 'sandbox-payments' })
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
    const now = new Date();
    const due = await this.prisma.payment.findMany({
      where: { sandbox: true, nextCheckAt: { lte: now } },
      orderBy: { nextCheckAt: 'asc' },
      take: 50,
      include: { order: { select: { status: true } } },
    });
    for (const p of due) {
      try {
        if (local(p)) {
          await this.failClaim(p);
          continue;
        }
        const open = p.order.status === 'PENDING_PAYMENT';
        const nextCheckAt =
          !open && now.getTime() - p.createdAt.getTime() > 72 * 60 * minute
            ? null
            : new Date(now.getTime() + (open ? minute : 30 * minute));
        const claimed = await this.prisma.payment.updateMany({
          where: { id: p.id, nextCheckAt: p.nextCheckAt },
          data: { nextCheckAt },
        });
        if (!claimed.count) continue;
        await this.sync(
          await this.prisma.payment.findUniqueOrThrow({ where: { id: p.id } }),
        );
      } catch {
        this.log.warn('Payment lookup failed for attempt ' + p.id);
      }
    }
  }
}
