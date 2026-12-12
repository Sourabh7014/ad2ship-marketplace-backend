import {
  ActorType,
  ApprovalStatus,
  AttributeInputType,
  BankAccountType,
  BusinessType,
  CatalogStatus,
  CategoryLevel,
  CommissionScope,
  DeliveryType,
  DocumentType,
  FulfillmentStatus,
  Gender,
  GstRegistrationType,
  InventoryMovementType,
  LedgerDirection,
  LedgerEntryType,
  ListingStatus,
  MeasurementUnit,
  NodeStatus,
  NodeType,
  OnboardingEventType,
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PayoutStatus,
  RefundMode,
  RefundStatus,
  ReturnStatus,
  ReturnType,
  SameDayStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
  ShipmentStatus,
  StatutoryRateCode,
  UserStatus,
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
  ACCOUNT_SUSPENDED: 'Seller account suspended',
  ACCOUNT_REACTIVATED: 'Seller account reactivated',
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

export const CATEGORY_LEVEL_LABEL: Record<CategoryLevel, string> = {
  MASTER: 'Main category',
  SUB: 'Sub-category',
  ARTICLE_TYPE: 'Product type',
};

export const SELLER_ACCOUNT_STATUS_LABEL: Record<SellerAccountStatus, string> =
  {
    ACTIVE: 'Active',
    SUSPENDED: 'Suspended',
    BLOCKED: 'Blocked',
  };

export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  PENDING: 'Pending',
  BLOCKED: 'Blocked',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  PREPAID: 'Prepaid',
  COD: 'Cash on delivery',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: 'Payment pending',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  PARTIALLY_REFUNDED: 'Partly refunded',
  REFUNDED: 'Refunded',
  COD_PENDING: 'Cash to be collected',
  COD_COLLECTED: 'Cash collected',
};

export const FULFILLMENT_STATUS_LABEL: Record<FulfillmentStatus, string> = {
  CREATED: 'Waiting for seller',
  ACCEPTED: 'Accepted',
  PACKED: 'Packed',
  HANDED_OVER: 'Handed to courier',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  RTO_IN_TRANSIT: 'Returning to seller',
  RTO_DELIVERED: 'Returned to seller',
};

export const ORDER_ITEM_STATUS_LABEL: Record<OrderItemStatus, string> = {
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  DELIVERED: 'Delivered',
  RETURN_REQUESTED: 'Return requested',
  RETURNED: 'Returned',
  EXCHANGED: 'Exchanged',
};

export const SHIPMENT_STATUS_LABEL: Record<ShipmentStatus, string> = {
  CREATED: 'Created',
  PICKUP_SCHEDULED: 'Pickup scheduled',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  DELIVERY_FAILED: 'Delivery failed',
  RTO_INITIATED: 'Return to seller started',
  RTO_DELIVERED: 'Returned to seller',
  CANCELLED: 'Cancelled',
  LOST: 'Lost',
};

export const ACTOR_TYPE_LABEL: Record<ActorType, string> = {
  CUSTOMER: 'Customer',
  SELLER: 'Seller',
  PLATFORM: 'Ad2Ship team',
  SYSTEM: 'System',
};

export const RETURN_TYPE_LABEL: Record<ReturnType, string> = {
  RETURN: 'Return',
  EXCHANGE: 'Exchange',
};

export const RETURN_STATUS_LABEL: Record<ReturnStatus, string> = {
  REQUESTED: 'Requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  PICKUP_SCHEDULED: 'Pickup scheduled',
  PICKED_UP: 'Picked up',
  QC_PASSED: 'Quality check passed',
  QC_FAILED: 'Quality check failed',
  RECEIVED_BY_SELLER: 'Received by seller',
  REFUND_INITIATED: 'Refund started',
  EXCHANGE_DISPATCHED: 'Exchange item sent',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  PENDING: 'Waiting for approval',
  PROCESSING: 'Processing',
  PROCESSED: 'Refunded',
  FAILED: 'Failed',
};

export const REFUND_MODE_LABEL: Record<RefundMode, string> = {
  SOURCE: 'Original payment method',
  STORE_CREDIT: 'Store credit',
  BANK_TRANSFER: 'Bank transfer',
};

export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, string> = {
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  PAID: 'Paid',
  FAILED: 'Failed',
  ON_HOLD: 'On hold',
};

export const LEDGER_ENTRY_TYPE_LABEL: Record<LedgerEntryType, string> = {
  SALE: 'Sale',
  COMMISSION: 'Commission',
  FIXED_FEE: 'Fixed fee',
  SHIPPING_FEE: 'Shipping fee',
  COLLECTION_FEE: 'Payment collection fee',
  GST_ON_FEES: 'GST on fees',
  GST_TCS: 'GST TCS',
  TDS_194O: 'TDS (194-O)',
  RETURN_REVERSAL: 'Return reversal',
  CANCELLATION_PENALTY: 'Cancellation penalty',
  SLA_PENALTY: 'Late dispatch penalty',
  ADJUSTMENT: 'Adjustment',
  PAYOUT: 'Payout',
};

export const LEDGER_DIRECTION_LABEL: Record<LedgerDirection, string> = {
  CREDIT: 'Credit',
  DEBIT: 'Debit',
};

export const COMMISSION_SCOPE_LABEL: Record<CommissionScope, string> = {
  DEFAULT: 'All products',
  CATEGORY: 'Category',
  BRAND: 'Brand',
  SELLER: 'Seller',
};

export const STATUTORY_RATE_LABEL: Record<StatutoryRateCode, string> = {
  GST_TCS: 'GST TCS (section 52)',
  TDS_194O: 'TDS (section 194-O)',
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
