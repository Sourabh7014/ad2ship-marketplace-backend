import { Expose, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CouponResource } from '@/modules/admin/coupons/coupons.resource';
import { ApiProperty } from '@nestjs/swagger';
export class OwnedCouponResource extends CouponResource {
  @Expose() remainingBudget: number;
  @ApiProperty({
    enum: [
      'DRAFT',
      'PENDING_REVIEW',
      'REJECTED',
      'SCHEDULED',
      'ACTIVE',
      'PAUSED',
      'EXHAUSTED',
      'EXPIRED',
      'CANCELLED',
      'ARCHIVED',
    ],
  })
  @Expose()
  status: string;
}
export class TargetOptionResource extends BaseResource {
  @Expose() id: string;
  @Expose() label: string;
  @Expose() productId?: string;
  @Expose() variantId?: string;
  @Expose() brandId?: string;
  @Expose() brand?: string;
  @Expose() categoryId?: string;
  @Expose() category?: string;
}
export class CouponPreviewItemResource extends BaseResource {
  @Expose() listingId: string;
  @Expose() quantity: number;
  @Expose() subtotal: number;
  @Expose() discount: number;
}
export class SellerCouponPreviewResource extends BaseResource {
  @Expose() applicable: boolean;
  @Expose() reason: string | null;
  @Expose() missingAmount: number | null;
  @Expose() eligibleSubtotal: number | null;
  @Expose() discount: number;
  @Expose()
  @Type(() => CouponPreviewItemResource)
  items: CouponPreviewItemResource[];
}
