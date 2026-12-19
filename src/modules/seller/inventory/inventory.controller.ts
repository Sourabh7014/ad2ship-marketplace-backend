import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { INVENTORY_MANAGE, SellerAccess, sellerActor } from '../seller-access';
import {
  AdjustStockDto,
  InventoryListQueryDto,
  MovementListQueryDto,
  SetStockDto,
} from './inventory.dto';
import {
  InventoryBalanceResource,
  InventoryMovementResource,
} from './inventory.resource';
import { InventoryService } from './inventory.service';

/** Stock per listing × warehouse, and its history. */
@ApiTags('Seller / Inventory')
@Controller('inventory')
@SellerAccess(INVENTORY_MANAGE)
export class SellerInventoryController {
  constructor(private readonly inventory: InventoryService) {}

  /** ?warehouseId &sellerListingId &productId &q &page &limit — `data.inventory` with paging. */
  @ApiOperation({ summary: 'List stock balances' })
  @ApiResult(InventoryBalanceResource, { page: 'inventory' })
  @Get()
  @SuccessMessage('INVENTORY_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: InventoryListQueryDto,
  ) {
    const { data, meta } = await this.inventory.list(user.seller.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        InventoryBalanceResource.collection(data),
        meta,
        'inventory',
      )
      .build();
  }

  /** Set the stock count (first time creates the record with an "Opening stock" history row). */
  @ApiOperation({ summary: 'Set stock for a listing and warehouse' })
  @ApiResult(InventoryBalanceResource)
  @Put()
  async setStock(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: SetStockDto,
  ) {
    const { message, data } = await this.inventory.setStock(
      sellerActor(user),
      dto,
    );
    return ResponseBuilder.success(
      InventoryBalanceResource.transform(data),
      message,
    );
  }

  @ApiOperation({ summary: 'Adjust stock or record damage' })
  @ApiResult(InventoryBalanceResource)
  @Post('adjust')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('STOCK_ADJUSTED')
  async adjust(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Body() dto: AdjustStockDto,
  ) {
    const row = await this.inventory.adjust(sellerActor(user), dto);
    return ResponseBuilder.success(InventoryBalanceResource.transform(row));
  }

  /** ?page &limit — newest first, `data.movements` with paging. */
  @ApiOperation({ summary: 'List stock movements' })
  @ApiResult(InventoryMovementResource, { page: 'movements' })
  @Get(':balanceId/movements')
  @SuccessMessage('STOCK_HISTORY_LOADED')
  async movements(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('balanceId') balanceId: string,
    @Query() query: MovementListQueryDto,
  ) {
    const { data, meta } = await this.inventory.movements(
      user.seller.id,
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
