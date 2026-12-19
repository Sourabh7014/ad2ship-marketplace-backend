import { ApiProperty } from '@nestjs/swagger';
import {
  ActorType,
  CheckoutSource,
  DeliveryType,
  FulfillmentStatus,
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundMode,
  RefundStatus,
  ReturnStatus,
  ReturnType,
  ShipmentStatus,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  ACTOR_TYPE_LABEL,
  DELIVERY_TYPE_LABEL,
  FULFILLMENT_STATUS_LABEL,
  ORDER_ITEM_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  REFUND_MODE_LABEL,
  REFUND_STATUS_LABEL,
  RETURN_STATUS_LABEL,
  RETURN_TYPE_LABEL,
  SHIPMENT_STATUS_LABEL,
} from '@/common/messages/labels';
import { AdminSellerRefResource } from '../catalog/catalog.resource';

/** The customer on an order / return / refund. */
export class AdminCustomerRefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string | null;

  @Expose()
  phone: string;

  @Expose()
  email: string | null;
}

// ------------------------------------------------------------------ orders

export class AdminOrderListItemResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus })
  @Expose()
  status: OrderStatus;

  @Expose()
  @Transform(({ obj }) => ORDER_STATUS_LABEL[obj.status as OrderStatus])
  statusLabel: string;

  @ApiProperty({ enum: PaymentMethod })
  @Expose()
  paymentMethod: PaymentMethod;

  @Expose()
  @Transform(
    ({ obj }) => PAYMENT_METHOD_LABEL[obj.paymentMethod as PaymentMethod],
  )
  paymentMethodLabel: string;

  @ApiProperty({ enum: PaymentStatus })
  @Expose()
  paymentStatus: PaymentStatus;

  @Expose()
  @Transform(
    ({ obj }) => PAYMENT_STATUS_LABEL[obj.paymentStatus as PaymentStatus],
  )
  paymentStatusLabel: string;

  @Expose()
  grandTotal: number;

  @Expose()
  @Transform(({ obj }) => obj._count?.items ?? obj.items?.length ?? 0)
  itemCount: number;

  @Expose()
  @Type(() => AdminCustomerRefResource)
  user: AdminCustomerRefResource;

  /** One per seller × warehouse × delivery speed. */
  @Expose()
  @Transform(({ obj }) =>
    (
      (obj.fulfillmentOrders ?? []) as {
        id: string;
        fulfillmentNumber: string;
        status: FulfillmentStatus;
        deliveryType: DeliveryType;
        seller?: { displayName: string } | null;
      }[]
    ).map((f) => ({
      id: f.id,
      fulfillmentNumber: f.fulfillmentNumber,
      status: f.status,
      statusLabel: FULFILLMENT_STATUS_LABEL[f.status],
      deliveryType: f.deliveryType,
      sellerName: f.seller?.displayName ?? null,
    })),
  )
  fulfillments: Record<string, unknown>[];

  @Expose()
  placedAt: Date | null;

  @Expose()
  createdAt: Date;
}

export class AdminOrderItemResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  fulfillmentOrderId: string;

  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  @Expose()
  sellerListingId: string;

  @Expose()
  productVariantId: string;

  @Expose()
  productTitle: string;

  @Expose()
  brandName: string;

  @Expose()
  size: string;

  @Expose()
  colour: string;

  @Expose()
  sellerSku: string;

  @Expose()
  hsnCode: string;

  @Expose()
  quantity: number;

  @Expose()
  mrp: number;

  @Expose()
  unitSellingPrice: number;

  @Expose()
  discountAmount: number;

  @Expose()
  taxableValue: number;

  @Expose()
  gstRatePercent: number;

  @Expose()
  cgstAmount: number;

  @Expose()
  sgstAmount: number;

  @Expose()
  igstAmount: number;

  @Expose()
  lineTotal: number;

  @ApiProperty({ enum: OrderItemStatus })
  @Expose()
  status: OrderItemStatus;

  @Expose()
  @Transform(
    ({ obj }) => ORDER_ITEM_STATUS_LABEL[obj.status as OrderItemStatus],
  )
  statusLabel: string;
}

export class AdminShipmentEventResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: ShipmentStatus })
  @Expose()
  status: ShipmentStatus;

  @Expose()
  @Transform(({ obj }) => SHIPMENT_STATUS_LABEL[obj.status as ShipmentStatus])
  statusLabel: string;

  @Expose()
  rawStatus: string | null;

  @Expose()
  location: string | null;

  @Expose()
  occurredAt: Date;
}

