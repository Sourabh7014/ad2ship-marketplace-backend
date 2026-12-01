import { BusinessType } from '@prisma/client';
import {
  CodeField,
  EmailField,
  EnumField,
  MobileField,
  NestedField,
  PanField,
  PincodeField,
  TextField,
} from '@/common/validation/fields';

export class RegisteredAddressDto {
  @TextField('Address line 1', 200)
  addressLine1!: string;

  @TextField('Address line 2', 200, { optional: true })
  addressLine2?: string;

  @TextField('City', 80)
  city!: string;

  @TextField('State', 80)
  state!: string;

  @PincodeField()
  pincode!: string;
}

export class KycProfileDto {
  @TextField('Legal business name', 200)
  legalName!: string;

  @TextField('Display name', 120)
  displayName!: string;

  @EmailField('Business email')
  email!: string;

  @MobileField('Business mobile number')
  phone!: string;

  /** INDIVIDUAL, PROPRIETORSHIP, PARTNERSHIP, LLP, PRIVATE_LIMITED, PUBLIC_LIMITED, HUF, TRUST_SOCIETY (any case). */
  @EnumField(BusinessType, 'Business type', { optional: true })
  businessType?: BusinessType;

  @PanField({ optional: true })
  panNumber?: string;

  /** Legacy single-GSTIN field: creates a REGULAR GST registration. Prefer POST /seller-api/kyc/gst-registrations. */
  @CodeField('GSTIN', 20, { optional: true })
  gstin?: string;

  @NestedField(() => RegisteredAddressDto, 'Registered address', {
    optional: true,
  })
  registeredAddress?: RegisteredAddressDto;
}
