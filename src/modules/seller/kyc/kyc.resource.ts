import { ApiProperty } from '@nestjs/swagger';
import {
  ApprovalStatus,
  BankAccountType,
  BusinessType,
  DocumentType,
  GstRegistrationType,
  NodeStatus,
  NodeType,
  SameDayStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
  VerificationStatus,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  ONBOARDING_STATUS_CODE,
  sellerStatusCode,
} from '@/common/enums/legacy-status-codes';
import {
  APPROVAL_STATUS_LABEL,
  BANK_ACCOUNT_TYPE_LABEL,
  BUSINESS_TYPE_LABEL,
  DOCUMENT_TYPE_LABEL,
  GST_TYPE_LABEL,
  NODE_STATUS_LABEL,
  NODE_TYPE_LABEL,
  ONBOARDING_STATUS_LABEL,
  SAME_DAY_STATUS_LABEL,
  VERIFICATION_STATUS_LABEL,
} from '@/common/messages/labels';
import { stateName as stateNameOf } from '@/common/utils/india';
import {
  type MissingDocument,
  SELLER_EDITABLE_STATUSES,
} from './onboarding-snapshot';

/**
 * Seller onboarding responses. The building blocks (GST, documents, bank account,
 * warehouse, categories, agreement) are shared with the admin review API.
 * Every enum goes out with a readable *Label next to it.
 */

// ---------------------------------------------------------------- building blocks

export class GstRegistrationResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: GstRegistrationType })
  @Expose()
  type: GstRegistrationType;

  @Expose()
  @Transform(({ obj }) => GST_TYPE_LABEL[obj.type as GstRegistrationType])
  typeLabel: string;

  @Expose()
  gstin: string | null;

  @Expose()
  enrolmentId: string | null;

  @Expose()
  stateCode: string;

  @Expose()
  @Transform(({ obj }) => stateNameOf(obj.stateCode))
  stateName: string | null;

  @Expose()
  legalNameAsPerGst: string | null;

  @Expose()
  tradeName: string | null;

  @ApiProperty({ enum: VerificationStatus })
  @Expose()
  verificationStatus: VerificationStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      VERIFICATION_STATUS_LABEL[obj.verificationStatus as VerificationStatus],
  )
  verificationStatusLabel: string;

  @Expose()
  rejectionReason: string | null;

  @Expose()
  verifiedAt: Date | null;
}

export class DocumentResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: DocumentType })
  @Expose()
  documentType: DocumentType;

  @Expose()
  @Transform(({ obj }) => DOCUMENT_TYPE_LABEL[obj.documentType as DocumentType])
  documentTypeLabel: string;

  @Expose()
  documentNumber: string | null;

  @Expose()
  fileKey: string;

  @Expose()
  fileMime: string | null;

  @Expose()
  fileSizeBytes: number | null;

  @Expose()
  gstRegistrationId: string | null;

  @Expose()
  brandId: string | null;

  @Expose()
  version: number;

  @Expose()
  isCurrent: boolean;

  @ApiProperty({ enum: VerificationStatus })
  @Expose()
  verificationStatus: VerificationStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      VERIFICATION_STATUS_LABEL[obj.verificationStatus as VerificationStatus],
  )
  verificationStatusLabel: string;

  @Expose()
  rejectionReason: string | null;

  @Expose()
  expiryDate: Date | null;

  @Expose()
  reviewedAt: Date | null;

  @Expose()
  createdAt: Date;
}

/** `{ id, documentType }` — what withdrawing a document answers with. */
export class DocumentRefResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: DocumentType })
  @Expose()
  documentType: DocumentType;
}

/** A file stored by documents/upload; its fileKey is then sent to POST documents. */
export class StoredFileResource extends BaseResource {
  @Expose()
  fileKey: string;

  @Expose()
  fileMime: string;

  @Expose()
  fileSizeBytes: number;
}

