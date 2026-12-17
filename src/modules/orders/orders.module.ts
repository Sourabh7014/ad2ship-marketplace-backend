import { Module } from '@nestjs/common';
import { CheckoutModule } from '@/modules/checkout/checkout.module';
import { OrderCancellationService } from './order-cancellation.service';
import { OrderExpiryService } from './order-expiry.service';
import { OrderPlacementService } from './order-placement.service';
import { PaymentService } from '@/modules/payments/payment.service';
import { GatewayRefundService } from '@/modules/payments/refund.service';
import { PaymentLedger } from '@/modules/payments/payment-ledger';
import { PaymentWebhookController } from '@/modules/payments/webhook.controller';

/**
 * Placing, cancelling and expiring orders, shared by the customer routes (modules/user/orders)
 * and the admin panel (modules/admin/orders). Signed provider callbacks live outside both.
 */
@Module({
  imports: [CheckoutModule],
  controllers: [PaymentWebhookController],
  providers: [
    PaymentService,
    PaymentLedger,
    GatewayRefundService,
    OrderPlacementService,
    OrderCancellationService,
    OrderExpiryService,
  ],
  exports: [
    OrderPlacementService,
    OrderCancellationService,
    PaymentService,
    GatewayRefundService,
  ],
})
export class OrdersModule {}
