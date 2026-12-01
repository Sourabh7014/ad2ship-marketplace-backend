import {
  BooleanField,
  ChoiceField,
  CoordinateField,
  IntField,
  MobileField,
  PincodeField,
  StateCodeField,
  TextField,
  TimeField,
  WeekdaysField,
} from '@/common/validation/fields';

const SELLER_NODE_TYPES = ['SELLER_WAREHOUSE', 'SELLER_STORE'] as const;
type SellerNodeType = (typeof SELLER_NODE_TYPES)[number];

/** Create a pickup / return location. The map pin (latitude / longitude) is optional now but required for same-day. */
export class KycWarehouseDto {
  @TextField('Warehouse name', 120, { optional: true })
  warehouseName?: string;

  @TextField('Contact person', 120)
  contactPerson!: string;

  @MobileField('Contact mobile number')
  contactPhone!: string;

  @TextField('Address line 1', 200)
  addressLine1!: string;

  @TextField('Address line 2', 200, { optional: true })
  addressLine2?: string;

  @TextField('Landmark', 120, { optional: true })
  landmark?: string;

  @TextField('City', 80)
  city!: string;

  @TextField('State', 80)
  state!: string;

  @StateCodeField({ optional: true })
  stateCode?: string;

  @PincodeField()
  pincode!: string;

  @ChoiceField(['IN'], 'Country', { optional: true })
  country?: string;

  @CoordinateField('Latitude', { optional: true })
  latitude?: number;

  @CoordinateField('Longitude', { optional: true })
  longitude?: number;

  @BooleanField('Default warehouse', { optional: true })
  isDefault?: boolean;

  @BooleanField('Pickup enabled', { optional: true })
  isPickupEnabled?: boolean;

  @BooleanField('Returns enabled', { optional: true })
  isReturnEnabled?: boolean;

  @ChoiceField(SELLER_NODE_TYPES, 'Warehouse type', { optional: true })
  type?: SellerNodeType;

  @TimeField('Opening time', { optional: true })
  openTime?: string;

  @TimeField('Closing time', { optional: true })
  closeTime?: string;

  @WeekdaysField()
  weeklyOffDays?: number[];
}

/** Partial update of a warehouse. Moving a verified warehouse sends it back to verification. */
export class UpdateWarehouseDto {
  @TextField('Warehouse name', 120, { optional: true })
  warehouseName?: string;

  @TextField('Contact person', 120, { optional: true })
  contactPerson?: string;

  @MobileField('Contact mobile number', { optional: true })
  contactPhone?: string;

  @TextField('Address line 1', 200, { optional: true })
  addressLine1?: string;

  @TextField('Address line 2', 200, { optional: true })
  addressLine2?: string;

  @TextField('Landmark', 120, { optional: true })
  landmark?: string;

  @TextField('City', 80, { optional: true })
  city?: string;

  @TextField('State', 80, { optional: true })
  state?: string;

  @StateCodeField({ optional: true })
  stateCode?: string;

  @PincodeField({ optional: true })
  pincode?: string;

  @CoordinateField('Latitude', { optional: true })
  latitude?: number;

  @CoordinateField('Longitude', { optional: true })
  longitude?: number;

  @BooleanField('Default warehouse', { optional: true })
  isDefault?: boolean;

  @BooleanField('Pickup enabled', { optional: true })
  isPickupEnabled?: boolean;

  @BooleanField('Returns enabled', { optional: true })
  isReturnEnabled?: boolean;

  @TimeField('Opening time', { optional: true })
  openTime?: string;

  @TimeField('Closing time', { optional: true })
  closeTime?: string;

  @WeekdaysField()
  weeklyOffDays?: number[];
}

/** Seller asks for same-day delivery on one verified warehouse (seller must be approved). */
export class SameDayRequestDto {
  @TimeField('Order cutoff time')
  cutoff!: string;

  @IntField('Daily order capacity', { min: 1, max: 10000 })
  dailyCapacity!: number;

  @IntField('Packing time (minutes)', { optional: true, min: 15, max: 480 })
  handlingMinutes?: number;

  @CoordinateField('Latitude', { optional: true })
  latitude?: number;

  @CoordinateField('Longitude', { optional: true })
  longitude?: number;
}
