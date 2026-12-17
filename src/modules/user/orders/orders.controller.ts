import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AppError, SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { OrderPlacementService } from '@/modules/orders/order-placement.service';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';
import {
  CancelMyOrderDto,
  CustomerOrdersQueryDto,
  PlaceOrderDto,
} from './orders.dto';
import {
  MyOrderDetailResource,
  MyOrderListItemResource,
  PlacedOrderResource,
} from './orders.resource';
import { UserOrdersService } from './orders.service';

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,100}$/;

/** The shopper's orders. Every route needs the bearer token and only ever sees their own orders. */
@ApiTags('User / Orders')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('orders')
export class UserOrdersController {
  constructor(
    private readonly placement: OrderPlacementService,
    private readonly orders: UserOrdersService,
  ) {}

  /**
   * Place the order that was previewed. Everything is worked out again: if a price, the cart or
   * the delivery changed since the preview, nothing is ordered and the code says what changed.
   *
   * Idempotency-Key: make one (a UUID) when the shopper presses the button, and send the same one
   * with the same body until there is an answer. The order is then placed once, and a retry gets
   * the first answer, also after the checkout token has expired. The same key with a different
   * body is refused with IDEMPOTENCY_CONFLICT. After an error nothing was ordered: the key can be
   * used again. One checkout token places one order, whatever the key.
   */
  @ApiOperation({ summary: 'Place an order' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description:
      'One per order, 16 to 100 letters, digits, dashes or underscores, e.g. a UUID. Send the same one again when a request got no answer.',
    schema: {
      type: 'string',
      minLength: 16,
      maxLength: 100,
      example: '3f2b8c1e-5d47-4a86-9b1d-2c7e0f6a1b34',
    },
  })
  @ApiResult(PlacedOrderResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'CHECKOUT_INPUT_INVALID',
    'CART_EMPTY',
    'ADDRESS_INCOMPLETE',
    'QUANTITY_LIMIT',
    'MIN_ORDER_VALUE',
    'COUPON_NOT_APPLICABLE',
    'PAYMENT_METHOD_UNAVAILABLE',
    'ADDRESS_NOT_FOUND',
    'CART_ITEM_NOT_FOUND',
    'PRODUCT_UNAVAILABLE',
    'IDEMPOTENCY_CONFLICT',
    'CHECKOUT_EXPIRED',
    'CHECKOUT_ALREADY_USED',
    'CHECKOUT_PRICE_CHANGED',
    'CART_CHANGED',
    'DELIVERY_OPTION_CHANGED',
    'DELIVERY_UNAVAILABLE',
    'INSUFFICIENT_STOCK',
    'WAREHOUSE_CAPACITY_FULL',
    'CHECKOUT_CONFIGURATION_MISSING',
    'SERVICE_UNAVAILABLE',
  )
  @Post()
  @SuccessMessage('ORDER_PLACED')
  async place(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: PlaceOrderDto,
  ) {
    const idempotencyKey = key?.trim() ?? '';
    if (!IDEMPOTENCY_KEY.test(idempotencyKey))
      throw new AppError('IDEMPOTENCY_KEY_REQUIRED', {
        field: 'Idempotency-Key',
      });
    const order = await this.placement.place(customer.id, idempotencyKey, dto);
    return ResponseBuilder.success(PlacedOrderResource.transform(order));
  }

  /** ?status &page &limit, newest first. */
  @ApiOperation({ summary: 'List my orders' })
  @ApiResult(MyOrderListItemResource, { page: 'orders' })
  @ApiErrors('VALIDATION_FAILED')
  @Get()
  @SuccessMessage('ORDERS_LOADED')
  async list(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Query() query: CustomerOrdersQueryDto,
  ) {
    const { data, meta } = await this.orders.list(customer.id, query);
    return ResponseBuilder.asSuccess()
      .withPagination(MyOrderListItemResource.collection(data), meta, 'orders')
      .build();
  }

  @ApiOperation({ summary: 'Get one of my orders' })
  @ApiResult(MyOrderDetailResource)
  @ApiErrors('INVALID_ID', 'ORDER_NOT_FOUND')
  @Get(':id')
  @SuccessMessage('ORDER_LOADED')
  async detail(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    const order = await this.orders.detail(customer.id, parseId(id));
    return ResponseBuilder.success(MyOrderDetailResource.transform(order));
  }

  /**
   * Cancel the whole order while no package has been packed. Stock and same-day slots are given
   * back, and what was paid is refunded.
   */
  @ApiOperation({ summary: 'Cancel my order' })
  @ApiResult(MyOrderDetailResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'INVALID_ID',
    'ORDER_NOT_FOUND',
    'ORDER_NOT_CANCELLABLE',
  )
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() dto: CancelMyOrderDto,
  ) {
    const { message, data } = await this.orders.cancel(
      customer.id,
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(
      MyOrderDetailResource.transform(data),
      message,
    );
  }

  /** Cancel one package. The last open package cancels the order. */
  @ApiOperation({ summary: 'Cancel one package of my order' })
  @ApiResult(MyOrderDetailResource)
  @ApiErrors(
    'VALIDATION_FAILED',
    'INVALID_ID',
    'ORDER_NOT_FOUND',
    'FULFILLMENT_NOT_FOUND',
    'FULFILLMENT_NOT_CANCELLABLE',
  )
  @Post(':id/fulfillments/:fulfillmentId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelPart(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Param('fulfillmentId') fulfillmentId: string,
    @Body() dto: CancelMyOrderDto,
  ) {
    const { message, data } = await this.orders.cancelPart(
      customer.id,
      parseId(id),
      parseId(fulfillmentId, 'fulfillmentId'),
      dto,
    );
    return ResponseBuilder.success(
      MyOrderDetailResource.transform(data),
      message,
    );
  }
}
