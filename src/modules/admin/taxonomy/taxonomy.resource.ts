import { ApiProperty } from '@nestjs/swagger';
import { CategoryLevel, Gender } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CATEGORY_LEVEL_LABEL, GENDER_LABEL } from '@/common/messages/labels';
import {
  CategoryAttributeResource,
  LEVEL_NUMBER,
} from '@/modules/seller/taxonomy/taxonomy.resource';

/** A categories row as admins see it (inactive ones included), with usage counts. */
export class AdminCategoryResource extends BaseResource {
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

  /** MASTER, SUB or ARTICLE_TYPE (products are created in ARTICLE_TYPE). */
  @ApiProperty({ enum: CategoryLevel })
  @Expose()
  level: CategoryLevel;

  @Expose()
  @Transform(({ obj }) => CATEGORY_LEVEL_LABEL[obj.level as CategoryLevel])
  levelLabel: string;

  /** 1 main category → 2 sub-category → 3 product type. */
  @Expose()
  @Transform(({ obj }) => LEVEL_NUMBER[obj.level as CategoryLevel])
  levelNumber: number;

  @Expose()
  sortOrder: number;

  @Expose()
  isActive: boolean;

  @Expose()
  defaultHsnCode: string | null;

  @Expose()
  isReturnable: boolean;

  @Expose()
  isExchangeable: boolean;

  @Expose()
  returnWindowDays: number;

  @Expose()
  @Transform(({ obj }) => obj._count?.products ?? 0)
  productCount: number;

  @Expose()
  @Transform(({ obj }) => obj._count?.children ?? 0)
  childCount: number;

  /** seller_categories rows (any status) on this category. */
  @Expose()
  @Transform(({ obj }) => obj._count?.sellerCategories ?? 0)
  sellerCategoryCount: number;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** GET taxonomy/categories — the tree. */
export class AdminCategoryNodeResource extends AdminCategoryResource {
  @Expose()
  @Type(() => AdminCategoryNodeResource)
  children: AdminCategoryNodeResource[];
}

export class AdminSizeResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  name: string;

  @Expose()
  sortOrder: number;

  @Expose()
  isActive: boolean;
}

export class AdminSizeGroupResource extends BaseResource {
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
  sortOrder: number;

  @Expose()
  isActive: boolean;

  /** Categories that offer this size group. */
  @Expose()
  @Transform(({ obj }) => obj._count?.categories ?? 0)
  categoryCount: number;

  @Expose()
  @Type(() => AdminSizeResource)
  sizes: AdminSizeResource[];
}

/** A category_size_groups row: a size group offered by the category (for one gender or all). */
export class AdminCategorySizeGroupResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: Gender, nullable: true })
  @Expose()
  gender: Gender | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.gender ? GENDER_LABEL[obj.gender as Gender] : 'All genders',
  )
  genderLabel: string;

  @Expose()
  isDefault: boolean;

  @Expose()
  sortOrder: number;

  /** This category's own template; null → the size group's template is used. */
  @Expose()
  sizeChartConfig: unknown;

  @Expose()
  @Type(() => AdminSizeGroupResource)
  sizeGroup: AdminSizeGroupResource;
}

/** GET taxonomy/categories/:id */
export class AdminCategoryDetailResource extends AdminCategoryResource {
  /** Root first. */
  @Expose()
  @Transform(({ obj }) =>
    (
      (obj.ancestors ?? []) as {
        id: string;
        name: string;
        level: CategoryLevel;
        slug: string;
      }[]
    ).map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug,
      level: a.level,
      levelLabel: CATEGORY_LEVEL_LABEL[a.level],
    })),
  )
  ancestors: Record<string, unknown>[];

  @Expose()
  @Type(() => AdminCategoryResource)
  children: AdminCategoryResource[];

  /** Product details defined on this category. */
  @Expose()
  @Type(() => CategoryAttributeResource)
  attributes: CategoryAttributeResource[];

  /** Details defined on parent categories that also apply here (read-only on this screen). */
  @Expose()
  @Type(() => CategoryAttributeResource)
  inheritedAttributes: CategoryAttributeResource[];

  /**
   * Size groups set on this category. Empty → products here use the nearest parent's size
   * groups.
   */
  @Expose()
  @Type(() => AdminCategorySizeGroupResource)
  sizeGroups: AdminCategorySizeGroupResource[];
}
