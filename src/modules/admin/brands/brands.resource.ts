import { ApiProperty } from '@nestjs/swagger';
import { ApprovalStatus, VerificationStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { APPROVAL_STATUS_LABEL } from '@/common/messages/labels';
import { AdminSellerRefResource } from '../catalog/catalog.resource';

/** A brands row as admins see it. */
export class AdminBrandResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  @Expose()
  description: string | null;

  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] })
  @Expose()
  @Transform(({ obj }) => (obj.isActive ? 'ACTIVE' : 'INACTIVE'))
  status: 'ACTIVE' | 'INACTIVE';

  @Expose()
  isActive: boolean;

  /** MARKETPLACE: any approved seller may sell it. PRIVATE_LABEL: only `ownerSeller`. */
  @ApiProperty({ enum: ['MARKETPLACE', 'PRIVATE_LABEL'] })
  @Expose()
  @Transform(({ obj }) => (obj.ownerSellerId ? 'PRIVATE_LABEL' : 'MARKETPLACE'))
  type: 'MARKETPLACE' | 'PRIVATE_LABEL';

  @Expose()
  @Transform(({ obj }) =>
    obj.ownerSeller ? AdminSellerRefResource.transform(obj.ownerSeller) : null,
  )
  ownerSeller: AdminSellerRefResource | null;

  @ApiProperty({ enum: VerificationStatus })
  @Expose()
  verificationStatus: VerificationStatus;

  @Expose()
  @Transform(({ obj }) => obj._count?.products ?? 0)
  productCount: number;

  /** Sellers with approved access (the owner of a private label is not counted). */
  @Expose()
  @Transform(({ obj }) => obj._count?.sellerBrands ?? 0)
  approvedSellerCount: number;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** One seller's access to the brand. */
export class AdminBrandSellerAccessResource extends BaseResource {
  /** seller_brands id — revoke with POST /admin/catalog/brand-access/:id/revoke. */
  @Expose()
  id: string;

  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  @ApiProperty({ enum: ApprovalStatus })
  @Expose()
  approvalStatus: ApprovalStatus;

  @Expose()
  @Transform(
    ({ obj }) => APPROVAL_STATUS_LABEL[obj.approvalStatus as ApprovalStatus],
  )
  approvalStatusLabel: string;

  @Expose()
  validUntil: Date | null;

  @Expose()
  decisionReason: string | null;

  @Expose()
  decidedAt: Date | null;

  @Expose()
  createdAt: Date;
}

/** GET brands/:id */
export class AdminBrandDetailResource extends AdminBrandResource {
  @Expose()
  @Type(() => AdminBrandSellerAccessResource)
  sellerBrands: AdminBrandSellerAccessResource[];
}
