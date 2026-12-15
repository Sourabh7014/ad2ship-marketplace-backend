import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CATALOG_MANAGE, SellerAccess, sellerActor } from '../seller-access';
import {
  BrandListQueryDto,
  BrandRequestDto,
  CategoryRequestDto,
} from './catalog-access.dto';
import {
  AllowedCategoryResource,
  BrandRequestResource,
  CategoryRequestResource,
  SellerBrandResource,
} from './catalog-access.resource';
import { CatalogAccessService } from './catalog-access.service';

/**
 * What a seller may sell: brands (approval per brand, or own private label) and categories
 * (approved during KYC). Products can be created only for an approved brand in an allowed
 * article type, so the seller panel starts here.
 */
@ApiTags('Seller / Catalog Access')
@Controller()
@SellerAccess(CATALOG_MANAGE)
export class SellerCatalogAccessController {
  constructor(private readonly access: CatalogAccessService) {}

  /** ?q &access=PENDING|APPROVED|REJECTED|NONE|OWN &page &limit — `data.brands` with paging. */
  @ApiOperation({ summary: 'List brands and access status' })
  @ApiResult(SellerBrandResource, { page: 'brands' })
  @Get('brands')
  @SuccessMessage('BRANDS_LOADED')
  async brands(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: BrandListQueryDto,
  ) {
    const { data, meta } = await this.access.listBrands(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(SellerBrandResource.collection(data), meta, 'brands')
      .build();
  }

  /**
   * Ask to sell this brand. Upload the proof first: POST /seller/kyc/documents/upload, then
   * POST /seller/kyc/documents with documentType TRADEMARK_CERTIFICATE or BRAND_AUTHORIZATION and this brandId.
   */
  @ApiOperation({ summary: 'Request access to a brand' })
  @ApiResult(SellerBrandResource)
  @Post('brands/:id/access')
  async requestAccess(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    const { message, data } = await this.access.requestBrandAccess(
      sellerActor(user),
      parseId(id),
    );
    return ResponseBuilder.success(
      SellerBrandResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'List new brand requests' })
  @ApiResult(BrandRequestResource, { list: true })
  @Get('brand-requests')
  @SuccessMessage('BRAND_REQUESTS_LOADED')
  async brandRequests(@CurrentUser() user: AuthenticatedSellerUser) {
    const rows = await this.access.listBrandRequests(user.seller.id);
    return ResponseBuilder.success(BrandRequestResource.collection(rows));
  }

  /** A brand that is not in GET /seller/brands. evidenceKey comes from POST /seller/kyc/documents/upload. */
  @ApiOperation({ summary: 'Propose a new brand' })
  @ApiResult(BrandRequestResource)
  @Post('brand-requests')
  async requestBrand(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: BrandRequestDto,
  ) {
    const { message, data } = await this.access.createBrandRequest(
      sellerActor(user),
      dto,
    );
    return ResponseBuilder.success(
      BrandRequestResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'List category requests' })
  @ApiResult(CategoryRequestResource, { list: true })
  @Get('category-requests')
  @SuccessMessage('CATEGORY_REQUESTS_LOADED')
  async categoryRequests(@CurrentUser() user: AuthenticatedSellerUser) {
    const rows = await this.access.listCategoryRequests(user.seller.id);
    return ResponseBuilder.success(CategoryRequestResource.collection(rows));
  }

  @ApiOperation({ summary: 'Propose a category' })
  @ApiResult(CategoryRequestResource)
  @Post('category-requests')
  async requestCategory(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: CategoryRequestDto,
  ) {
    const { message, data } = await this.access.createCategoryRequest(
      sellerActor(user),
      dto,
    );
    return ResponseBuilder.success(
      CategoryRequestResource.transform(data),
      message,
    );
  }

  /** Article types under the seller's approved categories — the product form's category list. */
  @ApiOperation({ summary: 'List approved product types' })
  @ApiResult(AllowedCategoryResource, { list: true })
  @Get('categories/allowed')
  @SuccessMessage('ALLOWED_CATEGORIES_LOADED')
  async allowedCategories(@CurrentUser() user: AuthenticatedSellerUser) {
    const rows = await this.access.allowedArticleTypes(user.seller.id);
    return ResponseBuilder.success(AllowedCategoryResource.collection(rows));
  }
}
