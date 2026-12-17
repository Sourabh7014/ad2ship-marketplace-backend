import { Prisma } from '@prisma/client';
import { CategoryTree } from '@/modules/homepage/category-tree';
import { collectionPick } from '@/modules/homepage/collection-sql';
import {
  WITH_OFFERS,
  filteredProducts,
} from '@/modules/user/shopping/product-search';
import type { CouponLine, CouponRow } from './coupon-rules';

/** Reuse the storefront's pinned, dynamic and hybrid collection rules. Only
 * resolve collections referenced by the current batch of candidate coupons. */
export async function collectionProducts(
  db: Prisma.TransactionClient,
  ids: string[],
  products?: string[],
) {
  if (!ids.length) return [];
  const collections = await db.collection.findMany({
    where: { id: { in: ids }, isActive: true },
    include: { items: { select: { productId: true } } },
  });
  if (!collections.length) return [];
  const tree = new CategoryTree(
    collections.some((c) => c.type !== 'MANUAL')
      ? await db.category.findMany({
          select: {
            id: true,
            name: true,
            path: true,
            slug: true,
            isActive: true,
          },
        })
      : [],
  );
  const queries = collections.map((c) => {
    const extra = [collectionPick(c, tree).where];
    if (products) extra.push(Prisma.sql`p.id = ANY(${products}::uuid[])`);
    return Prisma.sql`SELECT ${c.id}::text AS collection, p.id::text AS product ${filteredProducts({ terms: [], extra })}`;
  });
  return db.$queryRaw<
    { collection: string; product: string }[]
  >`${WITH_OFFERS} ${Prisma.join(queries, ' UNION ALL ')}`;
}

export async function attachCollections(
  db: Prisma.TransactionClient,
  coupons: CouponRow[],
  lines: CouponLine[],
) {
  const ids = [
    ...new Set(
      coupons.flatMap((c) => c.targets.flatMap((t) => t.collectionId ?? [])),
    ),
  ];
  if (!ids.length) return;
  const rows = await collectionProducts(
    db,
    ids,
    lines.flatMap((l) => l.productId ?? []),
  );
  for (const line of lines)
    line.collectionIds = [
      ...new Set([
        ...(line.collectionIds ?? []),
        ...rows
          .filter((r) => r.product === line.productId)
          .map((r) => r.collection),
      ]),
    ];
}
