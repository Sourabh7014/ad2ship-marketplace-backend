import { OrderStatus, PaymentMethod } from '@prisma/client';
import { EnumField, IntField, TextField } from '@/common/validation/fields';
import { CheckoutChoicesDto } from '../checkout/checkout.dto';

/** Body of POST /user/orders: the same choices as the preview, with its token. */
export class PlaceOrderDto extends CheckoutChoicesDto {
  /** From the preview. It belongs to these exact choices and can place one order. */
  @TextField('Checkout token', 1000)
  checkoutToken!: string;

  @EnumField(PaymentMethod, 'Payment method')
  paymentMethod!: PaymentMethod;
}

/** ?status &page &limit */
export class CustomerOrdersQueryDto {
  @EnumField(OrderStatus, 'Order status', { optional: true })
  status?: OrderStatus;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}

export class CancelMyOrderDto {
  /** Shown on the order. */
  @TextField('Reason', 500, { optional: true })
  reason?: string;
}
