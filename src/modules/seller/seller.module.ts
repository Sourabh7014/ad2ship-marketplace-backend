import { Module } from '@nestjs/common';
import { SellerAuthModule } from './auth/auth.module';
import { SellerKycModule } from './kyc/kyc.module';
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
];

@Module({
  imports: SELLER_MODULES,
  exports: SELLER_MODULES,
})
export class SellerModule {}
