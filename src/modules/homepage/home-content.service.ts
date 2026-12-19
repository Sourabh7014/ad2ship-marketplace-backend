import { Injectable, Logger } from '@nestjs/common';
import { HomeContentSource, MediaType, Prisma } from '@prisma/client';
import type { PaginationMeta } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import {
  ProductSearch,
  productSearchSql,
} from '@/modules/user/shopping/product-search';
import { isSameDayOn } from '@/modules/user/shopping/delivery';
import { UserProductService } from '@/modules/user/shopping/product.service';
import {
  ProductTileView,
  productImageUrl,
} from '@/modules/user/shopping/shop-rules';
import { collectionPick } from './collection-sql';
import {
  HomeContext,
  LIVE_CATALOG,
  contentLinks,
  homeSearch,
  isCampaignOn,
  nextChange,
  productPick,
  productSectionKeys,
  tabScope,
} from './content-rules';
import { HomeLinkService } from './home-link.service';
import { HomeRequest, HomeRow, homeSql } from './home-sql';
import type { SectionView } from './home-view';
import {
  COLLECTION_PRODUCTS,
  CampaignContent,
  SectionContent,
  isRunning,
} from './home.query';
import { PageBuilder, campaignView } from './page-builder';

/** Something shoppers will not see, for the admin preview. */
export interface HomeIssue {
  sectionKey: string;
  message: string;
}

export interface BuiltHome {
  sections: SectionView[];
  /** When a section, banner or campaign next starts or ends: the result is out of date then. */
  nextChange: Date | null;
  issues: HomeIssue[];
}

export interface ProductPage {
  data: ProductTileView[];
  meta: PaginationMeta;
}

interface PageOf {
  page: number;
  limit: number;
}

type CollectionContent = Prisma.CollectionGetPayload<{
  include: typeof COLLECTION_PRODUCTS;
}>;

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

/**
 * Turns the sections an admin arranged into what shoppers see: live products, prices and counts,
 * working links, nothing that is off, over or sold out. The app and the website both use it; only
 * the version they read differs.
 *
 * The number of queries does not depend on how many sections or products there are: one statement
 * finds every count and product id (home-sql.ts), one batch loads the product cards.
 */
@Injectable()
export class HomeContentService {
  private readonly logger = new Logger(HomeContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly links: HomeLinkService,
    private readonly products: UserProductService,
  ) {}

  async build(
    sections: SectionContent[],
    ctx: HomeContext,
  ): Promise<BuiltHome> {
    const issues: HomeIssue[] = [];
    const warn = (section: SectionContent, message: string) =>
      issues.push({ sectionKey: section.key, message });

    const tree = await this.links.categories();
    const tab = tabScope(ctx.tab, tree);
    const shown = await this.shownNow(sections, ctx, warn);
    const page = new PageBuilder(
      ctx,
      tree,
      tab,
      await this.links.load(
        contentLinks(shown.map((s) => s.section)),
        tree,
        await isSameDayOn(this.prisma),
      ),
      productSectionKeys(shown.map((s) => s.section)),
      warn,
    );

    // Nothing to sell when no warehouse can deliver today, or the tab is mapped to nothing.
    const sellable = !tab.empty && ctx.delivery.nodeIds?.length !== 0;
    const nodeIds = ctx.delivery.nodeIds ?? undefined;
    const rows = sellable
      ? await this.run(
          shown.flatMap((s) => page.requests(s.section, s.campaign)),
          nodeIds,
        )
      : [];
    const [cards, pictures] = await Promise.all([
      this.products.tiles(page.productIds(rows), nodeIds),
      this.pictures(rows),
    ]);
    page.fill(rows, cards, pictures);

    const views: SectionView[] = [];
    for (const { section, campaign } of shown) {
      try {
        const view = page.view(section, campaign);
        if (view) views.push(view);
        else warn(section, 'Nothing in it can be shown now, so it is hidden.');
      } catch (err) {
        // One broken section must not take the homepage down.
        this.logger.error(
          `Homepage section ${section.key} (${section.id}) was left out: ${errorText(err)}`,
        );
        warn(section, 'It could not be prepared, so it is hidden.');
      }
    }
    return {
      sections: views,
      nextChange: nextChange(
        sections,
        shown.map((s) => s.campaign),
        ctx.now,
      ),
      issues,
    };
  }

  /** "See all" of a product section: the products, order and prices of its preview, page by page. */
  async sectionProducts(
    section: SectionContent,
    ctx: HomeContext,
    page: PageOf,
  ): Promise<ProductPage & { campaign: SectionView['campaign'] }> {
    const tree = await this.links.categories();
    const tab = tabScope(ctx.tab, tree);
    const campaign = await this.campaignOf(section, ctx);
    const pick =
      campaign === 'NONE' ? null : productPick(section, campaign, tree);
    if (
      campaign === 'NONE' ||
      !pick ||
      tab.empty ||
      ctx.delivery.nodeIds?.length === 0
    )
      return { campaign: null, ...emptyPage(page) };
    const found = await this.productPage(
      homeSearch(ctx, tab, pick, campaign?.minDiscountPercent ?? undefined),
      pick.order,
      page,
    );
    return { campaign: campaignView(campaign), ...found };
  }

