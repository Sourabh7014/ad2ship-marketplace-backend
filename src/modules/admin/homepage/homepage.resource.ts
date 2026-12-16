import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CollectionType,
  DeliveryType,
  Gender,
  HomeActionType,
  HomeContentSource,
  HomePlatform,
  HomeSectionType,
  HomeSlot,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { ActionRow, actionInput } from '@/modules/homepage/actions';
import {
  ITEM_FIELDS,
  Range,
  SECTION_RULES,
} from '@/modules/homepage/section-rules';
import {
  AppHomeResource,
  HomeFiltersResource,
} from '@/modules/user/home/home.resource';
import { PRODUCT_SORTS } from '@/modules/user/shopping/dto/shopping.dto';
import { productImageUrl } from '@/modules/user/shopping/shop-rules';
import { CollectionRuleDto } from './dto';
import { isOnSale } from './home-library.service';
import { adminMediaUrl } from './homepages.service';

const VERSION_STATES = ['DRAFT', 'SCHEDULED', 'LIVE', 'PAST'];
const SPAN_STATES = ['ACTIVE', 'INACTIVE', 'SCHEDULED', 'EXPIRED'];

export class HomeAdminRefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

export class HomeRefResource extends BaseResource {
  @Expose()
  id: string;

  /** Title or name. */
  @Expose()
  @Transform(({ obj }) => obj.title ?? obj.name ?? obj.displayName)
  name: string;
}

/** An uploaded picture. Load `fileUrl` with the admin token. */
export class HomeMediaResource extends BaseResource {
  /** Send it as imageId or mobileImageId. */
  @Expose()
  id: string;

  @Expose()
  @Transform(({ obj }) => adminMediaUrl(obj.id))
  fileUrl: string;

  @Expose()
  width: number;

  @Expose()
  height: number;

  @Expose()
  mimeType: string;

  @Expose()
  sizeBytes: number;
}

/** A link as the admin set it. */
export class HomeLinkResource extends BaseResource {
  @ApiProperty({ enum: HomeActionType })
  @Expose()
  type: HomeActionType;

  @Expose()
  targetId: string | null;

  @Expose()
  sectionKey: string | null;

  @Expose()
  url: string | null;

  @Expose()
  @Type(() => HomeFiltersResource)
  filters: HomeFiltersResource | null;
}

const link = (row: ActionRow) => {
  const action = actionInput(row);
  return action && HomeLinkResource.transform(action);
};

// --------------------------------------------------------------- versions

export class HomeVersionResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  @Expose()
  number: number;

  /** DRAFT, SCHEDULED (waiting), LIVE (what shoppers see) or PAST (was live before). */
  @ApiProperty({ enum: VERSION_STATES })
  @Expose()
  state: string;

  @Expose()
  revision: number;

  /** When it went or goes live. */
  @Expose()
  publishAt: Date | null;

  @Expose()
  note: string | null;

  @Expose()
  @Type(() => HomeAdminRefResource)
  createdBy: HomeAdminRefResource | null;

  @Expose()
  @Type(() => HomeAdminRefResource)
  publishedBy: HomeAdminRefResource | null;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

export class HomepageSummaryResource extends BaseResource {
  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  /** null: nothing is published, so shoppers get an empty homepage. */
  @Expose()
  @Type(() => HomeVersionResource)
  live: HomeVersionResource | null;

  @Expose()
  @Type(() => HomeVersionResource)
  draft: HomeVersionResource | null;

  @Expose()
  @Type(() => HomeVersionResource)
  scheduled: HomeVersionResource | null;
}

/** How many: from `min` to `max`. */
export class HomeRangeResource extends BaseResource {
  @Expose()
  min: number;

  @Expose()
  max: number;
}

export class HomeSlotRuleResource extends BaseResource {
  @ApiProperty({ enum: HomeSlot })
  @Expose()
  slot: HomeSlot;

  @ApiProperty({ enum: Object.keys(ITEM_FIELDS) })
  @Expose()
  itemKind: string;

  @Expose()
  @Type(() => HomeRangeResource)
  count: HomeRangeResource;
}

/** The rules of a section type on one platform: build the section forms from these. */
export class HomeSectionTypeResource extends BaseResource {
  @ApiProperty({ enum: HomeSectionType })
  @Expose()
  type: HomeSectionType;

  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  /** The first one is the default. */
  @ApiProperty({ enum: HomeContentSource, isArray: true })
  @Expose()
  sources: HomeContentSource[];

