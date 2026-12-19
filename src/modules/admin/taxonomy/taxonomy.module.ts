import { IdResource } from '@/common/resources/id.resource';
import {
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { CategoryAttributeResource } from '@/modules/seller/taxonomy/taxonomy.resource';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminTaxonomyService } from './admin-taxonomy.service';
import {
  AddCategorySizeGroupDto,
  AddSizeDto,
  CreateAttributeDto,
  CreateCategoryDto,
  CreateSizeGroupDto,
  UpdateAttributeDto,
  UpdateCategoryDto,
  UpdateCategorySizeGroupDto,
  UpdateSizeDto,
  UpdateSizeGroupDto,
} from './dto';
import {
  AdminCategoryDetailResource,
  AdminCategoryNodeResource,
  AdminSizeGroupResource,
} from './taxonomy.resource';

/**
 * The category tree, the product form of each category, size lists and which sizes each category
 * offers. Every route needs catalog.taxonomy.manage (seed role CATALOG_QC has it).
 */
@ApiTags('Admin / Taxonomy')
@Controller('taxonomy')
@AdminAccess(ADMIN_PERMISSION.TAXONOMY_MANAGE)
export class AdminTaxonomyController {
  constructor(private readonly taxonomy: AdminTaxonomyService) {}

  // ------------------------------------------------------------ categories

  /** The whole tree in `data.categories`, inactive categories included. */
  @ApiOperation({ summary: 'Get the complete category tree' })
  @ApiResult(AdminCategoryNodeResource, { list: true, key: 'categories' })
  @Get('categories')
  @SuccessMessage('CATEGORIES_LOADED')
  async tree() {
    const roots = await this.taxonomy.tree();
    return ResponseBuilder.success({
      categories: AdminCategoryNodeResource.collection(roots),
    });
  }

  @ApiOperation({ summary: 'Get category configuration' })
  @ApiResult(AdminCategoryDetailResource)
  @Get('categories/:id')
  @SuccessMessage('CATEGORY_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.taxonomy.detail(parseId(id));
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  /** { name, parentId?, slug?, sortOrder?, defaultHsnCode?, isReturnable?, isExchangeable?, returnWindowDays? } */
  @ApiOperation({ summary: 'Create a category' })
  @ApiResult(AdminCategoryDetailResource)
  @Post('categories')
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateCategoryDto,
  ) {
    const row = await this.taxonomy.createCategory(adminContext(admin), dto);
    return ResponseBuilder.success(
      AdminCategoryDetailResource.transform(row),
      successText('CATEGORY_CREATED', { category: row.name }),
    );
  }

