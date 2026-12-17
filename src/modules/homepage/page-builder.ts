import {
  HomeActionType,
  HomeContentSource as Source,
  HomeSectionType,
  HomeSlot,
} from '@prisma/client';
import type { ProductListQueryDto } from '@/modules/user/shopping/dto/shopping.dto';
import {
  ProductSearch,
  toProductSearch,
} from '@/modules/user/shopping/product-search';
import type { ProductTileView } from '@/modules/user/shopping/shop-rules';
import { ActionInput, ActionView, actionInput, actionView } from './actions';
import type { CategoryTree } from './category-tree';
import { collectionPick } from './collection-sql';
import {
  HomeContext,
  TabScope,
  allItems,
  homeSearch,
  isBannerOn,
  itemLink,
  itemName,
  productPick,
  shownTarget,
} from './content-rules';
import type { LinkTargets } from './home-link.service';
import type { HomeRequest, HomeRow } from './home-sql';
import type {
  BannerView,
  BudgetView,
  CouponView,
  GroupView,
  PromoView,
  SectionView,
  TileView,
} from './home-view';
import {
  CampaignContent,
  GroupContent,
  ItemContent,
  SectionContent,
  homeMediaUrl,
} from './home.query';
import { PRODUCT_SECTIONS, SECTION_RULES, itemKind } from './section-rules';

const inr = new Intl.NumberFormat('en-IN');

/** "Under ₹499", "₹499 – ₹999", "Above ₹2,999". */
export function budgetLabel(min: number | null, max: number | null): string {
  if (min === null) return `Under ₹${inr.format(max ?? 0)}`;
  if (max === null) return `Above ₹${inr.format(min)}`;
  return `₹${inr.format(min)} – ₹${inr.format(max)}`;
}

export const campaignView = (campaign: CampaignContent | null) =>
  campaign && {
    id: campaign.id,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
  };

/** Links whose products can be counted, so a tile that leads to nothing is left out. */
const COUNTED: HomeActionType[] = [
  HomeActionType.CATEGORY,
  HomeActionType.COLLECTION,
  HomeActionType.BRAND,
  HomeActionType.SELLER,
  HomeActionType.SEARCH,
];

/**
 * Builds the sections of one page in two steps: requests() says what each section needs from the
 * catalog, and once fill() has the answers, view() makes the section.
 */
export class PageBuilder {
  private readonly listSections = new Set<string>();
  private readonly stats = new Map<string, HomeRow>();
  private readonly lists = new Map<string, HomeRow[]>();
  private cards = new Map<string, ProductTileView>();
  private pictures = new Map<string, string>();

  constructor(
    private readonly ctx: HomeContext,
    private readonly tree: CategoryTree,
    private readonly tab: TabScope,
    private readonly targets: LinkTargets,
    /** Product sections of this page, which HOME_SECTION links may open. */
    private readonly sectionKeys: ReadonlySet<string>,
    private readonly warn: (section: SectionContent, message: string) => void,
  ) {}

  // ------------------------------------------------------------- 1. requests

  requests(
    section: SectionContent,
    campaign: CampaignContent | null,
  ): HomeRequest[] {
    const minDiscount = campaign?.minDiscountPercent ?? undefined;
    if (PRODUCT_SECTIONS.includes(section.type)) {
      const pick = productPick(section, campaign, this.tree);
      if (!pick) return [];
      this.listSections.add(section.id);
      return [
        {
          kind: 'LIST',
          ref: section.id,
          where: homeSearch(this.ctx, this.tab, pick, minDiscount),
          order: pick.order,
          limit: limitOf(section),
        },
      ];
    }
    if (section.source === Source.TRENDING_CATEGORIES)
      return [
        {
          kind: 'CATEGORIES',
          ref: section.id,
          where: homeSearch(this.ctx, this.tab),
          limit: limitOf(section),
        },
      ];
    return allItems(section).flatMap((item): HomeRequest[] => {
      const where = this.itemSearch(section, item, campaign);
      return where ? [{ kind: 'STAT', ref: item.id, where }] : [];
    });
  }

