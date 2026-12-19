import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  OrderStatus,
  PaymentAttemptStatus,
  PaymentGateway,
  PaymentStatus,
} from '@prisma/client';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class PaymentSessionResource {
  @ApiProperty() orderId: string;
  @ApiProperty() attemptId: string;
  @ApiProperty({ enum: PaymentGateway }) gateway: PaymentGateway;
  @ApiProperty() gatewayOrderId: string;
  @ApiProperty({ description: 'Server-calculated amount in paise.' })
  amountPaise: number;
  @ApiProperty({ enum: ['INR'] }) currency: string;
  @ApiProperty() expiresAt: Date;
  @ApiPropertyOptional({ description: 'Public Razorpay test key ID.' })
  keyId?: string;
  @ApiPropertyOptional({
    description: 'Cashfree sandbox checkout session. Do not log.',
  })
  paymentSessionId?: string;
}

export class PaymentAttemptResource {
  @ApiProperty() id: string;
  @ApiProperty({ enum: PaymentGateway }) gateway: PaymentGateway;
  @ApiProperty() amountPaise: number;
  @ApiProperty({ enum: PaymentAttemptStatus }) status: PaymentAttemptStatus;
  @ApiProperty({
    description: 'Duplicate capture, tracked separately for refund.',
  })
  excess: boolean;
}

export class PaymentStatusResource {
  @ApiProperty() orderId: string;
  @ApiProperty({ enum: OrderStatus }) status: OrderStatus;
  @ApiProperty({ enum: PaymentStatus }) paymentStatus: PaymentStatus;
  @ApiProperty({ type: Date, nullable: true })
  reservationExpiresAt: Date | null;
  @ApiProperty({ type: [PaymentAttemptResource] })
  attempts: PaymentAttemptResource[];
}

export class VerifyPaymentDto {
  @ApiProperty({ description: 'Local attempt ID from initiation.' })
  @IsUUID()
  attemptId: string;

  @ApiPropertyOptional({
    description: 'Required for Razorpay only. razorpay_payment_id',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  paymentId?: string;

  @ApiPropertyOptional({
    description: 'Required for Razorpay only. razorpay_signature',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  signature?: string;
}
