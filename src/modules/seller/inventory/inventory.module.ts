import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerInventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  imports: [SellerAuthModule],
  controllers: [SellerInventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class SellerInventoryModule {}
