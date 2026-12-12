import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { SuccessMessage } from '@/common/messages/app-error';
import { USER_STATUS_LABEL } from '@/common/messages/labels';
import { BaseResource } from '@/common/resources/base.resource';
import { parseId } from '@/common/utils/ids';
import { ResponseBuilder } from '@/common/utils/response-builder';
import { AdminAuthModule } from '../auth/admin-auth.module';
import { ADMIN_PERMISSION, AdminAccess } from '../admin-access';
import { AdminAuditModule } from '../audit/audit.module';
import { AuditLogResource } from '../audit/audit.resource';
import {
  AdminListQueryDto,
  AdminStatusReasonDto,
  CreateAdminDto,
  CreateRoleDto,
  UpdateAdminDto,
  UpdateRoleDto,
} from './dto';
import { AdminTeamService } from './team.service';

// --------------------------------------------------------------- resources

const permissionCodes = (role?: {
  permissions?: { permission: { code: string } }[];
}) => (role?.permissions ?? []).map((rp) => rp.permission.code).sort();

export class AdminPermissionResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  description: string | null;
}

export class AdminRoleResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  code: string;

  @Expose()
  name: string;

  @Expose()
  description: string | null;

  /** Built-in roles come from the seed and cannot be changed here. */
  @Expose()
  isSystem: boolean;

  /** Permission codes. */
  @Expose()
  @Transform(({ obj }) => permissionCodes(obj))
  permissions: string[];

  @Expose()
  @Transform(({ obj }) => obj._count?.admins ?? 0)
  adminCount: number;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

export class AdminTeamMemberResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  mobile: string | null;

  @Expose()
  countryCode: string;

  @Expose()
  status: UserStatus;

  @Expose()
  @Transform(({ obj }) => USER_STATUS_LABEL[obj.status as UserStatus])
  statusLabel: string;

  @Expose()
  @Transform(({ obj }) =>
    obj.role
      ? { id: obj.role.id, code: obj.role.code, name: obj.role.name }
      : null,
  )
  role: { id: string; code: string; name: string } | null;

  @Expose()
  isEmailVerified: boolean;

  @Expose()
  isMobileVerified: boolean;

  @Expose()
  lastLogin: Date | null;

  @Expose()
  createdAt: Date;
}

/** GET admins/:id */
export class AdminTeamMemberDetailResource extends AdminTeamMemberResource {
  /** Everything the role allows. */
  @Expose()
  @Transform(({ obj }) => permissionCodes(obj.role))
  permissions: string[];

  /** Logged-in devices right now. */
  @Expose()
  activeSessions: number;

  /** Changes made to this admin, newest first. */
  @Expose()
  @Type(() => AuditLogResource)
  history: AuditLogResource[];
}

// ------------------------------------------------------------- controllers

/** The admin team. Every route needs admin.manage. */
@Controller('admins')
@AdminAccess(ADMIN_PERMISSION.ADMIN_MANAGE)
export class AdminTeamController {
  constructor(private readonly team: AdminTeamService) {}

  /** ?q &status &roleId &page &limit — `data.admins`. */
  @Get()
  @SuccessMessage('ADMINS_LOADED')
  async list(@Query() query: AdminListQueryDto) {
    const { data, meta } = await this.team.listAdmins(query);
    return ResponseBuilder.asSuccess()
      .withPagination(AdminTeamMemberResource.collection(data), meta, 'admins')
      .build();
  }

  @Get(':id')
  @SuccessMessage('ADMIN_LOADED')
  async detail(@Param('id') id: string) {
    const row = await this.team.detail(parseId(id));
    return ResponseBuilder.success(
      AdminTeamMemberDetailResource.transform(row),
    );
  }

  /** { name, email, mobile?, roleId } — they log in by OTP; there is no password. */
  @Post()
  @SuccessMessage('ADMIN_CREATED')
  async create(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Body() dto: CreateAdminDto,
  ) {
    const row = await this.team.createAdmin(actor, dto);
    return ResponseBuilder.success(
      AdminTeamMemberDetailResource.transform(row),
    );
  }

  /** { name?, email?, mobile?, roleId? } */
  @Patch(':id')
  @SuccessMessage('ADMIN_UPDATED')
  async update(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateAdminDto,
  ) {
    const row = await this.team.updateAdmin(actor, parseId(id), dto);
    return ResponseBuilder.success(
      AdminTeamMemberDetailResource.transform(row),
    );
  }

  /** { reason? } — logs them out everywhere. */
  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADMIN_DEACTIVATED')
  async deactivate(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: AdminStatusReasonDto,
  ) {
    const row = await this.team.deactivate(actor, parseId(id), dto);
    return ResponseBuilder.success(
      AdminTeamMemberDetailResource.transform(row),
    );
  }

  /** { reason? } */
  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @SuccessMessage('ADMIN_ACTIVATED')
  async activate(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: AdminStatusReasonDto,
  ) {
    const row = await this.team.activate(actor, parseId(id), dto);
    return ResponseBuilder.success(
      AdminTeamMemberDetailResource.transform(row),
    );
  }
}

/** Roles and the permission list. Every route needs admin.manage. */
@Controller()
@AdminAccess(ADMIN_PERMISSION.ADMIN_MANAGE)
export class AdminRolesController {
  constructor(private readonly team: AdminTeamService) {}

  /** Every permission code with what it allows, in `data.permissions`. */
  @Get('permissions')
  @SuccessMessage('PERMISSIONS_LOADED')
  async permissions() {
    const rows = await this.team.listPermissions();
    return ResponseBuilder.success({
      permissions: AdminPermissionResource.collection(rows),
    });
  }

  /** Built-in roles first, in `data.roles`. */
  @Get('roles')
  @SuccessMessage('ROLES_LOADED')
  async roles() {
    const rows = await this.team.listRoles();
    return ResponseBuilder.success({
      roles: AdminRoleResource.collection(rows),
    });
  }

  /** { code, name, description?, permissions: string[] } */
  @Post('roles')
  @SuccessMessage('ROLE_CREATED')
  async createRole(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Body() dto: CreateRoleDto,
  ) {
    const row = await this.team.createRole(actor, dto);
    return ResponseBuilder.success(AdminRoleResource.transform(row));
  }

  /** { name?, description?, permissions? } — custom roles only. */
  @Patch('roles/:id')
  @SuccessMessage('ROLE_UPDATED')
  async updateRole(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Param('id') id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    const row = await this.team.updateRole(actor, parseId(id), dto);
    return ResponseBuilder.success(AdminRoleResource.transform(row));
  }

  @Delete('roles/:id')
  @SuccessMessage('ROLE_DELETED')
  async deleteRole(
    @CurrentUser() actor: AuthenticatedAdminUser,
    @Param('id') id: string,
  ) {
    const data = await this.team.deleteRole(actor, parseId(id));
    return ResponseBuilder.success(data);
  }
}

@Module({
  imports: [AdminAuthModule, AdminAuditModule],
  controllers: [AdminTeamController, AdminRolesController],
  providers: [AdminTeamService],
})
export class AdminTeamModule {}
