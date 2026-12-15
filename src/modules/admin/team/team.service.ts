import { Injectable } from '@nestjs/common';
import { Admin, Prisma, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { USER_STATUS_LABEL, listToText } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { cleanName } from '@/modules/seller/products/catalog-rules';
import { SUPER_ADMIN_ROLE } from '../admin-permissions';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  AdminListQueryDto,
  AdminStatusReasonDto,
  CreateAdminDto,
  CreateRoleDto,
  UpdateAdminDto,
  UpdateRoleDto,
} from './dto';

export { SUPER_ADMIN_ROLE };
const ROLE_CODE_REGEX = /^[A-Z][A-Z0-9_]{1,59}$/;

const roleWithPermissions = {
  include: { permissions: { include: { permission: true } } },
} as const;

const memberInclude = {
  role: roleWithPermissions,
} satisfies Prisma.AdminInclude;

export type MemberRow = Prisma.AdminGetPayload<{
  include: typeof memberInclude;
}>;

const roleInclude = {
  permissions: { include: { permission: true } },
  _count: {
    select: { admins: { where: { softDelete: false, deletedAt: null } } },
  },
} satisfies Prisma.AdminRoleInclude;

export type RoleRow = Prisma.AdminRoleGetPayload<{
  include: typeof roleInclude;
}>;

const codesOf = (role: { permissions: { permission: { code: string } }[] }) =>
  role.permissions.map((rp) => rp.permission.code);

/**
 * Admin team, roles and permissions (permission admin.manage).
 * Guard rails: an admin cannot change their own role or turn themselves off; can only give, and
 * only manage someone holding, permissions they have themselves; at least one active Super
 * Administrator always remains; built-in (seeded) roles are read-only — the seed rewrites them.
 * Admins log in by OTP only, so a new admin gets an unusable random password hash.
 */