  /** The products of a collection; sold-out ones come last unless `inStock` leaves them out. */
  async collectionProducts(
    collection: CollectionContent,
    scope: Pick<ProductSearch, 'nodeIds' | 'inStock'>,
    page: PageOf,
  ): Promise<ProductPage> {
    const pick = collectionPick(collection, await this.links.categories());
    return this.productPage(
      { terms: [], ...scope, extra: [LIVE_CATALOG, pick.where] },
      pick.order,
      page,
    );
  }

  // --------------------------------------------------------- what is shown now

  private async shownNow(
    sections: SectionContent[],
    ctx: HomeContext,
    warn: (section: SectionContent, message: string) => void,
  ) {
    const shown: {
      section: SectionContent;
      campaign: CampaignContent | null;
    }[] = [];
    for (const section of sections) {
      if (!section.isVisible || !isRunning(section, ctx.now)) continue;
      if (section.tabId && section.tabId !== ctx.tab?.id) continue;
      if (section.deliveryType && section.deliveryType !== ctx.delivery.type)
        continue;
      const campaign = await this.campaignOf(section, ctx);
      if (campaign === 'NONE')
        warn(section, 'No campaign is running for it, so it is hidden.');
      else shown.push({ section, campaign });
    }
    return shown;
  }

  /**
   * The campaign a section shows now: its own, or for a CAMPAIGN section that names none the
   * running one with the highest priority. null: it needs none. 'NONE': it needs one and none runs.
   */
  private async campaignOf(
    section: SectionContent,
    ctx: HomeContext,
  ): Promise<CampaignContent | null | 'NONE'> {
    const at = { now: ctx.now, delivery: ctx.delivery };
    if (section.campaign)
      return isCampaignOn(section.campaign, at) ? section.campaign : 'NONE';
    if (section.source !== HomeContentSource.CAMPAIGN) return null;
    const running = await this.prisma.campaign.findMany({
      where: {
        isActive: true,
        startsAt: { lte: ctx.now },
        endsAt: { gt: ctx.now },
      },
      orderBy: [{ priority: 'desc' }, { startsAt: 'desc' }, { id: 'asc' }],
      include: { collection: { include: COLLECTION_PRODUCTS } },
      take: 10,
    });
    return running.find((c) => isCampaignOn(c, at)) ?? 'NONE';
  }

  // ----------------------------------------------------------------- queries

  /**
   * Every request in one statement. Should it fail, each is tried alone, so one bad section costs
   * only itself; when all of them fail the database is the problem, and the error goes out.
   */
  private async run(
    requests: HomeRequest[],
    nodeIds?: string[],
  ): Promise<HomeRow[]> {
    if (!requests.length) return [];
    try {
      return await this.prisma.$queryRaw<HomeRow[]>(homeSql(requests, nodeIds));
    } catch (err) {
      this.logger.error(
        `Homepage products failed, trying each part alone: ${errorText(err)}`,
      );
      const rows: HomeRow[] = [];
      let failed = 0;
      for (const request of requests) {
        try {
          rows.push(
            ...(await this.prisma.$queryRaw<HomeRow[]>(
              homeSql([request], nodeIds),
            )),
          );
        } catch (single) {
          failed += 1;
          this.logger.error(
            `Homepage part ${request.ref} failed: ${errorText(single)}`,
          );
        }
      }
      if (failed === requests.length) throw err;
      return rows;
    }
  }

  /** The main picture of each sample product, for tiles without a picture of their own. */
  private async pictures(rows: HomeRow[]): Promise<Map<string, string>> {
    const ids = [...new Set(rows.flatMap((r) => (r.sample ? [r.sample] : [])))];
    if (!ids.length) return new Map();
    const media = await this.prisma.productMedia.findMany({
      where: { catalogProductId: { in: ids }, mediaType: MediaType.IMAGE },
      orderBy: { sortOrder: 'asc' },
      distinct: ['catalogProductId'],
      select: { id: true, catalogProductId: true },
    });
    return new Map(
      media.map((m) => [
        m.catalogProductId,
        productImageUrl(m.catalogProductId, m.id),
      ]),
    );
  }

  private async productPage(
    search: ProductSearch,
    order: Prisma.Sql,
    { page, limit }: PageOf,
  ): Promise<ProductPage> {
    const sql = productSearchSql(
      search,
      { limit, offset: (page - 1) * limit },
      order,
    );
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>(sql.page),
      this.prisma.$queryRaw<{ total: number }[]>(sql.count),
    ]);
    return {
      data: await this.products.tiles(
        rows.map((r) => r.id),
        search.nodeIds,
      ),
      meta: {
        total_pages: Math.ceil(total / limit),
        total_items: total,
        current_page: page,
        per_page: limit,
      },
    };
  }
}

const emptyPage = ({ page, limit }: PageOf): ProductPage => ({
  data: [],
  meta: { total_pages: 0, total_items: 0, current_page: page, per_page: limit },
});
