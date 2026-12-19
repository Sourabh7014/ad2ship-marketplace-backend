import { FunderType, PaymentMethod } from '@prisma/client';
import {
  BooleanField,
  ChoiceField,
  DateField,
  DecimalField,
  EnumField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

/** The most any amount may be, in rupees. */
const MAX = 10_000_000;

/** ?state (ACTIVE / UPCOMING / ENDED) &page &limit */
export class CheckoutRuleQueryDto {
  @ChoiceField(['ACTIVE', 'UPCOMING', 'ENDED'], 'State', { optional: true })
  state?: 'ACTIVE' | 'UPCOMING' | 'ENDED';

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/**
 * Every choice that decides money or tax has to be made: none has a default. Minimum order value
 * and free delivery are set under delivery settings, GST rates of products under tax rules.
 */
export class CreateCheckoutRuleDto {
  @TextField('Name', 120)
  name!: string;

  /** Rupees per order for everything sent with STANDARD. 0 = free. Left out = STANDARD cannot be ordered. */
  @DecimalField('Standard delivery fee', { optional: true, min: 0, max: MAX })
  standardDeliveryFee?: number;

  /** The same for SAME_DAY. */
  @DecimalField('Same-day delivery fee', { optional: true, min: 0, max: MAX })
  sameDayDeliveryFee?: number;

  /** GST contained in the delivery and COD fees, in percent. 0 only if finance says so. */
  @DecimalField('GST % in the fees', { min: 0, max: 100 })
  feeGstPercent!: number;

  /** true: selling prices contain GST. false: it is added at checkout. */
  @BooleanField('Prices include GST')
  pricesIncludeGst!: boolean;

  /** true: GST is worked out on the price after a coupon that sellers pay for. */
  @BooleanField('Seller discounts reduce tax')
  sellerDiscountReducesTax!: boolean;

  /** true: GST is worked out on the price after a coupon that Ad2Ship pays for. */
  @BooleanField('Platform discounts reduce tax')
  platformDiscountReducesTax!: boolean;

  /** The same for money of a brand. Left out = not decided: such a coupon cannot be used. */
  @BooleanField('Brand discounts reduce tax', { optional: true })
  brandDiscountReducesTax?: boolean;

  /** The same for money of a bank. */
  @BooleanField('Bank discounts reduce tax', { optional: true })
  bankDiscountReducesTax?: boolean;

  /** true: composition and enrolment sellers may sell, without GST and only inside their own state. */
  @BooleanField('Allow sellers without regular GST')
  allowNonGstSellers!: boolean;

  /** true: the coupon is taken off before the order is compared with the delivery limits. */
  @BooleanField('Delivery limits after the coupon')
  limitsAfterCoupon!: boolean;

  @BooleanField('Cash on delivery')
  codEnabled!: boolean;

  /** Rupees per order. */
  @DecimalField('COD fee', { min: 0, max: MAX })
  codFee!: number;

  /** On what the shopper pays before the COD fee; both limits are included. */
  @DecimalField('Smallest COD order', { optional: true, min: 0, max: MAX })
  codMinOrderValue?: number;

  @DecimalField('Largest COD order', { optional: true, min: 0, max: MAX })
  codMaxOrderValue?: number;

  /** Also requires a configured, healthy sandbox gateway. */
  @BooleanField('Online payment')
  prepaidEnabled!: boolean;

  /** How long an unpaid order holds its stock. */
  @IntField('Reservation time (minutes)', { min: 1, max: 1440 })
  reservationMinutes!: number;

  /** true: cancelling one package also gives back its share of the delivery and COD fees. */
  @BooleanField('Refund fees of a cancelled package')
  refundFeesOnPartialCancel!: boolean;

  /**
   * true: checkout uses the best public coupon by itself, for clients that ask for it and only
   * while the shopper chose none. Default false.
   */
  @BooleanField('Apply the best coupon', { optional: true })
  autoApplyCoupons?: boolean;

  @TextField('Note', 500, { optional: true })
  note?: string;

  /** Date ("2027-04-01" = from the start of that day in India) or date-time. Default: now. */
  @DateField('Starts on', { optional: true })
  effectiveFrom?: string;

  /** Excluded: the rule stops at this moment. Empty = no end. */
  @DateField('Ends on', { optional: true })
  effectiveTo?: string;
}

const CLEARABLE = { optional: true, nullable: true, min: 0, max: MAX };

/** Only a rule that has not started yet can be changed. Only the fields sent are changed. */
export class UpdateCheckoutRuleDto {
  @TextField('Name', 120, { optional: true, min: 1 })
  name?: string;

  /** null: STANDARD cannot be ordered. */
  @DecimalField('Standard delivery fee', CLEARABLE)
  standardDeliveryFee?: number | null;

  @DecimalField('Same-day delivery fee', CLEARABLE)
  sameDayDeliveryFee?: number | null;

  @DecimalField('GST % in the fees', { optional: true, min: 0, max: 100 })
  feeGstPercent?: number;

  @BooleanField('Prices include GST', { optional: true })
  pricesIncludeGst?: boolean;

  @BooleanField('Seller discounts reduce tax', { optional: true })
  sellerDiscountReducesTax?: boolean;

  @BooleanField('Platform discounts reduce tax', { optional: true })
  platformDiscountReducesTax?: boolean;

  /** null: not decided. */
  @BooleanField('Brand discounts reduce tax', {
    optional: true,
    nullable: true,
  })
  brandDiscountReducesTax?: boolean | null;

  @BooleanField('Bank discounts reduce tax', { optional: true, nullable: true })
  bankDiscountReducesTax?: boolean | null;

  @BooleanField('Allow sellers without regular GST', { optional: true })
  allowNonGstSellers?: boolean;

  @BooleanField('Delivery limits after the coupon', { optional: true })
  limitsAfterCoupon?: boolean;

  @BooleanField('Cash on delivery', { optional: true })
  codEnabled?: boolean;

  @DecimalField('COD fee', { optional: true, min: 0, max: MAX })
  codFee?: number;

  @DecimalField('Smallest COD order', CLEARABLE)
  codMinOrderValue?: number | null;

  @DecimalField('Largest COD order', CLEARABLE)
  codMaxOrderValue?: number | null;

  @BooleanField('Online payment', { optional: true })
  prepaidEnabled?: boolean;

  @IntField('Reservation time (minutes)', { optional: true, min: 1, max: 1440 })
  reservationMinutes?: number;

  @BooleanField('Refund fees of a cancelled package', { optional: true })
  refundFeesOnPartialCancel?: boolean;

  @BooleanField('Apply the best coupon', { optional: true })
  autoApplyCoupons?: boolean;

  @TextField('Note', 500, { optional: true, nullable: true })
  note?: string | null;

  @DateField('Starts on', { optional: true })
  effectiveFrom?: string;

  /** null removes the end. */
  @DateField('Ends on', { optional: true, nullable: true })
  effectiveTo?: string | null;
}

export class EndCheckoutRuleDto {
  /** Default: now. A rule that has not started is called off instead. */
  @DateField('Ends on', { optional: true })
  effectiveTo?: string;
}

/** A made-up order, to see what a rule charges for it. */
export class CheckoutRulePreviewDto {
  /** Default: the rule that applies at `at`. */
  @IdField('Rule', { optional: true })
  ruleId?: string;

  /** Default: now. */
  @DateField('On', { optional: true })
  at?: string;

  /** Selling prices of everything sent with STANDARD, in rupees. */
  @DecimalField('Standard items', { optional: true, min: 0, max: MAX })
  standardItemsTotal?: number;

  /** Selling prices of everything sent with SAME_DAY, in rupees. */
  @DecimalField('Same-day items', { optional: true, min: 0, max: MAX })
  sameDayItemsTotal?: number;

  /** GST rate of the items, in percent. */
  @DecimalField('GST rate %', { min: 0, max: 100 })
  gstPercent!: number;

  /** Seller and shopper in one state: CGST + SGST instead of IGST. Default true. */
  @BooleanField('Same state', { optional: true })
  isSameState?: boolean;

  @DecimalField('Coupon discount', { optional: true, min: 0, max: MAX })
  couponDiscount?: number;

  /** Whose money it is, for its GST treatment. Default PLATFORM. */
  @EnumField(FunderType, 'Coupon funding', { optional: true })
  couponFundedBy?: FunderType;

  @EnumField(PaymentMethod, 'Payment method')
  paymentMethod!: PaymentMethod;
}
