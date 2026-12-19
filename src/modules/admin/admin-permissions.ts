/** admin_roles.code of the built-in role that holds every admin permission. */
export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

export const ADMIN_PERMISSION = {
  SELLER_KYC_READ: 'seller.kyc.read',
  SELLER_KYC_REVIEW: 'seller.kyc.review',
  SELLER_KYC_APPROVE: 'seller.kyc.approve',
  SELLER_MANAGE: 'seller.manage',
  SAME_DAY_MANAGE: 'warehouse.same_day.manage',
  CATALOG_QC: 'catalog.qc',
  TAXONOMY_MANAGE: 'catalog.taxonomy.manage',
  ORDER_MANAGE: 'order.manage',
  REFUND_APPROVE: 'refund.approve',
  PAYOUT_RELEASE: 'payout.release',
  SETTINGS_MANAGE: 'settings.manage',
  CUSTOMER_READ: 'customer.read',
  CUSTOMER_MANAGE: 'customer.manage',
  ADMIN_MANAGE: 'admin.manage',
  HOMEPAGE_READ: 'homepage.read',
  HOMEPAGE_MANAGE: 'homepage.manage',
  HOMEPAGE_CONTENT: 'homepage.content.manage',
  HOMEPAGE_PUBLISH: 'homepage.publish',
  CHECKOUT_READ: 'checkout.read',
  CHECKOUT_MANAGE: 'checkout.manage',
  COUPON_REVIEW: 'coupon.review',
  COUPON_READ: 'coupon.read',
  COUPON_MANAGE: 'coupon.manage',
} as const;

export const ALL_ADMIN_PERMISSIONS: readonly string[] =
  Object.values(ADMIN_PERMISSION);

export function effectiveAdminPermissions(
  roleCode: string,
  rolePermissions: string[],
): string[] {
  if (roleCode !== SUPER_ADMIN_ROLE) return rolePermissions;
  return [...new Set([...ALL_ADMIN_PERMISSIONS, ...rolePermissions])];
}
