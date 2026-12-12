import { Module } from '@nestjs/common';
import { AdminAuthModule } from './auth/admin-auth.module';
import { AdminCatalogModule } from './catalog/catalog.module';
import { AdminSellerReviewModule } from './seller-review/seller-review.module';

/**
 * Every admin feature module. Their controllers are served under /admin (see app.routes.ts),
 * so a controller only writes its own path: @Controller('sellers') → /admin/sellers.
 * New admin module? Add it here — nothing else to wire.
 */
export const ADMIN_MODULES = [
  AdminAuthModule,
  AdminSellerReviewModule,
  AdminCatalogModule,
];

@Module({
  imports: ADMIN_MODULES,
  exports: ADMIN_MODULES,
})
export class AdminModule {}
