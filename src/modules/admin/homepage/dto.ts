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
import { OmitType } from '@nestjs/swagger';
import {
  BooleanField,
  ChoiceField,
  DateTimeField,
  DecimalField,
  EnumField,
  FilterListField,
  IdField,
  IdListField,
  IntField,
  NestedField,
  NestedListField,
  ObjectField,
  PincodeField,
  TextField,
} from '@/common/validation/fields';
import {
  MAX_PRICE_FILTER,
  PRODUCT_SORTS,
  ProductListQueryDto,
  ProductSort,
} from '@/modules/user/shopping/dto/shopping.dto';

const OPTIONAL = { optional: true } as const;
/** May be left out; null clears the value. */
const CLEARABLE = { optional: true, nullable: true } as const;

// ------------------------------------------------------------------- links

/** Filters of GET /user/products, with lists as JSON arrays. */
export class HomeActionFiltersDto extends OmitType(ProductListQueryDto, [
  'page',
  'limit',
  'deliveryType',
  'pincode',
] as const) {}

/**
 * What a tap opens. PRODUCT, CATEGORY, COLLECTION, BRAND and SELLER need targetId; HOME_SECTION
 * needs sectionKey, EXTERNAL_URL needs url and SEARCH needs filters.
 */
export class HomeActionDto {
  @EnumField(HomeActionType, 'Link type')
  type!: HomeActionType;

  @IdField('Link target', CLEARABLE)
  targetId?: string | null;

  /** Key of a product section on the same homepage. */
  @TextField('Section key', 60, CLEARABLE)
  sectionKey?: string | null;

  /** https, on an approved website (HOME_LINK_HOSTS). */
  @TextField('Web address', 500, CLEARABLE)
  url?: string | null;

  /** For CATEGORY, BRAND, SELLER and SEARCH. */
  @NestedField(() => HomeActionFiltersDto, 'Filters', CLEARABLE)
  filters?: HomeActionFiltersDto | null;
}

// ------------------------------------------------------------------ drafts

/** The draft's `revision` as last loaded: an older one is refused with HOMEPAGE_DRAFT_CHANGED. */
export class RevisionDto {
  @IntField('Revision', { min: 1 })
  revision!: number;
}

export class CreateDraftDto {
  /** Start from this version; default: the live one, or an empty page when there is none. */
  @IdField('Version', OPTIONAL)
  fromVersionId?: string;
}

/** Fields of a section an admin may change later. */
export class UpdateHomeSectionDto extends RevisionDto {
  /** Where the content comes from; `sectionTypes` of GET /admin/homepages lists the choices. */
  @EnumField(HomeContentSource, 'Source', OPTIONAL)
  source?: HomeContentSource;

  /** HYBRID only: what follows the chosen products. */
  @EnumField(HomeContentSource, 'Fill source', CLEARABLE)
  fillSource?: HomeContentSource | null;

  @TextField('Title', 120, CLEARABLE)
  title?: string | null;

  @TextField('Subtitle', 200, CLEARABLE)
  subtitle?: string | null;

  /** App only: show it on one tab. null = every tab. */
  @IdField('Tab', CLEARABLE)
  tabId?: string | null;

  /** null = both delivery types. */
  @EnumField(DeliveryType, 'Delivery type', CLEARABLE)
  deliveryType?: DeliveryType | null;

  @IdField('Collection', CLEARABLE)
  collectionId?: string | null;

  /** With the CAMPAIGN source null means: the running campaign with the highest priority. */
  @IdField('Campaign', CLEARABLE)
  campaignId?: string | null;

  /** Products (or categories) to show. */
  @IntField('Number of items', { ...CLEARABLE, min: 1, max: 20 })
  itemLimit?: number | null;

  @BooleanField('Visible', OPTIONAL)
  isVisible?: boolean;

  @DateTimeField('Start time', CLEARABLE)
  startsAt?: Date | null;

  @DateTimeField('End time', CLEARABLE)
  endsAt?: Date | null;
}

export class CreateHomeSectionDto extends UpdateHomeSectionDto {
  @EnumField(HomeSectionType, 'Section type')
  type!: HomeSectionType;

