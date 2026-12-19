import { ApiProperty } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { CatalogStatus, Gender } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CATALOG_STATUS_LABEL, GENDER_LABEL } from '@/common/messages/labels';
import { sellerStatus } from './catalog-rules';
import {
  ListingSummaryResource,
  ProductMediaResource,
  RefResource,
} from './products.resource';

const INT = { type: 'integer' } as const;
const integer: SchemaObject = { type: 'integer' };

/** Listings by status (archived ones are not counted). */
export class ListingStatusCountsResource extends BaseResource {
  @ApiProperty(INT)
  @Expose()
  DRAFT: number;

  @ApiProperty(INT)
  @Expose()
  ACTIVE: number;

  @ApiProperty(INT)
  @Expose()
  PAUSED: number;

  @ApiProperty(INT)
  @Expose()
  BLOCKED: number;
}

/** This seller's listing on a size, with the reason when our team blocked it. */
export class GroupListingResource extends ListingSummaryResource {
  @Expose()
  blockedReason: string | null;
}

/** A size of a colour, with this seller's listing (null = no price set for it yet). */
export class GroupSizeResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  size: string;

  @Expose()
  variantCode: string;

  @Expose()
  isActive: boolean;

  @Expose()
  @Type(() => GroupListingResource)
  listing: GroupListingResource | null;
}

/** One colour (a product) inside a group. */
export class GroupProductResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  title: string;

  @Expose()
  baseColour: string;

  @Expose()
  styleGroupCode: string | null;

  @Expose()
  brandStyleCode: string | null;

  /** DRAFT or ACTIVE (old QC states are shown as DRAFT). */
  @ApiProperty({ enum: CatalogStatus })
  @Expose()
  @Transform(({ obj }) => sellerStatus(obj.catalogStatus as CatalogStatus))
  catalogStatus: CatalogStatus;

  @Expose()
  @Transform(
    ({ obj }) => CATALOG_STATUS_LABEL[obj.catalogStatus as CatalogStatus],
  )
  catalogStatusLabel: string;

  @Expose()
  @Type(() => ProductMediaResource)
  mainImage: ProductMediaResource | null;

  @Expose()
  @Type(() => ListingStatusCountsResource)
  listingStatusCounts: ListingStatusCountsResource;

  @Expose()
  updatedAt: Date;

  @Expose()
  @Type(() => GroupSizeResource)
  sizes: GroupSizeResource[];
}

/**
 * A row of GET /seller/products/groups: one design. Its colours (products) are grouped by style
 * group code — same seller, brand and product type only; a product without a valid code is a
 * group of its own. Counts are for this group only.
 */
export class SellerProductGroupResource extends BaseResource {
  /** Stable id of the group for selection; not a database id. */
  @Expose()
  key: string;

  /** null when the group is a single product without a valid style group code. */
  @Expose()
  styleGroupCode: string | null;

  /** The first colour's title. */
  @Expose()
  title: string;

  @Expose()
  @Type(() => RefResource)
  brand: RefResource;

  @Expose()
  @Type(() => RefResource)
  category: RefResource;

  @ApiProperty({ enum: Gender })
  @Expose()
  gender: Gender;

  @Expose()
  @Transform(({ obj }) => GENDER_LABEL[obj.gender as Gender])
  genderLabel: string;

  @Expose()
  @Type(() => ProductMediaResource)
  mainImage: ProductMediaResource | null;

  /** Colours (products) in the group. */
  @Expose()
  productCount: number;

  @Expose()
  liveProductCount: number;

  @Expose()
  draftProductCount: number;

  /** Sizes over all colours. */
  @Expose()
  sizeCount: number;

  /** Sizes you have not priced yet (no listing). */
  @Expose()
  sizesWithoutListing: number;

  /** Your listings (one per size you sell), archived ones not counted. */
  @Expose()
  listingCount: number;

  @Expose()
  liveListingCount: number;

  @Expose()
  @Type(() => ListingStatusCountsResource)
  listingStatusCounts: ListingStatusCountsResource;

  /** Draft colours plus draft / paused listings — what a bulk publish would try. */
  @Expose()
  pendingCount: number;

  /** The latest change of any colour. */
  @Expose()
  updatedAt: Date;

  @Expose()
  @Type(() => GroupProductResource)
  products: GroupProductResource[];
}

