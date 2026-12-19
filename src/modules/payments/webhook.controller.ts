import {
  Controller,
  Headers,
  HttpCode,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { SuccessMessage } from '@/common/messages/app-error';
import { ApiErrors, ApiResult } from '@/common/swagger/api-result';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { PaymentService } from './payment.service';

@ApiTags('Payment webhooks')
@Controller('webhooks/payments')
export class PaymentWebhookController {
  constructor(private readonly payments: PaymentService) {}

  @ApiOperation({ summary: 'Receive a signed Razorpay test webhook' })
  @ApiHeader({ name: 'x-razorpay-signature', required: true })
  @ApiBody({ schema: { type: 'object', additionalProperties: true } })
  @ApiResult(null)
  @ApiErrors(
    'PAYMENT_SIGNATURE_INVALID',
    'PAYMENT_VERIFICATION_FAILED',
    'PAYMENT_UNAVAILABLE',
  )
  @Post('razorpay')
  @HttpCode(200)
  @SuccessMessage('PAYMENT_WEBHOOK')
  async razorpay(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string,
  ) {
    await this.payments.webhook('RAZORPAY', req.rawBody, signature);
    return ResponseBuilder.success(null);
  }

  @ApiOperation({ summary: 'Receive a signed Cashfree sandbox webhook' })
  @ApiHeader({ name: 'x-webhook-timestamp', required: true })
  @ApiHeader({ name: 'x-webhook-signature', required: true })
  @ApiBody({ schema: { type: 'object', additionalProperties: true } })
  @ApiResult(null)
  @ApiErrors(
    'PAYMENT_SIGNATURE_INVALID',
    'PAYMENT_VERIFICATION_FAILED',
    'PAYMENT_UNAVAILABLE',
  )
  @Post('cashfree')
  @HttpCode(200)
  @SuccessMessage('PAYMENT_WEBHOOK')
  async cashfree(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-webhook-timestamp') timestamp: string,
  ) {
    await this.payments.webhook('CASHFREE', req.rawBody, signature, timestamp);
    return ResponseBuilder.success(null);
  }
}
