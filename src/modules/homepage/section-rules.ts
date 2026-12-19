import {
  HomeActionType,
  HomeContentSource as Source,
  HomePlatform,
  HomeSectionType,
  HomeSlot,
} from '@prisma/client';

/**
 * What each section type may hold, per platform. The admin API checks drafts with this table, the
 * publish check counts with it, GET /admin/homepages sends it to the panel and the API document is
 * written from it: a new rule is added here and nowhere else.
 */

/** Which fields an item uses. */
export type ItemKind =
  | 'BANNER'
  | 'TILE'
  | 'BUDGET'
  | 'PROMO'
  | 'TRUST'
  | 'PRODUCT'
  | 'GROUP'
  | 'BRAND'
  | 'SELLER'
  | 'COUPON';

/** [fewest, most] */
export type Range = readonly [min: number, max: number];

export interface SlotRule {
  slot: HomeSlot;
  kind: ItemKind;
  count: Range;
}

export interface SectionRule {
  /** The platforms it can be used on, each with how many items it takes there. */
  platforms: Partial<Record<HomePlatform, Range>>;
  sources: Source[];
  item: ItemKind;
  /** Items go into named places instead of one list. */
  slots?: SlotRule[];
  /** GROUP items hold this many tiles each. */
  children?: Range;
  /** Colour names the component knows. */
  themes?: string[];
  /** The section may carry a campaign: it then shows only while the campaign runs. */
  campaign?: boolean;
  /** Products (or categories) shown, when the section chooses them itself. */
  limit?: { default: number; max: number };
}

const { APP, WEB } = HomePlatform;
const MANUAL = [Source.MANUAL];

export const SECTION_RULES: Record<HomeSectionType, SectionRule> = {
  CATEGORY_NAV: {
    platforms: { [APP]: [1, 20], [WEB]: [1, 20] },
    sources: MANUAL,
    item: 'TILE',
  },
  BANNER_SLIDER: {
    platforms: { [APP]: [1, 10] },
    sources: MANUAL,
    item: 'BANNER',
  },
  BUDGET_GRID: {
    // The app draws exactly four cards and fills missing ones with sample text.
    platforms: { [APP]: [4, 4], [WEB]: [3, 6] },
    sources: MANUAL,
    item: 'BUDGET',
    themes: ['lavender', 'sky', 'mint', 'peach', 'rose'],
  },
  PROMO_STRIP: {
    platforms: { [APP]: [1, 2] },
    sources: MANUAL,
    item: 'PROMO',
  },
  CATEGORY_GRID: {
    platforms: { [APP]: [1, 12] },
    sources: MANUAL,
    item: 'TILE',
  },
  PRODUCT_CAROUSEL: {
    platforms: { [APP]: [0, 30], [WEB]: [0, 30] },
    sources: [
      Source.MANUAL,
      Source.COLLECTION,
      Source.CAMPAIGN,
      Source.NEW_ARRIVALS,
      Source.TRENDING_PRODUCTS,
      Source.HYBRID,
    ],
    item: 'PRODUCT',
    limit: { default: 10, max: 20 },
  },
  HERO_WITH_SIDE_BANNERS: {
    platforms: { [WEB]: [5, 12] },
    sources: MANUAL,
    item: 'BANNER',
    slots: [
      { slot: HomeSlot.MAIN, kind: 'BANNER', count: [1, 8] },
      { slot: HomeSlot.TOP_LEFT, kind: 'BANNER', count: [1, 1] },
      { slot: HomeSlot.TOP_RIGHT, kind: 'BANNER', count: [1, 1] },
      { slot: HomeSlot.BOTTOM_LEFT, kind: 'BANNER', count: [1, 1] },
      { slot: HomeSlot.BOTTOM_RIGHT, kind: 'BANNER', count: [1, 1] },
    ],
  },
  TRUST_STRIP: {
    platforms: { [WEB]: [1, 6] },
    sources: MANUAL,
    item: 'TRUST',
  },
  CATEGORY_DEAL_GRID: {
    platforms: { [WEB]: [1, 10] },
    sources: MANUAL,
    item: 'TILE',
    campaign: true,
  },
  COLLECTION_GROUPS: {
    platforms: { [WEB]: [3, 3] },
    sources: MANUAL,
    item: 'GROUP',
    children: [4, 4],
    themes: ['pink', 'coral', 'sky'],
  },
  DEPARTMENT_BANNERS: {
    platforms: { [WEB]: [4, 4] },
    sources: MANUAL,
    item: 'BANNER',
  },
  TRENDING_CATEGORIES: {
    platforms: { [WEB]: [0, 10] },
    sources: [Source.TRENDING_CATEGORIES, Source.MANUAL],
    item: 'TILE',
    limit: { default: 10, max: 10 },
  },
  OCCASION_GRID: {
    platforms: { [WEB]: [1, 9] },
    sources: MANUAL,
    item: 'TILE',
    slots: [
      { slot: HomeSlot.MAIN, kind: 'TILE', count: [1, 8] },
      { slot: HomeSlot.SIDE, kind: 'BANNER', count: [0, 1] },
    ],
  },
  COLLECTION_GRID: {
    platforms: { [WEB]: [1, 12] },
    sources: MANUAL,
    item: 'TILE',
    themes: ['summer', 'monsoon', 'winter', 'festive'],
  },
  FULL_WIDTH_BANNER: {
    platforms: { [WEB]: [1, 1] },
    sources: MANUAL,
    item: 'BANNER',
  },
  LOOK_COLLECTION: {
    platforms: { [WEB]: [0, 30] },
    sources: [Source.MANUAL, Source.COLLECTION],
    item: 'PRODUCT',
    limit: { default: 10, max: 20 },
  },
  FEATURED_BRANDS: {
    platforms: { [APP]: [1, 20], [WEB]: [1, 20] },
    sources: MANUAL,
    item: 'BRAND',
  },
  FEATURED_SELLERS: {
    platforms: { [APP]: [1, 20], [WEB]: [1, 20] },
    sources: MANUAL,
    item: 'SELLER',
  },
  COUPON_STRIP: {
    platforms: { [APP]: [1, 10], [WEB]: [1, 10] },
    sources: MANUAL,
    item: 'COUPON',
  },
};