const PUBLISH_RESULTS = ['PUBLISHED', 'ALREADY_LIVE', 'BLOCKED', 'SKIPPED'];

/** How many products or listings ended in each result. */
export class PublishTallyResource extends BaseResource {
  @ApiProperty(INT)
  @Expose()
  PUBLISHED: number;

  @ApiProperty(INT)
  @Expose()
  ALREADY_LIVE: number;

  @ApiProperty(INT)
  @Expose()
  BLOCKED: number;

  @ApiProperty(INT)
  @Expose()
  SKIPPED: number;
}

/** One size of a product in a bulk publish. */
export class PublishSizeOutcomeResource extends BaseResource {
  @Expose()
  variantId: string;

  @Expose()
  size: string;

  @Expose()
  variantCode: string;

  /** null = no listing (no SKU / price) for this size yet. */
  @Expose()
  listingId: string | null;

  @Expose()
  sellerSku: string | null;

  /** SKIPPED = not tried: no listing yet, the product could not go live, or listings were left out. */
  @ApiProperty({ enum: PUBLISH_RESULTS })
  @Expose()
  result: string;

  /** e.g. PRICE_INVALID, VARIANT_INACTIVE, LISTING_BLOCKED, LISTING_MISSING, LISTING_PRODUCT_NOT_LIVE. */
  @ApiProperty({ type: String, nullable: true })
  @Expose()
  code: string | null;

  @ApiProperty({ type: String, nullable: true })
  @Expose()
  message: string | null;

  /** Our team's reason, when the listing is blocked. */
  @ApiProperty({ type: String, nullable: true })
  @Expose()
  reason: string | null;
}

/** One product (colour) in a bulk publish, in the order it was sent. */
export class PublishProductOutcomeResource extends BaseResource {
  @Expose()
  productId: string;

  /** null when the product was not found among yours. */
  @ApiProperty({ type: String, nullable: true })
  @Expose()
  title: string | null;

  @ApiProperty({ type: String, nullable: true })
  @Expose()
  baseColour: string | null;

  @ApiProperty({ type: String, nullable: true })
  @Expose()
  styleGroupCode: string | null;

  @ApiProperty({ enum: ['PUBLISHED', 'ALREADY_LIVE', 'BLOCKED'] })
  @Expose()
  result: string;

  /** e.g. PRODUCT_INCOMPLETE, BRAND_NOT_APPROVED, PRODUCT_NOT_FOUND, STATUS_CHANGED. */
  @ApiProperty({ type: String, nullable: true })
  @Expose()
  code: string | null;

  @ApiProperty({ type: String, nullable: true })
  @Expose()
  message: string | null;

  /** What the product still lacks, e.g. "at least one image". */
  @ApiProperty({ type: [String] })
  @Expose()
  blockers: string[];

  @Expose()
  @Type(() => PublishSizeOutcomeResource)
  sizes: PublishSizeOutcomeResource[];
}

/** Answer of POST /seller/products/bulk-publish. Partial success is a normal 200 answer. */
export class BulkPublishResultResource extends BaseResource {
  /** COMPLETE, PARTIAL (some live, some blocked), NOTHING_PUBLISHED (only blockers) or NOTHING_TO_DO (all already live). */
  @ApiProperty({
    enum: ['COMPLETE', 'PARTIAL', 'NOTHING_PUBLISHED', 'NOTHING_TO_DO'],
  })
  @Expose()
  outcome: string;

  @Expose()
  @Type(() => PublishTallyResource)
  products: PublishTallyResource;

  @Expose()
  @Type(() => PublishTallyResource)
  listings: PublishTallyResource;

  /** Sizes with no listing yet (nothing to publish for them). */
  @Expose()
  sizesWithoutListing: number;

  @Expose()
  @Type(() => PublishProductOutcomeResource)
  items: PublishProductOutcomeResource[];
}

/** Counts for every row the filter matches (not just this page). */
export const PRODUCT_GROUP_TOTALS_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    groups: { ...integer, description: 'Product groups (designs).' },
    products: { ...integer, description: 'Products (colours).' },
    liveProducts: integer,
    variants: { ...integer, description: 'Sizes.' },
    listings: {
      ...integer,
      description: 'Listings (not deleted); seller lists count your own only.',
    },
    liveListings: integer,
    sellers: integer,
  },
  required: [
    'groups',
    'products',
    'liveProducts',
    'variants',
    'listings',
    'liveListings',
    'sellers',
  ],
};
