import { ApiProperty } from '@nestjs/swagger';
import {
  BusinessType,
  DeliveryType,
  GstRegistrationType,
  OnboardingEventType,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { ONBOARDING_STATUS_CODE } from '@/common/enums/legacy-status-codes';
import {
  BUSINESS_TYPE_LABEL,
  DELIVERY_TYPE_LABEL,
  GST_TYPE_LABEL,
  ONBOARDING_EVENT_LABEL,
  ONBOARDING_STATUS_LABEL,
} from '@/common/messages/labels';
import {
  AgreementResource,
  BankAccountResource,
  DocumentResource,
  GstRegistrationResource,
  MissingDocumentSchema,
  RegisteredAddressResource,
  SellerCategoryResource,
  WarehouseResource,
} from '@/modules/seller/kyc/kyc.resource';

/**
 * Admin review responses. Unlike the seller panel, admins get the onboarding status as the
 * enum value, with the label and the legacy numeric code next to it.
 */

/** `{ onboardingStatus, onboardingStatusLabel, onboardingStatusCode }` from `{ onboardingStatus }`. */
export class AdminOnboardingStatusResource extends BaseResource {
  @ApiProperty({ enum: SellerOnboardingStatus })
  @Expose()
  onboardingStatus: SellerOnboardingStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_LABEL[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatusLabel: string;

  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_CODE[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatusCode: number;
}

/** A sellers row in the review queue. */
export class AdminSellerListItemResource extends AdminOnboardingStatusResource {
  @Expose()
  id: string;

  @Expose()
  legalName: string;

  @Expose()
  displayName: string;

  @Expose()
  email: string;

  @Expose()
  phone: string;

  @ApiProperty({ enum: BusinessType, nullable: true })
  @Expose()
  businessType: BusinessType | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.businessType
      ? BUSINESS_TYPE_LABEL[obj.businessType as BusinessType]
      : null,
  )
  businessTypeLabel: string | null;

  @Expose()
  pan: string | null;

  @ApiProperty({ enum: SellerAccountStatus })
  @Expose()
  accountStatus: SellerAccountStatus;

  @Expose()
  riskLevel: string;

  @Expose()
  submittedAt: Date | null;

  @Expose()
  createdAt: Date;
}

/** The seller block of GET sellers/:id — the snapshot's seller plus its `gstType`. */
export class AdminSellerResource extends AdminSellerListItemResource {
  @Expose()
  slug: string;

  @ApiProperty({ enum: GstRegistrationType, nullable: true })
  @Expose()
  gstType: GstRegistrationType | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.gstType ? GST_TYPE_LABEL[obj.gstType as GstRegistrationType] : null,
  )
  gstTypeLabel: string | null;

  @Expose()
  approvedAt: Date | null;

  @Expose()
  decidedAt: Date | null;

  @Expose()
  decisionReason: string | null;

  @Expose()
  @Transform(({ obj }) => {
    const registered = (
      (obj.addresses ?? []) as { addressType: string }[]
    ).find((a) => a.addressType === 'REGISTERED');
    return registered ? RegisteredAddressResource.transform(registered) : null;
  })
  registeredAddress: RegisteredAddressResource | null;
}

/** The owner's seller_users row. */
export class SellerOwnerResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  @Transform(({ obj }) => obj.mobile)
  phone: string | null;
}

/** A bank account, plus other sellers using the same account (a strong fraud signal). */
export class AdminBankAccountResource extends BankAccountResource {
  @Expose()
  sameAccountUsedBySellerIds: string[];
}

export class AdminOnboardingEventResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: OnboardingEventType })
  @Expose()
  eventType: OnboardingEventType;

  @Expose()
  @Transform(
    ({ obj }) => ONBOARDING_EVENT_LABEL[obj.eventType as OnboardingEventType],
  )
  eventLabel: string;

  @ApiProperty({ enum: SellerOnboardingStatus, nullable: true })
  @Expose()
  fromStatus: SellerOnboardingStatus | null;

  @ApiProperty({ enum: SellerOnboardingStatus, nullable: true })
  @Expose()
  toStatus: SellerOnboardingStatus | null;

  @Expose()
  actorId: string | null;

  @Expose()
  reason: string | null;

  @Expose()
  metadata: unknown;

  @Expose()
  createdAt: Date;
}