  /** Small letters, digits and hyphens; default: made from the title. It cannot be changed later. */
  @TextField('Section key', 60, OPTIONAL)
  key?: string;
}

/** Which fields an item needs depends on its section's type. */
export class UpdateHomeItemDto extends RevisionDto {
  /** Sections with named places only (the website's hero and occasions). */
  @EnumField(HomeSlot, 'Place', CLEARABLE)
  slot?: HomeSlot | null;

  @TextField('Title', 120, CLEARABLE)
  title?: string | null;

  @TextField('Subtitle', 200, CLEARABLE)
  subtitle?: string | null;

  /** TRUST_STRIP: TRUCK, RETURN, SHIELD, CARD or GIFT. */
  @TextField('Icon', 20, CLEARABLE)
  icon?: string | null;

  @TextField('Theme', 20, CLEARABLE)
  theme?: string | null;

  /** Rupees. */
  @IntField('Minimum price', { ...CLEARABLE, min: 0, max: MAX_PRICE_FILTER })
  minPrice?: number | null;

  @IntField('Maximum price', { ...CLEARABLE, min: 1, max: MAX_PRICE_FILTER })
  maxPrice?: number | null;

  /** From POST /admin/homepages/media. */
  @IdField('Image', CLEARABLE)
  imageId?: string | null;

  @IdField('Banner', CLEARABLE)
  bannerId?: string | null;

  @IdField('Product', CLEARABLE)
  productId?: string | null;

  @IdField('Category', CLEARABLE)
  categoryId?: string | null;

  @IdField('Brand', CLEARABLE)
  brandId?: string | null;

  @IdField('Seller', CLEARABLE)
  sellerId?: string | null;

  @IdField('Collection', CLEARABLE)
  collectionId?: string | null;

  /** Default: the category, collection, brand or seller the item shows. */
  @NestedField(() => HomeActionDto, 'Link', CLEARABLE)
  action?: HomeActionDto | null;
}

export class CreateHomeItemDto extends UpdateHomeItemDto {
  /** COLLECTION_GROUPS only: the group this tile belongs to. */
  @IdField('Group', OPTIONAL)
  parentId?: string;
}

/** Every section (or every item of one list) once, in the new order. */
export class ReorderDto extends RevisionDto {
  @IdListField('Ids', 'Id', 100)
  ids!: string[];
}

export class PreviewDto {
  /** App only; default ALL. */
  @TextField('Tab', 30, OPTIONAL)
  tab?: string;

  @EnumField(DeliveryType, 'Delivery type', OPTIONAL)
  deliveryType?: DeliveryType;

  @PincodeField(OPTIONAL)
  pincode?: string;
}

export class PublishDto extends RevisionDto {
  /** For the version list, e.g. "Diwali hero". */
  @TextField('Note', 500, OPTIONAL)
  note?: string;
}

export class ScheduleDto extends PublishDto {
  @DateTimeField('Publish time')
  publishAt!: Date;
}

export class RollbackDto {
  @IdField('Version')
  versionId!: string;

  @TextField('Reason', 500)
  reason!: string;
}

export class HomePageQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

export const OPTION_TYPES = [
  'PRODUCT',
  'CATEGORY',
  'BRAND',
  'SELLER',
  'COLLECTION',
  'CAMPAIGN',
  'BANNER',
  'COUPON',
] as const;
export type OptionType = (typeof OPTION_TYPES)[number];

export class OptionsQueryDto {
  @TextField('Search text', 100, OPTIONAL)
  q?: string;

  /** BANNER only. */
  @EnumField(HomePlatform, 'Platform', OPTIONAL)
  platform?: HomePlatform;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}

// ----------------------------------------------------------------- library

const STATUSES = ['ACTIVE', 'INACTIVE', 'SCHEDULED', 'EXPIRED'] as const;

export class LibraryQueryDto extends HomePageQueryDto {
  @TextField('Search text', 100, OPTIONAL)
  q?: string;
}

export class BannerListQueryDto extends LibraryQueryDto {
  @EnumField(HomePlatform, 'Platform', OPTIONAL)
  platform?: HomePlatform;