  /** Product ids of the rails among these rows. */
  productIds(rows: HomeRow[]): string[] {
    return [
      ...new Set(
        rows.flatMap((r) =>
          r.id && this.listSections.has(r.ref) ? [r.id] : [],
        ),
      ),
    ];
  }

  fill(
    rows: HomeRow[],
    cards: ProductTileView[],
    pictures: Map<string, string>,
  ): void {
    for (const row of [...rows].sort((a, b) => a.pos - b.pos)) {
      if (row.pos === 0) this.stats.set(row.ref, row);
      else this.lists.set(row.ref, [...(this.lists.get(row.ref) ?? []), row]);
    }
    // Sold out since the ids were found: left out rather than shown without a price.
    this.cards = new Map(cards.filter((c) => c.inStock).map((c) => [c.id, c]));
    this.pictures = pictures;
  }

  /** The products behind a price card or a tile; null when it has none to count. */
  private itemSearch(
    section: SectionContent,
    item: ItemContent,
    campaign: CampaignContent | null,
  ): ProductSearch | null {
    const search = homeSearch(
      this.ctx,
      this.tab,
      campaign ? collectionPick(campaign.collection, this.tree) : undefined,
      campaign?.minDiscountPercent ?? undefined,
    );
    const kind = itemKind(section.type, item.slot, item.parentId !== null);
    if (kind === 'BUDGET')
      return {
        ...search,
        minPrice: item.minPrice ?? undefined,
        maxPrice: item.maxPrice ?? undefined,
      };
    if (kind !== 'TILE' && kind !== 'BRAND' && kind !== 'SELLER') return null;

    const target = countedTarget(item);
    if (!target || !this.targets.works(target, this.sectionKeys)) return null;
    if (target.type === HomeActionType.COLLECTION)
      return {
        ...search,
        extra: [
          ...search.extra,
          collectionPick(item.collection!, this.tree).where,
        ],
      };

    const filters = actionView(target, this.targets.get(target)).filters ?? {};
    const own = toProductSearch(
      filters as ProductListQueryDto,
      filters.categoryId ? this.tree.subtree([filters.categoryId]) : undefined,
    );
    return {
      ...own,
      inStock: true,
      nodeIds: search.nodeIds,
      minDiscount:
        Math.max(own.minDiscount ?? 0, search.minDiscount ?? 0) || undefined,
      extra: search.extra,
    };
  }

  // ---------------------------------------------------------------- 2. views

