import { ApiHideProperty } from '@nestjs/swagger';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CUSTOMER_COUNTRY_CODE, CustomerResource } from '../customer.resource';

/** POST auth/send-otp (and resend-otp) for an SMS code: methods LOGIN, MOBILE and NEW_MOBILE. */
export class OtpSentResource extends BaseResource {
  @Expose()
  @Transform(() => CUSTOMER_COUNTRY_CODE)
  countryCode: string;

  @Expose()
  phone: string;

  /** Country code + number, e.g. +919876543210. */
  @Expose()
  @Transform(({ obj }) => `${CUSTOMER_COUNTRY_CODE}${obj.phone}`)
  fullPhone: string;

  /** LOGIN only. */
  @Expose()
  isNewUser?: boolean;

  @Expose()
  expiresInSeconds: number;

  /** Development only, so app / web developers can log in without SMS. */
  @ApiHideProperty()
  @Expose()
  otp?: string;
}

/** POST auth/send-otp with method EMAIL. */
export class EmailOtpSentResource extends BaseResource {
  @Expose()
  email: string;

  @Expose()
  expiresInSeconds: number;
}

/** `data` of POST auth/verify-otp with method LOGIN (the token is also sent as `auth_token`). */
export class OtpLoginResource extends BaseResource {
  @Expose()
  @Transform(() => CUSTOMER_COUNTRY_CODE)
  countryCode: string;

  @Expose()
  isNewUser: boolean;

  @Expose()
  token: string;

  @Expose()
  @Type(() => CustomerResource)
  user: CustomerResource;
}

/** POST auth/verify-otp with method MOBILE — send `changeToken` with method NEW_MOBILE. */
export class MobileChangeTokenResource extends BaseResource {
  @Expose()
  changeToken: string;

  @Expose()
  expiresInSeconds: number;
}
