import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  DeliveryType,
  Gender,
  HomeActionType,
  HomePlatform,
  HomeSectionType,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { TRUST_ICONS } from '@/modules/homepage/section-rules';
import { CouponOfferResource } from '../offers/coupon-offer.resource';
import { DELIVERY_REASONS } from '../shopping/delivery';
import type { DeliveryReason, DeliveryStatus } from '../shopping/delivery';
import { PRODUCT_SORTS } from '../shopping/dto/shopping.dto';
import { ProductTileResource } from '../shopping/shopping.resource';

// ------------------------------------------------------------------- links

/** Filters of GET /user/products, under the same names. Send lists comma-separated. */
export class HomeFiltersResource extends BaseResource {
  @Expose()
  q?: string;

  @Expose()
  categoryId?: string;

  @ApiProperty({ enum: Gender, isArray: true, required: false })
  @Expose()
  gender?: Gender[];

  @Expose()
  brandId?: string[];

  @Expose()
  size?: string[];

  @Expose()
  colour?: string[];

  @Expose()
  minPrice?: number;

  @Expose()
  maxPrice?: number;

  @Expose()
  minDiscount?: number;

  @Expose()
  inStock?: boolean;

  @Expose()
  listingSellerId?: string;

  @ApiProperty({ enum: PRODUCT_SORTS, required: false })
  @Expose()
  sort?: string;
}

/**
 * What a tap opens; each client maps it to its own screen. CATEGORY, BRAND, SELLER and SEARCH open
 * GET /user/products with `filters` as they are (add your own deliveryType and pincode).
 * COLLECTION: GET /user/collections/:ref/products. HOME_SECTION: GET /user/home/sections/:key/products.
 */
export class HomeActionResource extends BaseResource {
  @ApiProperty({ enum: HomeActionType })
  @Expose()
  type: HomeActionType;

  /** Product, category, collection, brand, seller or coupon id. */
  @Expose()
  targetId: string | null;

  /** Web name of the target; null for products. */
  @Expose()
  slug: string | null;

  /** Name of the target, e.g. "Kurtas". */
  @Expose()
  title: string | null;

  /** HOME_SECTION only. */
  @Expose()
  sectionKey: string | null;

  /** EXTERNAL_URL only: https, on an approved website. */
  @Expose()
  url: string | null;

  @Expose()
  @Type(() => HomeFiltersResource)
  filters: HomeFiltersResource | null;

  /** COUPON only: the code to copy, or to send to POST /user/cart/coupon. */
  @Expose()
  couponCode: string | null;
}

// ------------------------------------------------------------------- items

/** A public coupon. id is the item's, couponId the coupon's. */
export class HomeCouponResource extends CouponOfferResource {
  @Expose()
  couponId: string;

  @Expose()
  @Type(() => HomeActionResource)
  action: HomeActionResource;
}

export class HomeBannerResource extends BaseResource {
  @Expose()
  id: string;

  /** Small line above, e.g. "Festive edit". */
  @Expose()
  tag: string | null;

  /** "Up to" or "Min.", when the offer needs one. */
  @Expose()
  offerPrefix: string | null;

  @Expose()
  title: string | null;

  /** e.g. "60% Off". */
  @Expose()
  highlight: string | null;

  @Expose()
  subtitle: string | null;

  @Expose()
  ctaLabel: string | null;

  /** Colour name of the website's component; null = its default look. */
  @Expose()
  theme: string | null;

  @Expose()
  altText: string | null;

  /** Loads without a token and never changes. */
  @Expose()
  imageUrl: string;

  @Expose()
  mobileImageUrl: string | null;

  @Expose()
  @Type(() => HomeActionResource)
  action: HomeActionResource | null;
}

export class HomeTileResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  subtitle: string | null;

  /** Its own picture, or that of one of its products. */
  @Expose()
  imageUrl: string | null;

  @Expose()
  theme: string | null;

  /** Lowest price behind the tile that can be bought now, in rupees. */
  @Expose()
  startingPrice: number | null;

  /** Best discount behind the tile: write "Up to 50% off". */
  @Expose()
  discountPercent: number | null;

  @Expose()
  @Type(() => HomeActionResource)
  action: HomeActionResource | null;
}

export class HomeBudgetResource extends BaseResource {
  @Expose()
  id: string;

  /** e.g. "Under ₹499". */
  @Expose()
  label: string;

  @Expose()
  subtitle: string | null;

  @Expose()
  theme: string | null;

