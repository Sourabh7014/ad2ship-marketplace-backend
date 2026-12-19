import { ApiProperty } from '@nestjs/swagger';
import {
  ApprovalStatus,
  CatalogStatus,
  Gender,
  ListingStatus,
  MediaType,
} from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  APPROVAL_STATUS_LABEL,
  CATALOG_STATUS_LABEL,
  GENDER_LABEL,
  LISTING_STATUS_LABEL,
} from '@/common/messages/labels';
import {
  BrandRequestResource,
  CategoryRequestResource,
} from '@/modules/seller/catalog-access/catalog-access.resource';
import { DocumentResource } from '@/modules/seller/kyc/kyc.resource';
import { sellerStatus } from '@/modules/seller/products/catalog-rules';
import {
  ProductVariantResource,
  RefResource,
  SizeChartResource,
} from '@/modules/seller/products/products.resource';
import { CategoryAttributeResource } from '@/modules/seller/taxonomy/taxonomy.resource';

const mediaUrl = (productId: string, mediaId: string) =>
  `/admin/catalog/products/${productId}/media/${mediaId}/file`;

export class AdminSellerRefResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  displayName: string;

  @Expose()
  legalName: string;
}

export class AdminProductMediaResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: MediaType })
  @Expose()
  mediaType: MediaType;

  @Expose()
  altText: string | null;

  @Expose()
  sortOrder: number;

  /** Streams the image with the admin token. */
  @Expose()
  @Transform(({ obj }) => mediaUrl(obj.catalogProductId, obj.id))
  url: string;
}

/** A row of GET admin/catalog/products. */
export class AdminProductListItemResource extends BaseResource {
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

  @Expose()
  @Transform(({ obj }) =>
    obj.createdBySeller
      ? AdminSellerRefResource.transform(obj.createdBySeller)
      : null,
  )
  seller: AdminSellerRefResource | null;

  @ApiProperty({ enum: Gender })
  @Expose()
  gender: Gender;

  @Expose()
  @Transform(({ obj }) => GENDER_LABEL[obj.gender as Gender])
  genderLabel: string;

  @Expose()
  baseColour: string;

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
    obj.media?.[0] ? mediaUrl(obj.id, obj.media[0].id) : null,
  )
  mainImageUrl: string | null;

  @Expose()
  @Transform(({ obj }) => obj._count?.media ?? obj.media?.length ?? 0)
  imageCount: number;

  @Expose()
  @Transform(({ obj }) => obj._count?.variants ?? obj.variants?.length ?? 0)
  sizeCount: number;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** GET admin/catalog/products/:id — the whole product on one screen. */
export class AdminProductDetailResource extends AdminProductListItemResource {
  @Expose()
  description: string | null;

  @Expose()
  styleGroupCode: string | null;

  @Expose()
  brandStyleCode: string | null;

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

  @Expose()
  attributes: Record<string, unknown>;

  /** The article type's form, to show labels next to `attributes`. */
  @Expose()
  @Type(() => CategoryAttributeResource)
  attributeDefinitions: CategoryAttributeResource[];

  /** What the product lacks to be ACTIVE (empty = complete). */
  @Expose()
  blockers: string[];

  @Expose()
  @Type(() => SizeChartResource)
  sizeChart: SizeChartResource | null;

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
  @Type(() => AdminProductMediaResource)
  media: AdminProductMediaResource[];

  @Expose()
  @Type(() => ProductVariantResource)
  variants: ProductVariantResource[];
}

class AdminBrandProofSchema extends DocumentResource {
  fileUrl: string;
}

