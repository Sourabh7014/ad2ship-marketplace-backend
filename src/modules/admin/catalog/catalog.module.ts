import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiFileResponse, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { SellerProductsModule } from '@/modules/seller/products/products.module';
import { TaxonomyModule } from '@/modules/seller/taxonomy/taxonomy.module';
import { ADMIN_PERMISSION } from '../admin-permissions';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { AdminJwtAuthGuard } from '../auth/admin-jwt.strategy';
import { AdminTaxonomyModule } from '../taxonomy/taxonomy.module';
import { AdminContext } from '../seller-review/seller-review.service';
import { CatalogProductsService } from './catalog-products.service';
import { CatalogRequestsService } from './catalog-requests.service';
import { PRODUCT_GROUP_TOTALS_SCHEMA } from '@/modules/seller/products/product-groups.resource';
import {
  AdminBrandAccessResource,
  AdminBrandRequestResource,
  AdminCategoryRequestResource,
  AdminProductDetailResource,
  AdminProductGroupResource,
  AdminProductListItemResource,
} from './catalog.resource';
import {
  AdminProductListQueryDto,
  BrandAccessDecisionDto,
  BrandRequestDecisionDto,
  CatalogRequestListQueryDto,
  CategoryRequestDecisionDto,
  RevokeBrandAccessDto,
} from './dto';

/**
 * Every route here needs catalog.qc (seed role CATALOG_QC has it, SUPER_ADMIN has everything).
 * The permission name is older than the change: admins no longer check products, only
 * brand access and brand / category requests.
 */
const CatalogQcAccess = () =>
  applyDecorators(
    ApiBearerAuth('admin'),
    UseGuards(AdminJwtAuthGuard, PermissionsGuard),
    RequirePermissions(ADMIN_PERMISSION.CATALOG_QC),
  );

const adminContext = (admin: AuthenticatedAdminUser): AdminContext => ({
  userId: admin.id,
});

/** Sellers' products, read-only: sellers make them ACTIVE / DRAFT themselves, no approval. */
@ApiTags('Admin / Catalog Products')
@Controller('catalog/products')
@CatalogQcAccess()
export class AdminCatalogProductsController {
  constructor(private readonly products: CatalogProductsService) {}

  /**
   * The same filters, one row per design: `data.groups`, each with its colours, their sizes, the
   * owner's listing per size and other sellers' listing counts. A group never mixes sellers;
   * ?sellerId narrows to one seller. `meta` pages count groups; `data.totals` counts groups,
   * products, sizes, listings and sellers for the whole filter. Read-only: publishing stays with
   * the seller. Declared before :id so "groups" is never read as an id.
   */
  @ApiOperation({ summary: 'List catalog products grouped by design' })
  @ApiResult(AdminProductGroupResource, {
    page: 'groups',
    extra: { totals: PRODUCT_GROUP_TOTALS_SCHEMA },
  })
  @Get('groups')
  @SuccessMessage('PRODUCTS_LOADED')
  async groups(@Query() query: AdminProductListQueryDto) {
    const { data, meta, totals } = await this.products.listGroups(query);
    return ResponseBuilder.asSuccess()
      .withData({ totals })
      .withPagination(
        AdminProductGroupResource.collection(data),
        meta,
        'groups',
      )
      .build();
  }

  /** ?status (DRAFT / ACTIVE) &q &sellerId &categoryId &brandId &gender &page &limit — `data.products`. */
  @ApiOperation({ summary: 'List catalog products for review' })
  @ApiResult(AdminProductListItemResource, { page: 'products' })
  @Get()
  @SuccessMessage('PRODUCTS_LOADED')
  async list(@Query() query: AdminProductListQueryDto) {
    const { data, meta } = await this.products.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminProductListItemResource.collection(data),
        meta,
        'products',
      )
      .build();
  }

  @ApiOperation({ summary: 'Get a product and its publication checks' })
  @ApiResult(AdminProductDetailResource)
  @Get(':id')
  @SuccessMessage('PRODUCT_LOADED')
  async detail(@Param('id') id: string) {
    const product = await this.products.detail(parseId(id));
    return ResponseBuilder.success(
      AdminProductDetailResource.transform(product),
    );
  }

  @ApiOperation({ summary: 'Download a product image' })
  @ApiFileResponse()
  @Get(':id/media/:mediaId/file')
  @Header('Cache-Control', 'private, no-store')
  mediaFile(@Param('id') id: string, @Param('mediaId') mediaId: string) {
    return this.products.mediaFile(parseId(id), parseId(mediaId, 'mediaId'));
  }
}

/** Brand access, new brand and new category requests from sellers. */
@ApiTags('Admin / Catalog Requests')
@Controller('catalog')
@CatalogQcAccess()
export class AdminCatalogRequestsController {
  constructor(private readonly requests: CatalogRequestsService) {}

