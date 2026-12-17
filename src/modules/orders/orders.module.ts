import { Module } from '@nestjs/common';
import { CheckoutModule } from '@/modules/checkout/checkout.module';
import { OrderCancellationService } from './order-cancellation.service';
import { OrderExpiryService } from './order-expiry.service';
import { OrderPlacementService } from './order-placement.service';

/**
 * Placing, cancelling and expiring orders, shared by the customer routes (modules/user/orders)
 * and the admin panel (modules/admin/orders). No routes here. See docs/checkout.md.
 */
@Module({
  imports: [CheckoutModule],
  providers: [
    OrderPlacementService,
    OrderCancellationService,
    OrderExpiryService,
  ],
  exports: [OrderPlacementService, OrderCancellationService],
})
export class OrdersModule {}
