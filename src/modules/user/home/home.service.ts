import { Injectable } from '@nestjs/common';
import {
  DeliverySetting,
  DeliveryType,
  HomePlatform,
  Prisma,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { isUuid } from '@/common/utils/ids';
import { PrismaService } from '@/database/prisma.service';
import { ALL_TAB, HomeContext } from '@/modules/homepage/content-rules';
import { HomeCache } from '@/modules/homepage/home-cache';
import {
  BuiltHome,
  HomeContentService,
} from '@/modules/homepage/home-content.service';
import { HomeVersionService } from '@/modules/homepage/home-version.service';
import {
  COLLECTION_PRODUCTS,
  TabRow,
  homeMediaUrl,
} from '@/modules/homepage/home.query';
import { PRODUCT_SECTIONS } from '@/modules/homepage/section-rules';
import {
  DeliveryCheck,
  checkDelivery,
  deliveryScope,
} from '../shopping/delivery';
import {
  AppHomeQueryDto,
  CollectionProductsQueryDto,
  DeliveryQueryDto,
  SectionProductsQueryDto,
} from './home.dto';

/** How long a built homepage is reused: prices and stock may be this old, the content may not. */
const FRESH_MS = 30_000;
const DEFAULT_PAGE_SIZE = 20;

/**
 * What the delivery bar says: the check, with the text and limits admins set. They advertise the
 * delivery, so nothing of them is said while it is switched off.
 */
export function deliveryView(
  check: DeliveryCheck,
  saved: DeliverySetting | null,
) {
  const setting = check.reason === 'TURNED_OFF' ? null : saved;
  return {
    type: check.type,
    status: check.status,
    reason: check.reason,
    message: setting?.message ?? null,
    promiseBy: check.promiseBy,
    minOrderValue: setting?.minOrderValue ?? null,
    freeDeliveryAbove: setting?.freeDeliveryAbove ?? null,
  };
}

/** The tab asked for, or the one with everything. */
export function pickTab(tabs: TabRow[], key?: string): TabRow | null {
  const wanted = key?.toUpperCase();
  return (
    tabs.find((t) => t.key === wanted) ??
    tabs.find((t) => t.key === ALL_TAB) ??
    null
  );
}

/** Half a minute, or less when something on the page starts or ends before that. */
export function freshFor(home: Pick<BuiltHome, 'nextChange'>, now: Date) {
  const left = home.nextChange
    ? home.nextChange.getTime() - now.getTime()
    : FRESH_MS;
  return Math.min(FRESH_MS, Math.max(left, 0));
}

/**
 * The homepage as shoppers see it. Public: no login, nothing about the shopper in it, so one built
 * page serves everybody who asks for the same tab and delivery.
 */
@Injectable()
export class UserHomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly versions: HomeVersionService,
    private readonly content: HomeContentService,
    private readonly cache: HomeCache,
  ) {}

  async app(query: AppHomeQueryDto) {
    const tabs = await this.versions.tabs();
    const tab = pickTab(tabs, query.tab);
    return {
      ...(await this.page(HomePlatform.APP, query, tab)),
      selectedTab: tab?.key ?? ALL_TAB,
      tabs: tabs.map(({ key, label }) => ({ key, label })),
    };
  }

  web(query: DeliveryQueryDto) {
    return this.page(HomePlatform.WEB, query, null);
  }

  private async page(
    platform: HomePlatform,
    query: DeliveryQueryDto,
    tab: TabRow | null,
  ) {
    const now = new Date();
    const [live, stamp, delivery, setting] = await Promise.all([
      this.versions.live(platform, now),
      this.versions.sharedStamp(),
      checkDelivery(this.prisma, query, now),
      this.versions.deliverySetting(
        query.deliveryType ?? DeliveryType.STANDARD,
      ),
    ]);
    const ctx: HomeContext = { platform, now, tab, delivery };
    // Same-day pages differ by the warehouses that can deliver, not by pincode, so the number of
    // cached pages stays small.
    const key = [
      live?.id,
      stamp,
      tab?.key,
      delivery.type,
      delivery.nodeIds?.join(','),
    ].join('|');
    const home = live
      ? await this.cache.get(key, async () => {
          const value = await this.content.build(
            await this.versions.sections(live.id),
            ctx,
          );
          return { value, ttlMs: freshFor(value, now) };
        })
      : null;
    return {
      platform,
      version: live?.number ?? 0,
      serverTime: now,
      delivery: deliveryView(delivery, setting),
      sections: home?.sections ?? [],
    };
  }

  /** "See all": the products of the section's preview, page by page. */
  async sectionProducts(key: string, query: SectionProductsQueryDto) {
    const { platform } = query;
    const now = new Date();
    const live = await this.versions.live(platform, now);
    const sections = live ? await this.versions.sections(live.id) : [];
    const section = sections.find(
      (s) => s.key === key && s.isVisible && PRODUCT_SECTIONS.includes(s.type),
    );
    if (!section) throw new AppError('HOME_SECTION_NOT_FOUND');
    const tab =
      platform === HomePlatform.APP
        ? pickTab(await this.versions.tabs(), query.tab)
        : null;
    const found = await this.content.sectionProducts(
      section,
      {
        platform,
        now,
        tab,
        delivery: await checkDelivery(this.prisma, query, now),
      },
      { page: query.page ?? 1, limit: query.limit ?? DEFAULT_PAGE_SIZE },
    );
    return { title: section.title, subtitle: section.subtitle, ...found };
  }

  /** `ref`: the id or the web name (slug) of a collection that is on. */
  async collectionProducts(ref: string, query: CollectionProductsQueryDto) {
    const wanted = ref.trim().toLowerCase();
    const where: Prisma.CollectionWhereInput = isUuid(wanted)
      ? { id: wanted }
      : { slug: wanted };
    const collection = await this.prisma.collection.findFirst({
      where: { ...where, isActive: true },
      include: COLLECTION_PRODUCTS,
    });
    if (!collection) throw new AppError('COLLECTION_NOT_FOUND');
    const found = await this.content.collectionProducts(
      collection,
      { inStock: query.inStock, ...(await deliveryScope(this.prisma, query)) },
      { page: query.page ?? 1, limit: query.limit ?? DEFAULT_PAGE_SIZE },
    );
    return {
      collection: {
        id: collection.id,
        slug: collection.slug,
        title: collection.title,
        subtitle: collection.subtitle,
        imageUrl: collection.imageId ? homeMediaUrl(collection.imageId) : null,
      },
      ...found,
    };
  }
}
