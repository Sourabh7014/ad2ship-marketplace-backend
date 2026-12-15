import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, ValidateIf } from 'class-validator';
import { toUpperEnumInput } from '@/common/utils/ids';
import {
  ChoiceField,
  MobileField,
  TextField,
} from '@/common/validation/fields';

/** India only for now: "+91" / "91" or omitted. The phone is stored as its 10 digits. */
export const COUNTRY_CODES = ['+91', '91'] as const;

/**
 * What an OTP is for — the `method` of POST auth/send-otp (or resend-otp) and auth/verify-otp:
 *   LOGIN       log in or sign up with `phone` (the default; no token)
 *   EMAIL       verify the email saved on the profile
 *   MOBILE      change mobile number, step 1: verify the current number
 *   NEW_MOBILE  change mobile number, step 2: verify the new `phone`, with `changeToken`
 * Every method but LOGIN needs the customer's bearer token.
 */
export const OTP_METHODS = ['LOGIN', 'EMAIL', 'MOBILE', 'NEW_MOBILE'] as const;
export type OtpMethod = (typeof OTP_METHODS)[number];

const goesToPhoneInBody = (dto: SendOtpDto) =>
  dto.method === 'LOGIN' || dto.method === 'NEW_MOBILE';

export class SendOtpDto {
  /** Any case: "login", "email", "mobile", "new_mobile". Defaults to LOGIN. */
  @ApiPropertyOptional({ enum: [...OTP_METHODS], default: 'LOGIN' })
  @Transform(({ value }) =>
    value === '' || value === null ? 'LOGIN' : toUpperEnumInput({ value }),
  )
  @IsIn([...OTP_METHODS], { message: 'Select a valid OTP method.' })
  method: OtpMethod = 'LOGIN';

  @ChoiceField(COUNTRY_CODES, 'Country code', { optional: true })
  countryCode?: string;

  /** LOGIN: the number to log in with. NEW_MOBILE: the new number. Not used by the other methods. */
  @ApiPropertyOptional({ description: 'Required for LOGIN and NEW_MOBILE.' })
  @ValidateIf(goesToPhoneInBody)
  @MobileField()
  phone!: string;

  /** NEW_MOBILE only: the token verify-otp returned for method MOBILE. */
  @ApiPropertyOptional({
    description:
      'Required only for NEW_MOBILE. Returned by MOBILE verification.',
  })
  @ValidateIf((dto: SendOtpDto) => dto.method === 'NEW_MOBILE')
  @TextField('Verification token', 2000)
  changeToken!: string;
}
