import { Gender, Prisma } from '@prisma/client';
import { GENDER_LABEL } from '@/common/messages/labels';
import { sizeKey } from '@/modules/seller/products/catalog-rules';
import type { ProductTileView } from '../shopping/shop-rules';

/**
 * The filter panel and the search box's suggestions, built from the rows of search.sql.ts.
 * Pure functions, so they are easy to unit test.
 */

/** "10% and above" … "80% and above". */
export const DISCOUNT_STEPS = [10, 20, 30, 40, 50, 60, 70, 80];

// ----------------------------------------------------------------- filters

export interface FacetRow {
  facet: string;
  /** What the option is grouped by: an id, a gender, a lower-case colour, a size key, a step. */
  value: string | null;
  label: string | null;
  count: number;
  /** Size order for sizes; the price for price_min / price_max. */
  extra: Prisma.Decimal | number | null;
}

export interface FilterOption {
  /** Send this in the group's query parameter. */
  value: string;
  label: string;
  /** Products the list would show with this option, keeping the other filters. */
  count: number;
  selected: boolean;
}

/** Query parameters of GET /user/products that the filter panel sets. */
export type FilterParam =
  'categoryId' | 'gender' | 'brandId' | 'size' | 'colour' | 'minDiscount';

export interface FilterGroup {
  param: FilterParam;
  label: string;
  /** true: several values may be sent (`brandId=a,b`); false: one value. */
  multiple: boolean;
  options: FilterOption[];
}

export interface ProductFiltersView {
  /** Products matching every filter: what GET /user/products would count. */
  total: number;
  /**
   * Lowest and highest price, ignoring the price filter; null when no matching product has a
   * price (none is on sale), so the app can hide the price slider.
   */
  price: { min: number; max: number } | null;
  /** Groups that have options, in panel order. */
  filters: FilterGroup[];
}

/** What the shopper picked, as the request sent it. */
export interface PickedFilters {
  categoryId?: string;
  genders?: Gender[];
  brandIds?: string[];
  sizes?: string[];
  colours?: string[];
  minDiscount?: number;
}

/** Names of a picked category / brands that match nothing any more (shown with count 0). */
export interface PickedNames {
  categories: Map<string, string>;
  brands: Map<string, string>;
}

interface Candidate {
  /** Compared with the picked values: an id, a gender, lower-case colour, size key, step. */
  key: string;
  value: string;
  label: string;
  count: number;
  rank: number;
}

const toNumber = (v: FacetRow['extra']): number | null =>
  v === null || v === undefined ? null : Number(v.toString());

const GENDER_ORDER: string[] = Object.values(Gender);

/**
 * Options of one group, ordered by count (or by `rank` for sizes, genders and discounts). A picked
 * value that matches nothing any more is kept with count 0, so the shopper can still untick it.
 */
function options(
  candidates: Candidate[],
  picked: Candidate[],
  order: 'count' | 'rank',
): FilterOption[] {
  const pickedKeys = new Set(picked.map((p) => p.key));
  const list = candidates.map((c) => ({
    ...c,
    selected: pickedKeys.has(c.key),
  }));
  const present = new Set(list.map((c) => c.key));
  for (const p of picked)
    if (!present.has(p.key)) {
      present.add(p.key);
      list.push({ ...p, selected: true });
    }
  list.sort((a, b) =>
    order === 'rank'
      ? a.rank - b.rank || a.label.localeCompare(b.label)
      : b.count - a.count || a.label.localeCompare(b.label),
  );
  return list.map(({ value, label, count, selected }) => ({
    value,
    label,
    count,
    selected,
  }));
}

const LAST = Number.MAX_SAFE_INTEGER;

