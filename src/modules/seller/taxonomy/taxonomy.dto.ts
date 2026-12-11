import { Gender } from '@prisma/client';
import { ChoiceField, EnumField, TextField } from '@/common/validation/fields';

/** Level as a number (1 master, 2 sub, 3 article type) or its name. */
export const LEVEL_INPUTS = [
  '1',
  '2',
  '3',
  'MASTER',
  'SUB',
  'ARTICLE_TYPE',
] as const;

export class CategoryQueryDto {
  /** A category id (UUID, 36 characters), or "root" for top-level categories. */
  @TextField('Parent category', 36, { optional: true })
  parentId?: string;

  @ChoiceField(LEVEL_INPUTS, 'Level', { optional: true })
  level?: string;
}

export class CategorySizesQueryDto {
  /** Only size groups that apply to this product gender (rows for all genders are always included). */
  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender;
}
