import { Module } from '@nestjs/common';
import { SellerAuthModule } from './auth/auth.module';
import { SellerCouponsModule } from './coupons/coupons.module';
import { SellerCampaignsModule } from './campaigns/campaigns.module';
import { SellerCatalogAccessModule } from './catalog-access/catalog-access.module';
import { SellerInventoryModule } from './inventory/inventory.module';
import { SellerKycModule } from './kyc/kyc.module';
import { SellerListingsModule } from './listings/listings.module';
import { SellerOrdersModule } from './orders/orders.module';
import { SellerSettlementsModule } from './settlements/settlements.module';
import { SellerProductsModule } from './products/products.module';
import { SellerStoreModule } from './store/store.module';
import { TaxonomyModule } from './taxonomy/taxonomy.module';

/**
 * Every seller feature module. Their controllers are served under /seller (see app.routes.ts),
 * so a controller only writes its own path: @Controller('kyc') → /seller/kyc.
 * New seller module? Add it here — nothing else to wire.
 */
export const SELLER_MODULES = [
  SellerAuthModule,
  SellerKycModule,
  SellerStoreModule,
  TaxonomyModule,
  SellerCatalogAccessModule,
  SellerProductsModule,
  SellerListingsModule,
  SellerInventoryModule,
  SellerOrdersModule,
  SellerSettlementsModule,
  SellerCampaignsModule,
  SellerCouponsModule,
];

@Module({
  imports: SELLER_MODULES,
  exports: SELLER_MODULES,
})
export class SellerModule {}
