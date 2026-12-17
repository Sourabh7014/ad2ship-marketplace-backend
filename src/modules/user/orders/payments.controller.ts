import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { PaymentService } from '@/modules/payments/payment.service';
import {
  PaymentSessionResource,
  PaymentStatusResource,
  VerifyPaymentDto,
} from '@/modules/payments/payment.resource';
import { UserJwtAuthGuard } from '../auth/guards/user-jwt-auth.guard';

@ApiTags('User / Order payments')
@ApiBearerAuth('user')
@UseGuards(UserJwtAuthGuard)
@Controller('orders/:id/payments')
export class OrderPaymentsController {
  constructor(private readonly payments: PaymentService) {}

  @ApiOperation({ summary: 'Start or resume hosted sandbox checkout' })
  @ApiResult(PaymentSessionResource)
  @ApiErrors(
    'ORDER_NOT_FOUND',
    'PAYMENT_NOT_OPEN',
    'PAYMENT_UNAVAILABLE',
    'PAYMENT_IN_PROGRESS',
  )
  @Post('initiate')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @SuccessMessage('PAYMENT_LOADED')
  async initiate(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.payments.start(parseId(id), customer.id),
    );
  }

  @ApiOperation({
    summary:
      'Recheck payment before resuming checkout or retrying a failed attempt',
  })
  @ApiResult(PaymentSessionResource)
  @ApiErrors(
    'ORDER_NOT_FOUND',
    'PAYMENT_NOT_OPEN',
    'PAYMENT_UNAVAILABLE',
    'PAYMENT_IN_PROGRESS',
  )
  @Post('retry')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @SuccessMessage('PAYMENT_LOADED')
  async retry(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.payments.start(parseId(id), customer.id, true),
    );
  }

  @ApiOperation({ summary: 'Verify hosted checkout against the provider' })
  @ApiResult(PaymentStatusResource)
  @ApiErrors(
    'ORDER_NOT_FOUND',
    'PAYMENT_SIGNATURE_INVALID',
    'PAYMENT_VERIFICATION_FAILED',
    'PAYMENT_UNAVAILABLE',
  )
  @Post('verify')
  @HttpCode(200)
  @SuccessMessage('PAYMENT_LOADED')
  async verify(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
    @Body() proof: VerifyPaymentDto,
  ) {
    return ResponseBuilder.success(
      await this.payments.verify(parseId(id), customer.id, proof),
    );
  }

  @ApiOperation({ summary: 'Read current order and payment attempt statuses' })
  @ApiResult(PaymentStatusResource)
  @ApiErrors('ORDER_NOT_FOUND', 'PAYMENT_NOT_OPEN')
  @Get()
  @Header('Cache-Control', 'no-store')
  @SuccessMessage('PAYMENT_LOADED')
  async status(
    @CurrentUser() customer: AuthenticatedCustomer,
    @Param('id') id: string,
  ) {
    return ResponseBuilder.success(
      await this.payments.status(parseId(id), customer.id),
    );
  }
}
