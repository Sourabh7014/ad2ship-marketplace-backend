import { ApiPropertyOptional } from '@nestjs/swagger';
import { Gender } from '@prisma/client';
import { Matches } from 'class-validator';
import {
  BooleanField,
  ChoiceField,
  CodeField,
  DecimalField,
  EnumField,
  IdField,
  IdListField,
  IntField,
  NestedField,
  ObjectField,
  TextField,
} from '@/common/validation/fields';
import { COUNTRY_CODE_REGEX, STYLE_GROUP_REGEX } from '../catalog-rules';

const STYLE_GROUP_MESSAGE =
  'Style group code can use letters, digits, - and _ only (up to 60 characters).';
const COUNTRY_MESSAGE =
  'Country of origin must be a 2-letter country code, for example IN.';

/**
 * A new product = one design in ONE colour (a style). Its sizes are added afterwards
 * (POST products/:id/variants), then images, then POST products/:id/status makes it active.
 */
export class CreateProductDto {
  /** A brand from GET /seller/brands with canSell = true. */
  @IdField('Brand')
  brandId!: string;

  /** An article type from GET /seller/categories/allowed. */
  @IdField('Product type')
  categoryId!: string;

  @TextField('Title', 250, { min: 3 })
  title!: string;

  @EnumField(Gender, 'Gender')
  gender!: Gender;

  @TextField('Colour', 40)
  baseColour!: string;

  /** 4, 6 or 8 digits. Left empty → the product type's default HSN, when it has one. */
  @CodeField('HSN code', 8, { optional: true })
  hsnCode?: string;

  /** Legal Metrology: name and address of the manufacturer. */
  @TextField('Manufacturer details', 1000)
  manufacturerDetails!: string;

  /** `{ "fabric": "Cotton", "occasion": ["Casual"] }` — fields from GET /seller/taxonomy/categories/:id/attributes. */
  @ObjectField('Product details', { optional: true })
  attributes?: Record<string, unknown>;

  @TextField('Description', 5000, { optional: true })
  description?: string;

  @IdField('Size chart', { optional: true })
  sizeChartId?: string;

  /** Shared by the other colours of this design ("More colours"). */
  @CodeField('Style group code', 60, { optional: true })
  @ApiPropertyOptional({ pattern: STYLE_GROUP_REGEX.source })
  @Matches(STYLE_GROUP_REGEX, { message: STYLE_GROUP_MESSAGE })
  styleGroupCode?: string;

  /** The brand's own article number. */
  @TextField('Brand style code', 100, { optional: true })
  brandStyleCode?: string;

  @CodeField('Country of origin', 2, { optional: true })
  @ApiPropertyOptional({ pattern: COUNTRY_CODE_REGEX.source })
  @Matches(COUNTRY_CODE_REGEX, { message: COUNTRY_MESSAGE })
  countryOfOrigin?: string;

  @TextField('Packer details', 1000, { optional: true })
  packerDetails?: string;

  @TextField('Importer details', 1000, { optional: true })
  importerDetails?: string;

  /** Leave empty to use the product type's return rules. */
  @BooleanField('Returnable', { optional: true })
  isReturnable?: boolean;

  @BooleanField('Exchangeable', { optional: true })
  isExchangeable?: boolean;

  @IntField('Return window (days)', { optional: true, min: 0, max: 90 })
  returnWindowDays?: number;

  @IntField('Package weight (grams)', { optional: true, min: 1, max: 100000 })
  packageWeightGrams?: number;

  @DecimalField('Package length (cm)', {
    optional: true,
    min: 0.1,
    max: 99999.9,
    decimals: 1,
  })
  packageLengthCm?: number;

  @DecimalField('Package breadth (cm)', {
    optional: true,
    min: 0.1,
    max: 99999.9,
    decimals: 1,
  })
  packageBreadthCm?: number;

  @DecimalField('Package height (cm)', {
    optional: true,
    min: 0.1,
    max: 99999.9,
    decimals: 1,
  })
  packageHeightCm?: number;
}

/**
 * Edit a draft or a product that needs changes. Send only what changes; `null` clears an
 * optional value (description, size chart, style group, return rules, package size…).
 */
export class UpdateProductDto {
  @IdField('Brand', { optional: true })
  brandId?: string;

  @IdField('Product type', { optional: true })
  categoryId?: string;

  @TextField('Title', 250, { optional: true, min: 3 })
  title?: string;

  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender;

  @TextField('Colour', 40, { optional: true })
  baseColour?: string;

  @CodeField('HSN code', 8, { optional: true })
  hsnCode?: string;

  @TextField('Manufacturer details', 1000, { optional: true })
  manufacturerDetails?: string;

  /** Replaces all product details. */
  @ObjectField('Product details', { optional: true })
  attributes?: Record<string, unknown>;

  @TextField('Description', 5000, { optional: true })
  description?: string | null;

  @IdField('Size chart', { optional: true, nullable: true })
  sizeChartId?: string | null;

  @CodeField('Style group code', 60, { optional: true })
  @ApiPropertyOptional({ pattern: STYLE_GROUP_REGEX.source })
  @Matches(STYLE_GROUP_REGEX, { message: STYLE_GROUP_MESSAGE })
  styleGroupCode?: string | null;