export class AdminShipmentResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  direction: string;

  @Expose()
  partnerCode: string;

  @Expose()
  ad2shipReference: string | null;

  @Expose()
  awbNumber: string | null;

  @Expose()
  trackingUrl: string | null;

  @ApiProperty({ enum: ShipmentStatus })
  @Expose()
  status: ShipmentStatus;

  @Expose()
  @Transform(({ obj }) => SHIPMENT_STATUS_LABEL[obj.status as ShipmentStatus])
  statusLabel: string;

  @Expose()
  weightGrams: number | null;

  @Expose()
  codAmount: number | null;

  @Expose()
  shippingCost: number | null;

  @Expose()
  pickedUpAt: Date | null;

  @Expose()
  deliveredAt: Date | null;

  @Expose()
  createdAt: Date;

  /** Newest first. */
  @Expose()
  @Type(() => AdminShipmentEventResource)
  events: AdminShipmentEventResource[];
}

export class AdminFulfillmentResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  fulfillmentNumber: string;

  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  @Expose()
  warehouse: Record<string, unknown>;

  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  @Expose()
  @Transform(({ obj }) => DELIVERY_TYPE_LABEL[obj.deliveryType as DeliveryType])
  deliveryTypeLabel: string;

  @ApiProperty({ enum: FulfillmentStatus })
  @Expose()
  status: FulfillmentStatus;

  @Expose()
  @Transform(
    ({ obj }) => FULFILLMENT_STATUS_LABEL[obj.status as FulfillmentStatus],
  )
  statusLabel: string;

  @Expose()
  promisedBy: Date;

  @Expose()
  acceptBy: Date;

  @Expose()
  packBy: Date;

  @Expose()
  acceptedAt: Date | null;

  @Expose()
  packedAt: Date | null;

  @Expose()
  handedOverAt: Date | null;

  @Expose()
  deliveredAt: Date | null;

  @Expose()
  cancelledAt: Date | null;

  @ApiProperty({ enum: ActorType, nullable: true })
  @Expose()
  cancelledBy: ActorType | null;

  @Expose()
  cancelReason: string | null;

  /** This part's lines after discount, in rupees. The next four are null on older orders. */
  @Expose()
  itemsTotal: number | null;

  @Expose()
  shippingFee: number | null;

  @Expose()
  codFee: number | null;

  /** Cash the courier collects for this part (COD), or what was paid for it. 0 once cancelled. */
  @Expose()
  payableTotal: number | null;

  @Expose()
  slaBreached: boolean;

  @Expose()
  invoiceNumber: string | null;

  @Expose()
  invoiceDate: Date | null;

  @Expose()
  @Type(() => AdminShipmentResource)
  shipments: AdminShipmentResource[];
}

/** A gateway payment attempt (the raw gateway answer is not sent). */
export class AdminPaymentResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  gateway: string;

  @Expose()
  gatewayOrderId: string;

  @Expose()
  excess: boolean;

  @Expose()
  gatewayPaymentId: string | null;

  @Expose()
  method: string | null;

  @Expose()
  amount: number;

  @Expose()
  status: string;

  @Expose()
  failureReason: string | null;

  @Expose()
  capturedAt: Date | null;

  @Expose()
  createdAt: Date;
}

export class AdminRefundSummaryResource extends BaseResource {
  @Expose()
  excess: boolean;

  @Expose()
  gatewayStartedAt: Date | null;

  @Expose()
  id: string;

  @Expose()
  orderId: string;

  @Expose()
  orderItemId: string | null;

  @Expose()
  returnRequestId: string | null;

  @Expose()
  amount: number;

  @ApiProperty({ enum: RefundMode })
  @Expose()
  mode: RefundMode;

  @Expose()
  @Transform(({ obj }) => REFUND_MODE_LABEL[obj.mode as RefundMode])
  modeLabel: string;

  @ApiProperty({ enum: RefundStatus })
  @Expose()
  status: RefundStatus;

  @Expose()
  @Transform(({ obj }) => REFUND_STATUS_LABEL[obj.status as RefundStatus])
  statusLabel: string;

  @Expose()
  gatewayRefundId: string | null;

  @Expose()
  reason: string | null;

  @Expose()
  failureReason: string | null;

  @Expose()
  processedAt: Date | null;

  @Expose()
  createdAt: Date;
}

export class AdminOrderEventResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  fulfillmentOrderId: string | null;

  @Expose()
  eventType: string;

  @Expose()
  fromStatus: string | null;

  @Expose()
  toStatus: string | null;

  @ApiProperty({ enum: ActorType })
  @Expose()
  actorType: ActorType;

  @Expose()
  @Transform(({ obj }) => ACTOR_TYPE_LABEL[obj.actorType as ActorType])
  actorTypeLabel: string;

  @Expose()
  actorId: string | null;

  @Expose()
  note: string | null;

  @Expose()
  createdAt: Date;
}

