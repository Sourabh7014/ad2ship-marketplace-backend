import {
  ChoiceField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

/** ?q &access &page &limit */
export class BrandListQueryDto {
  @TextField('Search text', 100, { optional: true })
  q?: string;

  /** PENDING / APPROVED / REJECTED = my request in that state, NONE = not requested, OWN = my own brands. */
  @ChoiceField(
    ['PENDING', 'APPROVED', 'REJECTED', 'NONE', 'OWN'],
    'Access status',
    { optional: true },
  )
  access?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NONE' | 'OWN';

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** A brand that is not on the marketplace yet. */
export class BrandRequestDto {
  @TextField('Brand name', 150, { min: 2 })
  proposedBrandName!: string;

  /** Trademark certificate / authorisation letter: key from POST /seller/kyc/documents/upload. */
  @TextField('Evidence file', 255, { optional: true })
  evidenceKey?: string;
}

/** A category that is not in the taxonomy yet. */
export class CategoryRequestDto {
  @TextField('Category name', 120, { min: 2 })
  proposedName!: string;

  /** The main category or sub-category it belongs under. */
  @IdField('Parent category', { optional: true })
  parentCategoryId?: string;

  @TextField('Reason', 1000, { optional: true })
  rationale?: string;
}
