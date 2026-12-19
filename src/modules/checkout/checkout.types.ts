import {
  CheckoutSource,
  DeliveryType,
  PaymentMethod,
  TaxRule,
  UserAddress,
} from '@prisma/client';
import type { ErrorCode, MessageParams } from '@/common/messages/catalog';
import type { CheckoutConfig } from './checkout-config.service';
import type { CheckoutSeal } from './checkout-token.service';
import type { CheckoutListing, ServingArea } from './checkout.query';
import type { CouponResult, CouponRow } from './coupon-rules';
import type { CodReason, DeliveryCharge, Pricing } from './pricing';
import type { NodeReason } from './schedule';
import type { AllocationNode, Shipment } from './warehouse-allocation';

/** What a shopper wants to buy. The same for the preview, the coupon list and the order. */
export interface CheckoutRequest {
  source: CheckoutSource;
  addressId: string;
  /** CART: only these items; left out = the whole cart. */
  cartItemIds?: string[];
  /** BUY_NOW. */
  items?: { listingId: string; quantity: number }[];
  /** For every item that has no choice of its own. */
  deliveryType?: DeliveryType;
  deliverySelections?: {
    cartItemId?: string;
    listingId?: string;
    deliveryType: DeliveryType;
  }[];
  paymentMethod?: PaymentMethod;
  couponCode?: string;
  /** Use the best public coupon when no code is sent, if the checkout rule allows it. */
  autoApplyCoupon?: boolean;
}

/** Something that stops the order. The preview lists them all; placing the order throws the first. */
export interface CheckoutIssue {
  code: ErrorCode;
  /** A finer cause, e.g. CUTOFF_PASSED. */
  reason: string | null;
  message: string;
  cartItemId: string | null;
  listingId: string | null;
  details: Record<string, unknown> | null;
  /** The numbers in the message, for the error that placing the order throws. Not sent. */
  params: MessageParams;
}

export interface CheckoutLine {
  cartItemId: string | null;
  listingId: string;
  listing: CheckoutListing;
  quantity: number;
  deliveryType: DeliveryType;
  sellable: boolean;
  /** Units in stock in any warehouse. */
  stock: number;
}

export type CheckoutNode = AllocationNode & { area: ServingArea };
export type CheckoutShipment = Shipment<CheckoutNode>;

/** One order line: units of one listing from one warehouse. */
export interface CheckoutUnit {
  line: CheckoutLine;
  /** Index of its shipment. */
  shipment: number;
  quantity: number;
  /** The stock row to reserve from. */
  balanceId: string;
  /** null = no GST rule matches, so it cannot be sold. */
  gstPercent: string | null;
  taxRule: TaxRule | null;
  sameState: boolean;
}

export interface DeliveryOption {
  deliveryType: DeliveryType;
  isAvailable: boolean;
  reason: string | null;
  message: string | null;
  promisedBy: Date | null;
}

export interface PaymentOption {
  method: PaymentMethod;
  isAvailable: boolean;
  reason: string | null;
  message: string | null;
  /** Paise. */
  fee: number;
}

/** The address, with its GST state code worked out from the state name where it is missing. */
export type CheckoutAddress = UserAddress;

export interface CheckoutCalculation {
  now: Date;
  address: CheckoutAddress;
  lines: CheckoutLine[];
  units: CheckoutUnit[];
  shipments: CheckoutShipment[];
  config: CheckoutConfig;
  coupon: {
    code: string;
    row: CouponRow | null;
    result: CouponResult;
    /** Chosen by the checkout, not by the shopper. */
    isAutomatic: boolean;
  } | null;
  /** null while something that has a price is not known. */
  pricing: Pricing | null;
  /** Per line: what each delivery type could do for it. */
  lineOptions: DeliveryOption[][];
  /** The whole checkout by one delivery type. */
  deliveryOptions: (DeliveryOption & { charge: DeliveryCharge | null })[];
  paymentOptions: PaymentOption[];
  issues: CheckoutIssue[];
  seal: CheckoutSeal;
}

export const NODE_REASON_TEXT: Record<NodeReason, string> = {
  TURNED_OFF:
    'Same-day delivery is not available right now. Please choose standard delivery.',
  PINCODE_REQUIRED: 'Choose a delivery address.',
  PINCODE_NOT_SERVED: 'This cannot be delivered to your pincode this way.',
  CLOSED_TODAY: 'The store that has this is closed today.',
  CUTOFF_PASSED: 'It is too late for delivery today.',
  NO_CAPACITY: 'No more deliveries can be taken for today.',
  CAPACITY_NOT_CONFIGURED: 'Same-day delivery is not set up for this yet.',
  NO_WORKING_DAY: 'The store that has this is closed.',
  GST_NOT_CONFIGURED: 'This cannot be sold yet because tax is not set up.',
  OTHER_STATE: 'This seller only delivers inside its own state.',
};

export type PaymentReason =
  CodReason | 'COD_NOT_SERVED' | 'NOT_CONFIGURED' | 'PREPAID_NOT_READY';

export const PAYMENT_REASON_TEXT: Record<PaymentReason, string> = {
  COD_DISABLED: 'Cash on delivery is not available.',
  COD_MIN_ORDER_VALUE: 'This order is too small for cash on delivery.',
  COD_MAX_ORDER_VALUE: 'This order is too large for cash on delivery.',
  COD_NOT_SERVED: 'Cash on delivery is not available for this delivery.',
  NOT_CONFIGURED: 'Payment is not set up yet.',
  PREPAID_NOT_READY: 'Online payment is not available yet.',
};

/** The shopper's choices in one form, however they were written. */
export function requestKey(userId: string, r: CheckoutRequest) {
  const sorted = (list: unknown[] | undefined) =>
    (list ?? []).map((v) => JSON.stringify(v)).sort();
  const cart = r.source === CheckoutSource.CART;
  return {
    userId,
    source: r.source,
    addressId: r.addressId,
    cartItemIds: cart ? sorted([...new Set(r.cartItemIds ?? [])]) : null,
    items: cart ? null : sorted(r.items?.map((i) => [i.listingId, i.quantity])),
    deliveryType: r.deliveryType ?? null,
    deliverySelections: sorted(
      r.deliverySelections?.map((s) => [
        s.cartItemId ?? null,
        s.cartItemId ? null : (s.listingId ?? null),
        s.deliveryType,
      ]),
    ),
    paymentMethod: r.paymentMethod ?? null,
    couponCode: r.couponCode?.toUpperCase() ?? null,
    autoApplyCoupon: !r.couponCode && r.autoApplyCoupon === true,
  };
}