  /** ?status (default PENDING) &sellerId &brandId &page &limit — `data.requests`. */
  @ApiOperation({ summary: 'List seller brand access requests' })
  @ApiResult(AdminBrandAccessResource, { page: 'requests' })
  @Get('brand-access')
  @SuccessMessage('BRAND_ACCESS_LIST_LOADED')
  async brandAccess(@Query() query: CatalogRequestListQueryDto) {
    const { data, meta } = await this.requests.listBrandAccess(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminBrandAccessResource.collection(data),
        meta,
        'requests',
      )
      .build();
  }

  /** { status: APPROVED | REJECTED, reason?, validUntil? } */
  @ApiOperation({ summary: 'Approve or reject brand access' })
  @ApiResult(AdminBrandAccessResource)
  @Post('brand-access/:id/decision')
  @HttpCode(HttpStatus.OK)
  async decideBrandAccess(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: BrandAccessDecisionDto,
  ) {
    const { message, data } = await this.requests.decideBrandAccess(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminBrandAccessResource.transform(data),
      message,
    );
  }

  /**
   * { reason } — take back an APPROVED access; the seller's live listings of the brand are paused.
   */
  @ApiOperation({ summary: 'Revoke brand access and pause listings' })
  @ApiResult(AdminBrandAccessResource)
  @Post('brand-access/:id/revoke')
  @HttpCode(HttpStatus.OK)
  async revokeBrandAccess(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: RevokeBrandAccessDto,
  ) {
    const { message, data } = await this.requests.revokeBrandAccess(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminBrandAccessResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Download brand authorisation proof' })
  @ApiFileResponse(true)
  @Get('brand-access/:id/documents/:documentId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  brandAccessDocument(
    @Param('id') id: string,
    @Param('documentId') documentId: string,
  ) {
    return this.requests.brandAccessDocument(
      parseId(id),
      parseId(documentId, 'documentId'),
    );
  }

  /** ?status (default PENDING) &sellerId &page &limit — `data.requests`. */
  @ApiOperation({ summary: 'List new brand requests' })
  @ApiResult(AdminBrandRequestResource, { page: 'requests' })
  @Get('brand-requests')
  @SuccessMessage('BRAND_REQUESTS_LOADED')
  async brandRequests(@Query() query: CatalogRequestListQueryDto) {
    const { data, meta } = await this.requests.listBrandRequests(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminBrandRequestResource.collection(data),
        meta,
        'requests',
      )
      .build();
  }

  @ApiOperation({ summary: 'Download evidence for a new brand' })
  @ApiFileResponse(true)
  @Get('brand-requests/:id/evidence')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  brandRequestEvidence(@Param('id') id: string) {
    return this.requests.brandRequestEvidence(parseId(id));
  }

  /** { status, reason?, brandName?, brandId?, privateLabel? } */
  @ApiOperation({ summary: 'Approve or reject a new brand' })
  @ApiResult(AdminBrandRequestResource)
  @Post('brand-requests/:id/decision')
  @HttpCode(HttpStatus.OK)
  async decideBrandRequest(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: BrandRequestDecisionDto,
  ) {
    const { message, data } = await this.requests.decideBrandRequest(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminBrandRequestResource.transform(data),
      message,
    );
  }

  /** ?status (default PENDING) &sellerId &page &limit — `data.requests`. */
  @ApiOperation({ summary: 'List category requests' })
  @ApiResult(AdminCategoryRequestResource, { page: 'requests' })
  @Get('category-requests')
  @SuccessMessage('CATEGORY_REQUESTS_LOADED')
  async categoryRequests(@Query() query: CatalogRequestListQueryDto) {
    const { data, meta } = await this.requests.listCategoryRequests(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminCategoryRequestResource.collection(data),
        meta,
        'requests',
      )
      .build();
  }

  /**
   * { status, reason?, createCategory? (default true), categoryName?, parentId? } — approving
   * adds the category to the tree unless createCategory is false.
   */
  @ApiOperation({ summary: 'Approve or reject a new category' })
  @ApiResult(AdminCategoryRequestResource)
  @Post('category-requests/:id/decision')
  @HttpCode(HttpStatus.OK)
  async decideCategoryRequest(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: CategoryRequestDecisionDto,
  ) {
    const { message, data } = await this.requests.decideCategoryRequest(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminCategoryRequestResource.transform(data),
      message,
    );
  }
}

@Module({
  imports: [
    AdminAuthModule,
    AdminAuditModule,
    AdminTaxonomyModule,
    SellerProductsModule,
    TaxonomyModule,
  ],
  controllers: [AdminCatalogProductsController, AdminCatalogRequestsController],
  providers: [CatalogProductsService, CatalogRequestsService],
  exports: [CatalogProductsService],
})
export class AdminCatalogModule {}