/** A seller_brands row with the seller, the brand and the proof documents. */
export class AdminBrandAccessResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  @Expose()
  @Type(() => RefResource)
  brand: RefResource;

  @ApiProperty({ enum: ApprovalStatus })
  @Expose()
  approvalStatus: ApprovalStatus;

  @Expose()
  @Transform(
    ({ obj }) => APPROVAL_STATUS_LABEL[obj.approvalStatus as ApprovalStatus],
  )
  approvalStatusLabel: string;

  @Expose()
  validUntil: Date | null;

  @Expose()
  decisionReason: string | null;

  @Expose()
  decidedById: string | null;

  @Expose()
  decidedAt: Date | null;

  @Expose()
  createdAt: Date;

  /** Trademark certificate / authorisation letters, each with a `fileUrl` to open it. */
  @ApiProperty({ type: [AdminBrandProofSchema] })
  @Expose()
  @Transform(({ obj }) =>
    ((obj.proofDocuments ?? []) as { id: string }[]).map((d) => ({
      ...DocumentResource.transform(d),
      fileUrl: `/admin/catalog/brand-access/${obj.id}/documents/${d.id}/file`,
    })),
  )
  proofDocuments: (DocumentResource & { fileUrl: string })[];
}

export class AdminBrandRequestResource extends BrandRequestResource {
  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  @Expose()
  @Transform(({ obj }) =>
    obj.evidenceKey ? `/admin/catalog/brand-requests/${obj.id}/evidence` : null,
  )
  evidenceUrl: string | null;
}

export class AdminCategoryRequestResource extends CategoryRequestResource {
  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  /** Only in the answer to an approval that added the category. */
  @Expose()
  @Transform(({ obj }) =>
    obj.createdCategory
      ? {
          id: obj.createdCategory.id,
          name: obj.createdCategory.name,
          path: obj.createdCategory.path,
          level: obj.createdCategory.level,
        }
      : undefined,
  )
  createdCategory?: { id: string; name: string; path: string; level: string };
}

// ------------------------------------------------------------- product groups

/** The product owner's listing on a size (admin view). */
export class AdminGroupListingResource extends BaseResource {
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
  blockedReason: string | null;
}

/** A size of a colour: the owner's listing and how many other sellers list it. */
export class AdminGroupSizeResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  size: string;

  @Expose()
  variantCode: string;

  @Expose()
  isActive: boolean;

  /** null = the product's seller has no listing (price) for this size. */
  @Expose()
  @Type(() => AdminGroupListingResource)
  ownerListing: AdminGroupListingResource | null;

  /** Listings other sellers have on this size. */
  @Expose()
  otherSellerListings: number;
}

/** One colour (a product) inside an admin group row. */
export class AdminGroupProductResource extends BaseResource {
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
  @Transform(({ obj }) =>
    obj.mainImage ? mediaUrl(obj.id, obj.mainImage.id) : null,
  )
  mainImageUrl: string | null;

  @Expose()
  imageCount: number;

  @Expose()
  updatedAt: Date;

  @Expose()
  @Type(() => AdminGroupSizeResource)
  sizes: AdminGroupSizeResource[];
}

/**
 * A row of GET admin/catalog/products/groups: one design of one seller. Colours are grouped by
 * style group code within the same seller, brand and product type; never across sellers and
 * never by title. A product without a valid code is a group of its own. Read-only.
 */
export class AdminProductGroupResource extends BaseResource {
  /** Stable id of the group; not a database id. */
  @Expose()
  key: string;

  @Expose()
  styleGroupCode: string | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.seller ? AdminSellerRefResource.transform(obj.seller) : null,
  )
  seller: AdminSellerRefResource | null;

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
  @Transform(({ obj }) =>
    obj.mainImage
      ? mediaUrl(obj.mainImage.catalogProductId, obj.mainImage.id)
      : null,
  )
  mainImageUrl: string | null;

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

  /** Sizes the product's seller has a listing for. */
  @Expose()
  ownerListingCount: number;

  /** Listings of every seller on these sizes (not deleted). */
  @Expose()
  listingCount: number;

  @Expose()
  liveListingCount: number;

  @Expose()
  updatedAt: Date;

  @Expose()
  @Type(() => AdminGroupProductResource)
  products: AdminGroupProductResource[];
}
