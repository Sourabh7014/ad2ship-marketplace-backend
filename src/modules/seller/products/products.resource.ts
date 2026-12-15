import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import {
  CatalogStatus,
  Gender,
  ListingStatus,
  MeasurementUnit,
  MediaType,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  CATALOG_STATUS_LABEL,
  GENDER_LABEL,
  LISTING_STATUS_LABEL,
  MEASUREMENT_UNIT_LABEL,
} from '@/common/messages/labels';
import { availableUnits, sellerStatus } from './catalog-rules';

type Stock = { onHand: number; reserved: number; safetyStock: number };

const sumOnHand = (rows: Stock[] | undefined) =>
  (rows ?? []).reduce((n, r) => n + r.onHand, 0);
const sumAvailable = (rows: Stock[] | undefined) =>
  (rows ?? []).reduce((n, r) => n + availableUnits(r), 0);

export class RefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;
}

/** A file stored by POST products/media/upload; send its fileKey to POST products/:id/media. */
export class UploadedImageResource extends BaseResource {
  @Expose()
  fileKey: string;

  @Expose()
  fileMime: string;

  @Expose()
  fileSizeBytes: number;
}

export class ProductMediaResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: MediaType })
  @Expose()
  mediaType: MediaType;

  @Expose()
  fileKey: string;

  @Expose()
  altText: string | null;

  /** 0 = main image. */
  @Expose()
  sortOrder: number;

  @Expose()
  @Transform(({ obj }) => obj.sortOrder === 0)
  isMain: boolean;

  /** Streams the image with the seller token. */
  @Expose()
  @Transform(
    ({ obj }) =>
      `/seller/products/${obj.catalogProductId}/media/${obj.id}/file`,
  )
  url: string;

  @Expose()
  createdAt: Date;
}

export class ProductVariantResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  catalogProductId: string;

  /** Platform SKU, e.g. "AD2-8F3A1C9B0D2E-M". */
  @Expose()
  variantCode: string;

  @Expose()
  size: string;

  @Expose()
  sizeSortOrder: number;

  @Expose()
  barcode: string | null;

  @Expose()
  isActive: boolean;

  @Expose()
  createdAt: Date;
}

/** This seller's offer on a size, with its stock over all warehouses. */
export class ListingSummaryResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  sellerSku: string;

  @Expose()
  mrp: number;

  @Expose()
  sellingPrice: number;

  @ApiProperty({ enum: ListingStatus })
  @Expose()
  listingStatus: ListingStatus;

  @Expose()
  @Transform(
    ({ obj }) => LISTING_STATUS_LABEL[obj.listingStatus as ListingStatus],
  )
  listingStatusLabel: string;

  @Expose()
  @Transform(({ obj }) => sumOnHand(obj.inventory))
  onHand: number;

  @Expose()
  @Transform(({ obj }) => sumAvailable(obj.inventory))
  available: number;
}

export class ProductVariantDetailResource extends ProductVariantResource {
  @Expose()
  @Type(() => ListingSummaryResource)
  myListing: ListingSummaryResource | null;
}

export class SizeChartResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  categoryId: string;

  @Expose()
  @Transform(({ obj }) => obj.category?.name ?? null)
  categoryName: string | null;

  /** null = for every brand. */
  @Expose()
  brandId: string | null;

  @Expose()
  @Transform(({ obj }) => obj.brand?.name ?? null)
  brandName: string | null;

  @Expose()
  name: string;

  @ApiProperty({ enum: MeasurementUnit })
  @Expose()
  unit: MeasurementUnit;

  @Expose()
  @Transform(({ obj }) => MEASUREMENT_UNIT_LABEL[obj.unit as MeasurementUnit])
  unitLabel: string;

  /** [{ "size": "M", "chest": 40, "length": 28 }] */
  @Expose()
  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    example: [{ size: 'M', chest: 40, length: 28 }],
  })
  measurements: unknown;

  /** A platform chart (read-only for sellers). */
  @Expose()
  @Transform(({ obj }) => !obj.createdBySellerId)
  isPlatformChart: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** A row of GET /seller/products. */
export class ProductListItemResource extends BaseResource {
  @Expose()
  id: string;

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
  @Transform(({ obj }) =>
    obj.media?.[0] ? ProductMediaResource.transform(obj.media[0]) : null,
  )
  mainImage: ProductMediaResource | null;

  @Expose()
  @Transform(({ obj }) => obj._count?.variants ?? obj.variants?.length ?? 0)
  sizeCount: number;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** GET /seller/products/:id — media, sizes and this seller's listings. */
@ApiSchema({ name: 'SellerProductDetailResource' })
export class ProductDetailResource extends ProductListItemResource {
  /** false = another seller's live product (you can only add your listing to it). */
  @Expose()
  isMine: boolean;

  @Expose()
  description: string | null;

  @Expose()
  hsnCode: string;

  @Expose()
  countryOfOrigin: string;

  @Expose()
  manufacturerDetails: string;

  @Expose()
  packerDetails: string | null;

  @Expose()
  importerDetails: string | null;

  /** `{ "fabric": "Cotton", … }` — codes from the category's attributes. */
  @Expose()
  attributes: Record<string, unknown>;

  @Expose()
  sizeChartId: string | null;

  @Expose()
  @Type(() => SizeChartResource)
  sizeChart: SizeChartResource | null;

  /** null = the product type's default. */
  @Expose()
  isReturnable: boolean | null;

  @Expose()
  isExchangeable: boolean | null;

  @Expose()
  returnWindowDays: number | null;

  @Expose()
  packageWeightGrams: number | null;

  @Expose()
  packageLengthCm: number | null;

  @Expose()
  packageBreadthCm: number | null;

  @Expose()
  packageHeightCm: number | null;

  @Expose()
  @Type(() => ProductMediaResource)
  media: ProductMediaResource[];

  @Expose()
  @Type(() => ProductVariantDetailResource)
  variants: ProductVariantDetailResource[];
}

export class SearchVariantResource extends ProductVariantResource {
  /** This seller's listing on the size, if it already has one. */
  @Expose()
  myListingId: string | null;

  @ApiProperty({ enum: ListingStatus, nullable: true })
  @Expose()
  myListingStatus: ListingStatus | null;
}

/** A row of GET /seller/catalog/search. */
export class CatalogSearchItemResource extends ProductListItemResource {
  @Expose()
  isMine: boolean;

  /** Approved for this brand and article type — a listing can be added. */
  @Expose()
  canSell: boolean;

  /** BRAND_NOT_APPROVED / CATEGORY_NOT_APPROVED, or null. */
  @Expose()
  cannotSellReason: string | null;

  @Expose()
  @Type(() => SearchVariantResource)
  variants: SearchVariantResource[];
}
