import { ApiProperty } from '@nestjs/swagger';
import { AttributeInputType, CategoryLevel, Gender } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { ATTRIBUTE_INPUT_TYPE_LABEL } from '@/common/messages/labels';

/** One field of the product form (a category_attributes row). */
export class CategoryAttributeResource extends BaseResource {
  @Expose()
  id: string;

  /** The key to use in the product's `attributes` object, e.g. "fabric". */
  @Expose()
  code: string;

  @Expose()
  label: string;

  @ApiProperty({ enum: AttributeInputType })
  @Expose()
  inputType: AttributeInputType;

  @Expose()
  @Transform(
    ({ obj }) =>
      ATTRIBUTE_INPUT_TYPE_LABEL[obj.inputType as AttributeInputType],
  )
  inputTypeLabel: string;

  /** Choices for SELECT / MULTI_SELECT; empty = free text. */
  @Expose()
  allowedValues: string[];

  @Expose()
  isMandatory: boolean;

  @Expose()
  isFilterable: boolean;

  @Expose()
  sortOrder: number;

  /** The category the attribute is defined on (this one or a parent). */
  @Expose()
  categoryId: string;
}

/** Numeric levels kept for the seller panel: 1 master → 2 sub → 3 article type. */
export const LEVEL_NUMBER: Record<CategoryLevel, number> = {
  MASTER: 1,
  SUB: 2,
  ARTICLE_TYPE: 3,
};

export class SizeResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  sizeGroupId: string;

  @Expose()
  code: string;

  @Expose()
  name: string;

  @Expose()
  sortOrder: number;
}

export class SizeGroupResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  name: string;

  @Expose()
  description: string | null;

  @Expose()
  sizeChartConfig: unknown;

  @Expose()
  @Type(() => SizeResource)
  sizes: SizeResource[];
}

/** A category_size_groups row: a size group offered for a category (optionally per gender). */
export class CategorySizeResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  isDefault: boolean;

  @ApiProperty({ enum: Gender, nullable: true })
  @Expose()
  gender: Gender | null;

  /** The chart to show: this article type's own template, else the size group's. */
  @Expose()
  @Transform(({ obj }) => obj.sizeChartConfig ?? obj.sizeGroup.sizeChartConfig)
  sizeChartConfig: unknown;

  @Expose()
  @Type(() => SizeGroupResource)
  sizeGroup: SizeGroupResource;
}

/**
 * A categories row. `categorySizes` and `children` are present only when the service
 * attached them (article types carry their size groups; parents carry their children).
 */
export class CategoryResource extends BaseResource {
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

  @Expose()
  @Transform(({ obj }) => LEVEL_NUMBER[obj.level as CategoryLevel])
  level: number;

  @ApiProperty({ enum: CategoryLevel })
  @Expose()
  @Transform(({ obj }) => obj.level)
  levelKey: CategoryLevel;

  @Expose()
  imageKey: string | null;

  @Expose()
  @Type(() => CategorySizeResource)
  categorySizes?: CategorySizeResource[];

  @Expose()
  @Type(() => CategoryResource)
  children?: CategoryResource[];
}