  /** null when nothing of the section can be shown. */
  view(
    section: SectionContent,
    campaign: CampaignContent | null,
  ): SectionView | null {
    const base: SectionView = {
      id: section.id,
      key: section.key,
      type: section.type,
      title: section.title,
      subtitle: section.subtitle,
      sortOrder: section.sortOrder,
      seeAll: null,
      campaign: campaignView(campaign),
    };
    const withItems = (items: NonNullable<SectionView['items']>) =>
      items.length ? { ...base, items } : null;
    const each = <T>(view: (item: GroupContent) => T | null): T[] =>
      section.items.flatMap((item) => {
        const result = view(item);
        return result === null ? [] : [result];
      });
    const inSlot = (slot: HomeSlot) => {
      const item = section.items.find((i) => i.slot === slot);
      return item ? this.banner(section, item) : null;
    };

    switch (section.type) {
      case HomeSectionType.PRODUCT_CAROUSEL:
      case HomeSectionType.LOOK_COLLECTION: {
        const items = (this.lists.get(section.id) ?? []).flatMap((row) => {
          const card = this.cards.get(row.id ?? '');
          return card ? [card] : [];
        });
        const seeAll = actionView(
          { type: HomeActionType.HOME_SECTION, sectionKey: section.key },
          null,
        );
        return items.length ? { ...base, items, seeAll } : null;
      }
      case HomeSectionType.BANNER_SLIDER:
      case HomeSectionType.DEPARTMENT_BANNERS:
        return withItems(each((item) => this.banner(section, item)));
      case HomeSectionType.FULL_WIDTH_BANNER: {
        const [banner] = each((item) => this.banner(section, item));
        return banner ? { ...base, banner } : null;
      }
      case HomeSectionType.HERO_WITH_SIDE_BANNERS: {
        const mainSlides = each((item) =>
          item.slot === HomeSlot.MAIN ? this.banner(section, item) : null,
        );
        const sideBanners = {
          topLeft: inSlot(HomeSlot.TOP_LEFT),
          topRight: inSlot(HomeSlot.TOP_RIGHT),
          bottomLeft: inSlot(HomeSlot.BOTTOM_LEFT),
          bottomRight: inSlot(HomeSlot.BOTTOM_RIGHT),
        };
        return mainSlides.length || Object.values(sideBanners).some(Boolean)
          ? { ...base, mainSlides, sideBanners }
          : null;
      }
      case HomeSectionType.BUDGET_GRID: {
        // Every card, also an empty one: the app draws exactly four. Nothing when all are empty.
        const items = section.items.map((item) => this.budget(item));
        return items.some((i) => i.productCount > 0)
          ? { ...base, items }
          : null;
      }
      case HomeSectionType.PROMO_STRIP:
        return withItems(each((item) => this.promo(section, item)));
      case HomeSectionType.COUPON_STRIP:
        return withItems(each((item) => this.coupon(section, item)));
      case HomeSectionType.TRUST_STRIP:
        return withItems(
          section.items.map((item) => ({
            id: item.id,
            icon: item.icon ?? '',
            title: item.title ?? '',
            text: item.subtitle,
          })),
        );
      case HomeSectionType.COLLECTION_GROUPS: {
        const groups = each((item) => this.group(section, item));
        return groups.length ? { ...base, groups } : null;
      }
      case HomeSectionType.OCCASION_GRID: {
        const items = each((item) =>
          item.slot === HomeSlot.SIDE ? null : this.tile(section, item),
        );
        const sideBanner = inSlot(HomeSlot.SIDE);
        return items.length || sideBanner
          ? { ...base, items, sideBanner }
          : null;
      }
      case HomeSectionType.TRENDING_CATEGORIES:
        return withItems(
          section.source === Source.TRENDING_CATEGORIES
            ? this.trendingCategories(section)
            : each((item) => this.tile(section, item)),
        );
      case HomeSectionType.CATEGORY_NAV:
      case HomeSectionType.CATEGORY_GRID:
      case HomeSectionType.CATEGORY_DEAL_GRID:
      case HomeSectionType.COLLECTION_GRID:
      case HomeSectionType.FEATURED_BRANDS:
      case HomeSectionType.FEATURED_SELLERS:
        return withItems(each((item) => this.tile(section, item)));
    }
  }

  private action(link: ActionInput): ActionView {
    return actionView(link, this.targets.get(link), this.tab.filters);
  }

  private works(link: ActionInput | null): link is ActionInput {
    return link !== null && this.targets.works(link, this.sectionKeys);
  }

  private banner(
    section: SectionContent,
    item: ItemContent,
  ): BannerView | null {
    const { banner } = item;
    if (!banner || banner.platform !== this.ctx.platform) return null;
    if (
      !isBannerOn(banner, { now: this.ctx.now, delivery: this.ctx.delivery })
    ) {
      this.warn(
        section,
        `Banner “${banner.name}” is off or outside its dates.`,
      );
      return null;
    }
    const link = actionInput(banner);
    if (link && !this.works(link)) {
      this.warn(
        section,
        `The link of banner “${banner.name}” no longer works.`,
      );
      return null;
    }
    return {
      id: banner.id,
      tag: banner.tag,
      offerPrefix: banner.offerPrefix,
      title: banner.title,
      highlight: banner.highlight,
      subtitle: banner.subtitle,
      ctaLabel: banner.ctaLabel,
      theme: banner.theme,
      altText: banner.altText,
      imageUrl: this.mediaUrl(banner.imageId),
      mobileImageUrl: banner.mobileImageId
        ? this.mediaUrl(banner.mobileImageId)
        : null,
      action: link && this.action(link),
    };
  }