  @TextField('Brand style code', 100, { optional: true })
  brandStyleCode?: string | null;

  @CodeField('Country of origin', 2, { optional: true })
  @ApiPropertyOptional({ pattern: COUNTRY_CODE_REGEX.source })
  @Matches(COUNTRY_CODE_REGEX, { message: COUNTRY_MESSAGE })
  countryOfOrigin?: string;

  @TextField('Packer details', 1000, { optional: true })
  packerDetails?: string | null;

  @TextField('Importer details', 1000, { optional: true })
  importerDetails?: string | null;

  @BooleanField('Returnable', { optional: true })
  isReturnable?: boolean | null;

  @BooleanField('Exchangeable', { optional: true })
  isExchangeable?: boolean | null;

  @IntField('Return window (days)', {
    optional: true,
    nullable: true,
    min: 0,
    max: 90,
  })
  returnWindowDays?: number | null;

  @IntField('Package weight (grams)', {
    optional: true,
    nullable: true,
    min: 1,
    max: 100000,
  })
  packageWeightGrams?: number | null;

  @DecimalField('Package length (cm)', {
    optional: true,
    nullable: true,
    min: 0.1,
    max: 99999.9,
    decimals: 1,
  })
  packageLengthCm?: number | null;

  @DecimalField('Package breadth (cm)', {
    optional: true,
    nullable: true,
    min: 0.1,
    max: 99999.9,
    decimals: 1,
  })
  packageBreadthCm?: number | null;

  @DecimalField('Package height (cm)', {
    optional: true,
    nullable: true,
    min: 0.1,
    max: 99999.9,
    decimals: 1,
  })
  packageHeightCm?: number | null;
}

/** The two states a seller switches between, as in Shopify. */
export const PRODUCT_STATUSES = ['DRAFT', 'ACTIVE'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** { status: "DRAFT" | "ACTIVE" } */
export class ProductStatusDto {
  @ChoiceField(PRODUCT_STATUSES, 'Status')
  status!: ProductStatus;
}

/** ?status &categoryId &brandId &gender &search &page &limit */
export class ProductListQueryDto {
  @ChoiceField(PRODUCT_STATUSES, 'Status', { optional: true })
  status?: ProductStatus;

  @IdField('Product type', { optional: true })
  categoryId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender;

  /** Title, brand style code, style group code or SKU code. */
  @TextField('Search text', 100, { optional: true })
  search?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** The list filters of GET products/groups, without paging. */
export class ProductFilterDto {
  @ChoiceField(PRODUCT_STATUSES, 'Status', { optional: true })
  status?: ProductStatus;

  @IdField('Product type', { optional: true })
  categoryId?: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender;

  /** Title, brand style code, style group code or SKU code. */
  @TextField('Search text', 100, { optional: true })
  search?: string;
}

/** SELECTED = the products sent in productIds; FILTER = every product of yours the filter matches. */
export const BULK_PUBLISH_SCOPES = ['SELECTED', 'FILTER'] as const;
export type BulkPublishScope = (typeof BULK_PUBLISH_SCOPES)[number];

/** Most products one SELECTED request takes. */
export const BULK_PUBLISH_MAX_SELECTED = 100;
/** Most products one FILTER request publishes; a filter matching more is refused, not cut short. */
export const BULK_PUBLISH_MAX_FILTER = 200;

/**
 * POST products/bulk-publish. Your products come from your login: a sellerId in the body is
 * ignored. Each product goes live with the same checks as POST products/:id/status, then each of
 * your draft / paused listings on it with the checks of POST listings/:id/status.
 */
export class BulkPublishDto {
  @ChoiceField(BULK_PUBLISH_SCOPES, 'Scope')
  scope!: BulkPublishScope;

  /** SELECTED: product (colour) ids — every colour of each selected group, as the list showed it. */
  @IdListField('Products', 'product', BULK_PUBLISH_MAX_SELECTED, {
    optional: true,
  })
  productIds?: string[];

  /** FILTER: the filter the list used. Left out = all your products. */
  @NestedField(() => ProductFilterDto, 'Filter', { optional: true })
  filter?: ProductFilterDto;

  /**
   * FILTER (required): the number of product groups the list showed for this filter. When the
   * filter matches a different number now, nothing is published (409 BULK_SCOPE_CHANGED).
   */
  @IntField('Expected group count', { optional: true, min: 0 })
  expectedGroupCount?: number;

  /** Also make your draft and paused listings on these products live. Default true. */
  @BooleanField('Include listings', { optional: true })
  includeListings?: boolean;
}

/** ?q &brandId &categoryId &gender &page &limit */
export class CatalogSearchQueryDto {
  /** Title, brand name, brand style code, barcode or SKU code. */
  @TextField('Search text', 100, { min: 2 })
  q!: string;

  @IdField('Brand', { optional: true })
  brandId?: string;

  @IdField('Product type', { optional: true })
  categoryId?: string;

  @EnumField(Gender, 'Gender', { optional: true })
  gender?: Gender;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}
