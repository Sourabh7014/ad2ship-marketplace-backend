import { CommissionScope, StatutoryRateCode } from '@prisma/client';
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

// ------------------------------------------------------- commission rules

/** ?scope &sellerId &brandId &categoryId &state (ACTIVE / UPCOMING / ENDED) &page &limit */
export class CommissionRuleQueryDto {
  @EnumField(CommissionScope, 'Rule type', { optional: true })
  scope?: CommissionScope;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @IdField('Category', { optional: true })
  categoryId?: string;

  @ChoiceField(['ACTIVE', 'UPCOMING', 'ENDED'], 'State', { optional: true })
  state?: 'ACTIVE' | 'UPCOMING' | 'ENDED';

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/**
 * DEFAULT: no target. CATEGORY: categoryId (applies to everything below it). BRAND: brandId.
 * SELLER: sellerId. The most specific active rule wins, then the highest priority.
 */
export class CreateCommissionRuleDto {
  @EnumField(CommissionScope, 'Rule type')
  scope!: CommissionScope;

  @IdField('Category', { optional: true })
  categoryId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  /** Only sales at or above this selling price (rupees). */
  @DecimalField('Lowest selling price', { optional: true, min: 0 })
  minSellingPrice?: number;

  /** Only sales at or below this selling price (rupees). */
  @DecimalField('Highest selling price', { optional: true, min: 0 })
  maxSellingPrice?: number;

  @DecimalField('Commission %', { min: 0, max: 100, decimals: 2 })
  commissionPercent!: number;

  /** Rupees per unit, on top of the percentage. */
  @DecimalField('Fixed fee', {
    optional: true,
    min: 0,
    max: 100000,
    decimals: 2,
  })
  fixedFee?: number;

  @IntField('Priority', { optional: true, min: 0, max: 1000 })
  priority?: number;

  /** Date ("2027-04-01" = from the start of that day in India) or date-time. Default: now. */
  @DateField('Starts on', { optional: true })
  effectiveFrom?: string;

  /** Excluded: the rule stops at this moment. Empty = no end. */
  @DateField('Ends on', { optional: true })
  effectiveTo?: string;
}

/** Only a rule that has not started yet can be changed. Only the fields sent are changed. */
export class UpdateCommissionRuleDto {
  @DecimalField('Lowest selling price', {
    optional: true,
    nullable: true,
    min: 0,
  })
  minSellingPrice?: number | null;

  @DecimalField('Highest selling price', {
    optional: true,
    nullable: true,
    min: 0,
  })
  maxSellingPrice?: number | null;

  @DecimalField('Commission %', {
    optional: true,
    min: 0,
    max: 100,
    decimals: 2,
  })
  commissionPercent?: number;

  @DecimalField('Fixed fee', {
    optional: true,
    min: 0,
    max: 100000,
    decimals: 2,
  })
  fixedFee?: number;

  @IntField('Priority', { optional: true, min: 0, max: 1000 })
  priority?: number;

  @DateField('Starts on', { optional: true })
  effectiveFrom?: string;

  /** null removes the end. */
  @DateField('Ends on', { optional: true })
  effectiveTo?: string | null;
}

export class EndRuleDto {
  /** Default: now (commission) / today (GST). */
  @DateField('Ends on', { optional: true })
  effectiveTo?: string;
}

/** ?sellingPrice &sellerId &brandId &categoryId &at */
export class CommissionPreviewQueryDto {
  @DecimalField('Selling price', { min: 0.01 })
  sellingPrice!: number;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  /** The product type (its parents are matched too). */
  @IdField('Category', { optional: true })
  categoryId?: string;

  /** Default: now. */
  @DateField('On', { optional: true })
  at?: string;
}

// -------------------------------------------------------------- GST rules

/** ?hsnPrefix &page &limit */
export class TaxRuleQueryDto {
  @TextField('HSN', 8, { optional: true })
  hsnPrefix?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class CreateTaxRuleDto {
  /** First 2 to 8 digits of the HSN code; the longest matching prefix wins. */
  @TextField('HSN', 8)
  hsnPrefix!: string;

  /** Unit price slab (rupees, both ends included), e.g. apparel up to ₹1,000 at 5%. */
  @DecimalField('Lowest unit price', { optional: true, min: 0 })
  minUnitPrice?: number;

  @DecimalField('Highest unit price', { optional: true, min: 0 })
  maxUnitPrice?: number;

  @DecimalField('GST rate %', { min: 0, max: 100, decimals: 2 })
  gstRatePercent!: number;

  /** First day it applies (Indian date). */
  @DateField('Starts on')
  effectiveFrom!: string;

  /** Last day it applies. Empty = no end. */
  @DateField('Ends on', { optional: true })
  effectiveTo?: string;

  @TextField('Note', 500, { optional: true })
  note?: string;
}

/** ?hsnCode &unitPrice &on */
export class TaxPreviewQueryDto {
  @TextField('HSN code', 8)
  hsnCode!: string;

  @DecimalField('Unit price', { min: 0 })
  unitPrice!: number;

  @DateField('On', { optional: true })
  on?: string;
}

// -------------------------------------------------------- TCS / TDS rates

export class StatutoryRateQueryDto {
  @EnumField(StatutoryRateCode, 'Rate', { optional: true })
  code?: StatutoryRateCode;
}

/** A new rate from a date; the previous rate of the same code ends the day before. */
export class CreateStatutoryRateDto {
  @EnumField(StatutoryRateCode, 'Rate')
  code!: StatutoryRateCode;

  @DecimalField('Rate %', { min: 0, max: 100, decimals: 3 })
  ratePercent!: number;

  @DateField('Starts on')
  effectiveFrom!: string;

  @TextField('Note', 500, { optional: true })
  note?: string;
}

// ------------------------------------------------------ same-day delivery

export class SameDayDeliveryDto {
  /** false hides same-day (quick) delivery from sellers and shoppers at once. */
  @BooleanField('Same-day delivery')
  isEnabled!: boolean;
}
