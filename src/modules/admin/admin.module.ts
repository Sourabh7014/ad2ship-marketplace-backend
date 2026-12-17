import { Module } from '@nestjs/common';
import { AdminAuditModule } from './audit/audit.module';
import { AdminAuthModule } from './auth/admin-auth.module';
import { AdminBrandsModule } from './brands/brands.module';
import { AdminCatalogModule } from './catalog/catalog.module';
import { AdminCheckoutRulesModule } from './checkout-rules/checkout-rules.module';
import { AdminCouponsModule } from './coupons/coupons.module';
import { AdminCustomersModule } from './customers/customers.module';
import { AdminHomepageModule } from './homepage/homepage.module';
import { AdminOrdersModule } from './orders/orders.module';
import { AdminPayoutsModule } from './payouts/payouts.module';
import { AdminSellerOpsModule } from './seller-ops/seller-ops.module';
import { AdminSellerReviewModule } from './seller-review/seller-review.module';
import { AdminSettingsModule } from './settings/settings.module';
import { AdminTaxonomyModule } from './taxonomy/taxonomy.module';
import { AdminTeamModule } from './team/team.module';

/**
 * Every admin feature module. Their controllers are served under /admin (see app.routes.ts),
 * so a controller only writes its own path: @Controller('sellers') → /admin/sellers.
 * New admin module? Add it here — nothing else to wire.
 */
export const ADMIN_MODULES = [
  AdminAuthModule,
  AdminAuditModule,
  AdminSellerReviewModule,
  AdminSellerOpsModule,
  AdminCatalogModule,
  AdminTaxonomyModule,
  AdminBrandsModule,
  AdminOrdersModule,
  AdminPayoutsModule,
  AdminSettingsModule,
  AdminCustomersModule,
  AdminTeamModule,
  AdminHomepageModule,
  AdminCheckoutRulesModule,
  AdminCouponsModule,
];

@Module({
  imports: ADMIN_MODULES,
  exports: ADMIN_MODULES,
})
export class AdminModule {}
