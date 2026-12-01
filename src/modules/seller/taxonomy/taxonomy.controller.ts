import { Controller, Get, Param, Query } from '@nestjs/common';
import { SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { CategoryQueryDto, CategorySizesQueryDto } from './taxonomy.dto';
import { TaxonomyService } from './taxonomy.service';

/**
 * Public, read-only reference data (no login): categories and standard sizes.
 * The tree is master → sub → article type; gender is a product attribute, so there are
 * no domain / department levels.
 */
@Controller('seller-api/taxonomy')
export class TaxonomyController {
  constructor(private readonly taxonomy: TaxonomyService) {}

  @Get('hierarchy')
  @SuccessMessage('CATEGORY_OPTIONS_LOADED')
  hierarchy() {
    return this.taxonomy.getHierarchy();
  }

  /** ?parentId=<id>|root &level=1|2|3|MASTER|SUB|ARTICLE_TYPE */
  @Get('categories')
  @SuccessMessage('CATEGORY_OPTIONS_LOADED')
  categories(@Query() query: CategoryQueryDto) {
    return this.taxonomy.getCategories(query);
  }

  @Get('size-groups')
  @SuccessMessage('SIZE_GROUPS_LOADED')
  sizeGroups() {
    return this.taxonomy.getSizeGroups();
  }

  /** ?gender=MEN|WOMEN|BOYS|GIRLS|UNISEX narrows to the groups for that product gender. */
  @Get('categories/:id/sizes')
  @SuccessMessage('CATEGORY_SIZES_LOADED')
  categorySizes(
    @Param('id') id: string,
    @Query() query: CategorySizesQueryDto,
  ) {
    return this.taxonomy.getCategorySizes(parseId(id), query.gender);
  }
}