  /** ACTIVE: on and within its dates. SCHEDULED: starts later. EXPIRED: ended. INACTIVE: off. */
  @ChoiceField(STATUSES, 'Status', OPTIONAL)
  status?: (typeof STATUSES)[number];
}

export class UpdateBannerDto {
  /** For admins only. */
  @TextField('Banner name', 120, { optional: true, min: 2 })
  name?: string;

  @TextField('Tag', 40, CLEARABLE)
  tag?: string | null;

  /** "Up to" or "Min." before the offer; leave empty when the title is not an offer. */
  @TextField('Offer prefix', 20, CLEARABLE)
  offerPrefix?: string | null;

  @TextField('Title', 120, CLEARABLE)
  title?: string | null;

  @TextField('Highlight', 40, CLEARABLE)
  highlight?: string | null;

  @TextField('Subtitle', 200, CLEARABLE)
  subtitle?: string | null;

  @TextField('Button text', 40, CLEARABLE)
  ctaLabel?: string | null;

  /** Website only: maroon, cream, pink, blush, crimson or ink. */
  @TextField('Theme', 20, CLEARABLE)
  theme?: string | null;

  @TextField('Image description', 200, CLEARABLE)
  altText?: string | null;

  @IdField('Image', OPTIONAL)
  imageId?: string;

  @IdField('Mobile image', CLEARABLE)
  mobileImageId?: string | null;

  /** Show the banner only while this campaign runs. */
  @IdField('Campaign', CLEARABLE)
  campaignId?: string | null;

  @NestedField(() => HomeActionDto, 'Link', CLEARABLE)
  action?: HomeActionDto | null;

  @DateTimeField('Start time', CLEARABLE)
  startsAt?: Date | null;

  @DateTimeField('End time', CLEARABLE)
  endsAt?: Date | null;

  /** Always allowed, also on a live homepage, where it takes effect at once. */
  @BooleanField('Active', OPTIONAL)
  isActive?: boolean;
}

export class CreateBannerDto extends OmitType(UpdateBannerDto, [
  'name',
  'imageId',
] as const) {
  @EnumField(HomePlatform, 'Platform')
  platform!: HomePlatform;

  @TextField('Banner name', 120, { min: 2 })
  name!: string;

  /** From POST /admin/homepages/media. */
  @IdField('Image')
  imageId!: string;
}

/** Every product matching all the given conditions. */
export class CollectionRuleDto {
  @FilterListField('Genders', 5, { values: Object.values(Gender) })
  genders?: Gender[];

  /** Any level; everything below is included. */
  @FilterListField('Categories', 20, { ids: true })
  categoryIds?: string[];

  @FilterListField('Brands', 50, { ids: true })
  brandIds?: string[];

  @IntField('Minimum price', { optional: true, min: 0, max: MAX_PRICE_FILTER })
  minPrice?: number;

  @IntField('Maximum price', { optional: true, min: 0, max: MAX_PRICE_FILTER })
  maxPrice?: number;

  @IntField('Discount', { optional: true, min: 1, max: 99 })
  minDiscount?: number;

  /** Product details with the values to accept, e.g. { "occasion": ["Party", "Wedding"] }. */
  @ObjectField('Product details', OPTIONAL)
  attributes?: Record<string, string[]>;
}

export class UpdateCollectionDto {
  @TextField('Title', 120, { optional: true, min: 2 })
  title?: string;

  /** Used in web addresses; default: made from the title. */
  @TextField('Web name', 140, OPTIONAL)
  slug?: string;

  @TextField('Subtitle', 200, CLEARABLE)
  subtitle?: string | null;

  /** MANUAL: the chosen products. RULE: those matching `rule`. HYBRID: the chosen ones first. */
  @EnumField(CollectionType, 'Collection type', OPTIONAL)
  type?: CollectionType;

  @NestedField(() => CollectionRuleDto, 'Rule', CLEARABLE)
  rule?: CollectionRuleDto | null;

  /** Order of the products found by the rule. */
  @ChoiceField(PRODUCT_SORTS, 'Sort', OPTIONAL)
  sort?: ProductSort;

