import { ApiProperty } from '@nestjs/swagger';
import { InventoryMovementType, ListingStatus } from '@prisma/client';
import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  INVENTORY_MOVEMENT_LABEL,
  LISTING_STATUS_LABEL,
} from '@/common/messages/labels';
import { availableUnits } from '../products/catalog-rules';

/** Stock of one listing in one warehouse. */
export class InventoryBalanceResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  sellerListingId: string;

  @Expose()
  warehouseId: string;

  @Expose()
  @Transform(({ obj }) =>
    obj.warehouse
      ? {
          id: obj.warehouse.id,
          name: obj.warehouse.name,
          code: obj.warehouse.code,
        }
      : null,
  )
  warehouse: { id: string; name: string; code: string } | null;

  @Expose()
  @Transform(({ obj }) => {
    const l = obj.sellerListing;
    if (!l) return null;
    const v = l.productVariant;
    return {
      id: l.id,
      sellerSku: l.sellerSku,
      listingStatus: l.listingStatus,
      listingStatusLabel:
        LISTING_STATUS_LABEL[l.listingStatus as ListingStatus],
      productId: v?.catalogProduct?.id ?? null,
      productTitle: v?.catalogProduct?.title ?? null,
      baseColour: v?.catalogProduct?.baseColour ?? null,
      size: v?.size ?? null,
      variantCode: v?.variantCode ?? null,
    };
  })
  listing: Record<string, unknown> | null;

  @Expose()
  onHand: number;

  @Expose()
  reserved: number;

  @Expose()
  damaged: number;

  @Expose()
  safetyStock: number;

  /** on hand − reserved − safety stock (never below 0). */
  @Expose()
  @Transform(({ obj }) => availableUnits(obj))
  available: number;

  @Expose()
  updatedAt: Date;
}

/** One row of the stock history (append-only). */
export class InventoryMovementResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  inventoryBalanceId: string;

  @ApiProperty({ enum: InventoryMovementType })
  @Expose()
  movementType: InventoryMovementType;

  @Expose()
  @Transform(
    ({ obj }) =>
      INVENTORY_MOVEMENT_LABEL[obj.movementType as InventoryMovementType],
  )
  movementTypeLabel: string;

  @Expose()
  onHandDelta: number;

  @Expose()
  reservedDelta: number;

  @Expose()
  damagedDelta: number;

  @Expose()
  orderItemId: string | null;

  @Expose()
  returnRequestId: string | null;

  /** seller_users id (or system) that made the change. */
  @Expose()
  actorId: string | null;

  @Expose()
  note: string | null;

  @Expose()
  createdAt: Date;
}
