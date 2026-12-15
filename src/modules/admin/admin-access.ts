import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { AdminJwtAuthGuard } from './auth/admin-jwt.strategy';
import type { AdminContext } from './seller-review/seller-review.service';

export type { AdminContext };

// The codes live in a file with no guard imports, so admin-principal can use them too.
export { ADMIN_PERMISSION } from './admin-permissions';

/** Admin JWT + every one of these permission codes. */
export const AdminAccess = (...permissions: string[]) =>
  applyDecorators(
    ApiBearerAuth('admin'),
    UseGuards(AdminJwtAuthGuard, PermissionsGuard),
    RequirePermissions(...permissions),
  );

export const adminContext = (admin: AuthenticatedAdminUser): AdminContext => ({
  userId: admin.id,
});
