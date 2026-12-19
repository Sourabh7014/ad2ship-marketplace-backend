import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerCatalogAccessModule } from '../catalog-access/catalog-access.module';
import { SellerListingsModule } from '../listings/listings.module';
import { TaxonomyModule } from '../taxonomy/taxonomy.module';
import { ProductBulkPublishService } from './product-bulk-publish.service';
import { ProductGroupsService } from './product-groups.service';
import { ProductMediaService } from './product-media.service';
import { ProductVariantsService } from './product-variants.service';
import {
  SellerCatalogSearchController,
  SellerProductsController,
  SellerSizeChartsController,
} from './products.controller';
import { ProductsService } from './products.service';
import { SizeChartsService } from './size-charts.service';

@Module({
  imports: [
    SellerAuthModule,
    SellerCatalogAccessModule,
    SellerListingsModule,
    TaxonomyModule,
  ],
  controllers: [
    SellerProductsController,
    SellerCatalogSearchController,
    SellerSizeChartsController,
  ],
  providers: [
    ProductsService,
    ProductMediaService,
    ProductVariantsService,
    SizeChartsService,
    ProductGroupsService,
    ProductBulkPublishService,
  ],
  exports: [ProductsService, ProductMediaService],
})
export class SellerProductsModule {}
