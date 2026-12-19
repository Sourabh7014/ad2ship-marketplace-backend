import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  ReturnStatus,
  ReturnType,
} from '@prisma/client';
import {
  ChoiceField,
  DateField,
  DecimalField,
  EnumField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

/**
 * ?status &paymentStatus &paymentMethod &userId &sellerId &from &to (Indian dates) &q (order
 * number, customer phone, seller part number or AWB) &page &limit
 */
export class OrderListQueryDto {
  @EnumField(OrderStatus, 'Order status', { optional: true })
  status?: OrderStatus;

  @EnumField(PaymentStatus, 'Payment status', { optional: true })
  paymentStatus?: PaymentStatus;

  @EnumField(PaymentMethod, 'Payment method', { optional: true })
  paymentMethod?: PaymentMethod;

  @IdField('Customer', { optional: true })
  userId?: string;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  @DateField('From date', { optional: true })
  from?: string;

  @DateField('To date', { optional: true })
  to?: string;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** The customer sees the reason on the order. */
export class CancelOrderDto {
  @TextField('Reason', 500)
  reason!: string;
}

export class OrderNoteDto {
  @TextField('Note', 1000)
  note!: string;
}

export class DeliveryDemoDto {
  @IdField('Shipment')
  shipmentId!: string;

  @ChoiceField(['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'], 'Next scan')
  status!: 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED';

  /** Confirm the exact package amount in rupees, only on a COD delivery. */
  @DecimalField('Simulated COD amount', { optional: true, min: 0, decimals: 2 })
  codCollected?: number;
}

/** A refund the finance team then approves (permission refund.approve). */
export class CreateRefundDto {
  /** Rupees, at most what is left to refund on the order. */
  @DecimalField('Amount', { min: 0.01, decimals: 2 })
  amount!: number;

  /** SOURCE (default for prepaid) or BANK_TRANSFER (the only choice for cash on delivery). */
  @ChoiceField(['SOURCE', 'BANK_TRANSFER'], 'Refund mode', { optional: true })
  mode?: 'SOURCE' | 'BANK_TRANSFER';

  @TextField('Reason', 500)
  reason!: string;

  /** The order line this refund is for, if any. */
  @IdField('Order item', { optional: true })
  orderItemId?: string;
}

/** ?status &type &sellerId &userId &q (return number or order number) &page &limit */
export class ReturnListQueryDto {
  @EnumField(ReturnStatus, 'Return status', { optional: true })
  status?: ReturnStatus;

  @EnumField(ReturnType, 'Return type', { optional: true })
  type?: ReturnType;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IdField('Customer', { optional: true })
  userId?: string;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class ReturnDecisionDto {
  @ChoiceField(['APPROVED', 'REJECTED'], 'Decision')
  status!: 'APPROVED' | 'REJECTED';

  /** Required when rejecting; the customer sees it. */
  @TextField('Reason', 500, { optional: true })
  reason?: string;
}

export class ReturnQcDto {
  @ChoiceField(['PASSED', 'FAILED'], 'Quality check result')
  result!: 'PASSED' | 'FAILED';

  /** Required when the check failed; the customer sees it. */
  @TextField('Notes', 1000, { optional: true })
  notes?: string;
}

/** ?status &orderId &page &limit */
export class RefundListQueryDto {
  @EnumField(RefundStatus, 'Refund status', { optional: true })
  status?: RefundStatus;

  @IdField('Order', { optional: true })
  orderId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class MarkRefundProcessedDto {
  /** The gateway's refund id, or the bank transfer reference (UTR). */
  @TextField('Refund reference', 80, { optional: true })
  gatewayRefundId?: string;

  @TextField('Note', 500, { optional: true })
  note?: string;
}

export class MarkRefundFailedDto {
  @TextField('Reason', 500)
  reason!: string;
}
