import { ApiProperty } from '@nestjs/swagger';
import { Gender } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import type { CartItemStatus } from './shop-rules';

export class ShopRefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

/** A product as a cart or wishlist card shows it. */
export class ShopProductResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  @Type(() => ShopRefResource)
  brand: ShopRefResource;

  @Expose()
  baseColour: string;

  @ApiProperty({ enum: Gender })
  @Expose()
  gender: Gender;

  /** Loads without a token; null when the product has no image. */
  @Expose()
  imageUrl: string | null;

  /** false once the seller takes the product off sale. */
  @Expose()
  isAvailable: boolean;
}

export class ShopPriceResource extends BaseResource {
  /** Rupees, e.g. 1299 or 499.5. */
  @Expose()
  mrp: number;

  @Expose()
  sellingPrice: number;

  @Expose()
  discountPercent: number;
}

export class CartItemResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  quantity: number;

  /** The seller's offer this item is bought from. */
  @Expose()
  listingId: string;

  @Expose()
  variantId: string;

  @Expose()
  size: string;

  /** Platform SKU of the size. */
  @Expose()
  sku: string;

  @Expose()
  @Type(() => ShopProductResource)
  product: ShopProductResource;

  @Expose()
  @Type(() => ShopRefResource)
  seller: ShopRefResource;

  @Expose()
  mrp: number;

  @Expose()
  sellingPrice: number;

  @Expose()
  discountPercent: number;

  /** mrp × quantity. */
  @Expose()
  lineMrp: number;

  /** sellingPrice × quantity. */
  @Expose()
  lineTotal: number;

  /** The most the quantity picker should offer; 0 when the item cannot be bought. */
  @Expose()
  maxQuantity: number;

  /** AVAILABLE, NOT_ENOUGH_STOCK, OUT_OF_STOCK or UNAVAILABLE. */
  @ApiProperty({
    enum: ['AVAILABLE', 'NOT_ENOUGH_STOCK', 'OUT_OF_STOCK', 'UNAVAILABLE'],
  })
  @Expose()
  status: CartItemStatus;

  /** A note to show under the item, e.g. "Only 2 left."; null when there is nothing to say. */
  @Expose()
  statusMessage: string | null;

  @Expose()
  addedAt: Date;
}

export class CartSummaryResource extends BaseResource {
  @Expose()
  itemCount: number;

  @Expose()
  totalQuantity: number;

  /** Totals of the items that can be bought now. Delivery charges are added at checkout. */
  @Expose()
  totalMrp: number;

  @Expose()
  totalDiscount: number;

  @Expose()
  totalAmount: number;

  @Expose()
  hasUnavailableItems: boolean;

  /** Every item can be bought in its quantity. */
  @Expose()
  canCheckout: boolean;
}

/** GET /user/cart and every cart change answer with the whole cart. */
export class CartResource extends BaseResource {
  @Expose()
  @Type(() => CartItemResource)
  items: CartItemResource[];

  @Expose()
  @Type(() => CartSummaryResource)
  summary: CartSummaryResource;
}

export class CartCountResource extends BaseResource {
  @Expose()
  itemCount: number;

  @Expose()
  totalQuantity: number;
}

export class WishlistSizeResource extends BaseResource {
  @Expose()
  variantId: string;

  @Expose()
  size: string;

  /** The offer "Move to cart" would use; null when no seller sells this size now. */
  @Expose()
  listingId: string | null;

  @Expose()
  inStock: boolean;

  @Expose()
  @Type(() => ShopPriceResource)
  price: ShopPriceResource | null;
}

export class WishlistItemResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  productId: string;

  @Expose()
  @Type(() => ShopProductResource)
  product: ShopProductResource;

  /** The best offer across sizes; null when no size is on sale. */
  @Expose()
  @Type(() => ShopPriceResource)
  price: ShopPriceResource | null;

  @Expose()
  inStock: boolean;

  @Expose()
  @Type(() => WishlistSizeResource)
  sizes: WishlistSizeResource[];

  @Expose()
  addedAt: Date;
}

export class WishlistRefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  productId: string;
}

// ------------------------------------------------------------- products

/** A product in GET /user/products. */
export class ProductTileResource extends ShopProductResource {
  /** The best offer across sizes. */
  @Expose()
  @Type(() => ShopPriceResource)
  price: ShopPriceResource | null;

