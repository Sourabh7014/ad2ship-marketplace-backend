import { Injectable } from '@nestjs/common';
import { Payment, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { confirmCoupon } from '@/modules/orders/coupon-ledger';
import {
  LockedOrder,
  OrderCancellationService,
} from '@/modules/orders/order-cancellation.service';
import { PricingSnapshot } from '@/modules/orders/order-money';
import { inTransaction } from '@/modules/orders/transactions';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import { check, Observation } from './provider';

type Tx = Prisma.TransactionClient;
const system = { type: 'SYSTEM' as const, id: null };

export function event(
  tx: Tx,
  orderId: string,
  eventType: string,
  note: string,
) {
  return tx.orderEvent.create({
    data: { orderId, eventType, actorType: 'SYSTEM', note },
  });
}

export async function acceptOnce(tx: Tx, payment: Payment, digest?: string) {
  if (!digest) return true;
  const { count } = await tx.gatewayNotification.createMany({
    data: [{ digest, gateway: payment.gateway, orderId: payment.orderId }],
    skipDuplicates: true,
  });
  return count === 1;
}

async function removePurchased(tx: Tx, order: LockedOrder) {
  if (order.checkoutSource !== 'CART') return;
  const snapshot = order.pricingSnapshot as unknown as PricingSnapshot;
  const cartItems = snapshot?.cartItems ?? [];
  if (!cartItems.length) return;
  const userId = order.userId;
  await tx.$queryRaw`SELECT id FROM carts WHERE user_id = ${userId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT i.id FROM cart_items i JOIN carts c ON c.id=i.cart_id
      WHERE c.user_id=${userId}::uuid ORDER BY i.id FOR UPDATE OF i`;
  const items = await tx.orderItem.findMany({
    where: { orderId: order.id, status: 'CONFIRMED' },
    select: { sellerListingId: true, quantity: true },
  });
  for (const { id, listingId } of cartItems) {
    const quantity = items.reduce(
      (n, i) => n + (i.sellerListingId === listingId ? i.quantity : 0),
      0,
    );
    if (!quantity) continue;
    const where = { id, sellerListingId: listingId, cart: { userId } };
    const removed = await tx.cartItem.deleteMany({
      where: { ...where, quantity: { lte: quantity } },
    });
    if (!removed.count)
      await tx.cartItem.updateMany({
        where: { ...where, quantity: { gt: quantity } },
        data: { quantity: { decrement: quantity } },
      });
  }
  await tx.cart.updateMany({
    where: { userId },
    data: { updatedAt: new Date() },
  });
  if (snapshot.coupon)
    await tx.cartCoupon.deleteMany({
      where: {
        cart: { userId },
        couponId: snapshot.coupon.id,
        createdAt: { lte: order.createdAt },
      },
    });
}

@Injectable()
export class PaymentLedger {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cancellation: OrderCancellationService,
  ) {}

  // All network reads have already finished. Cancellation and expiry use this same lock.
  async apply(
    attempt: Payment,
    observations: Observation[],
    digest?: string,
    terminal = false,
  ) {
    await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, attempt.orderId);
      const current = order.payments.find((p) => p.id === attempt.id);
      check(
        current?.sandbox &&
          current.gatewayOrderId === attempt.gatewayOrderId &&
          order.paymentMethod === 'PREPAID' &&
          toPaise(current.amount) === toPaise(attempt.amount),
      );
      if (!(await acceptOnce(tx, current, digest))) return;
      const captures = observations.filter((p) => p.status === 'CAPTURED');
      if (captures.length) {
        for (const capture of captures) {
          await this.capture(
            tx,
            await this.cancellation.lock(tx, order.id),
            current,
            capture,
          );
        }
        return;
      }
      if (current.status === 'CAPTURED' || order.status !== 'PENDING_PAYMENT')
        return;
      const authorized = observations.some((p) => p.status === 'AUTHORIZED');
      const failed =
        terminal ||
        (observations.length > 0 &&
          observations.every((p) => p.status === 'FAILED'));
      // Ignore stale failure snapshots received after an authorization.
      if (current.updatedAt.getTime() !== attempt.updatedAt.getTime()) return;
      const status = authorized
        ? 'AUTHORIZED'
        : failed
          ? 'FAILED'
          : current.status;
      if (status !== current.status) {
        await tx.payment.update({
          where: { id: current.id },
          data: {
            status,
            failureReason:
              status === 'FAILED' ? 'Gateway payment failed' : null,
          },
        });
        await event(tx, order.id, 'PAYMENT_' + status, current.id);
      }
      const otherOpen = order.payments.some(
        (p) => p.id !== current.id && p.status !== 'FAILED',
      );
      if (
        terminal &&
        !authorized &&
        !otherOpen &&
        order.status === 'PENDING_PAYMENT'
      )
        await this.close(tx, order, 'Payment session ended.');
    });
  }

  private async close(tx: Tx, order: LockedOrder, reason: string) {
    await this.cancellation.cancelOrder(tx, order, {
      actor: system,
      reason,
      from: ['CREATED'],
      stockNote: reason,
      now: new Date(),
    });
  }

  private async capture(
    tx: Tx,
    order: LockedOrder,
    attempt: Payment,
    capture: Observation,
  ) {
    const known = await tx.payment.findUnique({
      where: { gatewayPaymentId: capture.id },
    });
    if (known) {
      check(
        known.gateway === attempt.gateway &&
          known.gatewayOrderId === attempt.gatewayOrderId &&
          known.orderId === order.id &&
          known.status === 'CAPTURED',
      );
      return;
    }
    const now = new Date();
    const amount = toPaise(attempt.amount);
    const excess = order.payments.some((p) => p.status === 'CAPTURED');
    const data = {
      gatewayPaymentId: capture.id,
      method: capture.method,
      status: 'CAPTURED' as const,
      capturedAt: now,
      failureReason: null,
      nextCheckAt: null,
      excess,
    };
    const alreadyCaptured = order.payments.some(
      (p) => p.id === attempt.id && p.status === 'CAPTURED',
    );
    const paid = alreadyCaptured
      ? await tx.payment.create({
          data: {
            ...data,
            orderId: order.id,
            gateway: attempt.gateway,
            gatewayOrderId: attempt.gatewayOrderId,
            amount: attempt.amount,
            sandbox: true,
          },
        })
      : await tx.payment.update({ where: { id: attempt.id }, data });
    if (excess) {
      await event(tx, order.id, 'DUPLICATE_CAPTURE', paid.id);
      await tx.refund.create({
        data: {
          orderId: order.id,
          paymentId: paid.id,
          amount: paid.amount,
          mode: 'SOURCE',
          excess: true,
          reason: 'Duplicate payment capture',
        },
      });
      await event(tx, order.id, 'REFUND_CREATED', paid.id);
      return;
    }

    const refund = (amount: number, reason: string) =>
      this.cancellation.createRefund(
        tx,
        system,
        { ...order, payments: [paid] },
        { amount, reason },
      );
    const pending = order.status === 'PENDING_PAYMENT';
    if (
      !pending ||
      !order.reservationExpiresAt ||
      order.reservationExpiresAt <= now
    ) {
      // Use the pre-capture order to release holds. The refund is raised exactly once below.
      if (pending)
        await this.close(
          tx,
          order,
          'Payment arrived after the reservation expired.',
        );
      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'PAID' },
      });
      await event(tx, order.id, 'LATE_PAYMENT_CAPTURED', paid.id);
      await refund(amount, 'Payment arrived after cancellation or expiry');
      return;
    }
    const owed = toPaise(order.payableTotal ?? order.grandTotal);
    check(amount >= owed && amount <= toPaise(order.grandTotal));
    await removePurchased(tx, order);
    await confirmCoupon(tx, order.id);
    await tx.payment.updateMany({
      where: {
        orderId: order.id,
        sandbox: true,
        status: { in: ['CREATED', 'AUTHORIZED'] },
      },
      data: { status: 'FAILED', failureReason: 'Paid using another attempt' },
    });
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        placedAt: now,
        reservationExpiresAt: null,
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        eventType: 'PAYMENT_CONFIRMED',
        fromStatus: order.status,
        toStatus: 'CONFIRMED',
        actorType: 'SYSTEM',
        note: paid.id,
      },
    });
    if (amount > owed)
      await refund(amount - owed, 'Package cancelled during payment');
  }
}
