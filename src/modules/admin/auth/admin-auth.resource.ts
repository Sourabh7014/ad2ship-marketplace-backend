import { ApiProperty } from '@nestjs/swagger';
import { OtpChannel } from '@prisma/client';
import { Expose } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** POST auth/send-otp — where the code went and how long it is valid. */
export class AdminOtpSentResource extends BaseResource {
  /** EMAIL or SMS. */
  @ApiProperty({ enum: OtpChannel })
  @Expose()
  channel: OtpChannel;

  /** The email address, or the mobile number as "+91 9876543210". */
  @Expose()
  destination: string;

  @Expose()
  expiresInSeconds: number;
}

/** A platform admin: the principal built by toAdminPrincipal() (also request.user). */
export class AdminProfileResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  role: string;

  @Expose()
  roles: string[];

  @Expose()
  permissions: string[];
}
