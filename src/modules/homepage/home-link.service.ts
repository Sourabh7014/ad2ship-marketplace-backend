import { Injectable } from '@nestjs/common';
import {
  CatalogStatus,
  HomeActionType,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import {
  NOT_ONLY_SAME_DAY,
  OFFER_SELECT,
  couponOffer,
  isPublicNow,
} from '@/modules/checkout/coupon-offer';
import { ActionInput, LinkTarget, hasTarget, isAllowedUrl } from './actions';
import { CategoryTree } from './category-tree';

/** The targets of a set of links that shoppers can open now. */
export class LinkTargets {
  constructor(private readonly targets: Map<string, LinkTarget>) {}

  get(action: ActionInput): LinkTarget | null {
    return this.targets.get(`${action.type}:${action.targetId}`) ?? null;
  }

  /** The link leads somewhere. `sectionKeys`: the product sections of the same homepage. */
  works(action: ActionInput, sectionKeys: ReadonlySet<string>): boolean {
    if (hasTarget(action.type)) return this.get(action) !== null;
    if (action.type === HomeActionType.HOME_SECTION)
      return sectionKeys.has(action.sectionKey ?? '');
    if (action.type === HomeActionType.EXTERNAL_URL)
      return isAllowedUrl(action.url ?? '');
    return true;
  }
}

/** Looks up what links point at: one query per kind, however many links there are. */
@Injectable()
export class HomeLinkService {
  constructor(private readonly prisma: PrismaService) {}

  async categories(): Promise<CategoryTree> {
    return new CategoryTree(
      await this.prisma.category.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
          path: true,
          isActive: true,
        },
        orderBy: { path: 'asc' },
      }),
    );
  }

  /**
   * `sameDayOn` false: coupons for same-day delivery alone lead nowhere. Only what shoppers see
   * asks for it; a homepage with such a coupon can still be edited and published.
   */
  async load(
    actions: ActionInput[],
    tree: CategoryTree,
    sameDayOn = true,
  ): Promise<LinkTargets> {
    const ids = (type: HomeActionType) => [
      ...new Set(
        actions.flatMap((a) =>
          a.type === type && a.targetId ? [a.targetId] : [],
        ),
      ),
    ];
    const find = async <T>(
      type: HomeActionType,
      query: (idIn: { in: string[] }) => Promise<T[]>,
    ): Promise<T[]> => {
      const wanted = ids(type);
      return wanted.length ? query({ in: wanted }) : [];
    };

    const [products, brands, sellers, collections, offers] = await Promise.all([
      find(HomeActionType.PRODUCT, (id) =>
        this.prisma.catalogProduct.findMany({
          where: { id, deletedAt: null, catalogStatus: CatalogStatus.ACTIVE },
          select: { id: true, title: true },
        }),
      ),
      find(HomeActionType.BRAND, (id) =>
        this.prisma.brand.findMany({
          where: { id, isActive: true },
          select: { id: true, slug: true, name: true },
        }),
      ),
      find(HomeActionType.SELLER, (id) =>
        this.prisma.seller.findMany({
          where: {
            id,
            deletedAt: null,
            accountStatus: SellerAccountStatus.ACTIVE,
            onboardingStatus: SellerOnboardingStatus.APPROVED,
          },
          select: { id: true, slug: true, displayName: true },
        }),
      ),
      find(HomeActionType.COLLECTION, (id) =>
        this.prisma.collection.findMany({
          where: { id, isActive: true },
          select: { id: true, slug: true, title: true },
        }),
      ),
      // Public and running ones only: a private code never gets onto a homepage.
      find(HomeActionType.COUPON, (id) =>
        this.prisma.coupon.findMany({
          where: {
            id,
            ...isPublicNow(new Date()),
            ...(sameDayOn ? {} : { AND: [NOT_ONLY_SAME_DAY] }),
          },
          select: OFFER_SELECT,
        }),
      ),
    ]);

    const targets = new Map<string, LinkTarget>();
    const add = (type: HomeActionType, row: LinkTarget) =>
      targets.set(`${type}:${row.id}`, row);
    for (const id of ids(HomeActionType.CATEGORY)) {
      const node = tree.get(id);
      if (node)
        add(HomeActionType.CATEGORY, { id, slug: node.slug, title: node.name });
    }
    for (const p of products)
      add(HomeActionType.PRODUCT, { id: p.id, slug: null, title: p.title });
    for (const b of brands)
      add(HomeActionType.BRAND, { id: b.id, slug: b.slug, title: b.name });
    for (const s of sellers)
      add(HomeActionType.SELLER, {
        id: s.id,
        slug: s.slug,
        title: s.displayName,
      });
    for (const c of collections) add(HomeActionType.COLLECTION, c);
    for (const c of offers)
      add(HomeActionType.COUPON, {
        id: c.id,
        slug: null,
        title: c.title,
        coupon: couponOffer(c),
      });
    return new LinkTargets(targets);
  }
}
