import { ApiProperty } from '@nestjs/swagger';
import { DeliveryType, FulfillmentStatus, PaymentMethod } from '@prisma/client';
import { Matches } from 'class-validator';
import { ChoiceField, IntField, TextField } from '@/common/validation/fields';

export class SellerOrderCounts {
  ALL: number = 0;
  NEW: number = 0;
  TO_PACK: number = 0;
  PACKED: number = 0;
  IN_TRANSIT: number = 0;
  DELIVERED: number = 0;
  RTO: number = 0;
  CANCELLED: number = 0;
}

export class SellerOrdersQueryDto {
  @ChoiceField(Object.keys(new SellerOrderCounts()), 'Order tab', {
    optional: true,
  })
  tab?: keyof SellerOrderCounts;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

class SellerOrderLineResource {
  id: string;
  productTitle: string;
  sellerSku: string;
  size: string;
  quantity: number;
}

/** One package, including only this seller's items and its share of the amount. */
export class SellerOrderResource {
  id: string;
  fulfillmentNumber: string;
  orderNumber: string;
  placedAt: Date;
  customerName: string | null;
  destinationCity: string | null;
  @ApiProperty({ enum: PaymentMethod })
  paymentMethod: PaymentMethod;
  @ApiProperty({ enum: DeliveryType })
  deliveryType: DeliveryType;
  @ApiProperty({ enum: FulfillmentStatus })
  status: FulfillmentStatus;
  statusLabel: string;
  acceptBy: Date;
  packBy: Date;
  promisedBy: Date;
  itemsTotal: number | null;
  shippingFee: number | null;
  codFee: number | null;
  payableTotal: number | null;
  items: SellerOrderLineResource[];
}

export class SellerOrderPageResource {
  orders: SellerOrderResource[];
  counts: SellerOrderCounts;
}

export class SellerOrderDetailResource extends SellerOrderResource {
  warehouseName: string;
  warehouseCode: string;
  /** Available while the seller is preparing this package. */
  shipTo: string | null;
  acceptedAt: Date | null;
  packedAt: Date | null;
  handedOverAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  partnerCode: string | null;
  awbNumber: string | null;
}

const COURIER = /^[A-Za-z0-9][A-Za-z0-9 .:&_-]*$/;
const AWB = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export class DispatchSellerPackageDto {
  @ApiProperty({ pattern: COURIER.source })
  @TextField('Courier', 40, { min: 1 })
  @Matches(COURIER, {
    message: 'Enter a valid courier name or code.',
  })
  partnerCode!: string;

  @ApiProperty({ pattern: AWB.source })
  @TextField('AWB number', 40, { min: 1 })
  @Matches(AWB, {
    message: 'Enter a valid AWB number without spaces.',
  })
  awbNumber!: string;
}

export class CancelSellerPackageDto {
  @ChoiceField(['CREATED', 'ACCEPTED', 'PACKED'], 'Package status')
  expectedStatus!: 'CREATED' | 'ACCEPTED' | 'PACKED';

  @TextField('Cancellation reason', 500, { min: 3 })
  reason!: string;
}
