import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin/audit/audit.module';
import { AdminAuthModule } from '../admin/auth/admin-auth.module';
import { AdminCatalogModule } from '../admin/catalog/catalog.module';
import { AdminTaxonomyModule } from '../admin/taxonomy/taxonomy.module';
import { SellerAuthModule } from '../seller/auth/auth.module';
import { SellerProductsModule } from '../seller/products/products.module';
import { UserShoppingModule } from '../user/shopping/shopping.module';
import { RolesGuard } from './auth/roles.guard';
import { CatalogCategoriesController } from './categories/categories.controller';
import { CategoryCatalogService } from './categories/categories.service';
import { CatalogDepartmentsController } from './departments/departments.controller';
import { DepartmentCatalogService } from './departments/departments.service';
import { ProductPolicy } from './products/product.policy';
import { CatalogProductsController } from './products/products.controller';
import { ProductCatalogService } from './products/products.service';

/**
 * Products, categories and departments on fixed URLs shared by every panel — /products,
 * /categories, /departments, with no /seller, /user or /admin prefix (it is not in
 * app.routes.ts). RolesGuard accepts seller and admin tokens; reads are public.
 *
 * It holds no catalog rules of its own: it reuses the panel services (seller products, shop,
 * admin catalog and taxonomy), so the older panel routes keep working with the same rules.
 */
@Module({
  imports: [
    SellerAuthModule,
    AdminAuthModule,
    AdminAuditModule,
    AdminCatalogModule,
    AdminTaxonomyModule,
    SellerProductsModule,
    UserShoppingModule,
  ],
  controllers: [
    CatalogProductsController,
    CatalogCategoriesController,
    CatalogDepartmentsController,
  ],
  providers: [
    RolesGuard,
    ProductPolicy,
    ProductCatalogService,
    CategoryCatalogService,
    DepartmentCatalogService,
  ],
})
export class CatalogModule {}
