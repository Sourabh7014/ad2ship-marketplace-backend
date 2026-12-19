import { Gender, Prisma } from '@prisma/client';
import { NEW_ARRIVALS } from '@/modules/homepage/collection-sql';

/**
 * What a shopper likes, worked out from what they did, and the order it gives the catalog.
 * The numbers are first guesses, to be tuned with real traffic.
 */

export type SignalKind = 'VIEW' | 'WISHLIST' | 'CART' | 'ORDER';

/** One product the shopper did something with. */
export interface Signal {
  productId: string;
  /** Product type, e.g. Jeans. */
  categoryId: string;
  /** The category above it, e.g. Bottomwear: "something similar". */
  familyId: string | null;
  brandId: string;
  gender: Gender;
  kind: SignalKind;
  /** How often (views only; 1 for the others). */
  times: number;
  at: Date;
}

export const SIGNAL_WEIGHTS: Record<SignalKind, number> = {
  VIEW: 1,
  WISHLIST: 3,
  CART: 4,
  ORDER: 5,
};
/** Opening the same page more often than this says nothing new. */
export const MAX_TIMES = 3;
/** A signal is worth half after this many days. */
export const HALF_LIFE_DAYS = 14;

/** How much each match counts for a product's place. */
export const MATCH_WEIGHTS = {
  category: 4,
  family: 2,
  gender: 3,
  brand: 2,
  /** A popular product wins among equal matches. */
  popularity: 1,
} as const;

/** Each id with how much the shopper likes it: 1 = most, 0 = never touched. */
type Likes = Map<string, number>;

export interface Taste {
  categories: Likes;
  families: Likes;
  brands: Likes;
  genders: Likes;
  /** Already looked at or saved: shown after the products that are new to the shopper. */
  seen: string[];
}

const DAY_MS = 86_400_000;

/** null: nothing is known about the shopper yet. */
export function tasteOf(signals: Signal[], now: Date): Taste | null {
  if (!signals.length) return null;
  const categories: Likes = new Map();
  const families: Likes = new Map();
  const brands: Likes = new Map();
  const genders: Likes = new Map();
  for (const s of signals) {
    const days = Math.max(now.getTime() - s.at.getTime(), 0) / DAY_MS;
    const weight =
      SIGNAL_WEIGHTS[s.kind] *
      Math.min(s.times, MAX_TIMES) *
      0.5 ** (days / HALF_LIFE_DAYS);
    const add = (likes: Likes, id: string | null) => {
      if (id) likes.set(id, (likes.get(id) ?? 0) + weight);
    };
    add(categories, s.categoryId);
    add(families, s.familyId);
    add(brands, s.brandId);
    // A unisex product does not tell who the shopper buys for.
    if (s.gender !== Gender.UNISEX) add(genders, s.gender);
  }
  [categories, families, brands, genders].forEach(scale);
  // It suits everybody, but less surely than a product for the right gender.
  if (genders.size) genders.set(Gender.UNISEX, 0.5);
  return {
    categories,
    families,
    brands,
    genders,
    seen: productIds(signals, 'VIEW', 'WISHLIST'),
  };
}

/** The products of these signals, each once. */
export const productIds = (signals: Signal[], ...kinds: SignalKind[]) => [
  ...new Set(
    signals.filter((s) => kinds.includes(s.kind)).map((s) => s.productId),
  ),
];

function scale(likes: Likes): void {
  const most = Math.max(...likes.values());
  for (const [id, weight] of likes) likes.set(id, weight / most);
}

/** How much the shopper likes the value of a column. */
const likeOf = (column: Prisma.Sql, likes: Likes) => Prisma.sql`COALESCE(
  (${[...likes.values()].map(String)}::text[]::float8[])[array_position(${[...likes.keys()]}::text[], ${column}::text)], 0)`;

/** ORDER BY over `p` and `c` of product-search.ts: new to the shopper first, best match first. */
export function tasteOrder(taste: Taste): Prisma.Sql {
  const w = MATCH_WEIGHTS;
  return Prisma.sql`(p.id = ANY(${taste.seen}::uuid[])), (
      ${w.category}::float8 * ${likeOf(Prisma.sql`p.category_id`, taste.categories)}
      + ${w.family}::float8 * ${likeOf(Prisma.sql`c.parent_id`, taste.families)}
      + ${w.gender}::float8 * ${likeOf(Prisma.sql`p.gender`, taste.genders)}
      + ${w.brand}::float8 * ${likeOf(Prisma.sql`p.brand_id`, taste.brands)}
      + ${w.popularity}::float8 * COALESCE((
          SELECT pp.score / (pp.score + 20) FROM product_popularity pp WHERE pp.product_id = p.id), 0)
    ) DESC, ${NEW_ARRIVALS.order}`;
}
