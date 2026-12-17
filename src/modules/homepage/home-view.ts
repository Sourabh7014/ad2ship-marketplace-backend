import type { HomeSectionType } from '@prisma/client';
import type { ProductTileView } from '@/modules/user/shopping/shop-rules';
import type { CouponOffer } from '@/modules/checkout/coupon-offer';
import type { ActionView } from './actions';

/** The homepage as data, before the resources turn it into JSON. */

export interface BannerView {
  id: string;
  tag: string | null;
  offerPrefix: string | null;
  title: string | null;
  highlight: string | null;
  subtitle: string | null;
  ctaLabel: string | null;
  theme: string | null;
  altText: string | null;
  imageUrl: string;
  mobileImageUrl: string | null;
  action: ActionView | null;
}

export interface TileView {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  theme: string | null;
  /** Lowest price among the products behind the tile that can be bought now. */
  startingPrice: number | null;
  /** The best discount among them: "Up to 50% off", not "50% off". */
  discountPercent: number | null;
  action: ActionView | null;
}

export interface BudgetView {
  id: string;
  label: string;
  subtitle: string | null;
  theme: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  productCount: number;
  action: ActionView;
}

export interface PromoView {
  id: string;
  title: string;
  subtitle: string | null;
  action: ActionView | null;
}

export interface TrustView {
  id: string;
  icon: string;
  title: string;
  text: string | null;
}

export interface CouponView extends CouponOffer {
  /** The item; the coupon's own id is couponId. */
  id: string;
  couponId: string;
  action: ActionView;
}

export interface GroupView {
  id: string;
  title: string;
  subtitle: string | null;
  theme: string | null;
  action: ActionView | null;
  items: TileView[];
}

export interface SideBannersView {
  topLeft: BannerView | null;
  topRight: BannerView | null;
  bottomLeft: BannerView | null;
  bottomRight: BannerView | null;
}

export interface SectionView {
  id: string;
  key: string;
  type: HomeSectionType;
  title: string | null;
  subtitle: string | null;
  sortOrder: number;
  seeAll: ActionView | null;
  campaign: { id: string; startsAt: Date; endsAt: Date } | null;
  items?: (
    | BannerView
    | TileView
    | BudgetView
    | PromoView
    | TrustView
    | CouponView
    | ProductTileView
  )[];
  groups?: GroupView[];
  banner?: BannerView;
  mainSlides?: BannerView[];
  sideBanners?: SideBannersView;
  sideBanner?: BannerView | null;
}