/** Only the last 4 digits ever leave the API (admins reveal the full number separately). */
export class BankAccountResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  beneficiaryName: string;

  @Expose()
  bankName: string;

  @Expose()
  @Transform(({ obj }) => `XXXXXX${obj.accountNumberLast4}`)
  accountNumberMasked: string;

  @ApiProperty({ enum: BankAccountType })
  @Expose()
  accountType: BankAccountType;

  @Expose()
  @Transform(
    ({ obj }) => BANK_ACCOUNT_TYPE_LABEL[obj.accountType as BankAccountType],
  )
  accountTypeLabel: string;

  @Expose()
  ifscCode: string;

  @ApiProperty({ enum: VerificationStatus })
  @Expose()
  verificationStatus: VerificationStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      VERIFICATION_STATUS_LABEL[obj.verificationStatus as VerificationStatus],
  )
  verificationStatusLabel: string;

  @Expose()
  rejectionReason: string | null;

  @Expose()
  isPrimary: boolean;

  @Expose()
  payoutsEnabledFrom: Date | null;

  @Expose()
  nameAtBank: string | null;

  @Expose()
  nameMatchScore: number | null;

  @Expose()
  verifiedAt: Date | null;

  @Expose()
  supersededAt: Date | null;

  @Expose()
  createdAt: Date;
}

/** The same-day program fields of a warehouse row, grouped. */
export class WarehouseSameDayResource extends BaseResource {
  @ApiProperty({ enum: SameDayStatus })
  @Expose()
  @Transform(({ obj }) => obj.sameDayStatus)
  status: SameDayStatus;

  @Expose()
  @Transform(
    ({ obj }) => SAME_DAY_STATUS_LABEL[obj.sameDayStatus as SameDayStatus],
  )
  statusLabel: string;

  @Expose()
  @Transform(({ obj }) => obj.sameDayCutoff)
  cutoff: string | null;

  @Expose()
  @Transform(({ obj }) => obj.sameDayHandlingMinutes)
  handlingMinutes: number;

  @Expose()
  @Transform(({ obj }) => obj.sameDayDailyCapacity)
  dailyCapacity: number | null;

  @Expose()
  @Transform(({ obj }) => obj.sameDayDecisionReason)
  decisionReason: string | null;
}

export class WarehouseResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  @Transform(({ obj }) => obj.name)
  warehouseName: string;

  @ApiProperty({ enum: NodeType })
  @Expose()
  type: NodeType;

  @Expose()
  @Transform(({ obj }) => NODE_TYPE_LABEL[obj.type as NodeType])
  typeLabel: string;

  @ApiProperty({ enum: NodeStatus })
  @Expose()
  status: NodeStatus;

  @Expose()
  @Transform(({ obj }) => NODE_STATUS_LABEL[obj.status as NodeStatus])
  statusLabel: string;

  @Expose()
  @Transform(({ obj }) => obj.contactName)
  contactPerson: string;

  @Expose()
  contactPhone: string;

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
  pincode: string;

  @Expose()
  country: string;

  @Expose()
  latitude: number | null;

  @Expose()
  longitude: number | null;

  @Expose()
  isDefault: boolean;

  @Expose()
  isPickupEnabled: boolean;

  @Expose()
  isReturnEnabled: boolean;

  @Expose()
  openTime: string;

  @Expose()
  closeTime: string;

  @Expose()
  weeklyOffDays: number[];

  @Expose()
  handlingDays: number;

  @Expose()
  gstRegistrationId: string | null;

  @Expose()
  @Transform(({ obj }) => WarehouseSameDayResource.transform(obj))
  sameDay: WarehouseSameDayResource;
}

/** A seller_categories row with its category. */
export class SellerCategoryResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  categoryId: string;

  @Expose()
  @Transform(({ obj }) => obj.category.name)
  name: string;

  @Expose()
  @Transform(({ obj }) => obj.category.slug)
  slug: string;

  @Expose()
  @Transform(({ obj }) => obj.category.level)
  level: string;

  @ApiProperty({ enum: ApprovalStatus })
  @Expose()
  approvalStatus: ApprovalStatus;

  @Expose()
  @Transform(
    ({ obj }) => APPROVAL_STATUS_LABEL[obj.approvalStatus as ApprovalStatus],
  )
  approvalStatusLabel: string;

  @Expose()
  decisionReason: string | null;
}

export class AgreementResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  agreementVersion: string;

  @Expose()
  acceptedAt: Date;

  @Expose()
  acceptedById: string;
}