  @ApiOperation({ summary: 'Update a category' })
  @ApiResult(AdminCategoryDetailResource)
  @Patch('categories/:id')
  @SuccessMessage('CATEGORY_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    const row = await this.taxonomy.updateCategory(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  /** Only an unused category; otherwise turn it off with PATCH { isActive: false }. */
  @ApiOperation({ summary: 'Delete a category' })
  @ApiResult(IdResource)
  @Delete('categories/:id')
  @SuccessMessage('CATEGORY_DELETED')
  async remove(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.taxonomy.deleteCategory(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(data);
  }

  // -------------------------------------------------------- product details

  /** { code, label, inputType, allowedValues?, isMandatory?, isFilterable?, sortOrder? } */
  @ApiOperation({ summary: 'Create a category attribute' })
  @ApiResult(CategoryAttributeResource)
  @Post('categories/:id/attributes')
  @SuccessMessage('ATTRIBUTE_CREATED')
  async createAttribute(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: CreateAttributeDto,
  ) {
    const row = await this.taxonomy.createAttribute(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(CategoryAttributeResource.transform(row));
  }

  @ApiOperation({ summary: 'Update an attribute' })
  @ApiResult(CategoryAttributeResource)
  @Patch('attributes/:attributeId')
  @SuccessMessage('ATTRIBUTE_UPDATED')
  async updateAttribute(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('attributeId') attributeId: string,
    @Body() dto: UpdateAttributeDto,
  ) {
    const row = await this.taxonomy.updateAttribute(
      adminContext(admin),
      parseId(attributeId, 'attributeId'),
      dto,
    );
    return ResponseBuilder.success(CategoryAttributeResource.transform(row));
  }

  @ApiOperation({ summary: 'Remove an attribute' })
  @ApiResult(IdResource)
  @Delete('attributes/:attributeId')
  @SuccessMessage('ATTRIBUTE_DELETED')
  async deleteAttribute(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('attributeId') attributeId: string,
  ) {
    const data = await this.taxonomy.deleteAttribute(
      adminContext(admin),
      parseId(attributeId, 'attributeId'),
    );
    return ResponseBuilder.success(data);
  }

  // ------------------------------------------- category ↔ size groups

  /** { sizeGroupId, gender?, isDefault?, sortOrder?, sizeChartConfig? } — answers with the category. */
  @ApiOperation({ summary: 'Attach a size group' })
  @ApiResult(AdminCategoryDetailResource)
  @Post('categories/:id/size-groups')
  @SuccessMessage('CATEGORY_SIZE_GROUP_ADDED')
  async addCategorySizeGroup(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: AddCategorySizeGroupDto,
  ) {
    const row = await this.taxonomy.addCategorySizeGroup(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  @ApiOperation({ summary: 'Update a category size group' })
  @ApiResult(AdminCategoryDetailResource)
  @Patch('category-size-groups/:mappingId')
  @SuccessMessage('CATEGORY_SIZE_GROUP_UPDATED')
  async updateCategorySizeGroup(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('mappingId') mappingId: string,
    @Body() dto: UpdateCategorySizeGroupDto,
  ) {
    const row = await this.taxonomy.updateCategorySizeGroup(
      adminContext(admin),
      parseId(mappingId, 'mappingId'),
      dto,
    );
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  @ApiOperation({ summary: 'Detach a size group' })
  @ApiResult(AdminCategoryDetailResource)
  @Delete('category-size-groups/:mappingId')
  @SuccessMessage('CATEGORY_SIZE_GROUP_REMOVED')
  async removeCategorySizeGroup(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('mappingId') mappingId: string,
  ) {
    const row = await this.taxonomy.removeCategorySizeGroup(
      adminContext(admin),
      parseId(mappingId, 'mappingId'),
    );
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  // ----------------------------------------------------------- size groups

  /** Every size group with its sizes, inactive ones included, in `data.sizeGroups`. */
  @ApiOperation({ summary: 'List size groups' })
  @ApiResult(AdminSizeGroupResource, { list: true, key: 'sizeGroups' })
  @Get('size-groups')
  @SuccessMessage('SIZE_GROUPS_LOADED')
  async sizeGroups() {
    const rows = await this.taxonomy.listSizeGroups();
    return ResponseBuilder.success({
      sizeGroups: AdminSizeGroupResource.collection(rows),
    });
  }

  /** { code, name, description?, sortOrder?, sizeChartConfig?, sizes?: [{ code, name }] } */
  @ApiOperation({ summary: 'Create a size group' })
  @ApiResult(AdminSizeGroupResource)
  @Post('size-groups')
  @SuccessMessage('SIZE_GROUP_CREATED')
  async createSizeGroup(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateSizeGroupDto,
  ) {
    const row = await this.taxonomy.createSizeGroup(adminContext(admin), dto);
    return ResponseBuilder.success(AdminSizeGroupResource.transform(row));
  }

  @ApiOperation({ summary: 'Update a size group' })
  @ApiResult(AdminSizeGroupResource)
  @Patch('size-groups/:id')
  @SuccessMessage('SIZE_GROUP_UPDATED')
  async updateSizeGroup(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateSizeGroupDto,
  ) {
    const row = await this.taxonomy.updateSizeGroup(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminSizeGroupResource.transform(row));
  }

  @ApiOperation({ summary: 'Delete a size group' })
  @ApiResult(IdResource)
  @Delete('size-groups/:id')
  @SuccessMessage('SIZE_GROUP_DELETED')
  async deleteSizeGroup(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.taxonomy.deleteSizeGroup(
      adminContext(admin),
      parseId(id),
    );
    return ResponseBuilder.success(data);
  }

  /** { code, name, sortOrder? } — answers with the whole size group. */
  @ApiOperation({ summary: 'Add a size' })
  @ApiResult(AdminSizeGroupResource)
  @Post('size-groups/:id/sizes')
  @SuccessMessage('SIZE_OPTION_ADDED')
  async addSize(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: AddSizeDto,
  ) {
    const row = await this.taxonomy.addSize(
      adminContext(admin),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminSizeGroupResource.transform(row));
  }

  /** { sortOrder?, isActive? } — answers with the whole size group. */
  @ApiOperation({ summary: 'Edit a size' })
  @ApiResult(AdminSizeGroupResource)
  @Patch('sizes/:sizeId')
  @SuccessMessage('SIZE_UPDATED')
  async updateSize(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('sizeId') sizeId: string,
    @Body() dto: UpdateSizeDto,
  ) {
    const row = await this.taxonomy.updateSize(
      adminContext(admin),
      parseId(sizeId, 'sizeId'),
      dto,
    );
    return ResponseBuilder.success(AdminSizeGroupResource.transform(row));
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminTaxonomyController],
  providers: [AdminTaxonomyService],
  exports: [AdminTaxonomyService],
})
export class AdminTaxonomyModule {}
