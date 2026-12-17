import { DeliveryType } from '@prisma/client';
import {
  EnumField,
  FilterListField,
  IdField,
  IntField,
} from '@/common/validation/fields';

/** ?sellerId &brandId &categoryId &deliveryType &page &limit */
export class OffersQueryDto {
  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  /** Any level; coupons of the categories above it count too. */
  @IdField('Category', { optional: true })
  categoryId?: string;

  @EnumField(DeliveryType, 'Delivery type', { optional: true })
  deliveryType?: DeliveryType;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}

/** ?productIds=a,b,c */
export class ProductOffersQueryDto {
  /** Up to 50 products: one for a product page, or the products of a list page. */
  @FilterListField('Products', 50, { ids: true })
  productIds?: string[];
}
