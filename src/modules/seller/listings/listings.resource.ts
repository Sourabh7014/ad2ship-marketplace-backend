import { ApiProperty } from '@nestjs/swagger';
import { CatalogStatus, ListingStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  CATALOG_STATUS_LABEL,
  LISTING_STATUS_LABEL,
} from '@/common/messages/labels';
import {
  availableUnits,
  sellerStatus,
  toPaise,
} from '../products/catalog-rules';

type StockRow = {
  id: string;
  warehouseId: string;
  warehouse?: { name: string; code: string };
  onHand: number;
  reserved: number;
  damaged: number;
  safetyStock: number;
};

/** A seller_listings row with its product, size and stock per warehouse. */
export class ListingResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  productVariantId: string;

  @Expose()
  sellerSku: string;

  @Expose()
  mrp: number;

  @Expose()
  sellingPrice: number;

  /** Rounded discount off MRP, e.g. 40 for 40% off. */
  @Expose()
  @Transform(({ obj }) => {
    const mrp = toPaise(obj.mrp);
    return mrp > 0
      ? Math.round(((mrp - toPaise(obj.sellingPrice)) / mrp) * 100)
      : 0;
  })
  discountPercent: number;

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

  @Expose()
  @Transform(({ obj }) => {
    const p = obj.productVariant?.catalogProduct;
    if (!p) return null;
    const image = p.media?.[0];
    return {
      id: p.id,
      title: p.title,
      baseColour: p.baseColour,
      brandId: p.brand?.id ?? null,
      brandName: p.brand?.name ?? null,
      catalogStatus: sellerStatus(p.catalogStatus as CatalogStatus),
      catalogStatusLabel:
        CATALOG_STATUS_LABEL[p.catalogStatus as CatalogStatus],
      mainImageUrl: image
        ? `/seller/products/${p.id}/media/${image.id}/file`
        : null,
    };
  })
  product: Record<string, unknown> | null;

  @Expose()
  @Transform(({ obj }) => {
    const v = obj.productVariant;
    return v
      ? {
          id: v.id,
          size: v.size,
          variantCode: v.variantCode,
          barcode: v.barcode,
          isActive: v.isActive,
        }
      : null;
  })
  variant: Record<string, unknown> | null;

  @Expose()
  @Transform(({ obj }) =>
    ((obj.inventory ?? []) as StockRow[]).reduce((n, r) => n + r.onHand, 0),
  )
  onHand: number;

  @Expose()
  @Transform(({ obj }) =>
    ((obj.inventory ?? []) as StockRow[]).reduce(
      (n, r) => n + availableUnits(r),
      0,
    ),
  )
  available: number;

  /** Stock per warehouse. */
  @Expose()
  @Transform(({ obj }) =>
    ((obj.inventory ?? []) as StockRow[]).map((r) => ({
      inventoryBalanceId: r.id,
      warehouseId: r.warehouseId,
      warehouseName: r.warehouse?.name ?? null,
      warehouseCode: r.warehouse?.code ?? null,
      onHand: r.onHand,
      reserved: r.reserved,
      damaged: r.damaged,
      safetyStock: r.safetyStock,
      available: availableUnits(r),
    })),
  )
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        inventoryBalanceId: { type: 'string', format: 'uuid' },
        warehouseId: { type: 'string', format: 'uuid' },
        warehouseName: { type: 'string', nullable: true },
        warehouseCode: { type: 'string', nullable: true },
        onHand: { type: 'integer' },
        reserved: { type: 'integer' },
        damaged: { type: 'integer' },
        safetyStock: { type: 'integer' },
        available: { type: 'integer' },
      },
    },
  })
  stock: Record<string, unknown>[];

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** A product with your listings of it (one per size, in size order) — GET listings/by-product. */
export class ListedProductResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Type(() => ListingResource)
  listings: ListingResource[];
}
