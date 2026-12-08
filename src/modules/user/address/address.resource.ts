import { AddressLabel } from '@prisma/client';
import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** A customer_addresses row. */
export class AddressResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  customerId: string;

  /** Old name for customerId, kept for existing app builds. */
  @Expose()
  @Transform(({ obj }) => obj.customerId)
  userId: string;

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
