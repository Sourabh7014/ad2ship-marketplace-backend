import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ADMIN_PERMISSION } from '@/modules/admin/admin-access';
import {
  AdminProductDetailResource,
  AdminProductListItemResource,
} from '@/modules/admin/catalog/catalog.resource';
import {
  ProductDetailResource as SellerProductDetailResource,
  ProductListItemResource as SellerProductListItemResource,
} from '@/modules/seller/products/products.resource';
import { CATALOG_MANAGE } from '@/modules/seller/seller-access';
import {
  ProductDetailResource as ShopProductDetailResource,
  ProductTileResource,
} from '@/modules/user/shopping/shopping.resource';
import { CatalogActor, CatalogRole } from '../auth/catalog-role';
import {
  CurrentActor,
  Public,
  RoleGrants,
  Roles,
} from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  CreateProductDto,
  ManagedProductListQueryDto,
  PublicProductListQueryDto,
  UpdateProductDto,
} from './dto/product.dto';
import { ProductCatalogService } from './products.service';

/** Sellers change their own products, admins (catalog.qc) any seller's. */
const PRODUCT_MANAGERS: RoleGrants = {
  SELLER: CATALOG_MANAGE,
  ADMIN: ADMIN_PERMISSION.CATALOG_QC,
};

/**
 * One set of product URLs for every panel: buyers read live products without a token, sellers
 * manage their own, admins manage any seller's. Responses use each panel's existing resources,
 * so image URLs work with the caller's token. Paged lists: default 20, at most 100.
 */
@ApiTags('Catalog: products')
@Controller('products')
@UseGuards(RolesGuard)
export class CatalogProductsController {
  constructor(private readonly products: ProductCatalogService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'Live products (no token)',
    description:
      'ACTIVE, not deleted. Filters: q, categoryId, departmentId, sellerId, gender, brandId, size, colour, minPrice, maxPrice, minDiscount; sort NEWEST | PRICE_ASC | PRICE_DESC | DISCOUNT.',
  })
  @ApiOkResponse({ description: '`data.products` with paging in `meta`.' })
  @ApiNotFoundResponse({ description: 'categoryId / departmentId not found.' })
  @SuccessMessage('PRODUCTS_LOADED')
  async list(@Query() query: PublicProductListQueryDto) {
    const { data, meta } = await this.products.listPublic(query);
    return ResponseBuilder.asSuccess()
      .withPagination(ProductTileResource.collection(data), meta, 'products')
      .build();
  }

  /** Declared before :id so "mine" is never read as an id. */
  @Get('mine')
  @Roles(PRODUCT_MANAGERS)
  @ApiOperation({
    summary: 'Products to manage, drafts included',
    description:
      "Seller: own products in every status. Admin: every seller's; ?sellerId narrows.",
  })
  @ApiOkResponse({ description: '`data.products` with paging in `meta`.' })
  @SuccessMessage('PRODUCTS_LOADED')
  async mine(
    @CurrentActor() actor: CatalogActor,
    @Query() query: ManagedProductListQueryDto,
  ) {
    const result = await this.products.listManaged(actor, query);
    const items: (
      SellerProductListItemResource | AdminProductListItemResource
    )[] =
      result.role === CatalogRole.SELLER
        ? SellerProductListItemResource.collection(result.data)
        : AdminProductListItemResource.collection(result.data);
    return ResponseBuilder.asSuccess()
      .withPagination(items, result.meta, 'products')
      .build();
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'A live product page (no token)' })
  @ApiOkResponse({ description: 'Images, sizes with offers, details.' })
  @ApiNotFoundResponse({ description: 'Missing, deleted or not ACTIVE.' })
  @SuccessMessage('PRODUCT_LOADED')
  async detail(@Param('id') id: string) {
    const product = await this.products.detailPublic(parseId(id));
    return ResponseBuilder.success(
      ShopProductDetailResource.transform(product),
    );
  }

  @Post()
  @Roles({ SELLER: CATALOG_MANAGE })
  @ApiOperation({
    summary: 'Add a product as a draft (seller)',
    description:
      'The seller comes from the token; a sellerId in the body is dropped. Needs an approved seller account and approved brand / product type.',
  })
  @ApiCreatedResponse({ description: 'The new draft.' })
  @ApiBadRequestResponse({ description: 'Invalid details.' })
  @ApiConflictResponse({ description: 'Style group code used elsewhere.' })
  @SuccessMessage('PRODUCT_CREATED')
  async create(
    @CurrentActor() actor: CatalogActor,
    @Body() dto: CreateProductDto,
  ) {
    const product = await this.products.create(actor, dto);
    return ResponseBuilder.success(
      SellerProductDetailResource.transform(product),
    );
  }

  @Patch(':id')
  @Roles(PRODUCT_MANAGERS)
  @ApiOperation({
    summary: 'Change a product',
    description:
      "Seller: own products only (403 otherwise). Admin: any seller's, logged in the admin activity log.",
  })
  @ApiOkResponse({ description: 'The product after the change.' })
  @ApiNotFoundResponse({ description: 'Missing or deleted.' })
  @ApiConflictResponse({ description: 'Archived, or changed meanwhile.' })
  @SuccessMessage('PRODUCT_UPDATED')
  async update(
    @CurrentActor() actor: CatalogActor,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    const result = await this.products.update(actor, parseId(id), dto);
    return ResponseBuilder.success(
      result.role === CatalogRole.SELLER
        ? SellerProductDetailResource.transform(result.data)
        : AdminProductDetailResource.transform(result.data),
    );
  }

  @Delete(':id')
  @Roles(PRODUCT_MANAGERS)
  @ApiOperation({
    summary: 'Delete a product (soft delete)',
    description:
      "Seller: own products only. Admin: any seller's. Its listings are archived; refused while units are reserved for open orders.",
  })
  @ApiOkResponse({ description: '`data.id`' })
  @ApiNotFoundResponse({ description: 'Missing or already deleted.' })
  @ApiConflictResponse({ description: 'Units reserved for open orders.' })
  @SuccessMessage('PRODUCT_DELETED')
  async remove(@CurrentActor() actor: CatalogActor, @Param('id') id: string) {
    const row = await this.products.remove(actor, parseId(id));
    return ResponseBuilder.success(IdResource.transform(row));
  }
}
