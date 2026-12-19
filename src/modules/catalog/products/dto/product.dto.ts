import { Gender } from '@prisma/client';
import {
  ChoiceField,
  EnumField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';
import {
  PRODUCT_STATUSES,
  ProductStatus,
} from '@/modules/seller/products/dto/product.dto';
import { ProductListQueryDto } from '@/modules/user/shopping/dto/shopping.dto';

/**
 * Bodies of POST / PATCH /products: the seller panel's product form, so both routes validate
 * alike. Neither has a sellerId: it comes from the token (or, for admins, from the product).
 */
export {
  CreateProductDto,
  UpdateProductDto,
} from '@/modules/seller/products/dto/product.dto';

/**
 * GET /products — the shop's filters (?q &categoryId &gender &brandId &size &colour &minPrice
 * &maxPrice &minDiscount &sort &page &limit) plus ?departmentId &sellerId.
 */
export class PublicProductListQueryDto extends ProductListQueryDto {
  /** A department (main category): products of every type under it. */
  @IdField('Department', { optional: true })
  departmentId?: string;

  /** Products added by this seller. */
  @IdField('Seller', { optional: true })
  sellerId?: string;
}

/** GET /products/mine — every status, drafts included. */
export class ManagedProductListQueryDto {
  /** DRAFT or ACTIVE; default both. */
  @ChoiceField(PRODUCT_STATUSES, 'Status', { optional: true })
  status?: ProductStatus;

  /** A product type. */
  @IdField('Product type', { optional: true })
  categoryId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender;

  /** Title or brand style code (sellers also: style group code, SKU code; admins: seller name). */
  @TextField('Search text', 100, { optional: true })
  search?: string;

  /** Admins only: one seller's products. Ignored for sellers, who only ever see their own. */
  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  /** Default 20, at most 100. */
  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
