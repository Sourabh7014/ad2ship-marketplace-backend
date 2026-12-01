import { ChoiceField, MobileField } from '@/common/validation/fields';

/** India only for now: "+91" / "91" or omitted. The phone is stored as its 10 digits. */
export const COUNTRY_CODES = ['+91', '91'] as const;

export class SendOtpDto {
  @ChoiceField(COUNTRY_CODES, 'Country code', { optional: true })
  countryCode?: string;

  @MobileField()
  phone!: string;
}
