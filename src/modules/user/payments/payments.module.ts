import { Module } from '@nestjs/common';
import { UserAuthModule } from '../auth/auth.module';
import { UserCardController } from './card.controller';
import { UserCardService } from './card.service';
import { UserUpiController } from './upi.controller';
import { UserUpiService } from './upi.service';

/** Payments screen: saved cards (/user/payments/cards) and UPI IDs (/user/payments/upi). */
@Module({
  imports: [UserAuthModule],
  controllers: [UserCardController, UserUpiController],
  providers: [UserCardService, UserUpiService],
  exports: [UserCardService, UserUpiService],
})
export class UserPaymentsModule {}
