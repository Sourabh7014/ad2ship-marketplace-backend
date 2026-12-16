import {
  CatalogStatus,
  DeliveryType,
  HomeActionType,
  HomeContentSource as Source,
  HomePlatform,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import type { DeliveryCheck } from '@/modules/user/shopping/delivery';
import type { ProductSearch } from '@/modules/user/shopping/product-search';
import { ActionFilters, ActionInput, actionInput } from './actions';
import type { CategoryTree } from './category-tree';
import {
  NEW_ARRIVALS,
  ProductPick,
  TRENDING,
  collectionPick,
  pinned,
  pinnedThen,
} from './collection-sql';
import type { LinkTargets } from './home-link.service';
import {
  CampaignContent,
  ItemContent,
  SectionContent,
  TabRow,
  isRunning,
} from './home.query';
import {
  ItemKind,
  PRODUCT_SECTIONS,
  countProblems,
  itemKind,
} from './section-rules';

/** Who the homepage is built for. */
export interface HomeContext {
  platform: HomePlatform;
  now: Date;
  /** App tab; null on the website. */
  tab: TabRow | null;
  delivery: DeliveryCheck;
  /** Address of a homepage picture; the admin preview has its own, for pictures of drafts. */
  mediaUrl?: (id: string) => string;
}

/** The tab that shows the whole catalog. */
export const ALL_TAB = 'ALL';

/** Conditions and link filters of a tab. `empty`: the tab is mapped to nothing yet. */
export interface TabScope {
  conditions: Prisma.Sql[];
  filters: Pick<ActionFilters, 'gender' | 'categoryId'>;
  empty: boolean;
}

export function tabScope(tab: TabRow | null, tree: CategoryTree): TabScope {
  if (!tab || tab.key === ALL_TAB)
    return { conditions: [], filters: {}, empty: false };
  const conditions: Prisma.Sql[] = [];
  const filters: TabScope['filters'] = {};
  if (tab.genders.length) {
    conditions.push(Prisma.sql`p.gender::text = ANY(${tab.genders}::text[])`);
    filters.gender = tab.genders;
  }
  const categories = tab.categories.map((c) => c.categoryId);
  if (categories.length) {
    conditions.push(
      Prisma.sql`p.category_id = ANY(${tree.subtree(categories)}::uuid[])`,
    );
    filters.categoryId = categories[0];
  }
  return { conditions, filters, empty: !conditions.length };
}

/** Homepages also leave out products whose category or brand was turned off. */
export const LIVE_CATALOG = Prisma.sql`c.is_active AND br.is_active`;

/** Products the homepage may show: they can be bought now, in this tab, from these warehouses. */
export function homeSearch(
  ctx: HomeContext,
  tab: TabScope,
  pick?: Pick<ProductPick, 'where'>,
  minDiscount?: number,
): ProductSearch & { extra: Prisma.Sql[] } {
  return {
    terms: [],
    inStock: true,
    nodeIds: ctx.delivery.nodeIds ?? undefined,
    minDiscount,
    extra: [LIVE_CATALOG, ...tab.conditions, ...(pick ? [pick.where] : [])],
  };
}

type CampaignWindow = Pick<
  CampaignContent,
  'isActive' | 'startsAt' | 'endsAt' | 'deliveryTypes'
> & { collection?: { isActive: boolean } };

type Moment = { now: Date; delivery?: { type: DeliveryType } };

export function isCampaignOn(campaign: CampaignWindow, at: Moment): boolean {
  return (
    campaign.isActive &&
    isRunning(campaign, at.now) &&
    campaign.collection?.isActive !== false &&
    (!at.delivery ||
      !campaign.deliveryTypes.length ||
      campaign.deliveryTypes.includes(at.delivery.type))
  );
}

export type BannerContent = NonNullable<ItemContent['banner']>;

/** The banner is on, within its dates, and its campaign (if it has one) is running. */
export function isBannerOn(banner: BannerContent, at: Moment): boolean {
  return (
    banner.isActive &&
    isRunning(banner, at.now) &&
    (!banner.campaign || isCampaignOn(banner.campaign, at))
  );
}

/** The products of a product section and their order; null when it has none to choose from. */
export function productPick(
  section: Pick<
    SectionContent,
    'source' | 'fillSource' | 'collection' | 'items'
  >,
  campaign: CampaignContent | null,
  tree: CategoryTree,
): ProductPick | null {
  const pins = section.items.flatMap((i) => (i.productId ? [i.productId] : []));
  const chosen = pins.length ? pinned(pins) : null;
  const from = (source: Source | null): ProductPick | null => {
    switch (source) {
      case Source.MANUAL:
        return chosen;
      case Source.COLLECTION:
        return section.collection?.isActive
          ? collectionPick(section.collection, tree)
          : null;
      case Source.CAMPAIGN:
        return campaign ? collectionPick(campaign.collection, tree) : null;
      case Source.NEW_ARRIVALS:
        return NEW_ARRIVALS;
      case Source.TRENDING_PRODUCTS:
        return TRENDING;
      default:
        return null;
    }
  };
  if (section.source !== Source.HYBRID) return from(section.source);
  const rest = from(section.fillSource);
  return rest ? pinnedThen(pins, rest) : chosen;
}

// ------------------------------------------------------------------- links

type LinkedItem = Pick<
  ItemContent,
  | 'actionType'
  | 'actionTargetId'
  | 'actionValue'
  | 'actionFilters'
  | 'categoryId'
  | 'collectionId'
  | 'brandId'
  | 'sellerId'
>;

/** The category, collection, brand or seller an item shows, as a link. */
export function shownTarget(item: LinkedItem): ActionInput | null {
  const to = (type: HomeActionType, targetId: string | null) =>
    targetId ? { type, targetId } : null;
  return (
    to(HomeActionType.CATEGORY, item.categoryId) ??
    to(HomeActionType.COLLECTION, item.collectionId) ??
    to(HomeActionType.BRAND, item.brandId) ??
    to(HomeActionType.SELLER, item.sellerId)
  );
}

/** Where a tap on an item goes: its own link, or else what it shows. */
export const itemLink = (item: LinkedItem): ActionInput | null =>
  actionInput(item) ?? shownTarget(item);

export const allItems = (section: SectionContent): ItemContent[] =>
  section.items.flatMap((i) => [i, ...i.children]);

/** Every link of these sections, for HomeLinkService.load(). */
export function contentLinks(sections: SectionContent[]): ActionInput[] {
  return sections
    .flatMap(allItems)
    .flatMap((item) =>
      [
        itemLink(item),
        shownTarget(item),
        item.banner ? actionInput(item.banner) : null,
      ].filter((a): a is ActionInput => a !== null),
    );
}

export const productSectionKeys = (
  sections: Pick<SectionContent, 'key' | 'type'>[],
): ReadonlySet<string> =>
  new Set(
    sections.filter((s) => PRODUCT_SECTIONS.includes(s.type)).map((s) => s.key),
  );

/** The next moment a section, banner or campaign starts or ends. */
export function nextChange(
  sections: SectionContent[],
  campaigns: (CampaignContent | null)[],
  now: Date,
): Date | null {
  const spans = [
    ...campaigns,
    ...sections.flatMap((s) => [
      s,
      s.campaign,
      ...s.items.flatMap((i) => [i.banner, i.banner?.campaign]),
    ]),
  ];
  const times = spans
    .flatMap((s) => [s?.startsAt, s?.endsAt])
    .filter((d): d is Date => d instanceof Date && d > now)
    .map((d) => d.getTime());
  return times.length ? new Date(Math.min(...times)) : null;
}

// ----------------------------------------------------------- publish check

/** How admins know an item. */
export const itemName = (item: ItemContent): string | null =>
  item.title ??
  item.category?.name ??
  item.collection?.title ??
  item.brand?.name ??
  item.seller?.displayName ??
  null;

/**
 * Why a homepage cannot go live at `when`, in plain sentences; empty when it can. Stricter than
 * reading: an admin should not publish something that shoppers would not see.
 */
export function publishProblems(
  platform: HomePlatform,
  sections: SectionContent[],
  targets: LinkTargets,
  tree: CategoryTree,
  when: Date,
): string[] {
  const visible = sections.filter((s) => s.isVisible);
  if (!visible.length) return ['The homepage has no visible sections.'];
  const keys = productSectionKeys(visible);
  return visible.flatMap((section) => {
    const problems = [
      ...countProblems(platform, section),
      ...sectionProblems(section, when),
      ...allItems(section).flatMap(
        (item) =>
          itemProblem(
            item,
            itemKind(section.type, item.slot, item.parentId !== null),
            { platform, targets, tree, keys, when },
          ) ?? [],
      ),
    ];
    return problems.map(
      (p) => `“${section.title ?? section.key}” (${section.key}): ${p}.`,
    );
  });
}

const isOver = (end: Date | null | undefined, when: Date) =>
  end instanceof Date && end <= when;

function sectionProblems(section: SectionContent, when: Date): string[] {
  const problems: string[] = [];
  if (isOver(section.endsAt, when)) problems.push('its end date has passed');
  const usesCollection =
    section.source === Source.COLLECTION ||
    section.fillSource === Source.COLLECTION;
  if (usesCollection && !section.collection?.isActive)
    problems.push('its collection is missing or off');
  const { campaign } = section;
  if (campaign && !campaign.isActive) problems.push('its campaign is off');
  else if (campaign && isOver(campaign.endsAt, when))
    problems.push('its campaign has ended');
  else if (campaign && !campaign.collection.isActive)
    problems.push('the collection of its campaign is off');
  return problems;
}

interface CheckContext {
  platform: HomePlatform;
  targets: LinkTargets;
  tree: CategoryTree;
  keys: ReadonlySet<string>;
  when: Date;
}

function itemProblem(
  item: ItemContent,
  kind: ItemKind,
  ctx: CheckContext,
): string | null {
  if (kind === 'BANNER') return bannerProblem(item.banner, ctx);
  if (kind === 'PRODUCT') {
    const { product } = item;
    if (!product) return 'a product no longer exists';
    return product.deletedAt || product.catalogStatus !== CatalogStatus.ACTIVE
      ? `product “${product.title}” is not on sale`
      : null;
  }
  const name = `“${itemName(item) ?? 'an item'}”`;
  if (item.categoryId && !ctx.tree.get(item.categoryId))
    return `the category of ${name} is off`;
  if (item.collection && !item.collection.isActive)
    return `the collection of ${name} is off`;
  if (kind === 'BRAND' && !item.brand?.isActive)
    return `brand ${name} is missing or off`;
  if (kind === 'SELLER' && !isSellerLive(item.seller))
    return `seller ${name} is missing or cannot sell`;
  const link = itemLink(item);
  if (kind === 'TILE' && !link) return `${name} has no link`;
  return link && !ctx.targets.works(link, ctx.keys)
    ? `the link of ${name} does not work`
    : null;
}

function bannerProblem(
  banner: BannerContent | null,
  ctx: CheckContext,
): string | null {
  if (!banner) return 'a banner is missing';
  const name = `banner “${banner.name}”`;
  if (banner.platform !== ctx.platform)
    return `${name} belongs to the other platform`;
  if (!banner.isActive) return `${name} is off`;
  if (isOver(banner.endsAt, ctx.when)) return `${name} has ended`;
  const { campaign } = banner;
  if (campaign && (!campaign.isActive || isOver(campaign.endsAt, ctx.when)))
    return `the campaign of ${name} is off or over`;
  const link = actionInput(banner);
  return link && !ctx.targets.works(link, ctx.keys)
    ? `the link of ${name} does not work`
    : null;
}

function isSellerLive(seller: ItemContent['seller']): boolean {
  return (
    seller !== null &&
    !seller.deletedAt &&
    seller.accountStatus === SellerAccountStatus.ACTIVE &&
    seller.onboardingStatus === SellerOnboardingStatus.APPROVED
  );
}
