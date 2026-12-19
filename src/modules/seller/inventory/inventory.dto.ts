import {
  ChoiceField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

const MAX_UNITS = 1_000_000;

/** ?warehouseId &sellerListingId &productId &q &page &limit */
export class InventoryListQueryDto {
  @IdField('Warehouse', { optional: true })
  warehouseId?: string;

  @IdField('Listing', { optional: true })
  sellerListingId?: string;

  @IdField('Product', { optional: true })
  productId?: string;

  /** Seller SKU or product title. */
  @TextField('Search text', 100, { optional: true })
  q?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** Set the stock count of a listing in a warehouse (creates the stock record the first time). */
export class SetStockDto {
  @IdField('Listing')
  sellerListingId!: string;

  @IdField('Warehouse')
  warehouseId!: string;

  /** Units physically in the warehouse and sellable (damaged units are not counted). */
  @IntField('Stock on hand', { min: 0, max: MAX_UNITS })
  onHand!: number;

  /** Units kept back from sale. Left empty → unchanged (0 for a new record). */
  @IntField('Safety stock', { optional: true, min: 0, max: MAX_UNITS })
  safetyStock?: number;

  @TextField('Note', 500, { optional: true })
  note?: string;
}

/**
 * Add / remove units (ADJUSTMENT, delta may be negative) or move units to damaged
 * (MARKED_DAMAGED, delta > 0). Name the stock record by its id, or by listing + warehouse.
 */
export class AdjustStockDto {
  @IdField('Stock record', { optional: true })
  inventoryBalanceId?: string;

  @IdField('Listing', { optional: true })
  sellerListingId?: string;

  @IdField('Warehouse', { optional: true })
  warehouseId?: string;

  @IntField('Units', { min: -MAX_UNITS, max: MAX_UNITS })
  delta!: number;

  @ChoiceField(['ADJUSTMENT', 'MARKED_DAMAGED'], 'Type')
  type!: 'ADJUSTMENT' | 'MARKED_DAMAGED';

  @TextField('Note', 500, { optional: true })
  note?: string;
}

export class MovementListQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
