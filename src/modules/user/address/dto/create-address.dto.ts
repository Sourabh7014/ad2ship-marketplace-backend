import { ApiPropertyOptional } from '@nestjs/swagger';
import { AddressLabel } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import {
  ChoiceField,
  CoordinateField,
  EnumField,
  IdField,
  MobileField,
  PincodeField,
  TextField,
} from '@/common/validation/fields';

/** multipart/form-data sends "true" / "1" as text. */
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === '1' || value === 1
    ? true
    : value === 'false' || value === '0' || value === 0
      ? false
      : value;

/** Lengths match the user_addresses columns. */
export class CreateAddressDto {
  @TextField('Receiver name', 120, { min: 2 })
  name!: string;

  @MobileField()
  phone!: string;

  @PincodeField()
  pincode!: string;

  @TextField('Flat, house no., building', 200, { min: 3 })
  addressLine1!: string;

  @TextField('Area, street', 200, { optional: true })
  addressLine2?: string;

  @TextField('Landmark', 120, { optional: true })
  landmark?: string;

  @TextField('City / district', 80, { min: 2 })
  city!: string;

  @TextField('State', 80, { min: 2 })
  state!: string;

  /** India only for now. */
  @ChoiceField(['IN', 'INDIA'], 'Country', { optional: true })
  country?: string;

  @EnumField(AddressLabel, 'Address type', { optional: true })
  addressType?: AddressLabel;

  /** Optional pin location — needed later to book a same-day rider. */
  @CoordinateField('Latitude', { optional: true })
  latitude?: number;

  @CoordinateField('Longitude', { optional: true })
  longitude?: number;

  @ApiPropertyOptional({ type: Boolean })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'Default address must be true or false.' })
  isDefault?: boolean;
}

/** Same fields as CreateAddressDto, all optional — send only what changes. */
export class UpdateAddressDto {
  @TextField('Receiver name', 120, { optional: true, min: 2 })
  name?: string;

  @MobileField('Mobile number', { optional: true })
  phone?: string;

  @PincodeField({ optional: true })
  pincode?: string;

  @TextField('Flat, house no., building', 200, { optional: true, min: 3 })
  addressLine1?: string;

  @TextField('Area, street', 200, { optional: true })
  addressLine2?: string;

  @TextField('Landmark', 120, { optional: true })
  landmark?: string;

  @TextField('City / district', 80, { optional: true, min: 2 })
  city?: string;

  @TextField('State', 80, { optional: true, min: 2 })
  state?: string;

  @ChoiceField(['IN', 'INDIA'], 'Country', { optional: true })
  country?: string;

  @EnumField(AddressLabel, 'Address type', { optional: true })
  addressType?: AddressLabel;

  @CoordinateField('Latitude', { optional: true })
  latitude?: number;

  @CoordinateField('Longitude', { optional: true })
  longitude?: number;

  @ApiPropertyOptional({ type: Boolean })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'Default address must be true or false.' })
  isDefault?: boolean;
}

/** Body for the POST delete / default routes: { "id": 1 } or { "addressId": 1 }. */
export class AddressRefDto {
  @IdField('Address', { optional: true })
  id?: string;

  @IdField('Address', { optional: true })
  addressId?: string;
}
