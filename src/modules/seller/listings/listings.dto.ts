import { ListingStatus } from '@prisma/client';
import {
  ChoiceField,
  DecimalField,
  EnumField,
  IdField,
  IntField,
  NestedListField,
  TextField,
} from '@/common/validation/fields';

/** Prices in rupees, up to 2 decimals. 0 < sellingPrice ≤ mrp is checked in the service. */
const PRICE = { min: 0.01, max: 10_000_000, decimals: 2 };

export class ListingItemDto {
  /** A size (variant) id from GET /seller/products/:id or the catalog search. */
  @IdField('Size')
  productVariantId!: string;

  /** Your own SKU — unique among your listings. */
  @TextField('Seller SKU', 120)
  sellerSku!: string;

  @DecimalField('MRP', PRICE)
  mrp!: number;

  @DecimalField('Selling price', PRICE)
  sellingPrice!: number;
}

/**
 * One listing (the four fields at the top level), or several sizes of a product at once (`items`).
 * New listings start as DRAFT; POST listings/:id/status makes them live.
 */
export class CreateListingsDto {
  @IdField('Size', { optional: true })
  productVariantId?: string;

  @TextField('Seller SKU', 120, { optional: true })
  sellerSku?: string;

  @DecimalField('MRP', { ...PRICE, optional: true })
  mrp?: number;

  @DecimalField('Selling price', { ...PRICE, optional: true })
  sellingPrice?: number;

  @NestedListField(() => ListingItemDto, 'Listings', 50, { optional: true })
  items?: ListingItemDto[];
}

export class UpdateListingDto {
  @DecimalField('MRP', { ...PRICE, optional: true })
  mrp?: number;

  @DecimalField('Selling price', { ...PRICE, optional: true })
  sellingPrice?: number;

  @TextField('Seller SKU', 120, { optional: true })
  sellerSku?: string;
}

export class ListingStatusDto {
  @ChoiceField(['ACTIVE', 'PAUSED'], 'Status')
  status!: 'ACTIVE' | 'PAUSED';
}

/** ?status &productId &productVariantId &q &page &limit */
export class ListingListQueryDto {
  @EnumField(ListingStatus, 'Status', { optional: true })
  status?: ListingStatus;

  @IdField('Product', { optional: true })
  productId?: string;

  @IdField('Size', { optional: true })
  productVariantId?: string;

  /** Seller SKU, product title or platform SKU code. */
  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
