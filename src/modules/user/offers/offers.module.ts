import { Module } from '@nestjs/common';
import { CheckoutModule } from '@/modules/checkout/checkout.module';
import { UserOffersController } from './offers.controller';
import { UserOffersService } from './offers.service';

/** /user/offers: public coupons for pages that need no login. */
@Module({
  imports: [CheckoutModule],
  controllers: [UserOffersController],
  providers: [UserOffersService],
})
export class UserOffersModule {}
