import {
  BooleanField,
  IntField,
  TextField,
  TextListField,
} from '@/common/validation/fields';

export class AddVariantsDto {
  /** Sizes from GET /seller/taxonomy/categories/:id/sizes (name or code), e.g. ["S", "M", "L"]. */
  @TextListField('Sizes', 'Size', 40, 20)
  sizes!: string[];

  /** EAN / GTIN — only when adding one size (set the others later with PATCH). */
  @TextField('Barcode', 40, { optional: true })
  barcode?: string;
}

export class UpdateVariantDto {
  /** `null` removes the barcode. */
  @TextField('Barcode', 40, { optional: true })
  barcode?: string | null;

  /** Turn a size off instead of deleting it once the product has been live. */
  @BooleanField('Active', { optional: true })
  isActive?: boolean;

  @IntField('Size order', { optional: true, min: 0, max: 32767 })
  sizeSortOrder?: number;
}
