import { CategoryLevel, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { ErrorCode } from '@/common/messages/catalog';
import { PrismaService } from '@/database/prisma.service';

/**
 * Departments and categories are both rows of `categories`: a department is a MASTER (top-level)
 * category, /categories serves the SUB and ARTICLE_TYPE levels below. Helpers both use.
 */
export const DEPARTMENT_LEVELS: CategoryLevel[] = [CategoryLevel.MASTER];
export const CATEGORY_LEVELS: CategoryLevel[] = [
  CategoryLevel.SUB,
  CategoryLevel.ARTICLE_TYPE,
];

/** The columns the public routes send — never HSN codes, return rules or counts of sellers. */
export const NODE_SELECT = {
  id: true,
  parentId: true,
  name: true,
  slug: true,
  path: true,
  level: true,
  sortOrder: true,
  imageKey: true,
} satisfies Prisma.CategorySelect;

/** + how many active categories sit directly below (one COUNT per page, no N+1). */
export const NODE_WITH_CHILD_COUNT_SELECT = {
  ...NODE_SELECT,
  _count: { select: { children: { where: { isActive: true } } } },
} satisfies Prisma.CategorySelect;

export const NODE_ORDER: Prisma.CategoryOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { name: 'asc' },
];

/**
 * Turning a category off hides everything below it, so public lists also leave out active rows
 * under an inactive one. Inactive categories are few: one small query, then a path filter.
 */
export async function visibleBranches(
  prisma: PrismaService,
): Promise<Prisma.CategoryWhereInput[]> {
  const off = await prisma.category.findMany({
    where: { isActive: false },
    select: { path: true },
  });
  return off.map((c) => ({ NOT: { path: { startsWith: `${c.path}/` } } }));
}

/** Admin writes: the id must be a node of these levels (inactive ones included). */
export async function assertNode(
  prisma: PrismaService,
  id: string,
  levels: CategoryLevel[],
  notFound: ErrorCode,
): Promise<void> {
  const row = await prisma.category.findFirst({
    where: { id, level: { in: levels } },
    select: { id: true },
  });
  if (!row) throw new AppError(notFound);
}

/** The parents of a category, root first, from its path ("apparel/topwear/tshirts"). */
export async function activeAncestors(
  prisma: PrismaService,
  path: string,
): Promise<Prisma.CategoryGetPayload<{ select: typeof NODE_SELECT }>[] | null> {
  const slugs = path.split('/').slice(0, -1);
  if (!slugs.length) return [];
  const rows = await prisma.category.findMany({
    where: { slug: { in: slugs } },
    select: { ...NODE_SELECT, isActive: true },
  });
  // A parent turned off hides this category too.
  if (rows.length !== slugs.length || rows.some((r) => !r.isActive))
    return null;
  rows.sort((a, b) => slugs.indexOf(a.slug) - slugs.indexOf(b.slug));
  return rows.map((r) => {
    const node: Partial<typeof r> = { ...r };
    delete node.isActive;
    return node as Prisma.CategoryGetPayload<{ select: typeof NODE_SELECT }>;
  });
}