  @Expose()
  minPrice: number | null;

  @Expose()
  maxPrice: number | null;

  /** Products that can be bought now; the list behind `action` has as many. */
  @Expose()
  productCount: number;

  @Expose()
  @Type(() => HomeActionResource)
  action: HomeActionResource;
}

export class HomePromoResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  subtitle: string | null;

  @Expose()
  @Type(() => HomeActionResource)
  action: HomeActionResource | null;
}

export class HomeTrustResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: TRUST_ICONS })
  @Expose()
  icon: string;

  @Expose()
  title: string;

  @Expose()
  text: string | null;
}

export class HomeGroupResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  subtitle: string | null;

  @Expose()
  theme: string | null;

  @Expose()
  @Type(() => HomeActionResource)
  action: HomeActionResource | null;

  @Expose()
  @Type(() => HomeTileResource)
  items: HomeTileResource[];
}

export class HomeSideBannersResource extends BaseResource {
  @Expose()
  @Type(() => HomeBannerResource)
  topLeft: HomeBannerResource | null;

  @Expose()
  @Type(() => HomeBannerResource)
  topRight: HomeBannerResource | null;

  @Expose()
  @Type(() => HomeBannerResource)
  bottomLeft: HomeBannerResource | null;

  @Expose()
  @Type(() => HomeBannerResource)
  bottomRight: HomeBannerResource | null;
}

export class HomeCampaignResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  startsAt: Date;

  /** Count down from `serverTime` to this. */
  @Expose()
  endsAt: Date;
}

// ---------------------------------------------------------------- sections

/** What every section has. `type` says which other fields there are. */
export class HomeSectionResource extends BaseResource {
  @Expose()
  id: string;

  /** Stays the same when the homepage is published again. */
  @Expose()
  key: string;

  @ApiProperty({ enum: HomeSectionType })
  @Expose()
  type: HomeSectionType;

  @Expose()
  title: string | null;

  @Expose()
  subtitle: string | null;

  @Expose()
  sortOrder: number;

  @Expose()
  @Type(() => HomeActionResource)
  seeAll: HomeActionResource | null;

  /** Set while the section belongs to a running campaign. */
  @Expose()
  @Type(() => HomeCampaignResource)
  campaign: HomeCampaignResource | null;
}

/** BANNER_SLIDER, DEPARTMENT_BANNERS */
export class HomeBannerListSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeBannerResource)
  items: HomeBannerResource[];
}

/** FULL_WIDTH_BANNER */
export class HomeBannerSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeBannerResource)
  banner: HomeBannerResource;
}

/** HERO_WITH_SIDE_BANNERS */
export class HomeHeroSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeBannerResource)
  mainSlides: HomeBannerResource[];

  @Expose()
  @Type(() => HomeSideBannersResource)
  sideBanners: HomeSideBannersResource;
}

/**
 * CATEGORY_NAV, CATEGORY_GRID, CATEGORY_DEAL_GRID, TRENDING_CATEGORIES, COLLECTION_GRID,
 * FEATURED_BRANDS, FEATURED_SELLERS
 */
export class HomeTileSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeTileResource)
  items: HomeTileResource[];
}

/** OCCASION_GRID */
export class HomeOccasionSectionResource extends HomeTileSectionResource {
  @Expose()
  @Type(() => HomeBannerResource)
  sideBanner: HomeBannerResource | null;
}

/** COLLECTION_GROUPS */
export class HomeGroupSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeGroupResource)
  groups: HomeGroupResource[];
}

/** BUDGET_GRID */
export class HomeBudgetSectionResource extends HomeSectionResource {
  /** Always every card of the section (four in the app), also one with no products. */
  @Expose()
  @Type(() => HomeBudgetResource)
  items: HomeBudgetResource[];
}

/** PROMO_STRIP */
export class HomePromoSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomePromoResource)
  items: HomePromoResource[];
}

/** TRUST_STRIP */
export class HomeTrustSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeTrustResource)
  items: HomeTrustResource[];
}

/** COUPON_STRIP */
export class HomeCouponSectionResource extends HomeSectionResource {
  @Expose()
  @Type(() => HomeCouponResource)
  items: HomeCouponResource[];
}

/** PRODUCT_CAROUSEL, LOOK_COLLECTION */
export class HomeProductSectionResource extends HomeSectionResource {
  /** Cards of GET /user/products; every one can be bought now. */
  @Expose()
  @Type(() => ProductTileResource)
  items: ProductTileResource[];
}

