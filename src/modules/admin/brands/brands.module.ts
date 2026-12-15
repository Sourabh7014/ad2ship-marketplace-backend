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
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { ApiResult } from '@/common/swagger/api-result';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess, adminContext } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import { AdminBrandsService } from './brands.service';
import {
  AdminBrandDetailResource,
  AdminBrandResource,
} from './brands.resource';
import { BrandListQueryDto, CreateBrandDto, UpdateBrandDto } from './dto';

/** Brand master. Every route needs catalog.taxonomy.manage. */
@ApiTags('Admin / Brands')
@Controller('brands')
@AdminAccess(ADMIN_PERMISSION.TAXONOMY_MANAGE)
export class AdminBrandsController {
  constructor(private readonly brands: AdminBrandsService) {}

  /** ?q &status &type &ownerSellerId &page &limit — `data.brands`. */
  @ApiOperation({ summary: 'List brands' })
  @ApiResult(AdminBrandResource, { page: 'brands' })
  @Get()
  @SuccessMessage('BRANDS_LOADED')
  async list(@Query() query: BrandListQueryDto) {
    const { data, meta } = await this.brands.list(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminBrandResource.collection(data), meta, 'brands')
      .build();
  }

  @ApiOperation({ summary: 'Get brand details' })
  @ApiResult(AdminBrandDetailResource)
  @Get(':id')
  @SuccessMessage('BRAND_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.brands.detail(parseId(id));
    return ResponseBuilder.success(AdminBrandDetailResource.transform(row));
  }

  /** { name, slug?, description?, ownerSellerId? } */
  @ApiOperation({ summary: 'Create a brand' })
  @ApiResult(AdminBrandDetailResource)
  @Post()
  async create(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Body() dto: CreateBrandDto,
  ) {
    const row = await this.brands.create(adminContext(admin), dto);
    return ResponseBuilder.success(
      AdminBrandDetailResource.transform(row),
      successText('BRAND_CREATED', { brand: row.name }),
    );
  }

  /** { name?, slug?, description?, status?, ownerSellerId? } */
  @ApiOperation({ summary: 'Update a brand' })
  @ApiResult(AdminBrandDetailResource)
  @Patch(':id')
  @SuccessMessage('BRAND_UPDATED')
  async update(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateBrandDto,
  ) {
    const row = await this.brands.update(adminContext(admin), parseId(id), dto);
    return ResponseBuilder.success(AdminBrandDetailResource.transform(row));
  }

  /** Only an unused brand; otherwise PATCH { status: "INACTIVE" }. */
  @ApiOperation({ summary: 'Delete an unused brand' })
  @ApiResult(IdResource)
  @Delete(':id')
  @SuccessMessage('BRAND_DELETED')
  async remove(
    @CurrentUser() admin: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.brands.remove(adminContext(admin), parseId(id));
    return ResponseBuilder.success(data);
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminBrandsController],
  providers: [AdminBrandsService],
})
export class AdminBrandsModule {}
