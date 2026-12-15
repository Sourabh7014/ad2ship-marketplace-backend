import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { IdResource } from '@/common/resources/id.resource';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { ADMIN_PERMISSION } from '@/modules/admin/admin-access';
import { AdminCategoryDetailResource } from '@/modules/admin/taxonomy/taxonomy.resource';
import { adminContextOf, CatalogActor } from '../auth/catalog-role';
import { CurrentActor, Public, Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  CatalogCategoryDetailResource,
  CatalogCategoryResource,
} from '../taxonomy/taxonomy.resource';
import { CategoryCatalogService } from './categories.service';
import {
  CategoryListQueryDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/category.dto';

/** Taxonomy changes need catalog.taxonomy.manage; sellers only pick categories. */
const TAXONOMY_ADMIN = { ADMIN: ADMIN_PERMISSION.TAXONOMY_MANAGE };

/** Sub-categories and product types. Everyone reads; admins add, change and delete. */
@ApiTags('Catalog: categories')
@Controller('categories')
@UseGuards(RolesGuard)
export class CatalogCategoriesController {
  constructor(private readonly categories: CategoryCatalogService) {}

  @ApiResult(CatalogCategoryResource, {
    page: 'categories',
    description: '`data.categories` with paging in `meta`.',
  })
  @Get()
  @Public()
  @ApiOperation({
    summary: 'Active sub-categories and product types (no token)',
    description: 'Filters: departmentId, parentId, level, search. Paged.',
  })
  @ApiNotFoundResponse({ description: 'departmentId not found.' })
  @SuccessMessage('CATEGORIES_LOADED')
  async list(@Query() query: CategoryListQueryDto) {
    const { data, meta } = await this.categories.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        CatalogCategoryResource.collection(data),
        meta,
        'categories',
      )
      .build();
  }

  @ApiResult(CatalogCategoryDetailResource, { description: 'The category.' })
  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'A category with its parents and children' })
  @ApiNotFoundResponse({ description: 'Missing, off, or a department.' })
  @SuccessMessage('CATEGORY_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.categories.detail(parseId(id));
    return ResponseBuilder.success(
      CatalogCategoryDetailResource.transform(row),
    );
  }

  @ApiResult(AdminCategoryDetailResource, { description: 'The new category.' })
  @Post()
  @Roles(TAXONOMY_ADMIN)
  @ApiOperation({
    summary: 'Add a category (admin)',
    description:
      'Under a department → sub-category; under a sub-category → product type.',
  })
  @ApiBadRequestResponse({ description: 'Invalid details or parent level.' })
  @ApiConflictResponse({ description: 'Name or web name already used.' })
  async create(
    @CurrentActor() actor: CatalogActor,
    @Body() dto: CreateCategoryDto,
  ) {
    const row = await this.categories.create(adminContextOf(actor), dto);
    return ResponseBuilder.success(
      AdminCategoryDetailResource.transform(row),
      successText('CATEGORY_CREATED', { category: row.name }),
    );
  }

  @ApiResult(AdminCategoryDetailResource, {
    description: 'The category after the change.',
  })
  @Patch(':id')
  @Roles(TAXONOMY_ADMIN)
  @ApiOperation({
    summary: 'Change a category (admin)',
    description: 'isActive false hides it and everything below it.',
  })
  @ApiNotFoundResponse({ description: 'Missing, or a department.' })
  @ApiConflictResponse({ description: 'Name or web name already used.' })
  @SuccessMessage('CATEGORY_UPDATED')
  async update(
    @CurrentActor() actor: CatalogActor,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    const row = await this.categories.update(
      adminContextOf(actor),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  @ApiResult(IdResource, { description: '`data.id`' })
  @Delete(':id')
  @Roles(TAXONOMY_ADMIN)
  @ApiOperation({
    summary: 'Delete an unused category (admin)',
    description:
      'Refused (409) while products, sub-categories, size charts or seller approvals use it: turn it off instead.',
  })
  @ApiNotFoundResponse({ description: 'Missing, or a department.' })
  @ApiConflictResponse({ description: 'Still in use.' })
  @SuccessMessage('CATEGORY_DELETED')
  async remove(@CurrentActor() actor: CatalogActor, @Param('id') id: string) {
    const row = await this.categories.remove(
      adminContextOf(actor),
      parseId(id),
    );
    return ResponseBuilder.success(IdResource.transform(row));
  }
}
