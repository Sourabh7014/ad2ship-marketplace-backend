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
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { IdResource } from '@/common/resources/id.resource';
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
import { DepartmentCatalogService } from './departments.service';
import {
  CreateDepartmentDto,
  DepartmentListQueryDto,
  UpdateDepartmentDto,
} from './dto/department.dto';

const TAXONOMY_ADMIN = { ADMIN: ADMIN_PERMISSION.TAXONOMY_MANAGE };

/** Departments (top-level categories). Everyone reads; admins add, change and delete. */
@ApiTags('Catalog: departments')
@Controller('departments')
@UseGuards(RolesGuard)
export class CatalogDepartmentsController {
  constructor(private readonly departments: DepartmentCatalogService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'Active departments (no token)' })
  @ApiOkResponse({ description: '`data.departments` with paging in `meta`.' })
  @SuccessMessage('DEPARTMENTS_LOADED')
  async list(@Query() query: DepartmentListQueryDto) {
    const { data, meta } = await this.departments.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(
        CatalogCategoryResource.collection(data),
        meta,
        'departments',
      )
      .build();
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'A department with its sub-categories' })
  @ApiOkResponse({ description: 'The department.' })
  @ApiNotFoundResponse({ description: 'Missing, off, or not a department.' })
  @SuccessMessage('DEPARTMENT_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.departments.detail(parseId(id));
    return ResponseBuilder.success(
      CatalogCategoryDetailResource.transform(row),
    );
  }

  @Post()
  @Roles(TAXONOMY_ADMIN)
  @ApiOperation({ summary: 'Add a department (admin)' })
  @ApiCreatedResponse({ description: 'The new department.' })
  @ApiBadRequestResponse({ description: 'Invalid details.' })
  @ApiConflictResponse({ description: 'Name or web name already used.' })
  async create(
    @CurrentActor() actor: CatalogActor,
    @Body() dto: CreateDepartmentDto,
  ) {
    const row = await this.departments.create(adminContextOf(actor), dto);
    return ResponseBuilder.success(
      AdminCategoryDetailResource.transform(row),
      successText('DEPARTMENT_CREATED', { department: row.name }),
    );
  }

  @Patch(':id')
  @Roles(TAXONOMY_ADMIN)
  @ApiOperation({
    summary: 'Change a department (admin)',
    description: 'isActive false hides it and everything below it.',
  })
  @ApiOkResponse({ description: 'The department after the change.' })
  @ApiNotFoundResponse({ description: 'Missing, or not a department.' })
  @ApiConflictResponse({ description: 'Name or web name already used.' })
  @SuccessMessage('DEPARTMENT_UPDATED')
  async update(
    @CurrentActor() actor: CatalogActor,
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    const row = await this.departments.update(
      adminContextOf(actor),
      parseId(id),
      dto,
    );
    return ResponseBuilder.success(AdminCategoryDetailResource.transform(row));
  }

  @Delete(':id')
  @Roles(TAXONOMY_ADMIN)
  @ApiOperation({
    summary: 'Delete an empty department (admin)',
    description:
      'Refused (409) while it has sub-categories or anything else uses it: turn it off instead.',
  })
  @ApiOkResponse({ description: '`data.id`' })
  @ApiNotFoundResponse({ description: 'Missing, or not a department.' })
  @ApiConflictResponse({ description: 'Still in use.' })
  @SuccessMessage('DEPARTMENT_DELETED')
  async remove(@CurrentActor() actor: CatalogActor, @Param('id') id: string) {
    const row = await this.departments.remove(
      adminContextOf(actor),
      parseId(id),
    );
    return ResponseBuilder.success(IdResource.transform(row));
  }
}