type SectionModel = {
  new (): HomeSectionResource;
  transform(data: unknown): HomeSectionResource;
};

/** The shape of each section type; also the discriminator of the API document. */
export const SECTION_RESOURCE: Record<HomeSectionType, SectionModel> = {
  CATEGORY_NAV: HomeTileSectionResource,
  BANNER_SLIDER: HomeBannerListSectionResource,
  BUDGET_GRID: HomeBudgetSectionResource,
  PROMO_STRIP: HomePromoSectionResource,
  CATEGORY_GRID: HomeTileSectionResource,
  PRODUCT_CAROUSEL: HomeProductSectionResource,
  HERO_WITH_SIDE_BANNERS: HomeHeroSectionResource,
  TRUST_STRIP: HomeTrustSectionResource,
  CATEGORY_DEAL_GRID: HomeTileSectionResource,
  COLLECTION_GROUPS: HomeGroupSectionResource,
  DEPARTMENT_BANNERS: HomeBannerListSectionResource,
  TRENDING_CATEGORIES: HomeTileSectionResource,
  OCCASION_GRID: HomeOccasionSectionResource,
  COLLECTION_GRID: HomeTileSectionResource,
  FULL_WIDTH_BANNER: HomeBannerSectionResource,
  LOOK_COLLECTION: HomeProductSectionResource,
  FEATURED_BRANDS: HomeTileSectionResource,
  FEATURED_SELLERS: HomeTileSectionResource,
  COUPON_STRIP: HomeCouponSectionResource,
};

const SECTION_MODELS = [...new Set(Object.values(SECTION_RESOURCE))];

const sectionsSchema = {
  type: 'array' as const,
  items: {
    oneOf: SECTION_MODELS.map((model) => ({ $ref: getSchemaPath(model) })),
    discriminator: {
      propertyName: 'type',
      mapping: Object.fromEntries(
        Object.entries(SECTION_RESOURCE).map(([type, model]) => [
          type,
          getSchemaPath(model),
        ]),
      ),
    },
  },
};

// ---------------------------------------------------------------- homepage

export class HomeDeliveryResource extends BaseResource {
  @ApiProperty({ enum: DeliveryType })
  @Expose()
  type: DeliveryType;

  /** UNKNOWN: no pincode was sent. */
  @ApiProperty({ enum: ['AVAILABLE', 'UNAVAILABLE', 'UNKNOWN'] })
  @Expose()
  status: DeliveryStatus;

  /** Why it is not AVAILABLE. */
  @ApiProperty({ enum: DELIVERY_REASONS, nullable: true })
  @Expose()
  reason: DeliveryReason | null;

  /** Text to show, as admins wrote it. */
  @Expose()
  message: string | null;

  /** SAME_DAY: an order placed now arrives by then. null = promise no time. */
  @Expose()
  promiseBy: Date | null;

  /** Rupees; null = not decided, so say nothing about it. */
  @Expose()
  minOrderValue: number | null;

  @Expose()
  freeDeliveryAbove: number | null;
}

export class HomeTabResource extends BaseResource {
  /** Send it as ?tab. */
  @Expose()
  key: string;

  @Expose()
  label: string;
}

/** GET /user/home/web. */
@ApiExtraModels(...SECTION_MODELS)
export class WebHomeResource extends BaseResource {
  @ApiProperty({ enum: HomePlatform })
  @Expose()
  platform: HomePlatform;

  /** Number of the published version; 0 when nothing is published yet. */
  @Expose()
  version: number;

  /** The server's clock, for countdowns. */
  @Expose()
  serverTime: Date;

  @Expose()
  @Type(() => HomeDeliveryResource)
  delivery: HomeDeliveryResource;

  /** In display order. Skip types you do not know: new ones may be added. */
  @ApiProperty(sectionsSchema)
  @Expose()
  @Transform(({ obj }) =>
    (obj.sections as { type: HomeSectionType }[]).map((s) =>
      SECTION_RESOURCE[s.type].transform(s),
    ),
  )
  sections: HomeSectionResource[];
}

/** GET /user/home/app. */
export class AppHomeResource extends WebHomeResource {
  /** The tab this answer is for. */
  @Expose()
  selectedTab: string;

  @Expose()
  @Type(() => HomeTabResource)
  tabs: HomeTabResource[];
}

export class CollectionHeaderResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  slug: string;

  @Expose()
  title: string;

  @Expose()
  subtitle: string | null;

  @Expose()
  imageUrl: string | null;
}
