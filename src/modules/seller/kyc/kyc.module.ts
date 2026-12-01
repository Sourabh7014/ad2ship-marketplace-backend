import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import {
  SellerKycController,
  SellerWarehouseController,
} from './kyc.controller';
import { SellerKycService } from './kyc.service';

@Module({
  imports: [SellerAuthModule],
  controllers: [SellerKycController, SellerWarehouseController],
  providers: [SellerKycService],
  exports: [SellerKycService],
})
export class SellerKycModule {}
