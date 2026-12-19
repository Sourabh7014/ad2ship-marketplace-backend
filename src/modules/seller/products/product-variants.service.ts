import { Injectable } from '@nestjs/common';
import { CatalogProduct, CatalogStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { CATALOG_STATUS_LABEL, listToText } from '@/common/messages/labels';
import { SellerActor } from '../seller-access';
import { TaxonomyService } from '../taxonomy/taxonomy.service';
import {
  BARCODE_REGEX,
  DRAFT_STATUSES,
  sizeKey,
  variantCode,
} from './catalog-rules';
import { AddVariantsDto, UpdateVariantDto } from './dto/variant.dto';
import { ProductsService } from './products.service';

/** Sizes can be added to drafts and to active products. */
const ADD_SIZE_STATUSES: CatalogStatus[] = [
  ...DRAFT_STATUSES,
  CatalogStatus.ACTIVE,
];

const variantOrder = [
  { sizeSortOrder: 'asc' },
  { createdAt: 'asc' },
] satisfies Prisma.ProductVariantOrderByWithRelationInput[];

/**
 * Sizes of a product (one variant = one size). A size must come from the size groups of the
 * product's article type (and gender), appears once per product, and gets a platform SKU
 * (variant_code) such as "AD2-8F3A1C9B0D2E-M".
 */
@Injectable()
export class ProductVariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly taxonomy: TaxonomyService,
  ) {}

  async add(actor: SellerActor, productId: string, dto: AddVariantsDto) {
    const product = await this.products.ownProduct(actor.sellerId, productId);
    this.assertStatus(product, ADD_SIZE_STATUSES);

    const barcode = dto.barcode ? this.checkBarcode(dto.barcode) : null;
    if (barcode && dto.sizes.length !== 1)
      throw new AppError('BARCODE_ONE_SIZE', { field: 'barcode' });

    const options = await this.taxonomy.getCategorySizeOptions(
      product.categoryId,
      product.gender,
    );
    if (!options.length)
      throw new AppError('NO_SIZES_FOR_CATEGORY', { field: 'sizes' });

    // "uk 8", "UK-8" and the size code all find the same size.
    const lookup = new Map<string, (typeof options)[number]>();
    for (const o of options) {
      for (const key of [sizeKey(o.name), sizeKey(o.code)])
        if (!lookup.has(key)) lookup.set(key, o);
    }
    const picked: (typeof options)[number][] = [];
    const unknown: string[] = [];
    for (const input of dto.sizes) {
      const option = lookup.get(sizeKey(input));
      if (!option) unknown.push(input);
      else if (picked.includes(option))
        throw new AppError('SIZE_REPEATED', {
          params: { size: option.name },
          field: 'sizes',
        });
      else picked.push(option);
    }
    if (unknown.length)
      throw new AppError('SIZE_NOT_IN_CATEGORY', {
        params: { sizes: listToText(unknown) },
        field: 'sizes',
      });

    const existing = await this.prisma.productVariant.findMany({
      where: { catalogProductId: productId },
      select: { size: true, barcode: true },
    });
    const taken = picked.filter((o) => existing.some((e) => e.size === o.name));
    if (taken.length)
      throw new AppError('VARIANT_SIZE_EXISTS', {
        params: { sizes: listToText(taken.map((o) => o.name)) },
        field: 'sizes',
      });
    if (barcode && existing.some((e) => e.barcode === barcode))
      throw new AppError('BARCODE_IN_USE', { field: 'barcode' });

    await this.prisma.productVariant.createMany({
      data: picked.map((o) => ({
        catalogProductId: productId,
        variantCode: variantCode(product.id, o.code),
        size: o.name,
        sizeSortOrder: o.sortOrder,
        barcode,
      })),
    });
    return {
      count: picked.length,
      variants: await this.prisma.productVariant.findMany({
        where: { catalogProductId: productId },
        orderBy: variantOrder,
      }),
    };
  }

  async update(
    actor: SellerActor,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ) {
    const product = await this.products.ownProduct(actor.sellerId, productId);
    if (product.catalogStatus === CatalogStatus.ARCHIVED)
      this.assertStatus(product, []);
    const variant = await this.findVariant(productId, variantId);

    const data: Prisma.ProductVariantUpdateInput = {};
    if (dto.barcode !== undefined) {
      const barcode = dto.barcode ? this.checkBarcode(dto.barcode) : null;
      if (barcode) {
        const clash = await this.prisma.productVariant.count({
          where: {
            catalogProductId: productId,
            barcode,
            id: { not: variant.id },
          },
        });
        if (clash) throw new AppError('BARCODE_IN_USE', { field: 'barcode' });
      }
      data.barcode = barcode;
    }
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.sizeSortOrder !== undefined) data.sizeSortOrder = dto.sizeSortOrder;

    // An active product keeps at least one size that is on.
    if (
      dto.isActive === false &&
      variant.isActive &&
      product.catalogStatus === CatalogStatus.ACTIVE
    ) {
      const othersOn = await this.prisma.productVariant.count({
        where: {
          catalogProductId: productId,
          isActive: true,
          id: { not: variant.id },
        },
      });
      if (!othersOn) throw new AppError('PRODUCT_NEEDS_SIZE');
    }

    return this.prisma.productVariant.update({
      where: { id: variant.id },
      data,
    });
  }

  /**
   * Only while the product is a draft, and only while the size has no stock history or orders
   * (the movement ledger is append-only). Otherwise turn it off with isActive = false.
   */
  async remove(actor: SellerActor, productId: string, variantId: string) {
    const product = await this.products.ownProduct(actor.sellerId, productId);
    if (!DRAFT_STATUSES.includes(product.catalogStatus))
      throw new AppError('VARIANT_DELETE_NOT_ALLOWED');
    const variant = await this.findVariant(productId, variantId);

    const [movements, orders] = await Promise.all([
      this.prisma.inventoryMovement.count({
        where: {
          inventoryBalance: { sellerListing: { productVariantId: variant.id } },
        },
      }),
      this.prisma.orderItem.count({ where: { productVariantId: variant.id } }),
    ]);
    if (movements || orders) throw new AppError('VARIANT_HAS_STOCK_HISTORY');

    // Draft listings on this size (and their empty stock rows) go with it.
    await this.prisma.productVariant.delete({ where: { id: variant.id } });
    return { id: variant.id };
  }

  private async findVariant(productId: string, variantId: string) {
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, catalogProductId: productId },
    });
    if (!variant) throw new AppError('VARIANT_NOT_FOUND');
    return variant;
  }

  private assertStatus(
    product: Pick<CatalogProduct, 'catalogStatus'>,
    allowed: CatalogStatus[],
  ) {
    if (!allowed.includes(product.catalogStatus))
      throw new AppError('PRODUCT_STATUS_NOT_ALLOWED', {
        params: { status: CATALOG_STATUS_LABEL[product.catalogStatus] },
      });
  }

  private checkBarcode(raw: string): string {
    const barcode = raw.replace(/\s+/g, '');
    if (!BARCODE_REGEX.test(barcode))
      throw new AppError('BARCODE_INVALID', { field: 'barcode' });
    return barcode;
  }
}
