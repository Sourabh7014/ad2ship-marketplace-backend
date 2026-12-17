import { ApiProperty } from '@nestjs/swagger';
import {
  DeliveryType,
  FulfillmentStatus,
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundMode,
  RefundStatus,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import {
  DELIVERY_TYPE_LABEL,
  FULFILLMENT_STATUS_LABEL,
  ORDER_ITEM_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  REFUND_MODE_LABEL,
  REFUND_STATUS_LABEL,
} from '@/common/messages/labels';
import { BaseResource } from '@/common/resources/base.resource';
import { productImageUrl } from '../shopping/shop-rules';

export class PlacedFulfillmentResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  fulfillmentNumber: string;

  @Expose()
  sellerName: string;

  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  @Expose()
  promisedBy: Date;

  /** Units in this package. */
  @Expose()
  itemCount: number;
}

/** POST /user/orders. A repeated request with the same Idempotency-Key gets this same answer. */
export class PlacedOrderResource extends BaseResource {
  @Expose()
  orderId: string;

  @Expose()
  orderNumber: string;

  @ApiProperty({ enum: OrderStatus })
  @Expose()
  status: OrderStatus;

  @ApiProperty({ enum: PaymentMethod })
  @Expose()
  paymentMethod: PaymentMethod;

  @ApiProperty({ enum: PaymentStatus })
  @Expose()
  paymentStatus: PaymentStatus;

  /** Rupees. */
  @Expose()
  grandTotal: number;

  /** null until a prepaid order is paid. */
  @Expose()
  placedAt: Date | null;

  /** Prepaid: pay before this, or the order is cancelled. null for cash on delivery. */
  @Expose()
  reservationExpiresAt: Date | null;

  @Expose()
  @Type(() => PlacedFulfillmentResource)
  fulfillments: PlacedFulfillmentResource[];
}

/** The product as it was when it was ordered; only the picture is today's. */
export class MyOrderItemResource extends BaseResource {
  @Expose()
  id: string;

  /** The package it is in. */
  @Expose()
  @Transform(({ obj }) => obj.fulfillmentOrderId)
  fulfillmentId: string;

  @Expose()
  @Transform(({ obj }) => obj.productVariant?.catalogProduct?.id ?? null)
  productId: string | null;

  @Expose()
  @Transform(({ obj }) => obj.productVariantId)
  variantId: string;

  @Expose()
  @Transform(({ obj }) => obj.sellerListingId)
  listingId: string;

  @Expose()
  @Transform(({ obj }) => obj.productTitle)
  title: string;

  @Expose()
  brandName: string;

  @Expose()
  size: string;

  @Expose()
  colour: string;

  /** Loads without a token; null when the product has no picture any more. */
  @Expose()
  @Transform(({ obj }) => {
    const product = obj.productVariant?.catalogProduct;
    const image = product?.deletedAt ? undefined : product?.media?.[0];
    return image ? productImageUrl(product.id, image.id) : null;
  })
  imageUrl: string | null;

  @Expose()
  quantity: number;

  @Expose()
  mrp: number;

  @Expose()
  @Transform(({ obj }) => obj.unitSellingPrice)
  sellingPrice: number;

  @Expose()
  @Transform(({ obj }) => obj.discountAmount)
  couponDiscount: number;

  /** What the shopper pays for this line, without delivery. */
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

export class MyOrderSellerResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Transform(({ obj }) => obj.displayName)
  name: string;
}

/** One package: one seller, one place, one delivery type. */
export class MyFulfillmentResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  fulfillmentNumber: string;

  @Expose()
  @Type(() => MyOrderSellerResource)
  seller: MyOrderSellerResource;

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
  deliveredAt: Date | null;

  @Expose()
  cancelledAt: Date | null;

  @Expose()
  cancelReason: string | null;

  /** Cash to have ready for this package (COD), or what it cost (prepaid). null on old orders. */
  @Expose()
  payableTotal: number | null;

  /** POST /user/orders/:id/fulfillments/:fulfillmentId/cancel would work now. */
  @Expose()
  canCancel: boolean;
}

/** An order in GET /user/orders. */
export class MyOrderListItemResource extends BaseResource {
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

  /** The total when it was ordered, in rupees. */
  @Expose()
  grandTotal: number;

  /** The total without cancelled packages: what a COD order still costs. */
  @Expose()
  payableTotal: number;

  /** Units ordered. */
  @Expose()
  itemCount: number;

  @Expose()
  @Type(() => MyOrderItemResource)
  items: MyOrderItemResource[];

  @Expose()
  @Type(() => MyFulfillmentResource)
  fulfillments: MyFulfillmentResource[];

  /** POST /user/orders/:id/cancel would work now. */
  @Expose()
  canCancel: boolean;

  /** Prepaid and not paid yet: pay before this. */
  @Expose()
  @Transform(({ obj }) =>
    obj.status === OrderStatus.PENDING_PAYMENT
      ? (obj.reservationExpiresAt ?? null)
      : null,
  )
  reservationExpiresAt: Date | null;

  @Expose()
  placedAt: Date | null;

  @Expose()
  createdAt: Date;
}

/** The address as it was when the order was placed. */
export class MyOrderAddressResource extends BaseResource {
  @Expose()
  name: string;

  @Expose()
  phone: string;

  @Expose()
  addressLine1: string;

  @Expose()
  addressLine2: string | null;

  @Expose()
  landmark: string | null;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  pincode: string;
}

/** Rupees, as they were when the order was placed, except payableTotal and the refunds. */
export class MyOrderPricingResource extends BaseResource {
  @ApiProperty({ example: 'INR' })
  @Expose()
  currency: string;

  @Expose()
  totalMrp: number | null;

  @Expose()
  productDiscount: number | null;

  @Expose()
  itemsTotal: number;

  @Expose()
  couponCode: string | null;

  @Expose()
  couponDiscount: number;

  @Expose()
  shippingFee: number;

  @Expose()
  codFee: number;

  /** GST in the total. */
  @Expose()
  taxTotal: number | null;

  @Expose()
  grandTotal: number;

  /** Without cancelled packages. */
  @Expose()
  payableTotal: number;

  @Expose()
  paid: number;

  @Expose()
  refunded: number;

  @Expose()
  refundInProgress: number;
}

export class MyRefundResource extends BaseResource {
  @Expose()
  id: string;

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
  createdAt: Date;

  @Expose()
  processedAt: Date | null;
}

export class MyOrderEventResource extends BaseResource {
  @Expose()
  id: string;

  /** e.g. ORDER_PLACED. New types may be added: show the title. */
  @Expose()
  type: string;

  @Expose()
  title: string;

  @Expose()
  note: string | null;

  /** The package it is about; null for the whole order. */
  @Expose()
  fulfillmentId: string | null;

  @Expose()
  at: Date;
}

/** GET /user/orders/:id, and the answer to both cancel routes. */
export class MyOrderDetailResource extends MyOrderListItemResource {
  @Expose()
  @Type(() => MyOrderAddressResource)
  address: MyOrderAddressResource;

  @Expose()
  @Type(() => MyOrderPricingResource)
  pricing: MyOrderPricingResource;

  @Expose()
  @Type(() => MyRefundResource)
  refunds: MyRefundResource[];

  /** Oldest first. */
  @Expose()
  @Type(() => MyOrderEventResource)
  timeline: MyOrderEventResource[];

  @Expose()
  cancelledAt: Date | null;

  @Expose()
  cancelReason: string | null;
}