export class SellerDocumentsResource extends BaseResource {
  @Expose()
  @Type(() => DocumentResource)
  current: DocumentResource[];

  @Expose()
  @Type(() => DocumentResource)
  history: DocumentResource[];
}

/** GET sellers/:id — everything a reviewer needs on one screen. */
export class AdminSellerDetailResource extends BaseResource {
  @Expose()
  @Type(() => AdminSellerResource)
  seller: AdminSellerResource;

  @Expose()
  @Type(() => SellerOwnerResource)
  owner: SellerOwnerResource | null;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'boolean' } })
  @Expose()
  checklist: Record<string, boolean>;

  @Expose()
  steps: { key: string; label: string; done: boolean }[];

  @ApiProperty({ type: [MissingDocumentSchema] })
  @Expose()
  missingDocuments: unknown[];

  @Expose()
  approvalBlockers: string[];

  @Expose()
  @Type(() => GstRegistrationResource)
  gstRegistrations: GstRegistrationResource[];

  @Expose()
  @Type(() => SellerDocumentsResource)
  documents: SellerDocumentsResource;

  @Expose()
  @Type(() => AdminBankAccountResource)
  bankAccounts: AdminBankAccountResource[];

  @Expose()
  @Type(() => WarehouseResource)
  warehouses: WarehouseResource[];

  @Expose()
  @Type(() => SellerCategoryResource)
  categories: SellerCategoryResource[];

  @Expose()
  @Type(() => AgreementResource)
  agreements: AgreementResource[];

  /** The newest 10; GET sellers/:id/events pages through all of them. */
  @Expose()
  @Type(() => AdminOnboardingEventResource)
  events: AdminOnboardingEventResource[];

  /** All events of the seller, not only the ones in `events`. */
  @Expose()
  eventCount: number;
}

/** Full account number for manual verification (every reveal is audit-logged). */
export class RevealedBankAccountResource extends BaseResource {
  @Expose()
  @Transform(({ obj }) => obj.id)
  bankAccountId: string;

  @Expose()
  accountNumber: string;

  @Expose()
  ifscCode: string;

  @Expose()
  beneficiaryName: string;
}

/** Answer of start-review / request-correction / approve / reject. */
export class AdminSellerStatusResource extends AdminOnboardingStatusResource {
  @Expose()
  sellerId: string;
}

// ------------------------------------------------------- same-day operations

export class WarehouseSellerResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  displayName: string;

  @ApiProperty({ enum: SellerOnboardingStatus })
  @Expose()
  onboardingStatus: SellerOnboardingStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_LABEL[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatusLabel: string;
}

/** A warehouse in the same-day queue, with its seller. */
export class AdminWarehouseResource extends WarehouseResource {
  @Expose()
  @Type(() => WarehouseSellerResource)
  seller: WarehouseSellerResource | null;
}

/** A node_service_areas row: one pincode a warehouse delivers to. */
export class ServiceAreaResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  pincode: string;

  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  @Expose()
  @Transform(({ obj }) => DELIVERY_TYPE_LABEL[obj.deliveryType as DeliveryType])
  deliveryTypeLabel: string;

  @Expose()
  tatHours: number;

  @Expose()
  partnerCode: string | null;

  @Expose()
  codAllowed: boolean;

  /** Rupees; null when it was not given. */
  @Expose()
  fulfillmentCost: number | null;

  @Expose()
  isActive: boolean;
}

/** PUT warehouses/:id/service-areas — how many pincodes were saved. */
export class ServiceAreaSummaryResource extends BaseResource {
  @Expose()
  warehouseId: string;

  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  @Expose()
  pincodes: number;
}