  /** The chosen products in order; replaces the whole list. */
  @FilterListField('Products', 500, { ids: true })
  productIds?: string[];

  @IdField('Image', CLEARABLE)
  imageId?: string | null;

  @BooleanField('Active', OPTIONAL)
  isActive?: boolean;
}

export class CreateCollectionDto extends OmitType(UpdateCollectionDto, [
  'title',
  'type',
] as const) {
  @TextField('Title', 120, { min: 2 })
  title!: string;

  @EnumField(CollectionType, 'Collection type')
  type!: CollectionType;
}

export class CollectionListQueryDto extends LibraryQueryDto {
  @EnumField(CollectionType, 'Collection type', OPTIONAL)
  type?: CollectionType;

  @ChoiceField(['ACTIVE', 'INACTIVE'], 'Status', OPTIONAL)
  status?: 'ACTIVE' | 'INACTIVE';
}

/** A campaign is a time window over a collection. It never changes a price. */
export class UpdateCampaignDto {
  @TextField('Campaign name', 120, { optional: true, min: 2 })
  name?: string;

  @IdField('Collection', OPTIONAL)
  collectionId?: string;

  @DateTimeField('Start time', OPTIONAL)
  startsAt?: Date;

  @DateTimeField('End time', OPTIONAL)
  endsAt?: Date;

  /** Empty = both. */
  @FilterListField('Delivery types', 2, {
    values: Object.values(DeliveryType),
  })
  deliveryTypes?: DeliveryType[];

  /** Show only products with at least this discount, so every deal is a real one. */
  @IntField('Minimum discount', { ...CLEARABLE, min: 1, max: 99 })
  minDiscountPercent?: number | null;

  /** When several run, sections that name none show the highest. */
  @IntField('Priority', { optional: true, min: 0, max: 1000 })
  priority?: number;

  @BooleanField('Active', OPTIONAL)
  isActive?: boolean;
}

export class CreateCampaignDto extends OmitType(UpdateCampaignDto, [
  'name',
  'collectionId',
  'startsAt',
  'endsAt',
] as const) {
  @TextField('Campaign name', 120, { min: 2 })
  name!: string;

  @IdField('Collection')
  collectionId!: string;

  @DateTimeField('Start time')
  startsAt!: Date;

  @DateTimeField('End time')
  endsAt!: Date;
}

export class CampaignListQueryDto extends LibraryQueryDto {
  /** ACTIVE: running now. SCHEDULED: starts later. EXPIRED: over. INACTIVE: off. */
  @ChoiceField(STATUSES, 'Status', OPTIONAL)
  status?: (typeof STATUSES)[number];
}

// ---------------------------------------------------------------- settings

export class HomeTabDto {
  /** e.g. WOMEN; the app sends it as ?tab. It stays the same when the label changes. */
  @TextField('Tab key', 30)
  key!: string;

  @TextField('Tab label', 40)
  label!: string;

  @FilterListField('Genders', 5, { values: Object.values(Gender) })
  genders?: Gender[];

  /** At most one, of any level. Every tab except ALL needs genders or a category. */
  @FilterListField('Categories', 1, { ids: true })
  categoryIds?: string[];

  @BooleanField('Active', OPTIONAL)
  isActive?: boolean;
}

/** All tabs in display order; one that is left out is deleted. */
export class SaveTabsDto {
  @NestedListField(() => HomeTabDto, 'Tabs', 12)
  tabs!: HomeTabDto[];
}

export class DeliverySettingDto {
  @EnumField(DeliveryType, 'Delivery type')
  deliveryType!: DeliveryType;

  /** Rupees; null = shoppers are told nothing. */
  @DecimalField('Minimum order value', { ...CLEARABLE, min: 0, max: 1_000_000 })
  minOrderValue?: number | null;

  @DecimalField('Free delivery above', { ...CLEARABLE, min: 0, max: 1_000_000 })
  freeDeliveryAbove?: number | null;

  @TextField('Message', 120, CLEARABLE)
  message?: string | null;
}

export class SaveDeliverySettingsDto {
  @NestedListField(() => DeliverySettingDto, 'Delivery settings', 2)
  settings!: DeliverySettingDto[];
}
