import { IntersectionType, OmitType } from '@nestjs/swagger';
import {
  ChoiceField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';
import { CreateCategoryDto as TaxonomyCreateCategoryDto } from '@/modules/admin/taxonomy/dto';

/** PATCH /categories/:id — the admin taxonomy form: only the fields sent change. */
export { UpdateCategoryDto } from '@/modules/admin/taxonomy/dto';

export const CATEGORY_LIST_LEVELS = ['SUB', 'ARTICLE_TYPE'] as const;
export type CategoryListLevel = (typeof CATEGORY_LIST_LEVELS)[number];

/** GET /categories — active sub-categories and product types (departments: GET /departments). */
export class CategoryListQueryDto {
  /** Everything under this department. */
  @IdField('Department', { optional: true })
  departmentId?: string;

  /** Direct children of this department or sub-category. */
  @IdField('Parent category', { optional: true })
  parentId?: string;

  /** SUB or ARTICLE_TYPE (where products are created); default both. */
  @ChoiceField(CATEGORY_LIST_LEVELS, 'Level', { optional: true })
  level?: CategoryListLevel;

  /** Part of the name. */
  @TextField('Search text', 100, { optional: true })
  search?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  /** Default 20, at most 100. */
  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

class CategoryParentDto {
  /** A department (→ a sub-category) or a sub-category (→ a product type). */
  @IdField('Parent category')
  parentId!: string;
}

/**
 * POST /categories — the admin taxonomy form, always under a parent (a top-level category is a
 * department: POST /departments).
 */
export class CreateCategoryDto extends IntersectionType(
  OmitType(TaxonomyCreateCategoryDto, ['parentId'] as const),
  CategoryParentDto,
) {}
