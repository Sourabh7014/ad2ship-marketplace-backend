import { HomeActionType, Prisma } from '@prisma/client';
import type { CouponOffer } from '@/modules/checkout/coupon-offer';

/**
 * A link on the homepage as data: the app and the website each turn it into their own route.
 * `filters` uses the query names of GET /user/products, so a product list link is opened by
 * passing them on as they are.
 */

export interface ActionFilters {
  q?: string;
  categoryId?: string;
  gender?: string[];
  brandId?: string[];
  size?: string[];
  colour?: string[];
  minPrice?: number;
  maxPrice?: number;
  minDiscount?: number;
  inStock?: boolean;
  listingSellerId?: string;
  sort?: string;
}

/** As the admin sends it. */
export interface ActionInput {
  type: HomeActionType;
  targetId?: string | null;
  sectionKey?: string | null;
  url?: string | null;
  filters?: ActionFilters | null;
}

/** The action columns of home_section_items and banners. */
export interface ActionRow {
  actionType: HomeActionType | null;
  actionTargetId: string | null;
  actionValue: string | null;
  actionFilters: Prisma.JsonValue | null;
}

/** As shoppers get it. */
export interface ActionView {
  type: HomeActionType;
  targetId: string | null;
  /** Web name of the target, for a readable URL; null for products. */
  slug: string | null;
  /** Name of the target, e.g. to title the page it opens. */
  title: string | null;
  sectionKey: string | null;
  url: string | null;
  filters: ActionFilters | null;
  /** COUPON only. */
  couponCode: string | null;
}

/** Types whose targetId is the id of a record. */
export const TARGET_TYPES = [
  HomeActionType.PRODUCT,
  HomeActionType.CATEGORY,
  HomeActionType.COLLECTION,
  HomeActionType.BRAND,
  HomeActionType.SELLER,
  HomeActionType.COUPON,
] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const hasTarget = (type: HomeActionType): type is TargetType =>
  (TARGET_TYPES as readonly HomeActionType[]).includes(type);

/** Types that open a product list, so filters make sense. */
const FILTERED: HomeActionType[] = [
  HomeActionType.CATEGORY,
  HomeActionType.BRAND,
  HomeActionType.SELLER,
  HomeActionType.SEARCH,
];

/** Drops empty values; null when nothing is left. */
export function cleanFilters(
  filters?: ActionFilters | null,
): ActionFilters | null {
  const entries = Object.entries(filters ?? {}).filter(
    ([, v]) =>
      v !== undefined &&
      v !== null &&
      v !== '' &&
      !(Array.isArray(v) && !v.length),
  );
  return entries.length ? (Object.fromEntries(entries) as ActionFilters) : null;
}

/** Website hosts an EXTERNAL_URL may open: HOME_LINK_HOSTS (comma-separated) and the website's own. */
export function allowedLinkHosts(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const own = env.MARKETPLACE_URL?.trim();
  let ownHost: string | undefined;
  try {
    ownHost = own ? new URL(own).hostname : undefined;
  } catch {
    ownHost = undefined;
  }
  return [...(env.HOME_LINK_HOSTS ?? '').split(','), ownHost]
    .map((h) => h?.trim().toLowerCase())
    .filter((h): h is string => Boolean(h));
}

/** https on an allowed host (or a subdomain of one), without a login in it. */
export function isAllowedUrl(raw: string, hosts = allowedLinkHosts()): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    hosts.some((h) => host === h || host.endsWith(`.${h}`))
  );
}

/** Problems with the shape of an action. That the target exists is checked by HomeLinkService. */
export function actionProblems(
  action: ActionInput,
): { field: string; message: string }[] {
  const problems: { field: string; message: string }[] = [];
  const add = (field: string, message: string) =>
    problems.push({ field: `action.${field}`, message });
  const { type } = action;

  if (hasTarget(type) && !action.targetId)
    add('targetId', 'Choose what the link opens.');
  if (type === HomeActionType.HOME_SECTION && !action.sectionKey)
    add('sectionKey', 'Choose the section the link opens.');
  if (type === HomeActionType.EXTERNAL_URL) {
    if (!action.url) add('url', 'Enter the web address.');
    else if (!isAllowedUrl(action.url))
      add('url', 'Use an https address on one of the approved websites.');
  }
  if (type === HomeActionType.SEARCH && !cleanFilters(action.filters))
    add('filters', 'Add at least one filter or search word.');
  const { minPrice, maxPrice } = action.filters ?? {};
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice)
    add(
      'filters.maxPrice',
      'Maximum price must not be below the minimum price.',
    );
  return problems;
}

/** The columns to store; everything the type does not use is dropped. */
export function actionColumns(action: ActionInput | null | undefined) {
  if (!action)
    return {
      actionType: null,
      actionTargetId: null,
      actionValue: null,
      actionFilters: Prisma.DbNull,
    };
  const { type } = action;
  const filters = FILTERED.includes(type) ? cleanFilters(action.filters) : null;
  return {
    actionType: type,
    actionTargetId: hasTarget(type) ? (action.targetId ?? null) : null,
    actionValue:
      type === HomeActionType.HOME_SECTION
        ? (action.sectionKey ?? null)
        : type === HomeActionType.EXTERNAL_URL
          ? (action.url ?? null)
          : null,
    actionFilters: filters
      ? (filters as unknown as Prisma.InputJsonObject)
      : Prisma.DbNull,
  };
}

/** Columns → the input shape, e.g. to show the link in the admin form. */
export function actionInput(row: ActionRow): ActionInput | null {
  if (!row.actionType) return null;
  const type = row.actionType;
  return {
    type,
    targetId: row.actionTargetId,
    sectionKey: type === HomeActionType.HOME_SECTION ? row.actionValue : null,
    url: type === HomeActionType.EXTERNAL_URL ? row.actionValue : null,
    filters: (row.actionFilters as ActionFilters | null) ?? null,
  };
}

/** What a link points at, as HomeLinkService found it. */
export interface LinkTarget {
  id: string;
  slug: string | null;
  title: string;
  /** COUPON only. */
  coupon?: CouponOffer;
}

/**
 * The link shoppers get. Product lists get the filter of their target as well (categoryId,
 * brandId, listingSellerId) and the tab's filters where the link sets none of its own.
 */
export function actionView(
  action: ActionInput,
  target: LinkTarget | null,
  tabFilters: Pick<ActionFilters, 'gender' | 'categoryId'> = {},
): ActionView {
  const { type } = action;
  let filters: ActionFilters | null = null;
  if (FILTERED.includes(type)) {
    filters = { ...tabFilters, ...(cleanFilters(action.filters) ?? {}) };
    if (type === HomeActionType.CATEGORY) filters.categoryId = target!.id;
    if (type === HomeActionType.BRAND) filters.brandId = [target!.id];
    if (type === HomeActionType.SELLER) filters.listingSellerId = target!.id;
    filters = cleanFilters(filters);
  }
  return {
    type,
    targetId: target?.id ?? null,
    slug: target?.slug ?? null,
    title: target?.title ?? null,
    sectionKey: action.sectionKey ?? null,
    url: action.url ?? null,
    filters,
    couponCode: target?.coupon?.code ?? null,
  };
}
