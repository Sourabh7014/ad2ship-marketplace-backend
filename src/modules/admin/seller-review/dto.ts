import {
  DeliveryType,
  SameDayStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import {
  BooleanField,
  ChoiceField,
  CodeField,
  DecimalField,
  EnumField,
  IntField,
  PincodeListField,
  TextField,
  TimeField,
} from '@/common/validation/fields';

export class ListSellersQueryDto {
  @EnumField(SellerOnboardingStatus, 'Onboarding status', { optional: true })
  onboardingStatus?: SellerOnboardingStatus;

  /** ACTIVE, SUSPENDED or BLOCKED. */
  @EnumField(SellerAccountStatus, 'Account status', { optional: true })
  accountStatus?: SellerAccountStatus;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** ?page &limit (10 when not given) */
export class SellerEventsQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** Verify / reject one document, bank account or GST registration. A rejection needs a reason the seller will see. */
export class VerificationDecisionDto {
  @ChoiceField(['VERIFIED', 'REJECTED'], 'Decision')
  status!: 'VERIFIED' | 'REJECTED';

  @TextField('Reason', 500, { optional: true })
  reason?: string;

  /** Bank only: account holder name returned by penny-drop or seen on the cheque. */
  @TextField('Name as per bank', 200, { optional: true })
  nameAtBank?: string;

  /** GST only: legal name as shown on the GST portal. */
  @TextField('Legal name as per GST', 200, { optional: true })
  legalNameAsPerGst?: string;
}

export class CategoryDecisionDto {
  @ChoiceField(['APPROVED', 'REJECTED'], 'Decision')
  status!: 'APPROVED' | 'REJECTED';

  @TextField('Reason', 500, { optional: true })
  reason?: string;
}

export class ReasonDto {
  @TextField('Reason', 1000)
  reason!: string;
}

export class OptionalReasonDto {
  @TextField('Note', 1000, { optional: true })
  reason?: string;
}

export class ListWarehousesQueryDto {
  @EnumField(SameDayStatus, 'Same-day status', { optional: true })
  sameDayStatus?: SameDayStatus;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class SameDayDecisionDto {
  @ChoiceField(['APPROVE', 'REJECT', 'SUSPEND'], 'Decision')
  decision!: 'APPROVE' | 'REJECT' | 'SUSPEND';

  @TimeField('Order cutoff time', { optional: true })
  cutoff?: string;

  @IntField('Daily order capacity', { optional: true, min: 1, max: 10000 })
  dailyCapacity?: number;

  @IntField('Packing time (minutes)', { optional: true, min: 15, max: 480 })
  handlingMinutes?: number;

  @TextField('Reason', 500, { optional: true })
  reason?: string;
}

/** Replace the full pincode list a warehouse serves for one delivery type. */
export class ServiceAreasDto {
  @EnumField(DeliveryType, 'Delivery type')
  deliveryType!: DeliveryType;

  @IntField('Delivery time (hours)', { min: 1, max: 240 })
  tatHours!: number;

  @CodeField('Delivery partner code', 40, { optional: true })
  partnerCode?: string;

  @BooleanField('Cash on delivery', { optional: true })
  codAllowed?: boolean;

  /**
   * What a shipment costs Ad2Ship here, in rupees. Never shown to shoppers: checkout uses it to
   * choose between warehouses that deliver equally fast. Left out = not known.
   */
  @DecimalField('Shipment cost', { optional: true, min: 0, max: 100000 })
  fulfillmentCost?: number;

  @PincodeListField(5000)
  pincodes!: string[];
}