  /** Which fields its items have; see `itemKinds`. */
  @ApiProperty({ enum: Object.keys(ITEM_FIELDS) })
  @Expose()
  itemKind: string;

  /** Items needed to publish (for a section that chooses its own content: none). */
  @Expose()
  @Type(() => HomeRangeResource)
  items: HomeRangeResource;

  /** Named places; empty when the items are one list. */
  @Expose()
  @Type(() => HomeSlotRuleResource)
  slots: HomeSlotRuleResource[];

  /** Tiles inside each group; null when there are no groups. */
  @Expose()
  @Type(() => HomeRangeResource)
  children: HomeRangeResource | null;

  @Expose()
  themes: string[];

  /** It can carry a campaign and then shows only while that runs. */
  @Expose()
  campaign: boolean;

  /** Highest itemLimit; null when the section shows all of its items. */
  @Expose()
  maxItemLimit: number | null;
}

/** The fields of an item kind. */
export class HomeItemKindResource extends BaseResource {
  @ApiProperty({ enum: Object.keys(ITEM_FIELDS) })
  @Expose()
  kind: string;

  @Expose()
  required: string[];

  @Expose()
  optional: string[];
}

const range = ([min, max]: Range) => ({ min, max });

export const sectionTypes = () =>
  Object.entries(SECTION_RULES).flatMap(([type, rule]) =>
    Object.entries(rule.platforms).map(([platform, count]) => ({
      type,
      platform,
      sources: rule.sources,
      itemKind: rule.item,
      items: range(count),
      slots: (rule.slots ?? []).map((s) => ({
        slot: s.slot,
        itemKind: s.kind,
        count: range(s.count),
      })),
      children: rule.children ? range(rule.children) : null,
      themes: rule.themes ?? [],
      campaign: rule.campaign ?? rule.sources.includes('CAMPAIGN'),
      maxItemLimit: rule.limit?.max ?? null,
    })),
  );

export const itemKinds = () =>
  Object.entries(ITEM_FIELDS).map(([kind, { needs, takes }]) => ({
    kind,
    required: needs,
    optional: takes,
  }));

/** GET /admin/homepages */
export class HomepagesResource extends BaseResource {
  @Expose()
  @Type(() => HomepageSummaryResource)
  homepages: HomepageSummaryResource[];

  @Expose()
  @Type(() => HomeSectionTypeResource)
  sectionTypes: HomeSectionTypeResource[];

  @Expose()
  @Type(() => HomeItemKindResource)
  itemKinds: HomeItemKindResource[];
}

// ------------------------------------------------------------------- draft

export class HomeItemBannerResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  title: string | null;

  @Expose()
  isActive: boolean;

  @Expose()
  startsAt: Date | null;

  @Expose()
  endsAt: Date | null;

  @Expose()
  @Type(() => HomeMediaResource)
  image: HomeMediaResource;
}

export class HomeItemProductResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  /** Shown to shoppers without a token too. */
  @Expose()
  @Transform(({ obj }) =>
    obj.media?.[0] ? productImageUrl(obj.id, obj.media[0].id) : null,
  )
  imageUrl: string | null;

  /** false: taken off sale since it was chosen. */
  @Expose()
  @Transform(({ obj }) => isOnSale(obj))
  isAvailable: boolean;
}

/** An item inside a COLLECTION_GROUPS group. Only the fields of its kind are set. */
export class HomeGroupItemResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: HomeSlot, nullable: true })
  @Expose()
  slot: HomeSlot | null;

  @Expose()
  sortOrder: number;

  @Expose()
  title: string | null;

  @Expose()
  subtitle: string | null;

  @Expose()
  icon: string | null;

  @Expose()
  theme: string | null;

  @Expose()
  minPrice: number | null;

  @Expose()
  maxPrice: number | null;

  @Expose()
  @Type(() => HomeMediaResource)
  image: HomeMediaResource | null;

  @Expose()
  @Type(() => HomeItemBannerResource)
  banner: HomeItemBannerResource | null;

  @Expose()
  @Type(() => HomeItemProductResource)
  product: HomeItemProductResource | null;

  @Expose()
  @Type(() => HomeRefResource)
  category: HomeRefResource | null;

  @Expose()
  @Type(() => HomeRefResource)
  brand: HomeRefResource | null;

  @Expose()
  @Type(() => HomeRefResource)
  seller: HomeRefResource | null;

  @Expose()
  @Type(() => HomeRefResource)
  collection: HomeRefResource | null;

  /** Its own link; null = it opens what it shows. */
  @Expose()
  @Transform(({ obj }) => link(obj))
  action: HomeLinkResource | null;
}

