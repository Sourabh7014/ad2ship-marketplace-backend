import { ApprovalStatus } from '@prisma/client';
import {
  BooleanField,
  ChoiceField,
  DateField,
  EnumField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';
import {
  PRODUCT_STATUSES,
  ProductStatus,
} from '@/modules/seller/products/dto/product.dto';

/** ?status (DRAFT / ACTIVE, default both) &q &sellerId &categoryId &brandId &page &limit */
export class AdminProductListQueryDto {
  @ChoiceField(PRODUCT_STATUSES, 'Status', { optional: true })
  status?: ProductStatus;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IdField('Product type', { optional: true })
  categoryId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** ?status (default PENDING) &sellerId &brandId &page &limit */
export class CatalogRequestListQueryDto {
  @EnumField(ApprovalStatus, 'Status', { optional: true })
  status?: ApprovalStatus;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  /** Brand access only. */
  @IdField('Brand', { optional: true })
  brandId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class BrandAccessDecisionDto {
  @ChoiceField(['APPROVED', 'REJECTED'], 'Decision')
  status!: 'APPROVED' | 'REJECTED';

  /** Required when rejecting; the seller sees it. */
  @TextField('Reason', 1000, { optional: true })
  reason?: string;

  /** Last day the seller may sell the brand. Left empty → the authorisation letter's expiry date, if any. */
  @DateField('Valid until', { optional: true })
  validUntil?: string;
}

export class BrandRequestDecisionDto {
  @ChoiceField(['APPROVED', 'REJECTED'], 'Decision')
  status!: 'APPROVED' | 'REJECTED';

  @TextField('Reason', 1000, { optional: true })
  reason?: string;

  /** Approve as this name (corrected spelling). Default: the name the seller proposed. */
  @TextField('Brand name', 150, { optional: true, min: 2 })
  brandName?: string;

  /** Approve by linking an existing brand instead of creating a new one. */
  @IdField('Existing brand', { optional: true })
  brandId?: string;

  /** true = the seller's own label (only it may sell it). Default false: other sellers may ask for access. */
  @BooleanField('Private label', { optional: true })
  privateLabel?: boolean;
}

export class CategoryRequestDecisionDto {
  @ChoiceField(['APPROVED', 'REJECTED'], 'Decision')
  status!: 'APPROVED' | 'REJECTED';

  @TextField('Reason', 1000, { optional: true })
  reason?: string;
}
