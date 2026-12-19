import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerCatalogAccessModule } from '../catalog-access/catalog-access.module';
import { SellerListingsController } from './listings.controller';
import { ListingsService } from './listings.service';

@Module({
  imports: [SellerAuthModule, SellerCatalogAccessModule],
  controllers: [SellerListingsController],
  providers: [ListingsService],
  exports: [ListingsService],
})
export class SellerListingsModule {}