/** Sections that list products: they have a "See all" page. */
export const PRODUCT_SECTIONS: readonly HomeSectionType[] = [
  HomeSectionType.PRODUCT_CAROUSEL,
  HomeSectionType.LOOK_COLLECTION,
];

/** Sources whose products are chosen by hand, so the section needs items. */
export const PINNED_SOURCES: readonly Source[] = [Source.MANUAL, Source.HYBRID];

/** What may follow the pinned products of a HYBRID section. */
export const FILL_SOURCES = [
  Source.NEW_ARRIVALS,
  Source.TRENDING_PRODUCTS,
  Source.COLLECTION,
] as const;

export const TRUST_ICONS = ['TRUCK', 'RETURN', 'SHIELD', 'CARD', 'GIFT'];

/** Banner colour names of the website; the app has none. */
export const BANNER_THEMES = [
  'maroon',
  'cream',
  'pink',
  'blush',
  'crimson',
  'ink',
];

/** The item fields of each kind: `needs` all of them, `takes` the rest. */
export const ITEM_FIELDS: Record<
  ItemKind,
  { needs: ItemField[]; takes: ItemField[] }
> = {
  BANNER: { needs: ['bannerId'], takes: [] },
  TILE: {
    needs: [],
    takes: [
      'title',
      'subtitle',
      'imageId',
      'categoryId',
      'collectionId',
      'action',
      'theme',
    ],
  },
  BUDGET: {
    needs: [],
    takes: ['title', 'subtitle', 'minPrice', 'maxPrice', 'theme'],
  },
  PROMO: { needs: ['title'], takes: ['subtitle', 'action'] },
  TRUST: { needs: ['icon', 'title'], takes: ['subtitle'] },
  PRODUCT: { needs: ['productId'], takes: [] },
  GROUP: {
    needs: ['title'],
    takes: ['subtitle', 'collectionId', 'action', 'theme'],
  },
  BRAND: { needs: ['brandId'], takes: ['title', 'imageId'] },
  SELLER: { needs: ['sellerId'], takes: ['title', 'imageId'] },
  // The coupon is the target of the link; the texts replace its own.
  COUPON: { needs: ['action'], takes: ['title', 'subtitle'] },
};

