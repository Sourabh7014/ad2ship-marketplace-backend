import { applyDecorators, UseGuards } from '@nestjs/common';
import { AuthenticatedAdminUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { AdminJwtAuthGuard } from './auth/admin-jwt.strategy';
import type { AdminContext } from './seller-review/seller-review.service';

export type { AdminContext };

/**
 * Admin permission codes (seed: admin_permissions). A route needs every code it lists;
 * SUPER_ADMIN has all of them.
 */
export const ADMIN_PERMISSION = {
  SELLER_KYC_READ: 'seller.kyc.read',
  SELLER_MANAGE: 'seller.manage',
  CATALOG_QC: 'catalog.qc',
  TAXONOMY_MANAGE: 'catalog.taxonomy.manage',
  ORDER_MANAGE: 'order.manage',
  REFUND_APPROVE: 'refund.approve',
  PAYOUT_RELEASE: 'payout.release',
  SETTINGS_MANAGE: 'settings.manage',
  CUSTOMER_READ: 'customer.read',
  CUSTOMER_MANAGE: 'customer.manage',
  ADMIN_MANAGE: 'admin.manage',
} as const;

/** Admin JWT + every one of these permission codes. */
export const AdminAccess = (...permissions: string[]) =>
  applyDecorators(
    UseGuards(AdminJwtAuthGuard, PermissionsGuard),
    RequirePermissions(...permissions),
  );

export const adminContext = (admin: AuthenticatedAdminUser): AdminContext => ({
  userId: admin.id,
});
