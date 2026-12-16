import { HomeVersionStatus, MediaType, Prisma } from '@prisma/client';

/** The products of a collection: the chosen ones in order, and the rule. */
export const COLLECTION_PRODUCTS = {
  items: { orderBy: { sortOrder: 'asc' }, select: { productId: true } },
} satisfies Prisma.CollectionInclude;

const ITEM_REFS = {
  image: true,
  banner: { include: { image: true, mobileImage: true, campaign: true } },
  product: {
    select: {
      id: true,
      title: true,
      catalogStatus: true,
      deletedAt: true,
      media: {
        where: { mediaType: MediaType.IMAGE },
        orderBy: { sortOrder: 'asc' },
        take: 1,
        select: { id: true },
      },
    },
  },
  category: { select: { id: true, name: true, slug: true } },
  brand: { select: { id: true, name: true, slug: true, isActive: true } },
  seller: {
    select: {
      id: true,
      displayName: true,
      slug: true,
      accountStatus: true,
      onboardingStatus: true,
      deletedAt: true,
    },
  },
  collection: { include: COLLECTION_PRODUCTS },
} satisfies Prisma.HomeSectionItemInclude;

const ITEM_ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }] as const;

/** A version with everything its sections point at. */
export const VERSION_CONTENT = {
  sections: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    include: {
      tab: { select: { id: true, key: true, label: true } },
      collection: { include: COLLECTION_PRODUCTS },
      campaign: {
        include: { collection: { include: COLLECTION_PRODUCTS } },
      },
      items: {
        where: { parentId: null },
        orderBy: [...ITEM_ORDER],
        include: {
          ...ITEM_REFS,
          children: { orderBy: [...ITEM_ORDER], include: ITEM_REFS },
        },
      },
    },
  },
} satisfies Prisma.HomePageVersionInclude;

export type VersionContent = Prisma.HomePageVersionGetPayload<{
  include: typeof VERSION_CONTENT;
}>;
export type SectionContent = VersionContent['sections'][number];
export type GroupContent = SectionContent['items'][number];
export type ItemContent = GroupContent['children'][number];
export type CampaignContent = NonNullable<SectionContent['campaign']>;

export const TAB_INCLUDE = {
  categories: { select: { categoryId: true } },
} satisfies Prisma.HomeTabInclude;
export type TabRow = Prisma.HomeTabGetPayload<{ include: typeof TAB_INCLUDE }>;

/** Versions that are or were live at `now`; the newest publish_at is the live one. */
export const releasedWhere = (now: Date) =>
  ({
    status: { in: [HomeVersionStatus.PUBLISHED, HomeVersionStatus.SCHEDULED] },
    publishAt: { lte: now },
  }) satisfies Prisma.HomePageVersionWhereInput;

export const NEWEST_RELEASE = [
  { publishAt: 'desc' },
  { number: 'desc' },
] satisfies Prisma.HomePageVersionOrderByWithRelationInput[];

/** Loads without a token, like product images. */
export const homeMediaUrl = (id: string) => `/user/home/media/${id}/file`;

/** Between its dates (an open end never passes). */
export function isRunning(
  span: { startsAt: Date | null; endsAt: Date | null },
  now: Date,
): boolean {
  return (
    (!span.startsAt || span.startsAt <= now) &&
    (!span.endsAt || span.endsAt > now)
  );
}
