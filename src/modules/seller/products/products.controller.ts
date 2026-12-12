import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { IdResource } from '@/common/resources/id.resource';
import { UploadedFileLike } from '@/common/storage/file-type';
import { MAX_PRODUCT_IMAGE_BYTES } from '@/common/storage/product-media-storage.service';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CATALOG_MANAGE, SellerAccess, sellerActor } from '../seller-access';
import { AddProductMediaDto, ReorderProductMediaDto } from './dto/media.dto';
import {
  CatalogSearchQueryDto,
  CreateProductDto,
  ProductListQueryDto,
  ProductStatusDto,
  UpdateProductDto,
} from './dto/product.dto';
import {
  CreateSizeChartDto,
  SizeChartQueryDto,
  UpdateSizeChartDto,
} from './dto/size-chart.dto';
import { AddVariantsDto, UpdateVariantDto } from './dto/variant.dto';
import { ProductMediaService } from './product-media.service';
import { ProductVariantsService } from './product-variants.service';
import {
  CatalogSearchItemResource,
  ProductDetailResource,
  ProductListItemResource,
  ProductMediaResource,
  ProductVariantResource,
  SizeChartResource,
  UploadedImageResource,
} from './products.resource';
import { ProductsService } from './products.service';
import { SizeChartsService } from './size-charts.service';

/**
 * Seller products, managed like Shopify — no admin check. Flow: POST products (draft)
 * → POST products/:id/variants (sizes) → POST products/media/upload + POST products/:id/media
 * (images) → POST products/:id/status { ACTIVE }. Once ACTIVE, listings on it can go live.
 * PATCH works in any state; { DRAFT } hides the product again.
 */
@Controller('products')
@SellerAccess(CATALOG_MANAGE)
export class SellerProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly media: ProductMediaService,
    private readonly variants: ProductVariantsService,
  ) {}

  /** ?status &categoryId &brandId &gender &search &page &limit — `data.products` with paging. */
  @Get()
  @SuccessMessage('PRODUCTS_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: ProductListQueryDto,
  ) {
    const { data, meta } = await this.products.list(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        ProductListItemResource.collection(data),
        meta,
        'products',
      )
      .build();
  }

  @Post()
  @SuccessMessage('PRODUCT_CREATED')
  async create(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: CreateProductDto,
  ) {
    const product = await this.products.create(sellerActor(user), dto);
    return ResponseBuilder.success(ProductDetailResource.transform(product));
  }

  /** multipart/form-data, field "file": JPG, PNG or WEBP up to 5 MB. Returns the fileKey for POST :id/media. */
  @Post('media/upload')
  @SuccessMessage('IMAGE_UPLOADED')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_PRODUCT_IMAGE_BYTES, files: 1 },
    }),
  )
  async uploadImage(
    @CurrentUser() user: AuthenticatedSellerUser,
    @UploadedFile() file: UploadedFileLike | undefined,
  ) {
    const stored = await this.media.upload(sellerActor(user), file);
    return ResponseBuilder.success(UploadedImageResource.transform(stored));
  }

  /** Own product in any state, or another seller's live product. */
  @Get(':id')
  @SuccessMessage('PRODUCT_LOADED')
  async detail(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    const product = await this.products.detail(user.seller.id, parseId(id));
    return ResponseBuilder.success(ProductDetailResource.transform(product));
  }

  /** Draft or active; an active product stays live (its mandatory details cannot be emptied). */
  @Patch(':id')
  @SuccessMessage('PRODUCT_UPDATED')
  async update(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    const product = await this.products.update(
      sellerActor(user),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(ProductDetailResource.transform(product));
  }

  /** Any state (soft delete); not while units are reserved for open orders. */
  @Delete(':id')
  @SuccessMessage('PRODUCT_DELETED')
  async remove(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    const row = await this.products.remove(sellerActor(user), parseId(id));
    return ResponseBuilder.success(IdResource.transform(row));
  }

  /**
   * { status: "ACTIVE" | "DRAFT" }. ACTIVE answers with `details.blockers` when something is
   * missing (image, size, mandatory details).
   */
  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  async setStatus(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: ProductStatusDto,
  ) {
    const { message, data } = await this.products.setStatus(
      sellerActor(user),
      parseId(id),
      dto.status,
    );
    return ResponseBuilder.success(
      ProductDetailResource.transform(data),
      message,
    );
  }

  // ------------------------------------------------------------------ images

  /** Returns all images of the product in order. */
  @Post(':id/media')
  @SuccessMessage('PRODUCT_IMAGE_ADDED')
  async addMedia(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: AddProductMediaDto,
  ) {
    const rows = await this.media.add(sellerActor(user), parseId(id), dto);
    return ResponseBuilder.success(ProductMediaResource.collection(rows));
  }

  @Patch(':id/media/order')
  @SuccessMessage('PRODUCT_IMAGES_REORDERED')
  async reorderMedia(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: ReorderProductMediaDto,
  ) {
    const rows = await this.media.reorder(
      sellerActor(user),
      parseId(id),
      dto.mediaIds,
    );
    return ResponseBuilder.success(ProductMediaResource.collection(rows));
  }

  @Delete(':id/media/:mediaId')
  @SuccessMessage('PRODUCT_IMAGE_REMOVED')
  async removeMedia(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
  ) {
    const rows = await this.media.remove(
      sellerActor(user),
      parseId(id),
      parseId(mediaId, 'mediaId'),
    );
    return ResponseBuilder.success(ProductMediaResource.collection(rows));
  }

  /** The image itself (`url` in the media list points here). */
  @Get(':id/media/:mediaId/file')
  @Header('Cache-Control', 'private, max-age=86400')
  mediaFile(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Param('mediaId') mediaId: string,
  ) {
    return this.media.file(
      user.seller.id,
      parseId(id),
      parseId(mediaId, 'mediaId'),
    );
  }

  // ------------------------------------------------------------------- sizes

  /** Returns all sizes of the product. */
  @Post(':id/variants')
  async addVariants(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: AddVariantsDto,
  ) {
    const { count, variants } = await this.variants.add(
      sellerActor(user),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      ProductVariantResource.collection(variants),
      successText('SIZES_ADDED', { count }),
    );
  }

  @Patch(':id/variants/:variantId')
  @SuccessMessage('SIZE_UPDATED')
  async updateVariant(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Param('variantId') variantId: string,
    @Body() dto: UpdateVariantDto,
  ) {
    const row = await this.variants.update(
      sellerActor(user),
      parseId(id),
      parseId(variantId, 'variantId'),
      dto,
    );
    return ResponseBuilder.success(ProductVariantResource.transform(row));
  }

  @Delete(':id/variants/:variantId')
  @SuccessMessage('SIZE_REMOVED')
  async removeVariant(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Param('variantId') variantId: string,
  ) {
    const row = await this.variants.remove(
      sellerActor(user),
      parseId(id),
      parseId(variantId, 'variantId'),
    );
    return ResponseBuilder.success(IdResource.transform(row));
  }
}