export type ItemField =
  | 'title'
  | 'subtitle'
  | 'icon'
  | 'theme'
  | 'minPrice'
  | 'maxPrice'
  | 'imageId'
  | 'bannerId'
  | 'productId'
  | 'categoryId'
  | 'brandId'
  | 'sellerId'
  | 'collectionId'
  | 'action';

export const ALL_ITEM_FIELDS: ItemField[] = [
  'title',
  'subtitle',
  'icon',
  'theme',
  'minPrice',
  'maxPrice',
  'imageId',
  'bannerId',
  'productId',
  'categoryId',
  'brandId',
  'sellerId',
  'collectionId',
  'action',
];

export interface ItemInput {
  slot?: HomeSlot | null;
  title?: string | null;
  subtitle?: string | null;
  icon?: string | null;
  theme?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  imageId?: string | null;
  bannerId?: string | null;
  productId?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  sellerId?: string | null;
  collectionId?: string | null;
  action?: object | null;
}

const FIELD_LABEL: Record<ItemField, string> = {
  title: 'Title',
  subtitle: 'Subtitle',
  icon: 'Icon',
  theme: 'Theme',
  minPrice: 'Minimum price',
  maxPrice: 'Maximum price',
  imageId: 'Image',
  bannerId: 'Banner',
  productId: 'Product',
  categoryId: 'Category',
  brandId: 'Brand',
  sellerId: 'Seller',
  collectionId: 'Collection',
  action: 'Link',
};

const isSet = (value: unknown) =>
  value !== undefined && value !== null && value !== '';

/** The kind of an item: a slot can hold another kind than the list (the banner beside occasions). */
export function itemKind(
  type: HomeSectionType,
  slot: HomeSlot | null | undefined,
  inGroup: boolean,
): ItemKind {
  const rule = SECTION_RULES[type];
  if (rule.item === 'GROUP' && inGroup) return 'TILE';
  return rule.slots?.find((s) => s.slot === slot)?.kind ?? rule.item;
}

/** Field-wise problems of one item; empty when it is fine. References are checked elsewhere. */
export function itemProblems(
  type: HomeSectionType,
  item: ItemInput,
  inGroup = false,
): { field: string; message: string }[] {
  const rule = SECTION_RULES[type];
  const problems: { field: string; message: string }[] = [];
  const add = (field: string, message: string) =>
    problems.push({ field, message });

  if (rule.slots) {
    if (!rule.slots.some((s) => s.slot === item.slot))
      add(
        'slot',
        `Choose a place: ${rule.slots.map((s) => s.slot).join(', ')}.`,
      );
  } else if (isSet(item.slot)) add('slot', 'This section has no named places.');

  const kind = itemKind(type, item.slot, inGroup);
  const { needs, takes } = ITEM_FIELDS[kind];
  for (const field of ALL_ITEM_FIELDS) {
    if (needs.includes(field)) {
      if (!isSet(item[field])) add(field, `${FIELD_LABEL[field]} is required.`);
    } else if (!takes.includes(field) && isSet(item[field]))
      add(field, `${FIELD_LABEL[field]} is not used in this section.`);
  }

  if (isSet(item.theme)) {
    const themes = inGroup ? undefined : rule.themes;
    if (!themes) add('theme', 'This section has no themes.');
    else if (!themes.includes(item.theme!))
      add('theme', `Choose a theme: ${themes.join(', ')}.`);
  }
  if (kind === 'TRUST' && isSet(item.icon) && !TRUST_ICONS.includes(item.icon!))
    add('icon', `Choose an icon: ${TRUST_ICONS.join(', ')}.`);
  if (kind === 'BUDGET') {
    if (!isSet(item.minPrice) && !isSet(item.maxPrice))
      add('maxPrice', 'Enter a minimum or a maximum price.');
    if (
      isSet(item.minPrice) &&
      isSet(item.maxPrice) &&
      item.minPrice! > item.maxPrice!
    )
      add('maxPrice', 'Maximum price must not be below the minimum price.');
  }
  if (kind === 'TILE') {
    if (isSet(item.categoryId) && isSet(item.collectionId))
      add('collectionId', 'Choose a category or a collection, not both.');
    const linked = isSet(item.categoryId) || isSet(item.collectionId);
    if (!linked && !isSet(item.action))
      add('categoryId', 'Choose a category, a collection or a link.');
    if (!linked && !isSet(item.title)) add('title', 'Title is required.');
  }
  if (kind === 'GROUP' && !isSet(item.collectionId) && !isSet(item.action))
    add('collectionId', 'Choose a collection or a link.');
  if (
    kind === 'COUPON' &&
    isSet(item.action) &&
    (item.action as { type?: string }).type !== HomeActionType.COUPON
  )
    add('action.type', 'Choose a coupon.');
  return problems;
}

