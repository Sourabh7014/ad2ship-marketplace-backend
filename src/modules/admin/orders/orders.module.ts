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
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import {
  CancelOrderDto,
  CreateRefundDto,
  MarkRefundFailedDto,
  MarkRefundProcessedDto,
  OrderListQueryDto,
  OrderNoteDto,
  RefundListQueryDto,
  ReturnDecisionDto,
  ReturnListQueryDto,
  ReturnQcDto,
} from './dto';
import {
  AdminOrderDetailResource,
  AdminOrderListItemResource,
  AdminRefundResource,
  AdminRefundSummaryResource,
  AdminReturnResource,
} from './orders.resource';
import { AdminOrdersService } from './orders.service';
import { AdminRefundsService } from './refunds.service';
import { AdminReturnsService } from './returns.service';

/** Customer orders. Every route needs order.manage. */
@Controller('orders')
@AdminAccess(ADMIN_PERMISSION.ORDER_MANAGE)
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  /** ?status &paymentStatus &paymentMethod &userId &sellerId &from &to &q &page &limit — `data.orders`. */
  @Get()
  @SuccessMessage('ORDERS_LOADED')
  async list(@Query() query: OrderListQueryDto) {
    const { data, meta } = await this.orders.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        AdminOrderListItemResource.collection(data),
        meta,
        'orders',
      )
      .build();
  }

  @Get(':id')
  @SuccessMessage('ORDER_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.orders.detail(parseId(id));
    return ResponseBuilder.success(AdminOrderDetailResource.transform(row));
  }

  /** { reason } — the whole order; a PENDING refund is raised for what was paid. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
  ) {
    const { message, data } = await this.orders.cancel(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminOrderDetailResource.transform(data),
      message,
    );
  }

  /** { reason } — one seller part (not handed to the courier yet). */
  @Post(':id/fulfillments/:fulfillmentId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelFulfillment(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('fulfillmentId') fulfillmentId: string,
    @Body() dto: CancelOrderDto,
  ) {
    const { message, data } = await this.orders.cancelFulfillment(
      adminContext(admin),
      parseId(id),
      parseId(fulfillmentId, 'fulfillmentId'),
      dto,
    );
    return ResponseBuilder.success(
      AdminOrderDetailResource.transform(data),
      message,
    );
  }

  /** { amount, mode?, reason, orderItemId? } — waits for approval under /admin/refunds. */
  @Post(':id/refunds')
  async createRefund(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: CreateRefundDto,
  ) {
    const { message, data } = await this.orders.createRefund(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminRefundSummaryResource.transform(data),
      message,
    );
  }

  /** { note } — on the order timeline. */
  @Post(':id/notes')
  @SuccessMessage('ORDER_NOTE_ADDED')
  async addNote(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: OrderNoteDto,
  ) {
    const row = await this.orders.addNote(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminOrderDetailResource.transform(row));
  }
}

/** Returns and exchanges. Every route needs order.manage. */
@Controller('returns')
@AdminAccess(ADMIN_PERMISSION.ORDER_MANAGE)
export class AdminReturnsController {
  constructor(private readonly returns: AdminReturnsService) {}

  /** ?status &type &sellerId &userId &q &page &limit — `data.returns`. */
  @Get()
  @SuccessMessage('RETURNS_LOADED')
  async list(@Query() query: ReturnListQueryDto) {
    const { data, meta } = await this.returns.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminReturnResource.collection(data), meta, 'returns')
      .build();
  }

  @Get(':id')
  @SuccessMessage('RETURN_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.returns.detail(parseId(id));
    return ResponseBuilder.success(AdminReturnResource.transform(row));
  }

  /** { status: APPROVED | REJECTED, reason? } */
  @Post(':id/decision')
  @HttpCode(HttpStatus.OK)
  async decide(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReturnDecisionDto,
  ) {
    const { message, data } = await this.returns.decide(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminReturnResource.transform(data),
      message,
    );
  }

  /** { result: PASSED | FAILED, notes? } — after pickup. */
  @Post(':id/quality-check')
  @HttpCode(HttpStatus.OK)
  async qualityCheck(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: ReturnQcDto,
  ) {
    const { message, data } = await this.returns.qualityCheck(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      AdminReturnResource.transform(data),
      message,
    );
  }

  /** { reason } — before pickup only. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('RETURN_CANCELLED')
  async cancel(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
  ) {
    const row = await this.returns.cancel(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminReturnResource.transform(row));
  }
}

/**
 * Refund approval. Every route needs refund.approve. There is no gateway integration yet: the
 * money is sent outside this API and the result is recorded with mark-processed / mark-failed.
 */
@Controller('refunds')
@AdminAccess(ADMIN_PERMISSION.REFUND_APPROVE)
export class AdminRefundsController {
  constructor(private readonly refunds: AdminRefundsService) {}

  /** ?status &orderId &page &limit — `data.refunds`. */
  @Get()
  @SuccessMessage('REFUNDS_LOADED')
  async list(@Query() query: RefundListQueryDto) {
    const { data, meta } = await this.refunds.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminRefundResource.collection(data), meta, 'refunds')
      .build();
  }

  @Get(':id')
  @SuccessMessage('REFUND_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.refunds.detail(parseId(id));
    return ResponseBuilder.success(AdminRefundResource.transform(row));
  }

  /** PENDING → PROCESSING. */
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('REFUND_APPROVED')
  async approve(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const row = await this.refunds.approve(adminContext(admin), parseId(id));
    return ResponseBuilder.success(AdminRefundResource.transform(row));
  }

  /** { gatewayRefundId?, note? } — PROCESSING → PROCESSED. */
  @Post(':id/mark-processed')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('REFUND_PROCESSED')
  async markProcessed(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: MarkRefundProcessedDto,
  ) {
    const row = await this.refunds.markProcessed(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminRefundResource.transform(row));
  }

  /** { reason } — PENDING / PROCESSING → FAILED. */
  @Post(':id/mark-failed')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('REFUND_FAILED')
  async markFailed(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: MarkRefundFailedDto,
  ) {
    const row = await this.refunds.markFailed(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminRefundResource.transform(row));
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [
    AdminOrdersController,
    AdminReturnsController,
    AdminRefundsController,
  ],
  providers: [AdminOrdersService, AdminReturnsService, AdminRefundsService],
})
export class AdminOrdersModule {}
