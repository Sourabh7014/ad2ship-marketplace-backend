import { Module } from '@nestjs/common';
import { OrdersModule } from '@/modules/orders/orders.module';
import { UserAuthModule } from '../auth/auth.module';
import { UserOrdersController } from './orders.controller';
import { UserOrdersService } from './orders.service';
import { OrderPaymentsController } from './payments.controller';

/** /user/orders: placing, reading and cancelling the shopper's own orders. */
@Module({
  imports: [UserAuthModule, OrdersModule],
  controllers: [UserOrdersController, OrderPaymentsController],
  providers: [UserOrdersService],
})
export class UserOrdersModule {}