/** Find a live product to add a listing to, instead of creating a duplicate product. */
@Controller('catalog')
@SellerAccess(CATALOG_MANAGE)
export class SellerCatalogSearchController {
  constructor(private readonly products: ProductsService) {}

  /** ?q (min 2 characters) &brandId &categoryId &gender &page &limit — `data.products` with paging. */
  @Get('search')
  @SuccessMessage('CATALOG_SEARCH_LOADED')
  async search(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: CatalogSearchQueryDto,
  ) {
    const { data, meta } = await this.products.search(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        CatalogSearchItemResource.collection(data),
        meta,
        'products',
      )
      .build();
  }
}

@Controller('size-charts')
@SellerAccess(CATALOG_MANAGE)
export class SellerSizeChartsController {
  constructor(private readonly charts: SizeChartsService) {}

  /** ?categoryId &brandId — platform charts and your own. */
  @Get()
  @SuccessMessage('SIZE_CHARTS_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: SizeChartQueryDto,
  ) {
    const rows = await this.charts.list(user.seller.id, query);
    return ResponseBuilder.success(SizeChartResource.collection(rows));
  }

  @Post()
  @SuccessMessage('SIZE_CHART_SAVED')
  async create(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: CreateSizeChartDto,
  ) {
    const row = await this.charts.create(sellerActor(user), dto);
    return ResponseBuilder.success(SizeChartResource.transform(row));
  }

  /** Your own charts only. */
  @Patch(':id')
  @SuccessMessage('SIZE_CHART_UPDATED')
  async update(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: UpdateSizeChartDto,
  ) {
    const row = await this.charts.update(sellerActor(user), parseId(id), dto);
    return ResponseBuilder.success(SizeChartResource.transform(row));
  }
}
