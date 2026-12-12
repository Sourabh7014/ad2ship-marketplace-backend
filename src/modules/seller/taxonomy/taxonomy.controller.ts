import { Controller, Get, Param, Query } from '@nestjs/common';
import { SuccessMessage } from '@/common/messages/app-error';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CategoryQueryDto, CategorySizesQueryDto } from './taxonomy.dto';
import {
  CategoryAttributeResource,
  CategoryResource,
  CategorySizeResource,
  SizeGroupResource,
} from './taxonomy.resource';
import { TaxonomyService } from './taxonomy.service';

/**
 * Public, read-only reference data (no login): categories and standard sizes.
 * The tree is master → sub → article type; gender is a product attribute, so there are
 * no domain / department levels.
 */
@Controller('taxonomy')
export class TaxonomyController {
  constructor(private readonly taxonomy: TaxonomyService) {}

  @Get('hierarchy')
  @SuccessMessage('CATEGORY_OPTIONS_LOADED')
  async hierarchy() {
    const roots = await this.taxonomy.getHierarchy();
    return ResponseBuilder.success(CategoryResource.collection(roots));
  }

  /** ?parentId=<id>|root &level=1|2|3|MASTER|SUB|ARTICLE_TYPE */
  @Get('categories')
  @SuccessMessage('CATEGORY_OPTIONS_LOADED')
  async categories(@Query() query: CategoryQueryDto) {
    const rows = await this.taxonomy.getCategories(query);
    return ResponseBuilder.success(CategoryResource.collection(rows));
  }

  @Get('size-groups')
  @SuccessMessage('SIZE_GROUPS_LOADED')
  async sizeGroups() {
    const groups = await this.taxonomy.getSizeGroups();
    return ResponseBuilder.success(SizeGroupResource.collection(groups));
  }

  /** ?gender=MEN|WOMEN|BOYS|GIRLS|UNISEX narrows to the groups for that product gender. */
  @Get('categories/:id/sizes')
  @SuccessMessage('CATEGORY_SIZES_LOADED')
  async categorySizes(
    @Param('id') id: string,
    @Query() query: CategorySizesQueryDto,
  ) {
    const rows = await this.taxonomy.getCategorySizes(
      parseId(id),
      query.gender,
    );
    return ResponseBuilder.success(CategorySizeResource.collection(rows));
  }

  /**
   * Fields of the product form for an article type (fabric, fit, sleeve…), including those
   * inherited from its parent categories. Product `attributes` are checked against this list.
   */
  @Get('categories/:id/attributes')
  @SuccessMessage('CATEGORY_ATTRIBUTES_LOADED')
  async categoryAttributes(@Param('id') id: string) {
    const rows = await this.taxonomy.getCategoryAttributes(parseId(id));
    return ResponseBuilder.success(CategoryAttributeResource.collection(rows));
  }
}
