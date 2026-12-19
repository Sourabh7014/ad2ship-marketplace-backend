import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { OrdersModule } from '@/modules/orders/orders.module';
import { SellerAuthModule } from '../auth/auth.module';
import { ORDERS_MANAGE, SellerAccess } from '../seller-access';
import { SellerFulfillmentService } from './fulfillment.service';
import {
  CancelSellerPackageDto,
  DispatchSellerPackageDto,
  SellerOrderDetailResource,
  SellerOrderCounts,
  SellerOrderPageResource,
  SellerOrdersQueryDto,
} from './orders.resource';
import { SellerOrdersService } from './orders.service';

function approvedSellerId(user: AuthenticatedSellerUser) {
  if (user.seller.onboardingStatusKey !== 'APPROVED')
    throw new AppError('FORBIDDEN');
  return user.seller.id;
}

@ApiTags('Seller / Orders')
@Controller('orders')
@SellerAccess(ORDERS_MANAGE)
export class SellerOrdersController {
  constructor(
    private readonly orders: SellerOrdersService,
    private readonly fulfillments: SellerFulfillmentService,
  ) {}

  @ApiOperation({ summary: 'List packages assigned to this seller' })
  @ApiResult(SellerOrderPageResource, { paged: true })
  @Get()
  @SuccessMessage('ORDERS_LOADED')
  async list(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Query() query: SellerOrdersQueryDto,
  ) {
    const { data, meta } = await this.orders.list(
      approvedSellerId(user),
      query,
    );
    return ResponseBuilder.pagedObject(data, meta);
  }

  @ApiOperation({ summary: 'Count this seller’s packages by dispatch stage' })
  @ApiResult(SellerOrderCounts)
  @Get('counts')
  @SuccessMessage('ORDERS_LOADED')
  async counts(@CurrentUser() user: AuthenticatedSellerUser) {
    return ResponseBuilder.success(
      await this.orders.counts(approvedSellerId(user)),
    );
  }

  @ApiOperation({ summary: 'View a package and its shipping details' })
  @ApiResult(SellerOrderDetailResource)
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @SuccessMessage('ORDER_LOADED')
  async detail(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.orders.detail(approvedSellerId(user), parseId(id)),
    );
  }

  @ApiOperation({ summary: 'Accept a new package' })
  @ApiResult(SellerOrderDetailResource)
  @ApiErrors('FULFILLMENT_NOT_FOUND', 'STATUS_CHANGED')
  @Post(':id/accept')
  @HttpCode(200)
  @SuccessMessage('FULFILLMENT_ACCEPTED')
  async accept(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.fulfillments.change(
        { sellerId: approvedSellerId(user), userId: user.id },
        parseId(id),
        { type: 'accept' },
      ),
    );
  }

  @ApiOperation({ summary: 'Mark an accepted package as packed' })
  @ApiResult(SellerOrderDetailResource)
  @ApiErrors('FULFILLMENT_NOT_FOUND', 'STATUS_CHANGED')
  @Post(':id/pack')
  @HttpCode(200)
  @SuccessMessage('FULFILLMENT_PACKED')
  async pack(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.fulfillments.change(
        { sellerId: approvedSellerId(user), userId: user.id },
        parseId(id),
        { type: 'pack' },
      ),
    );
  }

  @ApiOperation({
    summary: 'Record courier pickup and ship the reserved units',
  })
  @ApiResult(SellerOrderDetailResource)
  @ApiErrors(
    'FULFILLMENT_NOT_FOUND',
    'STATUS_CHANGED',
    'DISPATCH_STOCK_MISMATCH',
    'DISPATCH_ALREADY_BOOKED',
    'DISPATCH_AWB_IN_USE',
  )
  @Post(':id/dispatch')
  @HttpCode(200)
  @SuccessMessage('FULFILLMENT_HANDED_OVER')
  async dispatch(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() pickup: DispatchSellerPackageDto,
  ) {
    return ResponseBuilder.success(
      await this.fulfillments.change(
        { sellerId: approvedSellerId(user), userId: user.id },
        parseId(id),
        { type: 'dispatch', pickup },
      ),
    );
  }

  @ApiOperation({ summary: 'Cancel this package before courier handover' })
  @ApiResult(SellerOrderDetailResource)
  @ApiErrors('FULFILLMENT_NOT_FOUND', 'STATUS_CHANGED')
  @Post(':id/cancel')
  @HttpCode(200)
  @SuccessMessage('FULFILLMENT_CANCELLED')
  async cancel(
    @CurrentUser() user: AuthenticatedSellerUser,
    @Param('id') id: string,
    @Body() cancellation: CancelSellerPackageDto,
  ) {
    return ResponseBuilder.success(
      await this.fulfillments.change(
        { sellerId: approvedSellerId(user), userId: user.id },
        parseId(id),
        { type: 'cancel', cancellation },
      ),
    );
  }
}

@Module({
  imports: [SellerAuthModule, OrdersModule],
  controllers: [SellerOrdersController],
  providers: [SellerOrdersService, SellerFulfillmentService],
})
export class SellerOrdersModule {}
