import { OmitType } from '@nestjs/swagger';
import { IntField, TextField } from '@/common/validation/fields';
import {
  CreateCategoryDto as TaxonomyCreateCategoryDto,
  UpdateCategoryDto as TaxonomyUpdateCategoryDto,
} from '@/modules/admin/taxonomy/dto';

/** GET /departments — active departments (top-level categories). */
export class DepartmentListQueryDto {
  /** Part of the name. */
  @TextField('Search text', 100, { optional: true })
  search?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  /** Default 20, at most 100. */
  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** POST /departments — the admin taxonomy form without a parent. */
export class CreateDepartmentDto extends OmitType(TaxonomyCreateCategoryDto, [
  'parentId',
] as const) {}

/** PATCH /departments/:id — only the fields sent change; isActive false hides the whole branch. */
export class UpdateDepartmentDto extends TaxonomyUpdateCategoryDto {}
