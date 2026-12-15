import { ApiProperty } from '@nestjs/swagger';
import { AddressLabel } from '@prisma/client';
import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** A user_addresses row. */
export class AddressResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  userId: string;

  /** Same as userId, kept for app builds that read customerId. */
  @Expose()
  @Transform(({ obj }) => obj.userId)
  customerId: string;

  @Expose()
  name: string;

  @Expose()
  phone: string;

  @Expose()
  pincode: string;

  @Expose()
  addressLine1: string;

  @Expose()
  addressLine2: string | null;

  @Expose()
  landmark: string | null;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  stateCode: string | null;

  @Expose()
  country: string;

  @ApiProperty({ enum: AddressLabel })
  @Expose()
  @Transform(({ obj }) => obj.label)
  addressType: AddressLabel;

  @Expose()
  latitude: number | null;

  @Expose()
  longitude: number | null;

  @Expose()
  isDefault: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}