  private tile(section: SectionContent, item: ItemContent): TileView | null {
    const link = itemLink(item);
    const name = itemName(item);
    if (!name || !this.works(link)) {
      this.warn(
        section,
        `“${name ?? 'A tile'}” links to something that is off.`,
      );
      return null;
    }
    const stat = this.stats.get(item.id);
    if (countedTarget(item) && !stat?.count) {
      this.warn(section, `“${name}” has nothing that can be bought now.`);
      return null;
    }
    const imageId = item.imageId ?? item.collection?.imageId;
    return {
      id: item.id,
      title: name,
      subtitle: item.subtitle,
      imageUrl: imageId ? this.mediaUrl(imageId) : this.picture(stat),
      theme: item.theme,
      ...offerOf(stat),
      action: this.action(link),
    };
  }

  private trendingCategories(section: SectionContent): TileView[] {
    return (this.lists.get(section.id) ?? []).flatMap((row) => {
      const node = this.tree.get(row.id);
      if (!node) return [];
      return [
        {
          id: node.id,
          title: node.name,
          subtitle: null,
          imageUrl: this.picture(row),
          theme: null,
          ...offerOf(row),
          action: actionView(
            { type: HomeActionType.CATEGORY, targetId: node.id },
            { id: node.id, slug: node.slug, title: node.name },
            this.tab.filters,
          ),
        },
      ];
    });
  }

  private budget(item: ItemContent): BudgetView {
    const { minPrice, maxPrice } = item;
    return {
      id: item.id,
      label: item.title ?? budgetLabel(minPrice, maxPrice),
      subtitle: item.subtitle,
      theme: item.theme,
      minPrice,
      maxPrice,
      productCount: this.stats.get(item.id)?.count ?? 0,
      action: this.action({
        type: HomeActionType.SEARCH,
        filters: {
          minPrice: minPrice ?? undefined,
          maxPrice: maxPrice ?? undefined,
          // The count is of products that can be bought, so the list has to be too.
          inStock: true,
        },
      }),
    };
  }

  private promo(section: SectionContent, item: ItemContent): PromoView | null {
    const link = itemLink(item);
    if (link && !this.works(link)) {
      this.warn(section, `The link of “${item.title}” no longer works.`);
      return null;
    }
    return {
      id: item.id,
      title: item.title ?? '',
      subtitle: item.subtitle,
      action: link && this.action(link),
    };
  }

  private coupon(
    section: SectionContent,
    item: ItemContent,
  ): CouponView | null {
    const link = actionInput(item);
    const coupon = link && this.targets.get(link)?.coupon;
    if (!coupon) {
      this.warn(section, 'A coupon is off, private or outside its dates.');
      return null;
    }
    return {
      ...coupon,
      id: item.id,
      couponId: coupon.id,
      title: item.title ?? coupon.title,
      description: item.subtitle ?? coupon.description,
      action: this.action(link),
    };
  }

  private group(section: SectionContent, item: GroupContent): GroupView | null {
    const items = item.children.flatMap((c) => this.tile(section, c) ?? []);
    if (!items.length) return null;
    const link = itemLink(item);
    return {
      id: item.id,
      title: item.title ?? '',
      subtitle: item.subtitle,
      theme: item.theme,
      action: this.works(link) ? this.action(link) : null,
      items,
    };
  }

  private mediaUrl(id: string): string {
    return (this.ctx.mediaUrl ?? homeMediaUrl)(id);
  }

  private picture(row: HomeRow | undefined): string | null {
    return (row?.sample && this.pictures.get(row.sample)) || null;
  }
}

/** What a tile's count and prices are about; null when its products cannot be counted. */
function countedTarget(item: ItemContent): ActionInput | null {
  const target = shownTarget(item) ?? actionInput(item);
  if (!target || !COUNTED.includes(target.type)) return null;
  // Only a collection the item shows is loaded with its products, not one it merely links to.
  return target.type === HomeActionType.COLLECTION && !item.collection
    ? null
    : target;
}

const offerOf = (row: HomeRow | undefined) => ({
  startingPrice: row?.min_price ? Number(row.min_price) : null,
  discountPercent: row?.max_discount || null,
});

function limitOf(section: SectionContent): number {
  const limit = SECTION_RULES[section.type].limit ?? { default: 10, max: 20 };
  return Math.min(section.itemLimit ?? limit.default, limit.max);
}