export class HomeDraftItemResource extends HomeGroupItemResource {
  /** COLLECTION_GROUPS: the tiles of this group. */
  @Expose()
  @Type(() => HomeGroupItemResource)
  children: HomeGroupItemResource[];
}

export class HomeDraftTabResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  key: string;

  @Expose()
  label: string;
}

export class HomeDraftSectionResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  key: string;

  @ApiProperty({ enum: HomeSectionType })
  @Expose()
  type: HomeSectionType;

  @ApiProperty({ enum: HomeContentSource })
  @Expose()
  source: HomeContentSource;

  @ApiProperty({ enum: HomeContentSource, nullable: true })
  @Expose()
  fillSource: HomeContentSource | null;

  @Expose()
  title: string | null;

  @Expose()
  subtitle: string | null;

  /** null = every tab. */
  @Expose()
  @Type(() => HomeDraftTabResource)
  tab: HomeDraftTabResource | null;

  /** null = both. */
  @ApiProperty({ enum: DeliveryType, nullable: true })
  @Expose()
  deliveryType: DeliveryType | null;

  @Expose()
  @Type(() => HomeRefResource)
  collection: HomeRefResource | null;

  @Expose()
  @Type(() => HomeRefResource)
  campaign: HomeRefResource | null;

  @Expose()
  itemLimit: number | null;

  @Expose()
  sortOrder: number;

  @Expose()
  isVisible: boolean;

  @Expose()
  startsAt: Date | null;

  @Expose()
  endsAt: Date | null;

  @Expose()
  @Type(() => HomeDraftItemResource)
  items: HomeDraftItemResource[];
}

/** The draft. Send `revision` with every change; each answer has the new one. */
export class HomeDraftResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  @Expose()
  number: number;

  @Expose()
  revision: number;

  @Expose()
  updatedAt: Date;

  @Expose()
  @Type(() => HomeDraftSectionResource)
  sections: HomeDraftSectionResource[];
}

export class HomeIssueResource extends BaseResource {
  /** ERROR stops publishing. WARNING: shoppers will not see it. */
  @ApiProperty({ enum: ['ERROR', 'WARNING'] })
  @Expose()
  level: string;

  @Expose()
  sectionKey: string | null;

  @Expose()
  message: string;
}

export class HomePreviewResource extends BaseResource {
  /**
   * What shoppers would get now; `tabs` is empty for the website. Load homepage pictures with the
   * admin token.
   */
  @Expose()
  @Type(() => AppHomeResource)
  homepage: AppHomeResource;

  @Expose()
  @Type(() => HomeIssueResource)
  issues: HomeIssueResource[];
}

export class HomeOptionResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  label: string;

  @Expose()
  sublabel: string | null;

  /** A path under /admin needs the admin token. */
  @Expose()
  imageUrl: string | null;
}

// ----------------------------------------------------------------- library

export class HomeUsageResource extends BaseResource {
  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  @ApiProperty({ enum: ['LIVE', 'SCHEDULED', 'DRAFT'] })
  @Expose()
  state: string;

  @Expose()
  sectionKey: string;

  @Expose()
  sectionTitle: string | null;
}

export class HomeBannerRowResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  @Expose()
  name: string;

  @Expose()
  tag: string | null;

  @Expose()
  offerPrefix: string | null;

  @Expose()
  title: string | null;

  @Expose()
  highlight: string | null;

  @Expose()
  subtitle: string | null;

  @Expose()
  ctaLabel: string | null;

  @Expose()
  theme: string | null;

  @Expose()
  altText: string | null;

  @Expose()
  @Type(() => HomeMediaResource)
  image: HomeMediaResource;

  @Expose()
  @Type(() => HomeMediaResource)
  mobileImage: HomeMediaResource | null;

  @Expose()
  @Type(() => HomeRefResource)
  campaign: HomeRefResource | null;

  @Expose()
  @Transform(({ obj }) => link(obj))
  action: HomeLinkResource | null;

  @Expose()
  startsAt: Date | null;

  @Expose()
  endsAt: Date | null;

  @Expose()
  isActive: boolean;

  @ApiProperty({ enum: SPAN_STATES })
  @Expose()
  status: string;

  /** On a homepage that shoppers see now. */
  @Expose()
  isLive: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