/** A seller_addresses row (the registered business address). */
export class RegisteredAddressResource extends BaseResource {
  @Expose()
  addressLine1: string;

  @Expose()
  addressLine2: string | null;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  pincode: string;
}

// ------------------------------------------------------------------ seller KYC

/** Legacy numeric onboarding code (1–6) + machine key + label, from `{ onboardingStatus }`. */
export class OnboardingStatusResource extends BaseResource {
  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_CODE[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatus: number;

  @ApiProperty({ enum: SellerOnboardingStatus })
  @Expose()
  @Transform(({ obj }) => obj.onboardingStatus)
  onboardingStatusKey: SellerOnboardingStatus;

  @Expose()
  @Transform(
    ({ obj }) =>
      ONBOARDING_STATUS_LABEL[obj.onboardingStatus as SellerOnboardingStatus],
  )
  onboardingStatusLabel: string;
}

/** POST kyc/profile — the seller row, plus the GSTIN sent with the form. */
export class KycProfileResource extends OnboardingStatusResource {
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
  @Transform(({ obj }) => obj.pan)
  panNumber: string | null;

  @Expose()
  gstin: string | null;

  @Expose()
  onboardingFee: number;
}

/** A category the seller can ask to sell in; masters carry their sub-categories. */
export class CategoryOptionResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  @Expose()
  @Type(() => CategoryOptionResource)
  children?: CategoryOptionResource[];
}

export class AgreementVersionResource extends BaseResource {
  @Expose()
  agreementVersion: string;
}

/** One row of the kyc_document_requirements matrix. */
export class DocumentRequirementResource extends BaseResource {
  @ApiProperty({ enum: DocumentType })
  @Expose()
  documentType: DocumentType;

  @Expose()
  @Transform(({ obj }) => DOCUMENT_TYPE_LABEL[obj.documentType as DocumentType])
  label: string;

  @Expose()
  isMandatory: boolean;

  @Expose()
  perGstRegistration: boolean;

  @Expose()
  note: string | null;
}

/** GET kyc/requirements — `{ businessType, gstType, documents, note? }`. */
export class KycRequirementsResource extends BaseResource {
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

  @ApiProperty({ enum: GstRegistrationType, nullable: true })
  @Expose()
  gstType: GstRegistrationType | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.gstType ? GST_TYPE_LABEL[obj.gstType as GstRegistrationType] : null,
  )
  gstTypeLabel: string | null;

  @Expose()
  @Type(() => DocumentRequirementResource)
  documents: DocumentRequirementResource[];

  /** Only when the documents cannot be listed yet. */
  @Expose()
  note?: string;
}

/** The profile block of GET kyc/status, from the onboarding snapshot's seller. */
export class KycStatusProfileResource extends BaseResource {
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
  @Transform(({ obj }) => obj.sellerCategories?.[0]?.category.name ?? null)
  category: string | null;

  @Expose()
  @Transform(({ obj }) => obj.pan ?? '')
  panNumber: string;

  @Expose()
  @Transform(
    ({ obj }) =>
      (obj.gstRegistrations as { gstin: string | null }[]).find((g) => g.gstin)
        ?.gstin ?? '',
  )
  gstin: string;

  @Expose()
  onboardingFee: number;

  @Expose()
  @Transform(({ obj }) => {
    const registered = (obj.addresses as { addressType: string }[]).find(
      (a) => a.addressType === 'REGISTERED',
    );
    return registered ? RegisteredAddressResource.transform(registered) : null;
  })
  registeredAddress: RegisteredAddressResource | null;
}

export class SellerOnboardingEventResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  eventType: string;

  @ApiProperty({ enum: SellerOnboardingStatus, nullable: true })
  @Expose()
  fromStatus: SellerOnboardingStatus | null;

  @ApiProperty({ enum: SellerOnboardingStatus, nullable: true })
  @Expose()
  toStatus: SellerOnboardingStatus | null;

  /** Old name for toStatus, kept for the seller panel. */
  @ApiProperty({ enum: SellerOnboardingStatus, nullable: true })
  @Expose()
  @Transform(({ obj }) => obj.toStatus)
  newStatus: SellerOnboardingStatus | null;

  @Expose()
  reason: string | null;

  @Expose()
  createdAt: Date;
}

