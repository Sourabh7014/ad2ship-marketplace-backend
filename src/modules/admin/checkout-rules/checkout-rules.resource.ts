import { ApiProperty } from '@nestjs/swagger';
import { DeliveryType } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { COD_REASONS } from '@/modules/checkout/pricing';
import type { CodReason } from '@/modules/checkout/pricing';
import { ruleState } from '../settings/settings.resource';

/** Money in rupees. */
export class CheckoutRuleResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  /** null = STANDARD cannot be ordered. */
  @Expose()
  standardDeliveryFee: number | null;

  /** null = SAME_DAY cannot be ordered. */
  @Expose()
  sameDayDeliveryFee: number | null;

  @Expose()
  feeGstPercent: number;

  @Expose()
  pricesIncludeGst: boolean;

  @Expose()
  sellerDiscountReducesTax: boolean;

  @Expose()
  platformDiscountReducesTax: boolean;

  /** null = not decided: coupons paid for by a brand cannot be used. */
  @Expose()
  brandDiscountReducesTax: boolean | null;

  /** null = not decided: coupons paid for by a bank cannot be used. */
  @Expose()
  bankDiscountReducesTax: boolean | null;

  @Expose()
  allowNonGstSellers: boolean;

  @Expose()
  limitsAfterCoupon: boolean;

  @Expose()
  codEnabled: boolean;

  @Expose()
  codFee: number;

  @Expose()
  codMinOrderValue: number | null;

  @Expose()
  codMaxOrderValue: number | null;

  @Expose()
  prepaidEnabled: boolean;

  @Expose()
  reservationMinutes: number;

  @Expose()
  refundFeesOnPartialCancel: boolean;

  @Expose()
  autoApplyCoupons: boolean;

  @Expose()
  note: string | null;

  @Expose()
  effectiveFrom: Date;

  /** Excluded: the rule stops at this moment. */
  @Expose()
  effectiveTo: Date | null;

  @ApiProperty({ enum: ['ACTIVE', 'UPCOMING', 'ENDED'] })
  @Expose()
  @Transform(({ obj }) =>
    // Called off before it started: its period is empty.
    obj.effectiveTo &&
    +new Date(obj.effectiveTo) <= +new Date(obj.effectiveFrom)
      ? 'ENDED'
      : ruleState(obj.effectiveFrom, obj.effectiveTo),
  )
  state: 'ACTIVE' | 'UPCOMING' | 'ENDED';

  @Expose()
  createdById: string | null;

  @Expose()
  createdAt: Date;
}

export class CheckoutRuleChargeResource extends BaseResource {
  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  /** Compared with the two limits. */
  @Expose()
  orderValue: number;

  @Expose()
  fee: number;

  @Expose()
  isFree: boolean;

  @Expose()
  freeDeliveryAbove: number | null;

  @Expose()
  minOrderValue: number | null;

  @Expose()
  isBelowMinimum: boolean;
}

/** POST settings/checkout-rules/preview */
export class CheckoutRulePreviewResource extends BaseResource {
  @Expose()
  @Type(() => CheckoutRuleResource)
  rule: CheckoutRuleResource;

  @Expose()
  @Type(() => CheckoutRuleChargeResource)
  charges: CheckoutRuleChargeResource[];

  @Expose()
  itemsTotal: number;

  @Expose()
  couponDiscount: number;

  @Expose()
  shippingFee: number;

  @Expose()
  codFee: number;

  @Expose()
  taxableValue: number;

  @Expose()
  taxTotal: number;

  @Expose()
  grandTotal: number;

  /** Why COD would be refused; null when it is allowed. */
  @ApiProperty({ enum: COD_REASONS, nullable: true })
  @Expose()
  codProblem: CodReason | null;
}
