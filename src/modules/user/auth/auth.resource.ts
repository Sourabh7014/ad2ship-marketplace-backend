import { Expose, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CustomerResource } from '../customer.resource';

/** POST auth/send-otp and auth/resend-otp. */
export class OtpSentResource extends BaseResource {
  @Expose()
  countryCode: string;

  @Expose()
  phone: string;

  @Expose()
  fullPhone: string;

  @Expose()
  isNewUser: boolean;

  @Expose()
  expiresInSeconds: number;

  /** Development only, so app / web developers can log in without SMS. */
  @Expose()
  otp?: string;
}

/** `data` of POST auth/verify-otp (the token is also sent as `auth_token`). */
export class OtpLoginResource extends BaseResource {
  @Expose()
  countryCode: string;

  @Expose()
  isNewUser: boolean;

  @Expose()
  token: string;

  @Expose()
  @Type(() => CustomerResource)
  user: CustomerResource;
}
