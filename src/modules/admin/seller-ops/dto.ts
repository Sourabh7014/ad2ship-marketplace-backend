import { ListingStatus } from '@prisma/client';
import {
  ChoiceField,
  EnumField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

export class SuspendSellerDto {
  /** SUSPENDED (default, temporary) or BLOCKED (e.g. fraud). Both stop the seller panel. */
  @ChoiceField(['SUSPENDED', 'BLOCKED'], 'Account status', { optional: true })
  status?: 'SUSPENDED' | 'BLOCKED';

  /** The seller's onboarding timeline shows it. */
  @TextField('Reason', 1000)
  reason!: string;
}

export class ReactivateSellerDto {
  @TextField('Note', 1000, { optional: true })
  reason?: string;
}

/** ?status &q (seller SKU or product title) &page &limit */
export class AdminListingQueryDto {
  @EnumField(ListingStatus, 'Listing status', { optional: true })
  status?: ListingStatus;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class BlockListingDto {
  /** The seller sees it next to the listing. */
  @TextField('Reason', 500)
  reason!: string;
}

/** ?warehouseId &q (seller SKU) &page &limit */
export class AdminInventoryQueryDto {
  @IdField('Warehouse', { optional: true })
  warehouseId?: string;

  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class PageQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
