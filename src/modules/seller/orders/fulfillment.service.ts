import { Injectable } from '@nestjs/common';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { CANCELLABLE_FULFILLMENT } from '@/modules/admin/orders/order-rules';
import { OrderCancellationService } from '@/modules/orders/order-cancellation.service';
import { inTransaction } from '@/modules/orders/transactions';
import { SellerActor } from '../seller-access';
import { recordPickup } from './dispatch';
import {
  CancelSellerPackageDto,
  DispatchSellerPackageDto,
} from './orders.resource';
import { SellerOrdersService } from './orders.service';

type Action =
  | { type: 'accept' }
  | { type: 'pack' }
  | { type: 'dispatch'; pickup: DispatchSellerPackageDto }
  | { type: 'cancel'; cancellation: CancelSellerPackageDto };

const steps = {
  accept: { from: 'CREATED', to: 'ACCEPTED', timestamp: 'acceptedAt' },
  pack: { from: 'ACCEPTED', to: 'PACKED', timestamp: 'packedAt' },
  dispatch: { from: 'PACKED', to: 'HANDED_OVER', timestamp: 'handedOverAt' },
} as const;

@Injectable()
export class SellerFulfillmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cancellation: OrderCancellationService,
    private readonly orders: SellerOrdersService,
  ) {}

  change(actor: SellerActor, id: string, action: Action) {
    const { sellerId, userId } = actor;
    return inTransaction(this.prisma, async (tx) => {
      const target = await tx.fulfillmentOrder.findFirst({
        where: { id, sellerId, order: { placedAt: { not: null } } },
        select: { orderId: true },
      });
      if (!target) throw new AppError('FULFILLMENT_NOT_FOUND');

      // Share the parent lock with cancellations, including other packages in this order.
      const order = await this.cancellation.lock(tx, target.orderId);
      const part = order.fulfillmentOrders.find(
        (p) => p.id === id && p.sellerId === sellerId,
      );
      if (!part) throw new AppError('FULFILLMENT_NOT_FOUND');
      if (order.status !== 'CONFIRMED' || !order.placedAt)
        throw new AppError('STATUS_CHANGED');
      const now = new Date();

      if (action.type === 'cancel') {
        const { expectedStatus, reason } = action.cancellation;
        if (
          part.status !== expectedStatus ||
          !CANCELLABLE_FULFILLMENT.includes(part.status)
        )
          throw new AppError('STATUS_CHANGED');
        await this.cancellation.cancelPart(tx, order, part, {
          actor: { type: 'SELLER', id: userId },
          reason: reason.trim(),
          from: [expectedStatus],
          stockNote: `Seller cancelled ${part.fulfillmentNumber}`,
          now,
        });
      } else {
        const { from, to, timestamp } = steps[action.type];
        if (part.status !== from) throw new AppError('STATUS_CHANGED');
        const { count } = await tx.fulfillmentOrder.updateMany({
          where: { id, sellerId, status: from },
          data: { status: to, [timestamp]: now },
        });
        if (count !== 1) throw new AppError('STATUS_CHANGED');
        const note =
          action.type === 'dispatch'
            ? await recordPickup(
                tx,
                part,
                order.paymentMethod,
                userId,
                action.pickup,
                now,
              )
            : null;
        await tx.orderEvent.create({
          data: {
            orderId: order.id,
            fulfillmentOrderId: part.id,
            eventType: `FULFILLMENT_${to}`,
            fromStatus: from,
            toStatus: to,
            actorType: 'SELLER',
            actorId: userId,
            note,
          },
        });
      }
      return this.orders.detail(sellerId, id, tx);
    });
  }
}