/** Old response shape: warehouses used to be seller_addresses rows. */
export class LegacyWarehouseAddressResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Transform(({ obj }) => obj.name)
  warehouseName: string;

  @Expose()
  @Transform(() => 'WAREHOUSE')
  addressType: string;

  @Expose()
  addressLine1: string;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  pincode: string;
}

export class MissingDocumentSchema implements MissingDocument {
  @ApiProperty({ enum: DocumentType })
  documentType: DocumentType;
  label: string;
  stateCode: string | null;
  gstRegistrationId: string | null;
  @ApiProperty({ enum: ['MISSING', 'REJECTED'] })
  reason: 'MISSING' | 'REJECTED';
  rejectionReason: string | null;
  message: string;
}

/**
 * GET kyc/status. Source: the onboarding snapshot's seller (with its relations) spread at
 * the top, plus the computed checklist, `requiredAgreementVersion` and `recentEvents`.
 */
export class KycStatusResource extends OnboardingStatusResource {
  @Expose()
  @Transform(({ obj }) =>
    SELLER_EDITABLE_STATUSES.includes(
      obj.onboardingStatus as SellerOnboardingStatus,
    ),
  )
  canEdit: boolean;

  @Expose()
  @Transform(({ obj }) =>
    sellerStatusCode(obj.accountStatus as SellerAccountStatus),
  )
  sellerStatus: number;

  @Expose()
  @Transform(({ obj }) =>
    sellerStatusCode(obj.accountStatus as SellerAccountStatus),
  )
  status: number;

  @ApiProperty({ enum: SellerAccountStatus })
  @Expose()
  accountStatus: SellerAccountStatus;

  @Expose()
  decisionReason: string | null;

  @Expose()
  onboardingFee: number;

  @Expose()
  @Transform(({ obj }) => KycStatusProfileResource.transform(obj))
  profile: KycStatusProfileResource;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'boolean' } })
  @Expose()
  checklist: Record<string, boolean>;

  @Expose()
  steps: { key: string; label: string; done: boolean }[];

  @Expose()
  requirementsConfigured: boolean;

  @ApiProperty({ type: [MissingDocumentSchema] })
  @Expose()
  missingDocuments: unknown[];

  @Expose()
  @Type(() => GstRegistrationResource)
  gstRegistrations: GstRegistrationResource[];

  @Expose()
  @Type(() => DocumentResource)
  documents: DocumentResource[];

  @Expose()
  @Transform(({ obj }) =>
    obj.bankAccounts[0]
      ? BankAccountResource.transform(obj.bankAccounts[0])
      : null,
  )
  bankAccount: BankAccountResource | null;

  @Expose()
  @Type(() => BankAccountResource)
  bankAccounts: BankAccountResource[];

  @Expose()
  @Type(() => WarehouseResource)
  warehouses: WarehouseResource[];

  @Expose()
  @Transform(({ obj }) =>
    LegacyWarehouseAddressResource.collection(obj.warehouses),
  )
  addresses: LegacyWarehouseAddressResource[];

  @Expose()
  @Transform(({ obj }) =>
    SellerCategoryResource.collection(obj.sellerCategories),
  )
  categories: SellerCategoryResource[];

  @Expose()
  @Transform(({ obj }) => {
    const accepted = (
      obj.agreements as { agreementVersion: string; acceptedAt: Date }[]
    ).find((a) => a.agreementVersion === obj.requiredAgreementVersion);
    return {
      requiredVersion: obj.requiredAgreementVersion,
      accepted: Boolean(accepted),
      acceptedAt: accepted?.acceptedAt ?? null,
    };
  })
  agreement: {
    requiredVersion: string;
    accepted: boolean;
    acceptedAt: Date | null;
  };

  @Expose()
  @Type(() => SellerOnboardingEventResource)
  recentEvents: SellerOnboardingEventResource[];
}

export class PincodeResource extends BaseResource {
  @Expose()
  pincode: string;

  @Expose()
  city: string;

  @Expose()
  state: string;

  @Expose()
  stateCode: string | null;

  @Expose()
  pickerZone: string | null;

  /** Only "a courier lists this pincode" — not live serviceability. */
  @Expose()
  serviceable: boolean;

  @Expose()
  country: string;
}
