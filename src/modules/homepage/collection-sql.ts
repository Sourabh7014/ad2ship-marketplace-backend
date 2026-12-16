import { CollectionType, Gender, Prisma } from '@prisma/client';
import type { ProductSort } from '@/modules/user/shopping/dto/shopping.dto';
import { SORT_SQL, conditions } from '@/modules/user/shopping/product-search';
import type { CategoryTree } from './category-tree';

/** Which products a RULE or HYBRID collection takes, as stored in collections.rule. */
export interface CollectionRule {
  genders?: Gender[];
  categoryIds?: string[];
  brandIds?: string[];
  minPrice?: number;
  maxPrice?: number;
  minDiscount?: number;
  /** Product details, any of the values: { "occasion": ["Party", "Wedding"] }. */
  attributes?: Record<string, string[]>;
}

export interface CollectionProducts {
  type: CollectionType;
  rule: Prisma.JsonValue | null;
  sort: string;
  items: { productId: string }[];
}

/** Products and their order, over `p`, `best`, `br` and `c` of product-search.ts. */
export interface ProductPick {
  where: Prisma.Sql;
  order: Prisma.Sql;
}

const TRUE = Prisma.sql`TRUE`;

/** New arrivals: the first time a product was published, not created, edited or re-published. */
const NEWLY_PUBLISHED = Prisma.sql`p.first_published_at DESC NULLS LAST, p.id DESC`;

export const NEW_ARRIVALS: ProductPick = {
  where: TRUE,
  order: NEWLY_PUBLISHED,
};

/** Products without recent activity follow, newest first. */
export const TRENDING: ProductPick = {
  where: TRUE,
  order: Prisma.sql`(SELECT pp.score FROM product_popularity pp WHERE pp.product_id = p.id) DESC NULLS LAST, ${NEWLY_PUBLISHED}`,
};

/** The chosen products, in the chosen order. */
export function pinned(ids: string[]): ProductPick {
  return {
    where: Prisma.sql`p.id = ANY(${ids}::uuid[])`,
    order: Prisma.sql`array_position(${ids}::uuid[], p.id)`,
  };
}

/** The chosen products first, then the others. */
export function pinnedThen(ids: string[], rest: ProductPick): ProductPick {
  if (!ids.length) return rest;
  const first = pinned(ids);
  return {
    where: Prisma.sql`(${first.where} OR ${rest.where})`,
    order: Prisma.sql`${first.order} NULLS LAST, ${rest.order}`,
  };
}

function ruleWhere(rule: CollectionRule, tree: CategoryTree): Prisma.Sql {
  const extra = Object.entries(rule.attributes ?? {}).map(
    ([code, values]) =>
      // A detail is one text or a list of texts; ?| matches both.
      Prisma.sql`(p.attributes -> ${code}::text) ?| ${values}::text[]`,
  );
  const all = conditions({
    terms: [],
    genders: rule.genders,
    categoryIds: rule.categoryIds?.length
      ? tree.subtree(rule.categoryIds)
      : undefined,
    brandIds: rule.brandIds,
    minPrice: rule.minPrice,
    maxPrice: rule.maxPrice,
    minDiscount: rule.minDiscount,
    extra,
  });
  return Prisma.sql`(${Prisma.join(all, ' AND ')})`;
}

export function collectionPick(
  collection: CollectionProducts,
  tree: CategoryTree,
): ProductPick {
  const ids = collection.items.map((i) => i.productId);
  if (collection.type === CollectionType.MANUAL) return pinned(ids);
  const byRule: ProductPick = {
    where: ruleWhere((collection.rule ?? {}) as CollectionRule, tree),
    order: SORT_SQL[collection.sort as ProductSort] ?? SORT_SQL.NEWEST,
  };
  return collection.type === CollectionType.HYBRID
    ? pinnedThen(ids, byRule)
    : byRule;
}
