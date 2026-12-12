import { Module } from '@nestjs/common';
import { SellerAuthModule } from '../auth/auth.module';
import { SellerCatalogAccessModule } from '../catalog-access/catalog-access.module';
import { TaxonomyModule } from '../taxonomy/taxonomy.module';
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
  imports: [SellerAuthModule, SellerCatalogAccessModule, TaxonomyModule],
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
  ],
  exports: [ProductsService, ProductMediaService],
})
export class SellerProductsModule {}