  @Expose()
  inStock: boolean;

  /** Sizes in stock, in size order, e.g. ["S", "M", "XL"]. */
  @Expose()
  sizes: string[];
}

export class ProductImageResource extends BaseResource {
  @Expose()
  id: string;

  /** Loads without a token. */
  @Expose()
  url: string;

  @Expose()
  altText: string | null;
}

export class ProductSizeResource extends BaseResource {
  @Expose()
  variantId: string;

  @Expose()
  size: string;

  /** Platform SKU of the size. */
  @Expose()
  sku: string;

  /** Send this to POST /user/cart/items; null when no seller sells this size now. */
  @Expose()
  listingId: string | null;

  @Expose()
  inStock: boolean;

  @Expose()
  @Type(() => ShopPriceResource)
  price: ShopPriceResource | null;

  /** "Sold by". */
  @Expose()
  @Type(() => ShopRefResource)
  seller: ShopRefResource | null;

  /** The most the quantity picker should offer; 0 when out of stock. */
  @Expose()
  maxQuantity: number;

  /** "Only 2 left." when stock is low; otherwise null. */
  @Expose()
  stockMessage: string | null;
}

export class ProductSpecResource extends BaseResource {
  @Expose()
  code: string;

  /** e.g. Fabric. */
  @Expose()
  label: string;

  /** e.g. Cotton, or "Casual, Party" for a list. */
  @Expose()
  value: string;
}

export class ProductSizeChartResource extends BaseResource {
  @Expose()
  name: string;

  /** CM or INCH. */
  @Expose()
  unit: string;

  /** [{ "size": "M", "chest": 40, "length": 28 }] */
  @Expose()
  @Transform(({ obj }) => obj.measurements)
  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    example: [{ size: 'M', chest: 40, length: 28 }],
  })
  measurements: unknown;
}

export class ReturnPolicyResource extends BaseResource {
  @Expose()
  isReturnable: boolean;

  @Expose()
  isExchangeable: boolean;

  /** Days after delivery; null when the product can be neither returned nor exchanged. */
  @Expose()
  returnWindowDays: number | null;
}

export class ProductManufacturingResource extends BaseResource {
  /** ISO country code, e.g. IN. */
  @Expose()
  countryOfOrigin: string;

  @Expose()
  manufacturerDetails: string;

  @Expose()
  packerDetails: string | null;

  @Expose()
  importerDetails: string | null;
}

export class OtherColourResource extends BaseResource {
  /** Open GET /user/products/:id with this id. */
  @Expose()
  id: string;

  @Expose()
  baseColour: string;

  @Expose()
  imageUrl: string | null;
}

/** GET /user/products/:id. */
export class ProductDetailResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  description: string | null;

  @Expose()
  @Type(() => ShopRefResource)
  brand: ShopRefResource;

  /** The product type, e.g. T-Shirts. */
  @Expose()
  @Type(() => ShopRefResource)
  category: ShopRefResource;

  /** Main category → sub-category → product type. */
  @Expose()
  @Type(() => ShopRefResource)
  breadcrumbs: ShopRefResource[];

  @ApiProperty({ enum: Gender })
  @Expose()
  gender: Gender;

  @Expose()
  baseColour: string;

  @Expose()
  @Type(() => ProductImageResource)
  images: ProductImageResource[];

  /** The best offer across sizes; null when no size is on sale. */
  @Expose()
  @Type(() => ShopPriceResource)
  price: ShopPriceResource | null;

  @Expose()
  inStock: boolean;

  /** In size order. */
  @Expose()
  @Type(() => ProductSizeResource)
  sizes: ProductSizeResource[];

  @Expose()
  @Type(() => ProductSpecResource)
  specifications: ProductSpecResource[];

  @Expose()
  @Type(() => ProductSizeChartResource)
  sizeChart: ProductSizeChartResource | null;

  @Expose()
  @Type(() => ReturnPolicyResource)
  returnPolicy: ReturnPolicyResource;

  @Expose()
  @Type(() => ProductManufacturingResource)
  manufacturing: ProductManufacturingResource;

  @Expose()
  @Type(() => OtherColourResource)
  otherColours: OtherColourResource[];
}
