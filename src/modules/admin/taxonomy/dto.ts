import { ApiSchema } from '@nestjs/swagger';
import { AttributeInputType, Gender } from '@prisma/client';
import {
  BooleanField,
  CodeField,
  EnumField,
  IdField,
  IntField,
  NestedListField,
  ObjectField,
  TextField,
  TextListField,
} from '@/common/validation/fields';

// ------------------------------------------------------------- categories

@ApiSchema({ name: 'AdminCreateCategoryDto' })
export class CreateCategoryDto {
  @TextField('Category name', 120, { min: 2 })
  name!: string;

  /** Web name used in links and in the category path. Default: made from the name. */
  @TextField('Web name', 140, { optional: true })
  slug?: string;

  /**
   * Empty → a main category. Under a main category → a sub-category. Under a sub-category →
   * a product type (where products are created).
   */
  @IdField('Parent category', { optional: true })
  parentId?: string;

  /** Position among its siblings. Default: last. */
  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;

  /** 4, 6 or 8 digits; pre-filled on new products of this category. */
  @TextField('Default HSN code', 8, { optional: true })
  defaultHsnCode?: string;

  @BooleanField('Returnable', { optional: true })
  isReturnable?: boolean;

  @BooleanField('Exchangeable', { optional: true })
  isExchangeable?: boolean;

  @IntField('Return window (days)', { optional: true, min: 0, max: 90 })
  returnWindowDays?: number;
}

/** Only the fields sent are changed. The parent cannot be changed (it decides the level). */
export class UpdateCategoryDto {
  @TextField('Category name', 120, { optional: true, min: 2 })
  name?: string;

  /** Changing it also changes the path of every category below this one. */
  @TextField('Web name', 140, { optional: true })
  slug?: string;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;

  /** null or "" clears it. */
  @TextField('Default HSN code', 8, { optional: true })
  defaultHsnCode?: string | null;

  @BooleanField('Returnable', { optional: true })
  isReturnable?: boolean;

  @BooleanField('Exchangeable', { optional: true })
  isExchangeable?: boolean;

  @IntField('Return window (days)', { optional: true, min: 0, max: 90 })
  returnWindowDays?: number;

  /**
   * false hides the category and everything below it from sellers' forms; existing products stay.
   */
  @BooleanField('Active', { optional: true })
  isActive?: boolean;
}

// ------------------------------------------------- category attributes

export class CreateAttributeDto {
  /** Key in a product's `attributes`, e.g. "sleeve_length". Cannot be changed later. */
  @TextField('Code', 60)
  code!: string;

  @TextField('Label', 80)
  label!: string;

  /** Cannot be changed later. */
  @EnumField(AttributeInputType, 'Input type')
  inputType!: AttributeInputType;

  /** Required for SELECT / MULTI_SELECT; not allowed for the other types. */
  @TextListField('Options', 'Option', 300, 100, {
    optional: true,
    allowEmpty: true,
  })
  allowedValues?: string[];

  @BooleanField('Mandatory', { optional: true })
  isMandatory?: boolean;

  /** Shown as a filter on listing pages. */
  @BooleanField('Filterable', { optional: true })
  isFilterable?: boolean;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;
}

export class UpdateAttributeDto {
  @TextField('Label', 80, { optional: true })
  label?: string;

  /** The full new list. Options that products still use cannot be removed. */
  @TextListField('Options', 'Option', 300, 100, {
    optional: true,
    allowEmpty: true,
  })
  allowedValues?: string[];

  @BooleanField('Mandatory', { optional: true })
  isMandatory?: boolean;

  @BooleanField('Filterable', { optional: true })
  isFilterable?: boolean;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;
}

// ------------------------------------------------------------ size groups

export class SizeOptionDto {
  /** e.g. "XS", "32", "UK-7", "3-4Y". */
  @TextField('Size code', 20)
  code!: string;

  /** What sellers and buyers see, e.g. "UK 7". */
  @TextField('Size name', 20)
  name!: string;
}

export class CreateSizeGroupDto {
  /** e.g. FOOTWEAR_UK. Cannot be changed later. */
  @CodeField('Code', 60)
  code!: string;

  @TextField('Name', 120)
  name!: string;

  @TextField('Description', 500, { optional: true })
  description?: string;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;

  /** Default size-chart template: measurement columns, standard rows, how-to-measure. */
  @ObjectField('Size chart template', { optional: true })
  sizeChartConfig?: Record<string, unknown>;

  /** In display order. */
  @NestedListField(() => SizeOptionDto, 'Sizes', 100, { optional: true })
  sizes?: SizeOptionDto[];
}

export class UpdateSizeGroupDto {
  @TextField('Name', 120, { optional: true })
  name?: string;

  /** null clears it. */
  @TextField('Description', 500, { optional: true })
  description?: string | null;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;

  @BooleanField('Active', { optional: true })
  isActive?: boolean;

  /** null clears it. */
  @ObjectField('Size chart template', { optional: true })
  sizeChartConfig?: Record<string, unknown> | null;
}

export class AddSizeDto extends SizeOptionDto {
  /** Default: after the last size. */
  @IntField('Sort order', { optional: true, min: 0, max: 30000 })
  sortOrder?: number;
}

/**
 * A size's code and name cannot be changed (product sizes store the name): add a new size and
 * turn the old one off instead.
 */
export class UpdateSizeDto {
  @IntField('Sort order', { optional: true, min: 0, max: 30000 })
  sortOrder?: number;

  @BooleanField('Active', { optional: true })
  isActive?: boolean;
}

// ------------------------------------------- category ↔ size group

export class AddCategorySizeGroupDto {
  @IdField('Size group')
  sizeGroupId!: string;

  /** Empty → every gender; otherwise only products of this gender get these sizes. */
  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender | null;

  /** The group offered first. Only one default per category and gender. */
  @BooleanField('Default', { optional: true })
  isDefault?: boolean;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;

  /** This category's own size-chart template (overrides the size group's). */
  @ObjectField('Size chart template', { optional: true })
  sizeChartConfig?: Record<string, unknown>;
}

export class UpdateCategorySizeGroupDto {
  @BooleanField('Default', { optional: true })
  isDefault?: boolean;

  @IntField('Sort order', { optional: true, min: 0, max: 100000 })
  sortOrder?: number;

  /** null → use the size group's template again. */
  @ObjectField('Size chart template', { optional: true })
  sizeChartConfig?: Record<string, unknown> | null;
}
