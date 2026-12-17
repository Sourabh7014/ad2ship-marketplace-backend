/**
 * Permissions of checkout rules, coupons and seller campaigns. Part of `pnpm prisma db seed`. On a
 * database in use it can run alone, and then only adds what is missing: the admin codes go to the
 * super admin only, campaigns.manage and coupons.manage to the OWNER role. Nobody loses a permission.
 *
 *   pnpm ts-node prisma/seeders/seed_checkout.ts
 */
import { PrismaClient } from '@prisma/client';
import process from 'node:process';

// Money rules: somebody has to grant them to a role on purpose.
export const CHECKOUT_PERMISSIONS = [
  { code: 'coupon.review', description: 'Review and suspend seller coupons' },
  { code: 'checkout.read', description: 'View checkout fees and rules' },
  {
    code: 'checkout.manage',
    description: 'Add, change and end checkout fees and rules',
  },
  {
    code: 'coupon.read',
    description: 'View coupons, their budgets, seller agreements and reports',
  },
  {
    code: 'coupon.manage',
    description: 'Add, change and turn coupons on and off, invite sellers',
  },
];

export const SELLER_COUPON_PERMISSION = {
  code: 'coupons.manage',
  description: 'Manage and commit funds to own coupons',
};
export const CAMPAIGN_PERMISSION = {
  code: 'campaigns.manage',
  description: 'View coupon campaigns and agree to pay for them',
};

async function addCheckoutAccess(prisma: PrismaClient): Promise<void> {
  const admin = await prisma.adminRole.findUnique({
    where: { code: 'SUPER_ADMIN' },
  });
  for (const p of CHECKOUT_PERMISSIONS) {
    const row = await prisma.adminPermission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: p,
    });
    if (admin)
      await prisma.adminRolePermission.createMany({
        data: [{ roleId: admin.id, permissionId: row.id }],
        skipDuplicates: true,
      });
  }
  for (const p of [CAMPAIGN_PERMISSION, SELLER_COUPON_PERMISSION]) {
    const permission = await prisma.sellerPermission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: p,
    });
    const owner = await prisma.sellerRole.findUnique({
      where: { code: 'OWNER' },
    });
    if (owner)
      await prisma.sellerRolePermission.createMany({
        data: [{ roleId: owner.id, permissionId: permission.id }],
        skipDuplicates: true,
      });
  }
}

if (require.main === module) {
  const prisma = new PrismaClient();
  addCheckoutAccess(prisma)
    .then(() => console.log('Checkout, coupon and campaign permissions added.'))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