/** GET orders/:id */
export class AdminOrderDetailResource extends AdminOrderListItemResource {
  /** Allows simulated courier scans on a local development database. */
  @Expose()
  deliveryDemoEnabled: boolean;

  /** Snapshot of the address at checkout. */
  @Expose()
  shippingAddress: Record<string, unknown>;

  @Expose()
  shipPincode: string;

  @Expose()
  itemsTotal: number;

  @Expose()
  discountTotal: number;

  @Expose()
  shippingFee: number;

  @Expose()
  codFee: number;

  /** CART or BUY_NOW; null on older orders, like the next four. */
  @ApiProperty({ enum: CheckoutSource, nullable: true })
  @Expose()
  checkoutSource: CheckoutSource | null;

  @Expose()
  couponCode: string | null;

  /** GST in the total. */
  @Expose()
  taxTotal: number | null;

  /** grandTotal without cancelled parts: what COD couriers still collect. */
  @Expose()
  payableTotal: number | null;

  /** An unpaid prepaid order is cancelled at this time. */
  @Expose()
  reservationExpiresAt: Date | null;

  @Expose()
  cancelledAt: Date | null;

  @Expose()
  cancelReason: string | null;

  /** Rupees as text ("1299.00"): paid, refunded, refundInProgress, refundable. */
  @Expose()
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: {
      paid: '1299.00',
      refunded: '0.00',
      refundInProgress: '0.00',
      refundable: '1299.00',
    },
  })
  amounts: Record<string, string>;

  @Expose()
  @Type(() => AdminOrderItemResource)
  items: AdminOrderItemResource[];

  /** Each seller part in full, with its shipments. */
  @Expose()
  @Type(() => AdminFulfillmentResource)
  fulfillmentOrders: AdminFulfillmentResource[];

  @Expose()
  @Type(() => AdminPaymentResource)
  payments: AdminPaymentResource[];

  @Expose()
  @Type(() => AdminRefundSummaryResource)
  refunds: AdminRefundSummaryResource[];

  /** Oldest first. */
  @Expose()
  @Type(() => AdminOrderEventResource)
  events: AdminOrderEventResource[];
}

// ----------------------------------------------------------------- returns

export class AdminReturnResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  returnNumber: string;

  @ApiProperty({ enum: ReturnType })
  @Expose()
  type: ReturnType;

  @Expose()
  @Transform(({ obj }) => RETURN_TYPE_LABEL[obj.type as ReturnType])
  typeLabel: string;

  @ApiProperty({ enum: ReturnStatus })
  @Expose()
  status: ReturnStatus;

  @Expose()
  @Transform(({ obj }) => RETURN_STATUS_LABEL[obj.status as ReturnStatus])
  statusLabel: string;

  @Expose()
  quantity: number;

  @Expose()
  reasonCode: string;

  @Expose()
  reasonText: string | null;

  @Expose()
  imageKeys: string[];

  @Expose()
  qcNotes: string | null;

  @Expose()
  @Type(() => AdminCustomerRefResource)
  user: AdminCustomerRefResource;

  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  /** The order line (with its order number) being returned. */
  @Expose()
  orderItem: Record<string, unknown>;

  /** The new size, for an exchange. */
  @Expose()
  exchangeVariant: Record<string, unknown> | null;

  @Expose()
  @Type(() => AdminShipmentResource)
  shipments: AdminShipmentResource[];

  @Expose()
  @Type(() => AdminRefundSummaryResource)
  refunds: AdminRefundSummaryResource[];

  @Expose()
  decidedAt: Date | null;

  @Expose()
  completedAt: Date | null;

  @Expose()
  createdAt: Date;
}

// ----------------------------------------------------------------- refunds

/** GET refunds — a refund with its order, customer, line and return. */
export class AdminRefundResource extends AdminRefundSummaryResource {
  @Expose()
  @Transform(({ obj }) =>
    obj.order
      ? {
          id: obj.order.id,
          orderNumber: obj.order.orderNumber,
          paymentMethod: obj.order.paymentMethod,
          paymentStatus: obj.order.paymentStatus,
          paymentStatusLabel:
            PAYMENT_STATUS_LABEL[obj.order.paymentStatus as PaymentStatus],
          grandTotal: obj.order.grandTotal,
          customer: obj.order.user
            ? AdminCustomerRefResource.transform(obj.order.user)
            : null,
        }
      : null,
  )
  order: Record<string, unknown> | null;

  @Expose()
  orderItem: Record<string, unknown> | null;

  @Expose()
  returnRequest: Record<string, unknown> | null;

  @Expose()
  payment: Record<string, unknown> | null;
}
