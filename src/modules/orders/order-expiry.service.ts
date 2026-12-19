import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  ActorType,
  FulfillmentStatus,
  OrderStatus,
  PaymentAttemptStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { OrderCancellationService } from './order-cancellation.service';
import { inTransaction, isNotMigrated } from './transactions';

/** Orders looked at per run; the rest wait a minute. */
const BATCH = 100;

/** Sandbox authorizations are only valid during the order's reservation window.
 * Legacy authorizations retain their previous protection. Late captures are refunded.
 */
const due = (now: Date) =>
  ({
    status: OrderStatus.PENDING_PAYMENT,
    reservationExpiresAt: { lte: now },
    payments: {
      none: {
        OR: [
          { status: PaymentAttemptStatus.CAPTURED },
          { status: PaymentAttemptStatus.AUTHORIZED, sandbox: { not: true } },
        ],
      },
    },
  }) satisfies Prisma.OrderWhereInput;

/**
 * Cancels prepaid orders that were not paid in time and gives back what they held. Every instance
 * may run it: each order is its own transaction, locked with SKIP LOCKED and checked again, so a
 * payment, a cancellation and several instances cannot both handle the same order. What is due is
 * read from the database, so nothing is lost when the server restarts.
 */
@Injectable()
export class OrderExpiryService {
  private readonly logger = new Logger(OrderExpiryService.name);
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cancellation: OrderCancellationService,
  ) {}

  // ScheduleModule.forRoot() is in modules/homepage and covers every module.
  @Cron('* * * * *', { name: 'order-expiry' })
  async run(): Promise<void> {
    if (this.stopped) return;
    try {
      const count = await this.expireDue();
      if (count) this.logger.log(`Cancelled ${count} unpaid orders.`);
      await this.prisma.orderIdempotencyKey.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
    } catch (err) {
      if (isNotMigrated(err)) {
        this.stopped = true;
        this.logger.warn(
          'The checkout migration is not applied: unpaid orders are not expired until the server is restarted after it.',
        );
        return;
      }
      this.logger.error(
        `Unpaid orders were not checked: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** How many orders were cancelled. One that fails is logged and tried again in the next run. */
  async expireDue(now = new Date()): Promise<number> {
    const orders = await this.prisma.order.findMany({
      where: due(now),
      orderBy: { reservationExpiresAt: 'asc' },
      take: BATCH,
      select: { id: true },
    });
    let count = 0;
    for (const { id } of orders) {
      try {
        if (await this.expire(id, now)) count++;
      } catch (err) {
        this.logger.error(
          `Unpaid order ${id} was not cancelled: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return count;
  }

  private expire(id: string, now: Date): Promise<boolean> {
    return inTransaction(this.prisma, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM orders WHERE id = ${id}::uuid
        FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return false;
      const still = await tx.order.count({ where: { id, ...due(now) } });
      if (!still) return false;
      const order = await this.cancellation.lock(tx, id);
      await this.cancellation.cancelOrder(tx, order, {
        actor: { type: ActorType.SYSTEM, id: null },
        reason: 'Payment was not completed in time.',
        from: [FulfillmentStatus.CREATED],
        stockNote: 'Order not paid in time',
        now,
      });
      await tx.order.update({
        where: { id },
        data: { paymentStatus: PaymentStatus.FAILED },
      });
      return true;
    });
  }
}