const times = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

function rangeText([min, max]: Range, one: string): string {
  if (min === max) return `exactly ${times(min, one)}`;
  return min > 0
    ? `${min} to ${times(max, one)}`
    : `at most ${times(max, one)}`;
}

const outside = (n: number, [min, max]: Range) => n < min || n > max;

/** What is missing or too much in a section before it can be published. */
export function countProblems(
  platform: HomePlatform,
  section: {
    type: HomeSectionType;
    source: Source;
    items: { slot: HomeSlot | null; children?: unknown[] }[];
  },
): string[] {
  const rule = SECTION_RULES[section.type];
  const range = rule.platforms[platform];
  if (!range) return ['it cannot be used on this platform'];
  const { items } = section;
  const problems: string[] = [];

  if (rule.slots) {
    for (const { slot, count } of rule.slots) {
      const n = items.filter((i) => i.slot === slot).length;
      if (outside(n, count))
        problems.push(`${slot} needs ${rangeText(count, 'item')} and has ${n}`);
    }
    return problems;
  }
  const chosen = PINNED_SOURCES.includes(section.source);
  const wanted: Range = chosen ? [Math.max(1, range[0]), range[1]] : [0, 0];
  if (outside(items.length, wanted))
    problems.push(
      chosen
        ? `it needs ${rangeText(wanted, 'item')} and has ${items.length}`
        : 'it chooses its own content, so it cannot have items',
    );
  if (rule.children)
    items.forEach((group, i) => {
      const n = group.children?.length ?? 0;
      if (outside(n, rule.children!))
        problems.push(
          `group ${i + 1} needs ${rangeText(rule.children!, 'tile')} and has ${n}`,
        );
    });
  return problems;
}

export interface SectionInput {
  type: HomeSectionType;
  source: Source;
  fillSource: Source | null;
  tabId: string | null;
  collectionId: string | null;
  campaignId: string | null;
  itemLimit: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

/** Field-wise problems of a section's own settings. */
export function sectionSettingProblems(
  platform: HomePlatform,
  s: SectionInput,
): { field: string; message: string }[] {
  const rule = SECTION_RULES[s.type];
  const problems: { field: string; message: string }[] = [];
  const add = (field: string, message: string) =>
    problems.push({ field, message });

  if (!rule.platforms[platform])
    add('type', 'This section cannot be used on this homepage.');
  if (!rule.sources.includes(s.source))
    add('source', `Choose a source: ${rule.sources.join(', ')}.`);

  const isFill = (FILL_SOURCES as readonly Source[]).includes(s.fillSource!);
  if (s.source === Source.HYBRID && !isFill)
    add('fillSource', `Choose what follows: ${FILL_SOURCES.join(', ')}.`);
  if (s.source !== Source.HYBRID && s.fillSource)
    add('fillSource', 'Only a HYBRID section has a fill source.');

  const needsCollection =
    s.source === Source.COLLECTION || s.fillSource === Source.COLLECTION;
  if (needsCollection && !s.collectionId)
    add('collectionId', 'Choose a collection.');
  if (!needsCollection && s.collectionId)
    add('collectionId', 'This section does not use a collection.');
  if (s.campaignId && s.source !== Source.CAMPAIGN && !rule.campaign)
    add('campaignId', 'This section does not use a campaign.');

  if (s.itemLimit !== null && !rule.limit)
    add('itemLimit', 'This section shows all of its items.');
  else if (s.itemLimit !== null && s.itemLimit > rule.limit!.max)
    add('itemLimit', `It can show at most ${rule.limit!.max}.`);
  if (s.tabId && platform !== APP) add('tabId', 'Only the app has tabs.');
  if (s.startsAt && s.endsAt && s.endsAt <= s.startsAt)
    add('endsAt', 'The end must be after the start.');
  return problems;
}