export class HomeBannerDetailResource extends HomeBannerRowResource {
  /** Where it is used. While one is LIVE or SCHEDULED only isActive can change. */
  @Expose()
  @Type(() => HomeUsageResource)
  usedBy: HomeUsageResource[];
}

/** The conditions of a RULE or HYBRID collection; only those that are set. */
export class HomeCollectionRuleResource extends BaseResource {
  @ApiProperty({ enum: Gender, isArray: true, required: false })
  @Expose()
  genders?: Gender[];

  @Expose()
  categoryIds?: string[];

  @Expose()
  brandIds?: string[];

  @Expose()
  minPrice?: number;

  @Expose()
  maxPrice?: number;

  @Expose()
  minDiscount?: number;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { occasion: ['Party', 'Wedding'] },
  })
  @Expose()
  @Transform(({ obj }) => obj.attributes)
  attributes?: CollectionRuleDto['attributes'];
}

export class HomeCollectionRowResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  slug: string;

  @Expose()
  subtitle: string | null;

  @ApiProperty({ enum: CollectionType })
  @Expose()
  type: CollectionType;

  @Expose()
  @Type(() => HomeCollectionRuleResource)
  rule: HomeCollectionRuleResource | null;

  @ApiProperty({ enum: PRODUCT_SORTS })
  @Expose()
  sort: string;

  @Expose()
  @Type(() => HomeMediaResource)
  image: HomeMediaResource | null;

  /** Products chosen by hand; those a rule finds are not counted. */
  @Expose()
  @Transform(({ obj }) => obj._count?.items ?? 0)
  productCount: number;

  @Expose()
  isActive: boolean;

  @Expose()
  isLive: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

export class HomeCollectionDetailResource extends HomeCollectionRowResource {
  /** The chosen products in order. */
  @Expose()
  @Type(() => HomeItemProductResource)
  products: HomeItemProductResource[];

  /** Where it is used; a change shows there at once, except in a DRAFT. */
  @Expose()
  @Type(() => HomeUsageResource)
  usedBy: HomeUsageResource[];
}

export class HomeCampaignRowResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  @Type(() => HomeRefResource)
  collection: HomeRefResource;

  @Expose()
  startsAt: Date;

  @Expose()
  endsAt: Date;

  /** Empty = both. */
  @ApiProperty({ enum: DeliveryType, isArray: true })
  @Expose()
  deliveryTypes: DeliveryType[];

  @Expose()
  minDiscountPercent: number | null;

  @Expose()
  priority: number;

  @Expose()
  isActive: boolean;

  @ApiProperty({ enum: SPAN_STATES })
  @Expose()
  status: string;

  @Expose()
  isLive: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

export class HomeCampaignDetailResource extends HomeCampaignRowResource {
  @Expose()
  @Type(() => HomeUsageResource)
  usedBy: HomeUsageResource[];
}

// ---------------------------------------------------------------- settings

export class HomeTabSettingResource extends BaseResource {
  /** Send it as tabId of a section. */
  @Expose()
  id: string;

  @Expose()
  key: string;

  @Expose()
  label: string;

  @ApiProperty({ enum: Gender, isArray: true })
  @Expose()
  genders: Gender[];

  @Expose()
  @Transform(({ obj }) =>
    HomeRefResource.collection(
      (obj.categories ?? []).map((c: { category: object }) => c.category),
    ),
  )
  categories: HomeRefResource[];

  @Expose()
  isActive: boolean;

  @Expose()
  sortOrder: number;
}

export class HomeDeliverySettingResource extends BaseResource {
  @ApiProperty({ enum: DeliveryType })
  @Expose()
  deliveryType: DeliveryType;

  /** Rupees; null = shoppers are told nothing. */
  @Expose()
  minOrderValue: number | null;

  @Expose()
  freeDeliveryAbove: number | null;

  @Expose()
  message: string | null;

  @Expose()
  updatedAt: Date | null;
}
