import { ApiProperty } from '@nestjs/swagger';
import { ApprovalStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { APPROVAL_STATUS_LABEL } from '@/common/messages/labels';
import { DocumentResource } from '../kyc/kyc.resource';

const approvalLabel = (status: unknown) =>
  status ? APPROVAL_STATUS_LABEL[status as ApprovalStatus] : null;

/** A brand with this seller's access to it (GET /seller/brands). */
export class SellerBrandResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  @Expose()
  logoKey: string | null;

  @Expose()
  description: string | null;

  /** A private label owned by this seller: no approval needed. */
  @Expose()
  isOwnBrand: boolean;

  /** PENDING / APPROVED / REJECTED, or null when access was never requested. */
  @ApiProperty({ enum: ApprovalStatus, nullable: true })
  @Expose()
  @Transform(({ obj }) => obj.access?.approvalStatus ?? null)
  accessStatus: ApprovalStatus | null;

  @Expose()
  @Transform(({ obj }) => approvalLabel(obj.access?.approvalStatus))
  accessStatusLabel: string | null;

  @Expose()
  @Transform(({ obj }) => obj.access?.validUntil ?? null)
  validUntil: Date | null;

  @Expose()
  @Transform(({ obj }) => obj.access?.decisionReason ?? null)
  decisionReason: string | null;

  @Expose()
  @Transform(({ obj }) => obj.access?.createdAt ?? null)
  requestedAt: Date | null;

  /** May create products / listings of this brand right now. */
  @Expose()
  canSell: boolean;

  /** Current trademark certificate / authorisation letters uploaded for this brand. */
  @Expose()
  @Type(() => DocumentResource)
  proofDocuments: DocumentResource[];
}

export class BrandRequestResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  proposedBrandName: string;

  @Expose()
  evidenceKey: string | null;

  @ApiProperty({ enum: ApprovalStatus })
  @Expose()
  requestStatus: ApprovalStatus;

  @Expose()
  @Transform(({ obj }) => approvalLabel(obj.requestStatus))
  requestStatusLabel: string;

  /** The brand created when the request was approved. */
  @Expose()
  createdBrandId: string | null;

  @Expose()
  decisionReason: string | null;

  @Expose()
  decidedAt: Date | null;

  @Expose()
  createdAt: Date;
}

export class CategoryRequestResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  proposedName: string;

  @Expose()
  parentCategoryId: string | null;

  @Expose()
  @Transform(({ obj }) => obj.parentCategory?.name ?? null)
  parentCategoryName: string | null;

  @Expose()
  rationale: string | null;

  @ApiProperty({ enum: ApprovalStatus })
  @Expose()
  requestStatus: ApprovalStatus;

  @Expose()
  @Transform(({ obj }) => approvalLabel(obj.requestStatus))
  requestStatusLabel: string;

  @Expose()
  decisionReason: string | null;

  @Expose()
  decidedAt: Date | null;

  @Expose()
  createdAt: Date;
}

/** An article type the seller may create products in (GET /seller/categories/allowed). */
export class AllowedCategoryResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  parentId: string | null;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  @Expose()
  path: string;

  /** "Apparel › Topwear › T-Shirts" */
  @Expose()
  breadcrumb: string;

  @Expose()
  defaultHsnCode: string | null;

  @Expose()
  isReturnable: boolean;

  @Expose()
  isExchangeable: boolean;

  @Expose()
  returnWindowDays: number;

  /** The approved seller category (master or sub) that grants this article type. */
  @Expose()
  approvedViaCategoryId: string;
}
