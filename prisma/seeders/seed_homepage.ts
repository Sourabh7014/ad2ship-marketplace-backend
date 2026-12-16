/**
 * Homepage permissions, the Content Manager role and the category of the app's Beauty tab.
 * Part of `pnpm prisma db seed`. On a database in use it can run alone, and then only adds what is
 * missing: no role loses a permission and no tab an admin changed is touched.
 *
 *   pnpm ts-node prisma/seeders/seed_homepage.ts
 */
import { PrismaClient } from '@prisma/client';
import process from 'node:process';

export const HOMEPAGE_PERMISSIONS = [
  { code: 'homepage.read', description: 'View homepages and their content' },
  {
    code: 'homepage.manage',
    description: 'Edit homepage drafts, app tabs and delivery settings',
  },
  {
    code: 'homepage.content.manage',
    description: 'Manage homepage pictures, banners, collections and campaigns',
  },
  {
    code: 'homepage.publish',
    description: 'Publish, schedule and roll back homepages',
  },
];

export const CONTENT_MANAGER_ROLE = {
  code: 'CONTENT_MANAGER',
  name: 'Content Manager',
  permissions: HOMEPAGE_PERMISSIONS.map((p) => p.code),
};

/** The tabs come with the migration; on a new database the categories did not exist yet then. */
export async function seedHomeTabs(prisma: PrismaClient): Promise<void> {
  const [tab, category] = await Promise.all([
    prisma.homeTab.findUnique({
      where: { key: 'BEAUTY' },
      include: { _count: { select: { categories: true } } },
    }),
    prisma.category.findUnique({ where: { slug: 'personal-care' } }),
  ]);
  if (tab && category && !tab._count.categories && !tab.genders.length)
    await prisma.homeTabCategory.create({
      data: { tabId: tab.id, categoryId: category.id },
    });
}

async function addHomepageAccess(prisma: PrismaClient): Promise<void> {
  const ids: string[] = [];
  for (const p of HOMEPAGE_PERMISSIONS) {
    const row = await prisma.adminPermission.upsert({
      where: { code: p.code },
      update: { description: p.description },
      create: p,
    });
    ids.push(row.id);
  }
  const { code, name } = CONTENT_MANAGER_ROLE;
  await prisma.adminRole.upsert({
    where: { code },
    update: {},
    create: { code, name, isSystem: true },
  });
  const roles = await prisma.adminRole.findMany({
    where: { code: { in: [code, 'SUPER_ADMIN'] } },
  });
  await prisma.adminRolePermission.createMany({
    data: roles.flatMap((role) =>
      ids.map((permissionId) => ({ roleId: role.id, permissionId })),
    ),
    skipDuplicates: true,
  });
}

async function main() {
  const prisma = new PrismaClient();
  try {
    await addHomepageAccess(prisma);
    await seedHomeTabs(prisma);
    console.log(
      'Homepage permissions, Content Manager role and tabs are in place.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module)
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
