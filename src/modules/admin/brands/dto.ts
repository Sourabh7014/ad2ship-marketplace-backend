import {
  ChoiceField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

/** ?q &status (ACTIVE / INACTIVE) &type (MARKETPLACE / PRIVATE_LABEL) &ownerSellerId &page &limit */
export class BrandListQueryDto {
  @TextField('Search text', 100, { optional: true })
  q?: string;

  @ChoiceField(['ACTIVE', 'INACTIVE'], 'Status', { optional: true })
  status?: 'ACTIVE' | 'INACTIVE';

  /** MARKETPLACE = any approved seller may sell it; PRIVATE_LABEL = one seller's own brand. */
  @ChoiceField(['MARKETPLACE', 'PRIVATE_LABEL'], 'Brand type', {
    optional: true,
  })
  type?: 'MARKETPLACE' | 'PRIVATE_LABEL';

  @IdField('Owner seller', { optional: true })
  ownerSellerId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export class CreateBrandDto {
  @TextField('Brand name', 150, { min: 2 })
  name!: string;

  /** Default: made from the name. */
  @TextField('Web name', 170, { optional: true })
  slug?: string;

  @TextField('Description', 2000, { optional: true })
  description?: string;

  /** Set → the seller's private label: only that seller may sell it. */
  @IdField('Owner seller', { optional: true })
  ownerSellerId?: string;
}

/** Only the fields sent are changed. */
export class UpdateBrandDto {
  @TextField('Brand name', 150, { optional: true, min: 2 })
  name?: string;

  @TextField('Web name', 170, { optional: true })
  slug?: string;

  /** null clears it. */
  @TextField('Description', 2000, { optional: true })
  description?: string | null;

  /**
   * false: sellers can no longer create products or put listings live in this brand; existing
   * listings stay as they are.
   */
  @ChoiceField(['ACTIVE', 'INACTIVE'], 'Status', { optional: true })
  status?: 'ACTIVE' | 'INACTIVE';

  /** A seller id makes it that seller's private label; null makes it a marketplace brand. */
  @IdField('Owner seller', { optional: true, nullable: true })
  ownerSellerId?: string | null;
}
