import {
  ApprovalStatus,
  AttributeInputType,
  BankAccountType,
  BusinessType,
  CatalogStatus,
  DeliveryType,
  DocumentType,
  Gender,
  GstRegistrationType,
  InventoryMovementType,
  ListingStatus,
  MeasurementUnit,
  NodeStatus,
  NodeType,
  OnboardingEventType,
  SameDayStatus,
  SellerOnboardingStatus,
  VerificationStatus,
} from '@prisma/client';

/**
 * Human-readable labels for every enum the API sends.
 * The API returns the raw value (for code) AND the label (for screens / messages),
 * so no frontend has to invent its own wording.
 */

export const ONBOARDING_STATUS_LABEL: Record<SellerOnboardingStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  NEEDS_CORRECTION: 'Needs correction',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const BUSINESS_TYPE_LABEL: Record<BusinessType, string> = {
  INDIVIDUAL: 'Individual',
  PROPRIETORSHIP: 'Sole proprietorship',
  PARTNERSHIP: 'Partnership firm',
  LLP: 'Limited liability partnership (LLP)',
  PRIVATE_LIMITED: 'Private limited company',
  PUBLIC_LIMITED: 'Public limited company',
  HUF: 'Hindu undivided family (HUF)',
  TRUST_SOCIETY: 'Trust or society',
};

export const GST_TYPE_LABEL: Record<GstRegistrationType, string> = {
  REGULAR: 'Regular GST',
  COMPOSITION: 'Composition GST',
  UNREGISTERED_ENROLLED: 'Without GST (enrolment ID)',
};

export const DOCUMENT_TYPE_LABEL: Record<DocumentType, string> = {
  PAN_CARD: 'PAN card',
  GST_CERTIFICATE: 'GST certificate',
  GST_ENROLMENT_PROOF: 'GST enrolment proof',
  CANCELLED_CHEQUE: 'Cancelled cheque',
  BANK_STATEMENT: 'Bank statement',
  ADDRESS_PROOF: 'Address proof',
  OWNER_ID_PROOF: 'Owner ID proof',
  CERTIFICATE_OF_INCORPORATION: 'Certificate of incorporation',
  PARTNERSHIP_DEED: 'Partnership deed',
  LLP_AGREEMENT: 'LLP agreement',
  TRUST_DEED: 'Trust deed',
  BOARD_RESOLUTION: 'Board resolution',
  TRADEMARK_CERTIFICATE: 'Trademark certificate',
  BRAND_AUTHORIZATION: 'Brand authorisation letter',
  SIGNATURE: 'Signature',
  OTHER: 'Other document',
};

export const VERIFICATION_STATUS_LABEL: Record<VerificationStatus, string> = {
  PENDING: 'Pending verification',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
};

