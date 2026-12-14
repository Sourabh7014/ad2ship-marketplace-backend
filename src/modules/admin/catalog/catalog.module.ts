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
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { SellerProductsModule } from '@/modules/seller/products/products.module';
import { TaxonomyModule } from '@/modules/seller/taxonomy/taxonomy.module';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { AdminJwtAuthGuard } from '../auth/admin-jwt.strategy';
import { AdminTaxonomyModule } from '../taxonomy/taxonomy.module';
import { AdminContext } from '../seller-review/seller-review.service';
import { CatalogProductsService } from './catalog-products.service';
import { CatalogRequestsService } from './catalog-requests.service';
import {
  AdminBrandAccessResource,
  AdminBrandRequestResource,
  AdminCategoryRequestResource,
  AdminProductDetailResource,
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
    UseGuards(AdminJwtAuthGuard, PermissionsGuard),
    RequirePermissions('catalog.qc'),
  );

const adminContext = (admin: AuthenticatedAdminUser): AdminContext => ({
  userId: admin.id,
});

/** Sellers' products, read-only: sellers make them ACTIVE / DRAFT themselves, no approval. */
@Controller('catalog/products')
@CatalogQcAccess()
export class AdminCatalogProductsController {
  constructor(private readonly products: CatalogProductsService) {}

  /** ?status (DRAFT / ACTIVE) &q &sellerId &categoryId &brandId &gender &page &limit — `data.products`. */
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

  @Get(':id')
  @SuccessMessage('PRODUCT_LOADED')
  async detail(@Param('id') id: string) {
    const product = await this.products.detail(parseId(id));
    return ResponseBuilder.success(
      AdminProductDetailResource.transform(product),
    );
  }

  @Get(':id/media/:mediaId/file')
  @Header('Cache-Control', 'private, no-store')
  mediaFile(@Param('id') id: string, @Param('mediaId') mediaId: string) {
    return this.products.mediaFile(parseId(id), parseId(mediaId, 'mediaId'));
  }
}

/** Brand access, new brand and new category requests from sellers. */
@Controller('catalog')
@CatalogQcAccess()
export class AdminCatalogRequestsController {
  constructor(private readonly requests: CatalogRequestsService) {}

  /** ?status (default PENDING) &sellerId &brandId &page &limit — `data.requests`. */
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

  @Get('brand-requests/:id/evidence')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  brandRequestEvidence(@Param('id') id: string) {
    return this.requests.brandRequestEvidence(parseId(id));
  }

  /** { status, reason?, brandName?, brandId?, privateLabel? } */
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
