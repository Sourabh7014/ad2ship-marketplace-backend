import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerCatalogAccessController } from './catalog-access.controller';
import { CatalogAccessService } from './catalog-access.service';

@Module({
  imports: [SellerAuthModule],
  controllers: [SellerCatalogAccessController],
  providers: [CatalogAccessService],
  exports: [CatalogAccessService],
})
export class SellerCatalogAccessModule {}
