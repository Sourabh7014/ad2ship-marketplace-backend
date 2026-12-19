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
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { OrdersModule } from '@/modules/orders/orders.module';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import {
  CancelOrderDto,
  CreateRefundDto,
  DeliveryDemoDto,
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
import { PaymentService } from '@/modules/payments/payment.service';
import { GatewayRefundService } from '@/modules/payments/refund.service';
import { PaymentStatusResource } from '@/modules/payments/payment.resource';

/** Customer orders. Every route needs order.manage. */
@ApiTags('Admin / Orders')
@Controller('orders')
@AdminAccess(ADMIN_PERMISSION.ORDER_MANAGE)
export class AdminOrdersController {
  constructor(
    private readonly orders: AdminOrdersService,
    private readonly payments: PaymentService,
  ) {}

  @ApiOperation({
    summary: 'Reconcile sandbox attempts against provider records',
  })
  @ApiResult(PaymentStatusResource)
  @Post(':id/payments/reconcile')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('PAYMENT_LOADED')
  async reconcile(@Param('id') id: string) {
    return ResponseBuilder.success(await this.payments.reconcile(parseId(id)));
  }

  /** ?status &paymentStatus &paymentMethod &userId &sellerId &from &to &q &page &limit — `data.orders`. */
  @ApiOperation({ summary: 'Find orders' })
  @ApiResult(AdminOrderListItemResource, { page: 'orders' })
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

  @ApiOperation({ summary: 'Get order details and payment totals' })
  @ApiResult(AdminOrderDetailResource)
  @Get(':id')
  @SuccessMessage('ORDER_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.orders.detail(parseId(id));
    return ResponseBuilder.success(AdminOrderDetailResource.transform(row));
  }

  @ApiOperation({
    summary: 'Simulate the next courier scan in local development',
  })
  @ApiResult(AdminOrderDetailResource)
  @ApiErrors(
    'FORBIDDEN',
    'ORDER_NOT_FOUND',
    'FULFILLMENT_NOT_FOUND',
    'STATUS_CHANGED',
    'DEMO_COD_MISMATCH',
  )
  @Post(':id/fulfillments/:fulfillmentId/delivery-demo')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('DELIVERY_DEMO_UPDATED')
  async deliveryDemo(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Param('fulfillmentId') fulfillmentId: string,
    @Body() dto: DeliveryDemoDto,
  ) {
    const order = await this.orders.deliveryDemo(
      adminContext(admin),
      parseId(id),
      parseId(fulfillmentId, 'fulfillmentId'),
      dto,
    );
    return ResponseBuilder.success(AdminOrderDetailResource.transform(order));
  }

  /** { reason } — the whole order; a PENDING refund is raised for what was paid. */
  @ApiOperation({ summary: 'Cancel an order' })
  @ApiResult(AdminOrderDetailResource)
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
  @ApiOperation({ summary: 'Cancel one fulfilment' })
  @ApiResult(AdminOrderDetailResource)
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
  @ApiOperation({ summary: 'Request a manual refund' })
  @ApiResult(AdminRefundSummaryResource)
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
  @ApiOperation({ summary: 'Add a note to the timeline' })
  @ApiResult(AdminOrderDetailResource)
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
@ApiTags('Admin / Returns')
@Controller('returns')
@AdminAccess(ADMIN_PERMISSION.ORDER_MANAGE)
export class AdminReturnsController {
  constructor(private readonly returns: AdminReturnsService) {}

  /** ?status &type &sellerId &userId &q &page &limit — `data.returns`. */
  @ApiOperation({ summary: 'List returns and exchanges' })
  @ApiResult(AdminReturnResource, { page: 'returns' })
  @Get()
  @SuccessMessage('RETURNS_LOADED')
  async list(@Query() query: ReturnListQueryDto) {
    const { data, meta } = await this.returns.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminReturnResource.collection(data), meta, 'returns')
      .build();
  }

  @ApiOperation({ summary: 'Get return details' })
  @ApiResult(AdminReturnResource)
  @Get(':id')
  @SuccessMessage('RETURN_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.returns.detail(parseId(id));
    return ResponseBuilder.success(AdminReturnResource.transform(row));
  }

  /** { status: APPROVED | REJECTED, reason? } */
  @ApiOperation({ summary: 'Approve or reject a return' })
  @ApiResult(AdminReturnResource)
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
  @ApiOperation({ summary: 'Record a quality check' })
  @ApiResult(AdminReturnResource)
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
  @ApiOperation({ summary: 'Cancel a return before pickup' })
  @ApiResult(AdminReturnResource)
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
 * Refund approval. Every route needs refund.approve.
 */
@ApiTags('Admin / Refunds')
@Controller('refunds')
@AdminAccess(ADMIN_PERMISSION.REFUND_APPROVE)
export class AdminRefundsController {
  constructor(
    private readonly refunds: AdminRefundsService,
    private readonly gateway: GatewayRefundService,
  ) {}

  @ApiOperation({
    summary: 'Submit or synchronize an approved sandbox source refund',
  })
  @ApiResult(AdminRefundResource)
  @Post(':id/sync')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('REFUND_LOADED')
  async sync(@Param('id') id: string) {
    await this.gateway.sync(parseId(id));
    return ResponseBuilder.success(
      AdminRefundResource.transform(await this.refunds.detail(parseId(id))),
    );
  }

  /** ?status &orderId &page &limit — `data.refunds`. */
  @ApiOperation({ summary: 'List refunds' })
  @ApiResult(AdminRefundResource, { page: 'refunds' })
  @Get()
  @SuccessMessage('REFUNDS_LOADED')
  async list(@Query() query: RefundListQueryDto) {
    const { data, meta } = await this.refunds.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminRefundResource.collection(data), meta, 'refunds')
      .build();
  }

  @ApiOperation({ summary: 'Get refund details' })
  @ApiResult(AdminRefundResource)
  @Get(':id')
  @SuccessMessage('REFUND_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.refunds.detail(parseId(id));
    return ResponseBuilder.success(AdminRefundResource.transform(row));
  }

  /** PENDING → PROCESSING. */
  @ApiOperation({ summary: 'Approve a pending refund' })
  @ApiResult(AdminRefundResource)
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
  @ApiOperation({ summary: 'Record a completed refund' })
  @ApiResult(AdminRefundResource)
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
  @ApiOperation({ summary: 'Record a failed refund' })
  @ApiResult(AdminRefundResource)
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
  imports: [AdminAuthModule, AdminAuditModule, OrdersModule],
  controllers: [
    AdminOrdersController,
    AdminReturnsController,
    AdminRefundsController,
  ],
  providers: [AdminOrdersService, AdminReturnsService, AdminRefundsService],
})
export class AdminOrdersModule {}