export const APPROVAL_STATUS_LABEL: Record<ApprovalStatus, string> = {
  PENDING: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const BANK_ACCOUNT_TYPE_LABEL: Record<BankAccountType, string> = {
  SAVINGS: 'Savings account',
  CURRENT: 'Current account',
};

export const NODE_TYPE_LABEL: Record<NodeType, string> = {
  SELLER_WAREHOUSE: 'Warehouse',
  SELLER_STORE: 'Store',
  PLATFORM_DARKSTORE: 'Dark store',
  PLATFORM_FC: 'Fulfilment centre',
};

export const NODE_STATUS_LABEL: Record<NodeStatus, string> = {
  PENDING_VERIFICATION: 'Pending verification',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
};

export const SAME_DAY_STATUS_LABEL: Record<SameDayStatus, string> = {
  NOT_REQUESTED: 'Not requested',
  REQUESTED: 'Under review',
  APPROVED: 'Active',
  REJECTED: 'Rejected',
  SUSPENDED: 'Paused',
};

export const DELIVERY_TYPE_LABEL: Record<DeliveryType, string> = {
  STANDARD: 'Standard',
  SAME_DAY: 'Same-day',
};

export const ONBOARDING_EVENT_LABEL: Record<OnboardingEventType, string> = {
  REGISTERED: 'Account created',
  PROFILE_UPDATED: 'Business details updated',
  GST_REGISTRATION_ADDED: 'GST details added',
  GST_REGISTRATION_REMOVED: 'GST details removed',
  DOCUMENT_UPLOADED: 'Document uploaded',
  DOCUMENT_REMOVED: 'Document removed',
  BANK_ACCOUNT_ADDED: 'Bank account added',
  WAREHOUSE_SAVED: 'Warehouse saved',
  CATEGORIES_REQUESTED: 'Categories selected',
  AGREEMENT_ACCEPTED: 'Seller agreement accepted',
  SUBMITTED: 'KYC submitted',
  REVIEW_STARTED: 'Review started',
  DOCUMENT_VERIFIED: 'Document verified',
  DOCUMENT_REJECTED: 'Document rejected',
  BANK_ACCOUNT_VERIFIED: 'Bank account verified',
  BANK_ACCOUNT_REJECTED: 'Bank account rejected',
  GST_REGISTRATION_VERIFIED: 'GST details verified',
  GST_REGISTRATION_REJECTED: 'GST details rejected',
  CATEGORY_DECIDED: 'Category reviewed',
  CORRECTION_REQUESTED: 'Correction requested',
  APPROVED: 'Seller approved',
  REJECTED: 'Seller rejected',
  SAME_DAY_REQUESTED: 'Same-day delivery requested',
  SAME_DAY_DECIDED: 'Same-day request reviewed',
  SENSITIVE_DATA_VIEWED: 'Bank account number viewed',
};

export const CATALOG_STATUS_LABEL: Record<CatalogStatus, string> = {
  DRAFT: 'Draft',
  // Left over from when admins checked products; sellers now only use DRAFT and ACTIVE.
  QC_PENDING: 'Draft',
  QC_REJECTED: 'Draft',
  ACTIVE: 'Active',
  PAUSED: 'Draft',
  ARCHIVED: 'Archived',
};

export const LISTING_STATUS_LABEL: Record<ListingStatus, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Live',
  PAUSED: 'Paused',
  BLOCKED: 'Blocked',
  ARCHIVED: 'Archived',
};

export const GENDER_LABEL: Record<Gender, string> = {
  MEN: 'Men',
  WOMEN: 'Women',
  BOYS: 'Boys',
  GIRLS: 'Girls',
  UNISEX: 'Unisex',
};

export const MEASUREMENT_UNIT_LABEL: Record<MeasurementUnit, string> = {
  CM: 'Centimetres',
  INCH: 'Inches',
};

export const ATTRIBUTE_INPUT_TYPE_LABEL: Record<AttributeInputType, string> = {
  TEXT: 'Text',
  NUMBER: 'Number',
  SELECT: 'Single choice',
  MULTI_SELECT: 'Multiple choice',
  BOOLEAN: 'Yes / No',
};

export const INVENTORY_MOVEMENT_LABEL: Record<InventoryMovementType, string> = {
  INITIAL: 'Opening stock',
  ADJUSTMENT: 'Stock adjusted',
  ORDER_RESERVED: 'Reserved for an order',
  ORDER_RELEASED: 'Released from an order',
  ORDER_SHIPPED: 'Shipped',
  RETURN_RESTOCK: 'Returned to stock',
  MARKED_DAMAGED: 'Marked damaged',
  TRANSFER_IN: 'Transferred in',
  TRANSFER_OUT: 'Transferred out',
};

/** Onboarding checklist steps, in the order the seller completes them. */
export const CHECKLIST_STEP_LABEL = {
  profile: 'Business details',
  gst: 'GST details',
  documents: 'Documents',
  bankAccount: 'Bank account',
  warehouse: 'Warehouse address',
  categories: 'Categories',
  agreement: 'Seller agreement',
} as const;

export type ChecklistStep = keyof typeof CHECKLIST_STEP_LABEL;

/** "GST certificate (Rajasthan)" — adds the state for per-state documents. */
export function documentLabel(
  type: DocumentType,
  stateName?: string | null,
): string {
  return stateName
    ? `${DOCUMENT_TYPE_LABEL[type]} (${stateName})`
    : DOCUMENT_TYPE_LABEL[type];
}

/** "PAN card" → "your PAN card" style lowercase for use inside a sentence. */
export function lowerFirst(text: string): string {
  return /^[A-Z]{2,}/.test(text)
    ? text
    : text.charAt(0).toLowerCase() + text.slice(1);
}

/** Join a list as "A, B and C". */
export function listToText(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