export function buildFilters(
  rows: FacetRow[],
  picked: PickedFilters,
  names: PickedNames,
): ProductFiltersView {
  const of = (facet: string) =>
    rows.filter((r) => r.facet === facet && r.value !== null);
  const single = (facet: string) => rows.find((r) => r.facet === facet);
  const missing = (id: string, map: Map<string, string>, fallback: string) => ({
    key: id,
    value: id,
    label: map.get(id) ?? fallback,
    count: 0,
    rank: LAST,
  });

  const categories = options(
    of('category').map((r) => ({
      key: r.value!,
      value: r.value!,
      label: r.label ?? '',
      count: r.count,
      rank: 0,
    })),
    picked.categoryId
      ? [missing(picked.categoryId, names.categories, 'Category')]
      : [],
    'count',
  );

  const genders = options(
    of('gender').map((r) => ({
      key: r.value!,
      value: r.value!,
      label: GENDER_LABEL[r.value as Gender] ?? r.value!,
      count: r.count,
      rank: GENDER_ORDER.indexOf(r.value!),
    })),
    (picked.genders ?? []).map((g) => ({
      key: g,
      value: g,
      label: GENDER_LABEL[g],
      count: 0,
      rank: GENDER_ORDER.indexOf(g),
    })),
    'rank',
  );

  const brands = options(
    of('brand').map((r) => ({
      key: r.value!,
      value: r.value!,
      label: r.label ?? '',
      count: r.count,
      rank: 0,
    })),
    (picked.brandIds ?? []).map((id) => missing(id, names.brands, 'Brand')),
    'count',
  );

  // Sizes and colours are sent back as their label; the list compares them loosely.
  const sizes = options(
    of('size').map((r) => ({
      key: r.value!,
      value: r.label ?? r.value!,
      label: r.label ?? r.value!,
      count: r.count,
      rank: toNumber(r.extra) ?? LAST,
    })),
    (picked.sizes ?? []).map((s) => ({
      key: sizeKey(s),
      value: s,
      label: s,
      count: 0,
      rank: LAST,
    })),
    'rank',
  );

  const colours = options(
    of('colour').map((r) => ({
      key: r.value!,
      value: r.label ?? r.value!,
      label: r.label ?? r.value!,
      count: r.count,
      rank: 0,
    })),
    (picked.colours ?? []).map((c) => ({
      key: c.trim().toLowerCase(),
      value: c,
      label: c,
      count: 0,
      rank: 0,
    })),
    'count',
  );

  const step = (n: number) => ({
    key: String(n),
    value: String(n),
    label: `${n}% and above`,
    rank: n,
  });
  const discounts = options(
    of('discount')
      .filter((r) => r.count > 0)
      .map((r) => ({ ...step(Number(r.value)), count: r.count })),
    picked.minDiscount !== undefined
      ? [{ ...step(picked.minDiscount), count: 0 }]
      : [],
    'rank',
  );

  // Products without a live offer have no price: min/max skip them, and are null when none has one.
  const minPrice = toNumber(single('price_min')?.extra ?? null);
  const maxPrice = toNumber(single('price_max')?.extra ?? null);
  const groups: FilterGroup[] = [
    {
      param: 'categoryId',
      label: 'Categories',
      multiple: false,
      options: categories,
    },
    { param: 'gender', label: 'Gender', multiple: true, options: genders },
    { param: 'brandId', label: 'Brand', multiple: true, options: brands },
    { param: 'size', label: 'Size', multiple: true, options: sizes },
    { param: 'colour', label: 'Colour', multiple: true, options: colours },
    {
      param: 'minDiscount',
      label: 'Discount',
      multiple: false,
      options: discounts,
    },
  ];
  return {
    total: single('total')?.count ?? 0,
    price:
      minPrice !== null && maxPrice !== null
        ? { min: minPrice, max: maxPrice }
        : null,
    filters: groups.filter((g) => g.options.length > 0),
  };
}

// ------------------------------------------------------------- suggestions

export interface SuggestionRow {
  kind: 'category' | 'brand';
  id: string;
  name: string;
  gender: Gender | null;
  count: number;
}

export interface CategorySuggestionView {
  /** Open GET /user/products?categoryId=<id>&gender=<gender>. */
  id: string;
  name: string;
  gender: Gender | null;
  /** "Jeans for Men", "Unisex Caps". */
  label: string;
  count: number;
}

export interface BrandSuggestionView {
  /** Open GET /user/products?brandId=<id>. */
  id: string;
  name: string;
  count: number;
}

export interface SuggestionsView {
  query: string;
  categories: CategorySuggestionView[];
  brands: BrandSuggestionView[];
  products: ProductTileView[];
}

export function suggestionLabel(name: string, gender: Gender | null): string {
  if (!gender) return name;
  if (gender === Gender.UNISEX) return `Unisex ${name}`;
  return `${name} for ${GENDER_LABEL[gender]}`;
}

export function buildSuggestions(
  query: string,
  rows: SuggestionRow[],
  products: ProductTileView[],
): SuggestionsView {
  return {
    query,
    categories: rows
      .filter((r) => r.kind === 'category')
      .map((r) => ({
        id: r.id,
        name: r.name,
        gender: r.gender,
        label: suggestionLabel(r.name, r.gender),
        count: r.count,
      })),
    brands: rows
      .filter((r) => r.kind === 'brand')
      .map((r) => ({ id: r.id, name: r.name, count: r.count })),
    products,
  };
}
