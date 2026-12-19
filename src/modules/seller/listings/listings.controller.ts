import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { IdResource } from '@/common/resources/id.resource';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CATALOG_MANAGE, SellerAccess, sellerActor } from '../seller-access';
import {
  CreateListingsDto,
  ListingListQueryDto,
  ListingStatusDto,
  UpdateListingDto,
} from './listings.dto';
import { ListedProductResource, ListingResource } from './listings.resource';
import { ListingsService } from './listings.service';

/** The seller's price for each size (a size can be on its own product or another seller's live product). */
@ApiTags('Seller / Listings')
@Controller('listings')
@SellerAccess(CATALOG_MANAGE)
export class SellerListingsController {
  constructor(private readonly listings: ListingsService) {}

  /** ?status &productId &productVariantId &q &page &limit — `data.listings` with paging. */
  @ApiOperation({ summary: 'List offers' })
  @ApiResult(ListingResource, { page: 'listings' })
  @Get()
  @SuccessMessage('LISTINGS_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: ListingListQueryDto,
  ) {
    const { data, meta } = await this.listings.list(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(ListingResource.collection(data), meta, 'listings')
      .build();
  }

  /**
   * The same filters, grouped by product: one row per product (colour) with its `listings`, one
   * per size. `meta` pages count products; `data.listingCount` counts the listings (sizes).
   */
  @ApiOperation({ summary: 'List offers grouped by product' })
  @ApiResult(ListedProductResource, {
    page: 'products',
    extra: { listingCount: { type: 'integer' } },
  })
  @Get('by-product')
  @SuccessMessage('LISTINGS_LOADED')
  async listByProduct(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: ListingListQueryDto,
  ) {
    const { data, meta, listingCount } = await this.listings.listByProduct(
      user.seller.id,
      query,
    );
    return ResponseBuilder.asSuccess()
      .withData({ listingCount })
      .withPagination(ListedProductResource.collection(data), meta, 'products')
      .build();
  }

  /** Always answers with a list (one item for a single listing). */
  @ApiOperation({ summary: 'Create listings for one or more sizes' })
  @ApiResult(ListingResource, { list: true })
  @Post()
  async create(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: CreateListingsDto,
  ) {
    const { message, data } = await this.listings.create(
      sellerActor(user),
      dto,
    );
    return ResponseBuilder.success(ListingResource.collection(data), message);
  }

  @ApiOperation({ summary: 'Update SKU or price' })
  @ApiResult(ListingResource)
  @Patch(':id')
  @SuccessMessage('LISTING_UPDATED')
  async update(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: UpdateListingDto,
  ) {
    const row = await this.listings.update(sellerActor(user), parseId(id), dto);
    return ResponseBuilder.success(ListingResource.transform(row));
  }

  /** { status: "ACTIVE" | "PAUSED" } */
  @ApiOperation({ summary: 'Activate or pause a listing' })
  @ApiResult(ListingResource)
  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  async setStatus(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() dto: ListingStatusDto,
  ) {
    const { message, data } = await this.listings.setStatus(
      sellerActor(user),
      parseId(id),
      dto.status,
    );
    return ResponseBuilder.success(ListingResource.transform(data), message);
  }

  @ApiOperation({ summary: 'Archive a listing' })
  @ApiResult(IdResource)
  @Delete(':id')
  @SuccessMessage('LISTING_DELETED')
  async remove(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    const row = await this.listings.remove(sellerActor(user), parseId(id));
    return ResponseBuilder.success(IdResource.transform(row));
  }
}
