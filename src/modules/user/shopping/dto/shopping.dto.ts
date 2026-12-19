import { DeliveryType, Gender } from '@prisma/client';
import {
  ChoiceField,
  EnumField,
  FilterListField,
  FlagField,
  IdField,
  IntField,
  PincodeField,
  TextField,
} from '@/common/validation/fields';
import { MAX_QUANTITY_PER_ITEM } from '../shop-rules';

/** Sort orders of GET /user/products. NEWEST is the default. */
export const PRODUCT_SORTS = [
  'NEWEST',
  'PRICE_ASC',
  'PRICE_DESC',
  'DISCOUNT',
] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

/** The most a price filter may ask for, in rupees. */
export const MAX_PRICE_FILTER = 10_000_000;

/**
 * ?q &categoryId &gender &brandId &size &colour &minPrice &maxPrice &minDiscount &inStock
 * &listingSellerId &deliveryType &pincode &sort &page &limit
 * List filters take one value, a comma-separated list or a repeated parameter:
 * `gender=men,women` or `gender=MEN&gender=WOMEN`.
 */
export class ProductListQueryDto {
  /** Words to find in the title, brand or category name. */
  @TextField('Search text', 100, { optional: true })
  q?: string;

  /** Any level: a main category also lists the products of the types under it. */
  @IdField('Category', { optional: true })
  categoryId?: string;

  @FilterListField('Genders', 5, { values: Object.values(Gender) })
  gender?: Gender[];

  @FilterListField('Brands', 50, { ids: true })
  brandId?: string[];

  /** Size labels, e.g. M or UK 8; "uk 8", "UK-8" and "UK8" match the same size. */
  @FilterListField('Sizes', 30, { maxLength: 20 })
  size?: string[];

  @FilterListField('Colours', 30, { maxLength: 40 })
  colour?: string[];

  /** Rupees, on the price the shopper pays. */
  @IntField('Minimum price', { optional: true, min: 0, max: MAX_PRICE_FILTER })
  minPrice?: number;

  @IntField('Maximum price', { optional: true, min: 0, max: MAX_PRICE_FILTER })
  maxPrice?: number;

  /** Percent off MRP, e.g. 30 for "30% and above". */
  @IntField('Discount', { optional: true, min: 1, max: 99 })
  minDiscount?: number;

  /** true: only products that can be bought now. Default: every live product, these ones first. */
  @FlagField('In stock', { optional: true })
  inStock?: boolean;

  /** Products this seller sells now, whoever added them to the catalog. */
  @IdField('Seller', { optional: true })
  listingSellerId?: string;

  /**
   * SAME_DAY (needs pincode): only products that can still be delivered today, with the price of
   * the offer that would deliver them. STANDARD does not narrow the list.
   */
  @EnumField(DeliveryType, 'Delivery type', { optional: true })
  deliveryType?: DeliveryType;

  /** Where to deliver; used with deliveryType=SAME_DAY. */
  @PincodeField({ optional: true })
  pincode?: string;

  @ChoiceField(PRODUCT_SORTS, 'Sort', { optional: true })
  sort?: ProductSort;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/**
 * Body of POST /user/cart/items and POST /user/wishlist/:ref/move-to-cart.
 * Send listingId (a seller's offer, from the product page) or variantId (a size: the best offer
 * for it is chosen). listingId wins when both are sent.
 */
export class AddToCartDto {
  @IdField('Item', { optional: true })
  listingId?: string;

  @IdField('Size', { optional: true })
  variantId?: string;

  /** Default 1. Added to the quantity already in the cart. */
  @IntField('Quantity', {
    optional: true,
    min: 1,
    max: MAX_QUANTITY_PER_ITEM,
  })
  quantity?: number;
}

/** Body of PATCH /user/cart/items/:id. */
export class UpdateCartItemDto {
  @IntField('Quantity', { min: 1, max: MAX_QUANTITY_PER_ITEM })
  quantity!: number;
}

/** Body of POST /user/wishlist. */
export class AddToWishlistDto {
  @IdField('Product')
  productId!: string;
}

/** ?page &limit of GET /user/wishlist. */
export class WishlistQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
