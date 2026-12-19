import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AuthenticatedSellerUser } from '@/common/auth/jwt.constants';
import {
  PermissionsGuard,
  RequirePermissions,
} from '@/common/auth/permissions.guard';
import { SellerJwtAuthGuard } from './auth/jwt-auth.guard';

/** Who is acting: the seller account and the seller_users login (for audit columns). */
export interface SellerActor {
  sellerId: string;
  userId: string;
}

export const sellerActor = (user: AuthenticatedSellerUser): SellerActor => ({
  sellerId: user.seller.id,
  userId: user.id,
});

/** Seller JWT + the given seller permission codes (seed: seller_permissions). */
export const SellerAccess = (...permissions: string[]) =>
  applyDecorators(
    ApiBearerAuth('seller'),
    UseGuards(SellerJwtAuthGuard, PermissionsGuard),
    RequirePermissions(...permissions),
  );

/** Products, size charts, brand / category access and listings. */
export const CATALOG_MANAGE = 'catalog.manage';
/** Stock levels. */
export const INVENTORY_MANAGE = 'inventory.manage';
/** Orders assigned to this seller. */
export const ORDERS_MANAGE = 'orders.manage';
/** Coupon campaigns the seller pays for. */
export const COUPONS_MANAGE = 'coupons.manage';
export const CAMPAIGNS_MANAGE = 'campaigns.manage';
