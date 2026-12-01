import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerStoreController } from './store.controller';
import { SellerStoreService } from './store.service';

@Module({
  imports: [SellerAuthModule],
  controllers: [SellerStoreController],
  providers: [SellerStoreService],
  exports: [SellerStoreService],
})
export class SellerStoreModule {}

