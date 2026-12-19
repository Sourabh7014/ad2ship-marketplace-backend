import { ApiProperty } from '@nestjs/swagger';
import { CommissionScope, StatutoryRateCode } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  COMMISSION_SCOPE_LABEL,
  STATUTORY_RATE_LABEL,
} from '@/common/messages/labels';

/** ACTIVE, UPCOMING or ENDED right now. */
export function ruleState(
  from: Date | string,
  to: Date | string | null,
  now = new Date(),
  inclusiveEnd = false,
): 'ACTIVE' | 'UPCOMING' | 'ENDED' {
  const start = new Date(from);
  if (start > now) return 'UPCOMING';
  if (!to) return 'ACTIVE';
  const end = new Date(to);
  // DATE columns: the last day itself still counts (until the next day starts).
  const endMs = inclusiveEnd
    ? end.getTime() + 24 * 60 * 60 * 1000
    : end.getTime();
  return now.getTime() < endMs ? 'ACTIVE' : 'ENDED';
}

export class CommissionRuleResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: CommissionScope })
  @Expose()
  scope: CommissionScope;

  @Expose()
  @Transform(({ obj }) => COMMISSION_SCOPE_LABEL[obj.scope as CommissionScope])
  scopeLabel: string;

  @Expose()
  categoryId: string | null;

  @Expose()
  brandId: string | null;

  @Expose()
  sellerId: string | null;

  /** The category / brand / seller the rule is for, with a name to show. */
  @Expose()
  @Transform(({ obj }) =>
    obj.category
      ? {
          id: obj.category.id,
          name: obj.category.name,
          path: obj.category.path,
        }
      : obj.brand
        ? { id: obj.brand.id, name: obj.brand.name }
        : obj.seller
          ? { id: obj.seller.id, name: obj.seller.displayName }
          : null,
  )
  target: Record<string, unknown> | null;

  @Expose()
  minSellingPrice: number | null;

  @Expose()
  maxSellingPrice: number | null;

  @Expose()
  commissionPercent: number;

  @Expose()
  fixedFee: number;

  @Expose()
  priority: number;

  @Expose()
  effectiveFrom: Date;

  /** Excluded: the rule stops at this moment. */
  @Expose()
  effectiveTo: Date | null;

  @ApiProperty({ enum: ['ACTIVE', 'UPCOMING', 'ENDED'] })
  @Expose()
  @Transform(({ obj }) => ruleState(obj.effectiveFrom, obj.effectiveTo))
  state: 'ACTIVE' | 'UPCOMING' | 'ENDED';

  @Expose()
  createdById: string | null;

  @Expose()
  createdAt: Date;
}

export class TaxRuleResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  hsnPrefix: string;

  @Expose()
  minUnitPrice: number | null;

  @Expose()
  maxUnitPrice: number | null;

  @Expose()
  gstRatePercent: number;

  /** First day (Indian date). */
  @Expose()
  effectiveFrom: Date;

  /** Last day it applies (included). */
  @Expose()
  effectiveTo: Date | null;

  @ApiProperty({ enum: ['ACTIVE', 'UPCOMING', 'ENDED'] })
  @Expose()
  @Transform(({ obj }) =>
    ruleState(obj.effectiveFrom, obj.effectiveTo, new Date(), true),
  )
  state: 'ACTIVE' | 'UPCOMING' | 'ENDED';

  @Expose()
  note: string | null;

  @Expose()
  createdAt: Date;
}

export class StatutoryRateResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: StatutoryRateCode })
  @Expose()
  code: StatutoryRateCode;

  @Expose()
  @Transform(({ obj }) => STATUTORY_RATE_LABEL[obj.code as StatutoryRateCode])
  codeLabel: string;

  @Expose()
  ratePercent: number;

  @Expose()
  effectiveFrom: Date;

  /** Last day it applies (included). */
  @Expose()
  effectiveTo: Date | null;

  @ApiProperty({ enum: ['ACTIVE', 'UPCOMING', 'ENDED'] })
  @Expose()
  @Transform(({ obj }) =>
    ruleState(obj.effectiveFrom, obj.effectiveTo, new Date(), true),
  )
  state: 'ACTIVE' | 'UPCOMING' | 'ENDED';

  @Expose()
  note: string | null;

  @Expose()
  createdAt: Date;
}

export class CommissionPreviewResource extends BaseResource {
  @Expose()
  sellingPrice: string;

  @Expose()
  at: Date;

  /** Rupees as text; null when no rule applies. */
  @Expose()
  commission: string | null;

  @Expose()
  @Type(() => CommissionRuleResource)
  rule: CommissionRuleResource | null;
}

export class TaxPreviewResource extends BaseResource {
  @Expose()
  hsnCode: string;

  @Expose()
  unitPrice: string;

  @Expose()
  on: Date;

  /** null when no rule matches. */
  @Expose()
  gstRatePercent: number | null;

  @Expose()
  @Type(() => TaxRuleResource)
  rule: TaxRuleResource | null;
}

export class SameDayDeliveryResource extends BaseResource {
  @Expose()
  isEnabled: boolean;
}
