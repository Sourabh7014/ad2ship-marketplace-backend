import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import {
  InventoryBalanceResource,
  InventoryMovementResource,
} from '@/modules/seller/inventory/inventory.resource';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import {
  AdminInventoryQueryDto,
  AdminListingQueryDto,
  BlockListingDto,
  PageQueryDto,
  ReactivateSellerDto,
  SuspendSellerDto,
} from './dto';
import {
  AdminListedProductResource,
  AdminListingResource,
  AdminSellerAccountResource,
} from './seller-ops.resource';
import { SellerOpsService } from './seller-ops.service';

/**
 * A seller after onboarding (served next to the KYC review routes under /admin/sellers).
 * Reading needs seller.kyc.read; changing the account or a listing needs seller.manage.
 */
@ApiTags('Admin / Seller operations')
@Controller('sellers')
export class AdminSellerOpsController {
  constructor(private readonly ops: SellerOpsService) {}

  /** { status?: SUSPENDED | BLOCKED, reason } — the seller team is logged out of the panel. */
  @ApiOperation({ summary: 'Suspend a seller' })
  @ApiResult(AdminSellerAccountResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_MANAGE)
  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  async suspend(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: SuspendSellerDto,
  ) {
    const { message, data } = await this.ops.suspend(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminSellerAccountResource.transform(data),
      message,
    );
  }

  /** { reason? } */
  @ApiOperation({ summary: 'Reactivate a seller' })
  @ApiResult(AdminSellerAccountResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_MANAGE)
  @Post(':id/reactivate')
  @HttpCode(HttpStatus.OK)
  async reactivate(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReactivateSellerDto,
  ) {
    const { message, data } = await this.ops.reactivate(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminSellerAccountResource.transform(data),
      message,
    );
  }

  /** ?status &q &page &limit — `data.listings`, with stock per warehouse. */
  @ApiOperation({ summary: 'List seller listings' })
  @ApiResult(AdminListingResource, { page: 'listings' })
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id/listings')
  @SuccessMessage('LISTINGS_LOADED')
  async listings(
    @Param('id') id: string,
    @Query() query: AdminListingQueryDto,
  ) {
    const { data, meta } = await this.ops.listings(parseId(id), query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminListingResource.collection(data), meta, 'listings')
      .build();
  }

  /**
   * The same filters, grouped by product: ?status &q &page &limit — `data.products`, each with its
   * `listings` (one per size). `meta` counts products, `data.listingCount` the listings.
   */
  @ApiOperation({ summary: 'List seller listings grouped by product' })
  @ApiResult(AdminListedProductResource, {
    page: 'products',
    extra: { listingCount: { type: 'integer' } },
  })
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id/listings/by-product')
  @SuccessMessage('LISTINGS_LOADED')
  async listingsByProduct(
    @Param('id') id: string,
    @Query() query: AdminListingQueryDto,
  ) {
    const { data, meta, listingCount } = await this.ops.listingsByProduct(
      parseId(id),
      query,
    );
    return ResponseBuilder.asSuccess()
      .withData({ listingCount })
      .withPagination(
        AdminListedProductResource.collection(data),
        meta,
        'products',
      )
      .build();
  }

  /** { reason } */
  @ApiOperation({ summary: 'Block a listing' })
  @ApiResult(AdminListingResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_MANAGE)
  @Post(':id/listings/:listingId/block')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADMIN_LISTING_BLOCKED')
  async blockListing(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('listingId') listingId: string,
    @Body() dto: BlockListingDto,
  ) {
    const row = await this.ops.blockListing(
      adminContext(admin),
      parseId(id),
      parseId(listingId, 'listingId'),
      dto,
    );
    return ResponseBuilder.success(AdminListingResource.transform(row));
  }

  @ApiOperation({ summary: 'Unblock a listing' })
  @ApiResult(AdminListingResource)
  @AdminAccess(ADMIN_PERMISSION.SELLER_MANAGE)
  @Post(':id/listings/:listingId/unblock')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADMIN_LISTING_UNBLOCKED')
  async unblockListing(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('listingId') listingId: string,
  ) {
    const row = await this.ops.unblockListing(
      adminContext(admin),
      parseId(id),
      parseId(listingId, 'listingId'),
    );
    return ResponseBuilder.success(AdminListingResource.transform(row));
  }

  /** ?warehouseId &q &page &limit — `data.inventory`. */
  @ApiOperation({ summary: 'List seller inventory' })
  @ApiResult(InventoryBalanceResource, { page: 'inventory' })
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id/inventory')
  @SuccessMessage('INVENTORY_LOADED')
  async inventory(
    @Param('id') id: string,
    @Query() query: AdminInventoryQueryDto,
  ) {
    const { data, meta } = await this.ops.inventory(parseId(id), query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        InventoryBalanceResource.collection(data),
        meta,
        'inventory',
      )
      .build();
  }

  /** ?page &limit — `data.movements`, newest first. */
  @ApiOperation({ summary: 'List stock movements' })
  @ApiResult(InventoryMovementResource, { page: 'movements' })
  @AdminAccess(ADMIN_PERMISSION.SELLER_KYC_READ)
  @Get(':id/inventory/:balanceId/movements')
  @SuccessMessage('STOCK_HISTORY_LOADED')
  async movements(
    @Param('id') id: string,
    @Param('balanceId') balanceId: string,
    @Query() query: PageQueryDto,
  ) {
    const { data, meta } = await this.ops.movements(
      parseId(id),
      parseId(balanceId, 'balanceId'),
      query,
    );
    return ResponseBuilder.asSuccess()
      .withPagination(
        InventoryMovementResource.collection(data),
        meta,
        'movements',
      )
      .build();
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminSellerOpsController],
  providers: [SellerOpsService],
})
export class AdminSellerOpsModule {}
