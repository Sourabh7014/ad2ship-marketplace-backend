import { ApiProperty } from '@nestjs/swagger';
import { CategoryLevel } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { CATEGORY_LEVEL_LABEL } from '@/common/messages/labels';
import { BaseResource } from '@/common/resources/base.resource';

/** A department or category on the public routes. */
export class CatalogCategoryResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  parentId: string | null;

  @Expose()
  name: string;

  @Expose()
  slug: string;

  /** Web names from the department down, e.g. "apparel/topwear/tshirts". */
  @Expose()
  path: string;

  /** MASTER (department), SUB or ARTICLE_TYPE (products are created here). */
  @ApiProperty({ enum: CategoryLevel })
  @Expose()
  level: CategoryLevel;

  @Expose()
  @Transform(({ obj }) => CATEGORY_LEVEL_LABEL[obj.level as CategoryLevel])
  levelLabel: string;

  @Expose()
  sortOrder: number;

  @Expose()
  imageKey: string | null;

  /** Active categories directly below (lists only). */
  @Expose()
  @Transform(({ obj }) => obj._count?.children)
  childCount?: number;
}

export class CatalogCategoryDetailResource extends CatalogCategoryResource {
  /** Department first (empty for a department). */
  @Expose()
  @Type(() => CatalogCategoryResource)
  ancestors: CatalogCategoryResource[];

  /** Active categories directly below. */
  @Expose()
  @Type(() => CatalogCategoryResource)
  children: CatalogCategoryResource[];
}
