import { Injectable } from '@nestjs/common';
import {
  ActorType,
  FulfillmentStatus,
  MediaType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import {
  FULFILLMENT_STATUS_LABEL,
  ORDER_STATUS_LABEL,
} from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import {
  formatRupees,
  paidPaise,
  refundTotals,
} from '@/modules/admin/orders/order-rules';
import { OrderCancellationService } from '@/modules/orders/order-cancellation.service';
import { inTransaction } from '@/modules/orders/transactions';
import { rupees } from '../shopping/shop-rules';
import { CancelMyOrderDto, CustomerOrdersQueryDto } from './orders.dto';

/** A shopper may cancel a part until it is packed. Admins may a little longer. */
export const CUSTOMER_CANCELLABLE: FulfillmentStatus[] = [
  FulfillmentStatus.CREATED,
  FulfillmentStatus.ACCEPTED,
];
const OPEN_ORDER: OrderStatus[] = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.CONFIRMED,
];

/** Today's picture of the product: the stored key is not public. */
const ITEM_SELECT = {
  id: true,
  fulfillmentOrderId: true,
  productTitle: true,
  brandName: true,
  size: true,
  colour: true,
  quantity: true,
  mrp: true,
  unitSellingPrice: true,
  discountAmount: true,
  lineTotal: true,
  status: true,
  sellerListingId: true,
  productVariantId: true,
  productVariant: {
    select: {
      catalogProduct: {
        select: {
          id: true,
          deletedAt: true,
          media: {
            where: { mediaType: MediaType.IMAGE },
            orderBy: { sortOrder: 'asc' },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderItemSelect;

const PART_SELECT = {
  id: true,
  fulfillmentNumber: true,
  deliveryType: true,
  status: true,
  promisedBy: true,
  deliveredAt: true,
  cancelledAt: true,
  cancelReason: true,
  payableTotal: true,
  seller: { select: { id: true, displayName: true } },
} satisfies Prisma.FulfillmentOrderSelect;

const LIST_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  paymentMethod: true,
  paymentStatus: true,
  grandTotal: true,
  payableTotal: true,
  reservationExpiresAt: true,
  placedAt: true,
  createdAt: true,
  items: {
    select: ITEM_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  fulfillmentOrders: {
    select: PART_SELECT,
    orderBy: { fulfillmentNumber: 'asc' },
  },
} satisfies Prisma.OrderSelect;

const DETAIL_SELECT = {
  ...LIST_SELECT,
  shippingAddress: true,
  itemsTotal: true,
  discountTotal: true,
  shippingFee: true,
  codFee: true,
  mrpTotal: true,
  taxTotal: true,
  couponCode: true,
  cancelledAt: true,
  cancelReason: true,
  payments: { select: { status: true, amount: true, excess: true } },
  refunds: {
    select: {
      excess: true,
      id: true,
      amount: true,
      mode: true,
      status: true,
      createdAt: true,
      processedAt: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  events: {
    select: {
      id: true,
      eventType: true,
      fulfillmentOrderId: true,
      note: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.OrderSelect;

type ListRow = Prisma.OrderGetPayload<{ select: typeof LIST_SELECT }>;
type DetailRow = Prisma.OrderGetPayload<{ select: typeof DETAIL_SELECT }>;

/**
 * Timeline entries a shopper sees; every other event (notes of the team, anything new) is left
 * out. `note`: whether its text was written for the shopper.
 */
export const CUSTOMER_EVENTS: Record<string, { title: string; note: boolean }> =
  {
    ORDER_PLACED: { title: 'Order placed', note: false },
    PAYMENT_CONFIRMED: {
      title: 'Payment received and order confirmed',
      note: false,
    },
    ORDER_CANCELLED: { title: 'Order cancelled', note: true },
    FULFILLMENT_ACCEPTED: { title: 'Package accepted by seller', note: false },
    FULFILLMENT_PACKED: { title: 'Package packed', note: false },
    FULFILLMENT_HANDED_OVER: { title: 'Package handed to courier', note: true },
    DEMO_IN_TRANSIT: { title: 'Demo · Package in transit', note: true },
    DEMO_OUT_FOR_DELIVERY: { title: 'Demo · Out for delivery', note: true },
    DEMO_DELIVERED: { title: 'Demo · Package delivered', note: true },
    DEMO_COD_COLLECTED: { title: 'Demo · COD collected', note: true },
    DEMO_ORDER_COMPLETED: { title: 'Demo · Order completed', note: false },
    FULFILLMENT_CANCELLED: { title: 'Package cancelled', note: true },
    REFUND_CREATED: { title: 'Refund started', note: false },
    REFUND_PROCESSED: { title: 'Refund completed', note: false },
    RETURN_APPROVED: { title: 'Return approved', note: false },
    RETURN_REJECTED: { title: 'Return rejected', note: true },
    RETURN_QC_PASSED: { title: 'Returned item checked', note: false },
    RETURN_QC_FAILED: { title: 'Returned item not accepted', note: true },
    RETURN_CANCELLED: { title: 'Return cancelled', note: true },
  };

function canCancel(order: ListRow) {
  const open = order.fulfillmentOrders.filter(
    (f) => f.status !== FulfillmentStatus.CANCELLED,
  );
  return (
    OPEN_ORDER.includes(order.status) &&
    open.every((f) => CUSTOMER_CANCELLABLE.includes(f.status))
  );
}

const listView = (order: ListRow) => ({
  ...order,
  payableTotal: order.payableTotal ?? order.grandTotal,
  itemCount: order.items.reduce((n, i) => n + i.quantity, 0),
  canCancel: canCancel(order),
  fulfillments: order.fulfillmentOrders.map((f) => ({
    ...f,
    canCancel:
      OPEN_ORDER.includes(order.status) &&
      CUSTOMER_CANCELLABLE.includes(f.status),
  })),
});

/** The shopper's own orders. Someone else's order answers exactly like one that does not exist. */
@Injectable()
export class UserOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cancellation: OrderCancellationService,
  ) {}

  async list(userId: string, query: CustomerOrdersQueryDto) {
    const { data, meta } = await paginate<ListRow>(
      this.prisma.order,
      {
        where: { userId, status: query.status },
        select: LIST_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    return { data: data.map(listView), meta };
  }

  async detail(userId: string, id: string) {
    const order: DetailRow | null = await this.prisma.order.findFirst({
      where: { id, userId },
      select: DETAIL_SELECT,
    });
    if (!order) throw new AppError('ORDER_NOT_FOUND');
    const paid = paidPaise(order, order.payments);
    const totals = refundTotals(paid, order.refunds);
    return {
      ...listView(order),
      address: order.shippingAddress,
      pricing: {
        currency: 'INR',
        totalMrp: order.mrpTotal,
        productDiscount:
          order.mrpTotal && order.mrpTotal.minus(order.itemsTotal),
        itemsTotal: order.itemsTotal,
        couponCode: order.couponCode,
        couponDiscount: order.discountTotal,
        shippingFee: order.shippingFee,
        codFee: order.codFee,
        taxTotal: order.taxTotal,
        grandTotal: order.grandTotal,
        payableTotal: order.payableTotal ?? order.grandTotal,
        paid: rupees(paid),
        refunded: rupees(totals.refunded),
        refundInProgress: rupees(totals.inProgress),
      },
      timeline: order.events.flatMap((e) => {
        const shown = CUSTOMER_EVENTS[e.eventType];
        return shown
          ? [
              {
                id: e.id,
                type: e.eventType,
                title: shown.title,
                note: shown.note ? e.note : null,
                fulfillmentId: e.fulfillmentOrderId,
                at: e.createdAt,
              },
            ]
          : [];
      }),
    };
  }

  /** Every package; each of them must still be waiting to be packed. */
  async cancel(userId: string, id: string, dto: CancelMyOrderDto) {
    const refund = await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, id, userId);
      if (!OPEN_ORDER.includes(order.status))
        throw new AppError('ORDER_NOT_CANCELLABLE', {
          params: { status: ORDER_STATUS_LABEL[order.status].toLowerCase() },
        });
      const late = order.fulfillmentOrders.find(
        (f) =>
          f.status !== FulfillmentStatus.CANCELLED &&
          !CUSTOMER_CANCELLABLE.includes(f.status),
      );
      if (late)
        throw new AppError('ORDER_NOT_CANCELLABLE', {
          params: {
            status: FULFILLMENT_STATUS_LABEL[late.status].toLowerCase(),
          },
        });
      return this.cancellation.cancelOrder(
        tx,
        order,
        this.byCustomer(userId, dto),
      );
    });
    return this.answer(userId, id, refund, 'ORDER_CANCELLED');
  }

  async cancelPart(
    userId: string,
    id: string,
    fulfillmentId: string,
    dto: CancelMyOrderDto,
  ) {
    const refund = await inTransaction(this.prisma, async (tx) => {
      const order = await this.cancellation.lock(tx, id, userId);
      const part = order.fulfillmentOrders.find((f) => f.id === fulfillmentId);
      if (!part) throw new AppError('FULFILLMENT_NOT_FOUND');
      if (
        !OPEN_ORDER.includes(order.status) ||
        !CUSTOMER_CANCELLABLE.includes(part.status)
      )
        throw new AppError('FULFILLMENT_NOT_CANCELLABLE', {
          params: { status: FULFILLMENT_STATUS_LABEL[part.status] },
        });
      return this.cancellation.cancelPart(
        tx,
        order,
        part,
        this.byCustomer(userId, dto),
      );
    });
    return this.answer(userId, id, refund, 'FULFILLMENT_CANCELLED');
  }

  private byCustomer(userId: string, dto: CancelMyOrderDto) {
    return {
      actor: { type: ActorType.CUSTOMER, id: userId },
      reason: dto.reason || 'Cancelled by the customer.',
      from: CUSTOMER_CANCELLABLE,
      stockNote: 'Order cancelled by the customer',
      now: new Date(),
    };
  }

  private async answer(
    userId: string,
    id: string,
    refund: number,
    plain: 'ORDER_CANCELLED' | 'FULFILLMENT_CANCELLED',
  ): Promise<MessageResult<Awaited<ReturnType<UserOrdersService['detail']>>>> {
    return {
      message:
        refund > 0
          ? successText('ORDER_CANCELLED_REFUND_SOON', {
              amount: formatRupees(refund),
            })
          : successText(plain),
      data: await this.detail(userId, id),
    };
  }
}