@Injectable()
export class AdminTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  // ----------------------------------------------------------------- admins

  listAdmins(query: AdminListQueryDto) {
    const where: Prisma.AdminWhereInput = {
      softDelete: false,
      deletedAt: null,
      status: query.status,
      roleId: query.roleId,
    };
    if (query.q) {
      const q = query.q.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q.toLowerCase() } },
        { mobile: { contains: q.replace(/\D/g, '') || q } },
      ];
    }
    return paginate<MemberRow>(
      this.prisma.admin,
      {
        where,
        include: memberInclude,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  async detail(id: string) {
    const admin = await this.findAdmin(id);
    const [activeSessions, history] = await Promise.all([
      this.prisma.refreshToken.count({
        where: { adminId: id, revokedAt: null, expiresAt: { gt: new Date() } },
      }),
      this.audit.forEntity('admin', id),
    ]);
    return { ...admin, activeSessions, history };
  }

  async createAdmin(actor: AuthenticatedAdminUser, dto: CreateAdminDto) {
    const role = await this.findRole(dto.roleId, 'roleId');
    this.assertCanGrant(actor, codesOf(role));
    await this.assertEmailFree(dto.email);
    if (dto.mobile) await this.assertMobileFree(dto.mobile);

    // OTP-only login: the required password column gets a hash nobody knows.
    const password = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
    const admin = await this.prisma.$transaction(async (tx) => {
      const row = await tx.admin.create({
        data: {
          name: cleanName(dto.name),
          email: dto.email,
          mobile: dto.mobile ?? null,
          roleId: role.id,
          status: UserStatus.ACTIVE,
          password,
        },
      });
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ADMIN_CREATED',
          entityType: 'admin',
          entityId: row.id,
          changes: {
            name: row.name,
            email: row.email,
            mobile: row.mobile,
            role: role.code,
          },
        },
        tx,
      );
      return row;
    });
    return this.detail(admin.id);
  }

  async updateAdmin(
    actor: AuthenticatedAdminUser,
    id: string,
    dto: UpdateAdminDto,
  ) {
    const admin = await this.findAdmin(id);
    this.assertCanGrant(actor, codesOf(admin.role));

    const data: Prisma.AdminUncheckedUpdateInput = {};
    if (dto.name !== undefined) data.name = cleanName(dto.name);
    if (dto.email !== undefined && dto.email !== admin.email) {
      await this.assertEmailFree(dto.email, id);
      Object.assign(data, {
        email: dto.email,
        isEmailVerified: false,
        isEmailVerifiedAt: null,
      });
    }
    if (dto.mobile !== undefined && dto.mobile !== admin.mobile) {
      if (dto.mobile) await this.assertMobileFree(dto.mobile, id);
      Object.assign(data, {
        mobile: dto.mobile,
        isMobileVerified: false,
        isMobileVerifiedAt: null,
      });
    }
    let newRoleCode: string | undefined;
    if (dto.roleId !== undefined && dto.roleId !== admin.roleId) {
      if (id === actor.id) throw new AppError('ADMIN_SELF_CHANGE');
      const role = await this.findRole(dto.roleId, 'roleId');
      this.assertCanGrant(actor, codesOf(role));
      if (
        admin.role.code === SUPER_ADMIN_ROLE &&
        role.code !== SUPER_ADMIN_ROLE &&
        admin.status === UserStatus.ACTIVE
      )
        await this.assertAnotherSuperAdmin(id);
      data.roleId = role.id;
      newRoleCode = role.code;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.admin.update({ where: { id }, data });
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ADMIN_UPDATED',
          entityType: 'admin',
          entityId: id,
          changes: {
            ...data,
            ...(newRoleCode
              ? { role: newRoleCode, fromRole: admin.role.code }
              : {}),
          },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Turns the account off and logs it out everywhere. */
  async deactivate(
    actor: AuthenticatedAdminUser,
    id: string,
    dto: AdminStatusReasonDto,
  ) {
    if (id === actor.id) throw new AppError('ADMIN_SELF_CHANGE');
    const admin = await this.findAdmin(id);
    this.assertCanGrant(actor, codesOf(admin.role));
    if (admin.status === UserStatus.INACTIVE)
      throw new AppError('ADMIN_ALREADY_IN_STATUS', {
        params: { status: 'turned off' },
      });
    if (
      admin.role.code === SUPER_ADMIN_ROLE &&
      admin.status === UserStatus.ACTIVE
    )
      await this.assertAnotherSuperAdmin(id);

    await this.prisma.$transaction(async (tx) => {
      await tx.admin.update({
        where: { id },
        data: { status: UserStatus.INACTIVE },
      });
      await tx.refreshToken.updateMany({
        where: { adminId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ADMIN_DEACTIVATED',
          entityType: 'admin',
          entityId: id,
          reason: dto.reason,
          changes: { from: admin.status },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  async activate(
    actor: AuthenticatedAdminUser,
    id: string,
    dto: AdminStatusReasonDto,
  ) {
    const admin = await this.findAdmin(id);
    this.assertCanGrant(actor, codesOf(admin.role));
    if (admin.status === UserStatus.ACTIVE)
      throw new AppError('ADMIN_ALREADY_IN_STATUS', {
        params: { status: USER_STATUS_LABEL.ACTIVE.toLowerCase() },
      });
    await this.prisma.$transaction(async (tx) => {
      await tx.admin.update({
        where: { id },
        data: { status: UserStatus.ACTIVE },
      });
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ADMIN_ACTIVATED',
          entityType: 'admin',
          entityId: id,
          reason: dto.reason,
          changes: { from: admin.status },
        },
        tx,
      );
    });
    return this.detail(id);
  }

  // ------------------------------------------------------------------ roles

  listRoles() {
    return this.prisma.adminRole.findMany({
      include: roleInclude,
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
  }

  listPermissions() {
    return this.prisma.adminPermission.findMany({ orderBy: { code: 'asc' } });
  }

  async createRole(actor: AuthenticatedAdminUser, dto: CreateRoleDto) {
    const code = dto.code;
    if (!ROLE_CODE_REGEX.test(code))
      throw new AppError('ROLE_CODE_INVALID', { field: 'code' });
    if (await this.prisma.adminRole.findUnique({ where: { code } }))
      throw new AppError('ROLE_CODE_TAKEN', {
        params: { code },
        field: 'code',
      });
    const permissions = await this.resolvePermissions(dto.permissions);
    this.assertCanGrant(
      actor,
      permissions.map((p) => p.code),
    );

    const role = await this.prisma.$transaction(async (tx) => {
      const row = await tx.adminRole.create({
        data: {
          code,
          name: cleanName(dto.name),
          description: dto.description?.trim() || null,
          isSystem: false,
          permissions: {
            create: permissions.map((p) => ({ permissionId: p.id })),
          },
        },
      });
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ROLE_CREATED',
          entityType: 'admin_role',
          entityId: row.id,
          changes: {
            code,
            name: row.name,
            permissions: permissions.map((p) => p.code),
          },
        },
        tx,
      );
      return row;
    });
    return this.getRole(role.id);
  }

  /** New permissions apply to everyone with the role on their next request. */
  async updateRole(
    actor: AuthenticatedAdminUser,
    id: string,
    dto: UpdateRoleDto,
  ) {
    const role = await this.findRole(id);
    if (role.isSystem) throw new AppError('ROLE_SYSTEM_LOCKED');
    this.assertCanGrant(actor, codesOf(role));
    const permissions =
      dto.permissions !== undefined
        ? await this.resolvePermissions(dto.permissions)
        : undefined;
    if (permissions)
      this.assertCanGrant(
        actor,
        permissions.map((p) => p.code),
      );

    await this.prisma.$transaction(async (tx) => {
      await tx.adminRole.update({
        where: { id },
        data: {
          name: dto.name !== undefined ? cleanName(dto.name) : undefined,
          description:
            dto.description !== undefined
              ? dto.description?.trim() || null
              : undefined,
        },
      });
      if (permissions) {
        await tx.adminRolePermission.deleteMany({ where: { roleId: id } });
        await tx.adminRolePermission.createMany({
          data: permissions.map((p) => ({ roleId: id, permissionId: p.id })),
        });
      }
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ROLE_UPDATED',
          entityType: 'admin_role',
          entityId: id,
          changes: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined
              ? { description: dto.description }
              : {}),
            ...(permissions
              ? {
                  permissions: permissions.map((p) => p.code),
                  from: codesOf(role),
                }
              : {}),
          },
        },
        tx,
      );
    });
    return this.getRole(id);
  }

  /** Only a custom role nobody has. */
  async deleteRole(actor: AuthenticatedAdminUser, id: string) {
    const role = await this.getRole(id);
    if (role.isSystem) throw new AppError('ROLE_SYSTEM_LOCKED');
    this.assertCanGrant(actor, codesOf(role));
    const holders = await this.prisma.admin.count({ where: { roleId: id } });
    if (holders)
      throw new AppError('ROLE_IN_USE', { params: { count: holders } });
    await this.prisma.$transaction(async (tx) => {
      await tx.adminRole.delete({ where: { id } });
      await this.audit.record(
        { userId: actor.id },
        {
          action: 'ROLE_DELETED',
          entityType: 'admin_role',
          entityId: id,
          changes: { code: role.code },
        },
        tx,
      );
    });
    return { id };
  }

  // ----------------------------------------------------------------- helpers

  /** Nobody may hand out (or manage someone with) permissions they do not have. */
  private assertCanGrant(actor: AuthenticatedAdminUser, codes: string[]) {
    const missing = codes.filter((c) => !actor.permissions.includes(c));
    if (missing.length)
      throw new AppError('ROLE_EXCEEDS_YOUR_ACCESS', {
        details: { missingPermissions: missing },
      });
  }

  private async assertAnotherSuperAdmin(exceptId: string) {
    const others = await this.prisma.admin.count({
      where: {
        id: { not: exceptId },
        status: UserStatus.ACTIVE,
        softDelete: false,
        deletedAt: null,
        role: { code: SUPER_ADMIN_ROLE },
      },
    });
    if (!others) throw new AppError('LAST_SUPER_ADMIN');
  }

  private async resolvePermissions(codes: string[]) {
    const wanted = [...new Set(codes.map((c) => c.trim()))];
    const rows = await this.prisma.adminPermission.findMany({
      where: { code: { in: wanted } },
    });
    const unknown = wanted.filter((c) => !rows.some((r) => r.code === c));
    if (unknown.length)
      throw new AppError('PERMISSION_UNKNOWN', {
        params: { codes: listToText(unknown) },
        field: 'permissions',
      });
    return rows;
  }

  private async findAdmin(id: string): Promise<MemberRow> {
    const admin = await this.prisma.admin.findFirst({
      where: { id, softDelete: false, deletedAt: null },
      include: memberInclude,
    });
    if (!admin) throw new AppError('ADMIN_NOT_FOUND');
    return admin;
  }

  private async findRole(id: string, field?: string) {
    const role = await this.prisma.adminRole.findUnique({
      where: { id },
      ...roleWithPermissions,
    });
    if (!role) throw new AppError('ROLE_NOT_FOUND', field ? { field } : {});
    return role;
  }

  private async getRole(id: string): Promise<RoleRow> {
    const role = await this.prisma.adminRole.findUnique({
      where: { id },
      include: roleInclude,
    });
    if (!role) throw new AppError('ROLE_NOT_FOUND');
    return role;
  }

  /** admins.email is unique across every row, deleted ones too. */
  private async assertEmailFree(email: string, exceptId?: string) {
    const taken = await this.prisma.admin.findUnique({ where: { email } });
    if (taken && taken.id !== exceptId)
      throw new AppError('ADMIN_EMAIL_IN_USE', { field: 'email' });
  }

  /** Mobiles may be stored as 10 digits or with 91 / +91 in front. */
  private async assertMobileFree(mobile: string, exceptId?: string) {
    const taken: Admin | null = await this.prisma.admin.findFirst({
      where: {
        mobile: { in: [mobile, `91${mobile}`, `+91${mobile}`] },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (taken) throw new AppError('ADMIN_MOBILE_IN_USE', { field: 'mobile' });
  }
}
