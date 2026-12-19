import { Injectable } from '@nestjs/common';
import {
  CatalogProduct,
  CatalogStatus,
  ListingStatus,
  MediaType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { CATALOG_STATUS_LABEL, listToText } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { CatalogAccessService } from '../catalog-access/catalog-access.service';
import { SellerActor } from '../seller-access';
import { TaxonomyService } from '../taxonomy/taxonomy.service';
import {
  AttributeCheck,
  DRAFT_STATUSES,
  HSN_REGEX,
  attributesObject,
  checkAttributes,
  liveBlockers,
  retiredSku,
} from './catalog-rules';
import {
  CatalogSearchQueryDto,
  CreateProductDto,
  ProductListQueryDto,
  ProductStatus,
  UpdateProductDto,
} from './dto/product.dto';
import { SizeChartsService } from './size-charts.service';

const listInclude = {
  brand: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  media: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1 },
  _count: { select: { variants: true } },
} satisfies Prisma.CatalogProductInclude;

type ProductListRow = Prisma.CatalogProductGetPayload<{
  include: typeof listInclude;
}>;

const detailInclude = (sellerId: string) =>
  ({
    brand: { select: { id: true, name: true } },
    category: { select: { id: true, name: true } },
    sizeChart: {
      include: {
        category: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
      },
    },
    media: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
    variants: {
      orderBy: [{ sizeSortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        listings: {
          where: { sellerId, deletedAt: null },
          include: { inventory: true },
        },
      },
    },
    _count: { select: { variants: true } },
  }) satisfies Prisma.CatalogProductInclude;

const searchInclude = (sellerId: string) =>
  ({
    ...listInclude,
    variants: {
      where: { isActive: true },
      orderBy: [{ sizeSortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        listings: {
          where: { sellerId, deletedAt: null },
          select: { id: true, listingStatus: true },
        },
      },
    },
  }) satisfies Prisma.CatalogProductInclude;

type ProductSearchRow = Prisma.CatalogProductGetPayload<{
  include: ReturnType<typeof searchInclude>;
}>;

/**
 * Products (styles: one design in one colour). As in Shopify, the seller does everything: creates
 * a draft in an approved brand and article type, adds sizes and images, makes it ACTIVE, edits
 * it at any time, moves it back to DRAFT and deletes it. Admins only approve brands and
 * categories for the seller; they do not check products.
 * Returns rows / plain objects; the controller shapes them with ./products.resource.ts.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CatalogAccessService,
    private readonly taxonomy: TaxonomyService,
    private readonly sizeCharts: SizeChartsService,
  ) {}

  // ------------------------------------------------------------------- read

  list(sellerId: string, query: ProductListQueryDto) {
    const where: Prisma.CatalogProductWhereInput = {
      createdBySellerId: sellerId,
      deletedAt: null,
      catalogStatus:
        query.status === 'ACTIVE'
          ? CatalogStatus.ACTIVE
          : query.status === 'DRAFT'
            ? { in: DRAFT_STATUSES }
            : undefined,
      categoryId: query.categoryId,
      brandId: query.brandId,
      gender: query.gender,
    };
    if (query.search) {
      const q = query.search;
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { brandStyleCode: { contains: q, mode: 'insensitive' } },
        { styleGroupCode: { equals: q, mode: 'insensitive' } },
        { variants: { some: { variantCode: q.toUpperCase() } } },
      ];
    }
    return paginate<ProductListRow>(
      this.prisma.catalogProduct,
      { where, include: listInclude, orderBy: [{ updatedAt: 'desc' }] },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /**
   * Own product (any state), or another seller's ACTIVE product — needed to list on it.
   * Each variant carries this seller's listing (with stock) as `myListing`.
   */
  async detail(sellerId: string, id: string) {
    const product = await this.prisma.catalogProduct.findFirst({
      where: {
        id,
        deletedAt: null,
        OR: [
          { createdBySellerId: sellerId },
          { catalogStatus: CatalogStatus.ACTIVE },
        ],
      },
      include: detailInclude(sellerId),
    });
    if (!product) throw new AppError('PRODUCT_NOT_FOUND');
    const isMine = product.createdBySellerId === sellerId;
    return {
      ...product,
      isMine,
      // Other sellers see only the sizes they could list.
      variants: product.variants
        .filter((v) => isMine || v.isActive)
        .map(({ listings, ...v }) => ({
          ...v,
          myListing: listings[0] ?? null,
        })),
    };
  }

  /**
   * Live products from every seller, to put a listing on an existing product instead of creating
   * a duplicate. `canSell` says whether this seller is approved for its brand and article type.
   */
  async search(sellerId: string, query: CatalogSearchQueryDto) {
    const q = query.q.trim();
    const where: Prisma.CatalogProductWhereInput = {
      catalogStatus: CatalogStatus.ACTIVE,
      deletedAt: null,
      brandId: query.brandId,
      categoryId: query.categoryId,
      gender: query.gender,
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { brand: { name: { contains: q, mode: 'insensitive' } } },
        { brandStyleCode: { equals: q, mode: 'insensitive' } },
        {
          variants: {
            some: { OR: [{ barcode: q }, { variantCode: q.toUpperCase() }] },
          },
        },
      ],
    };
    const [page, brandIds, categoryIds] = await Promise.all([
      paginate<ProductSearchRow>(
        this.prisma.catalogProduct,
        {
          where,
          include: searchInclude(sellerId),
          orderBy: [{ updatedAt: 'desc' }],
        },
        { page: query.page, per_page: query.limit ?? 20 },
      ),
      this.access.sellableBrandIds(sellerId),
      this.access.allowedArticleTypeIds(sellerId),
    ]);
    const data = page.data.map((p) => {
      const brandOk = brandIds.has(p.brandId);
      const categoryOk = categoryIds.has(p.categoryId);
      return {
        ...p,
        isMine: p.createdBySellerId === sellerId,
        canSell: brandOk && categoryOk,
        cannotSellReason: !brandOk
          ? 'BRAND_NOT_APPROVED'
          : !categoryOk
            ? 'CATEGORY_NOT_APPROVED'
            : null,
        variants: p.variants.map(({ listings, ...v }) => ({
          ...v,
          myListingId: listings[0]?.id ?? null,
          myListingStatus: listings[0]?.listingStatus ?? null,
        })),
      };
    });
    return { data, meta: page.meta };
  }

  // ------------------------------------------------------------------ write

  async create(actor: SellerActor, dto: CreateProductDto) {
    const { sellerId } = actor;
    const brand = await this.access.assertBrandSellable(sellerId, dto.brandId);
    const category = await this.access.assertCategorySellable(
      sellerId,
      dto.categoryId,
    );
    const hsnCode = this.resolveHsn(dto.hsnCode, category.defaultHsnCode);
    const attributes = await this.cleanAttributes(
      category.id,
      dto.attributes ?? {},
    );
    if (dto.sizeChartId)
      await this.sizeCharts.assertUsable(
        sellerId,
        dto.sizeChartId,
        category.id,
        brand.id,
      );
    if (dto.styleGroupCode)
      await this.assertStyleGroup(
        sellerId,
        dto.styleGroupCode,
        brand.id,
        category.id,
      );

    const product = await this.prisma.catalogProduct.create({
      data: {
        brandId: brand.id,
        categoryId: category.id,
        createdBySellerId: sellerId,
        styleGroupCode: dto.styleGroupCode ?? null,
        brandStyleCode: dto.brandStyleCode ?? null,
        title: dto.title,
        description: dto.description ?? null,
        gender: dto.gender,
        baseColour: dto.baseColour,
        hsnCode,
        countryOfOrigin: dto.countryOfOrigin ?? 'IN',
        manufacturerDetails: dto.manufacturerDetails,
        packerDetails: dto.packerDetails ?? null,
        importerDetails: dto.importerDetails ?? null,
        attributes: attributes as Prisma.InputJsonValue,
        sizeChartId: dto.sizeChartId ?? null,
        isReturnable: dto.isReturnable ?? null,
        isExchangeable: dto.isExchangeable ?? null,
        returnWindowDays: dto.returnWindowDays ?? null,
        packageWeightGrams: dto.packageWeightGrams ?? null,
        packageLengthCm: dto.packageLengthCm ?? null,
        packageBreadthCm: dto.packageBreadthCm ?? null,
        packageHeightCm: dto.packageHeightCm ?? null,
        catalogStatus: CatalogStatus.DRAFT,
      },
    });
    return this.detail(sellerId, product.id);
  }

  /**
   * In any state, also while ACTIVE (as in Shopify; the product stays live). An active product
   * must stay complete, so its mandatory details cannot be emptied. Changing the article type or
   * gender needs the sizes removed first.
   */
  async update(actor: SellerActor, id: string, dto: UpdateProductDto) {
    const { sellerId } = actor;
    const product = await this.ownProduct(sellerId, id);
    this.assertEditable(product);
    const live = product.catalogStatus === CatalogStatus.ACTIVE;

    const brandId = dto.brandId ?? product.brandId;
    const categoryId = dto.categoryId ?? product.categoryId;
    const gender = dto.gender ?? product.gender;
    const brandChanged = brandId !== product.brandId;
    const categoryChanged = categoryId !== product.categoryId;

    if (brandChanged) await this.access.assertBrandSellable(sellerId, brandId);
    if (categoryChanged)
      await this.access.assertCategorySellable(sellerId, categoryId);
    if (categoryChanged || gender !== product.gender) {
      const sizes = await this.prisma.productVariant.count({
        where: { catalogProductId: id },
      });
      if (sizes)
        throw new AppError('PRODUCT_HAS_SIZES', { field: 'categoryId' });
    }

    const data: Prisma.CatalogProductUncheckedUpdateManyInput = {
      brandId,
      categoryId,
      gender,
    };
    // Required columns: null means "not sent".
    if (dto.title != null) data.title = dto.title;
    if (dto.baseColour != null) data.baseColour = dto.baseColour;
    if (dto.manufacturerDetails != null)
      data.manufacturerDetails = dto.manufacturerDetails;
    if (dto.countryOfOrigin != null) data.countryOfOrigin = dto.countryOfOrigin;
    if (dto.hsnCode != null) data.hsnCode = this.resolveHsn(dto.hsnCode, null);
    // Optional columns: null clears.
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.brandStyleCode !== undefined)
      data.brandStyleCode = dto.brandStyleCode;
    if (dto.packerDetails !== undefined) data.packerDetails = dto.packerDetails;
    if (dto.importerDetails !== undefined)
      data.importerDetails = dto.importerDetails;
    if (dto.isReturnable !== undefined) data.isReturnable = dto.isReturnable;
    if (dto.isExchangeable !== undefined)
      data.isExchangeable = dto.isExchangeable;
    if (dto.returnWindowDays !== undefined)
      data.returnWindowDays = dto.returnWindowDays;
    if (dto.packageWeightGrams !== undefined)
      data.packageWeightGrams = dto.packageWeightGrams;
    if (dto.packageLengthCm !== undefined)
      data.packageLengthCm = dto.packageLengthCm;
    if (dto.packageBreadthCm !== undefined)
      data.packageBreadthCm = dto.packageBreadthCm;
    if (dto.packageHeightCm !== undefined)
      data.packageHeightCm = dto.packageHeightCm;

    if (dto.attributes !== undefined || categoryChanged) {
      data.attributes = (await this.cleanAttributes(
        categoryId,
        dto.attributes ?? attributesObject(product.attributes),
        live,
      )) as Prisma.InputJsonValue;
    }

    const sizeChartId =
      dto.sizeChartId === undefined ? product.sizeChartId : dto.sizeChartId;
    if (
      sizeChartId &&
      (dto.sizeChartId !== undefined || brandChanged || categoryChanged)
    )
      await this.sizeCharts.assertUsable(
        sellerId,
        sizeChartId,
        categoryId,
        brandId,
      );
    if (dto.sizeChartId !== undefined) data.sizeChartId = dto.sizeChartId;

    const styleGroupCode =
      dto.styleGroupCode === undefined
        ? product.styleGroupCode
        : dto.styleGroupCode;
    if (
      styleGroupCode &&
      (dto.styleGroupCode !== undefined || brandChanged || categoryChanged)
    )
      await this.assertStyleGroup(
        sellerId,
        styleGroupCode,
        brandId,
        categoryId,
        id,
      );
    if (dto.styleGroupCode !== undefined)
      data.styleGroupCode = dto.styleGroupCode;

    // Atomic: fails if the status changed meanwhile (the checks above depend on it).
    const { count } = await this.prisma.catalogProduct.updateMany({
      where: { id, deletedAt: null, catalogStatus: product.catalogStatus },
      data,
    });
    if (!count) throw new AppError('STATUS_CHANGED');
    return this.detail(sellerId, id);
  }

  /**
   * Soft delete, in any state. Every listing on it is archived too — on an active product that
   * includes other sellers' listings. Not while units are reserved for open orders.
   */
  async remove(actor: SellerActor, id: string) {
    await this.ownProduct(actor.sellerId, id);

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.catalogProduct.updateMany({
        where: {
          id,
          deletedAt: null,
          variants: {
            none: {
              listings: {
                some: {
                  deletedAt: null,
                  inventory: { some: { reserved: { gt: 0 } } },
                },
              },
            },
          },
        },
        data: { deletedAt: now },
      });
      if (!count) {
        const reserved = await tx.inventoryBalance.count({
          where: {
            reserved: { gt: 0 },
            sellerListing: {
              deletedAt: null,
              productVariant: { catalogProductId: id },
            },
          },
        });
        throw new AppError(
          reserved ? 'PRODUCT_HAS_RESERVED_STOCK' : 'PRODUCT_NOT_FOUND',
        );
      }
      const listings = await tx.sellerListing.findMany({
        where: { deletedAt: null, productVariant: { catalogProductId: id } },
        select: { id: true, sellerSku: true },
      });
      for (const l of listings) {
        await tx.sellerListing.update({
          where: { id: l.id },
          data: {
            deletedAt: now,
            listingStatus: ListingStatus.ARCHIVED,
            sellerSku: retiredSku(l.sellerSku, l.id),
          },
        });
      }
    });
    return { id };
  }

  /**
   * DRAFT ↔ ACTIVE, by the seller alone (no admin check). Becoming ACTIVE needs at least one
   * image, one size that is on and every mandatory product detail, and the brand and article type
   * must still be approved for the seller. A draft is hidden from buyers and its listings cannot
   * go live. Asking for the status the product already has changes nothing.
   */
  async setStatus(actor: SellerActor, id: string, status: ProductStatus) {
    const { sellerId } = actor;
    const product = await this.ownProduct(sellerId, id);
    if (product.catalogStatus === CatalogStatus.ARCHIVED)
      throw new AppError('PRODUCT_STATUS_NOT_ALLOWED', {
        params: { status: CATALOG_STATUS_LABEL[product.catalogStatus] },
      });

    const target = CatalogStatus[status];
    if (product.catalogStatus !== target) {
      if (target === CatalogStatus.ACTIVE)
        await this.assertCanGoLive(sellerId, product);
      const count = await this.moveStatus(this.prisma, product, target);
      if (!count) throw new AppError('STATUS_CHANGED');
    }
    return {
      message: successText(
        status === 'ACTIVE' ? 'PRODUCT_ACTIVATED' : 'PRODUCT_DRAFTED',
      ),
      data: await this.detail(sellerId, id),
    };
  }

  // ----------------------------------------------------- shared with media / sizes

  async ownProduct(sellerId: string, id: string): Promise<CatalogProduct> {
    const product = await this.prisma.catalogProduct.findFirst({
      where: { id, createdBySellerId: sellerId, deletedAt: null },
    });
    if (!product) throw new AppError('PRODUCT_NOT_FOUND');
    return product;
  }

  /** Drafts and active products can be changed; only ARCHIVED is locked. */
  assertEditable(product: Pick<CatalogProduct, 'catalogStatus'>) {
    if (product.catalogStatus === CatalogStatus.ARCHIVED)
      throw new AppError('PRODUCT_NOT_EDITABLE', {
        params: { status: CATALOG_STATUS_LABEL[product.catalogStatus] },
      });
  }

  /** Own product, or another seller's live one (images of live products are visible to listers). */
  async visibleProduct(sellerId: string, id: string): Promise<CatalogProduct> {
    const product = await this.prisma.catalogProduct.findFirst({
      where: {
        id,
        deletedAt: null,
        OR: [
          { createdBySellerId: sellerId },
          { catalogStatus: CatalogStatus.ACTIVE },
        ],
      },
    });
    if (!product) throw new AppError('PRODUCT_NOT_FOUND');
    return product;
  }

  /** Images, active sizes and mandatory details needed to be ACTIVE — also shown to admins. */
  async liveReadiness(
    product: Pick<CatalogProduct, 'id' | 'categoryId' | 'attributes'>,
  ): Promise<{ blockers: string[]; attributes: AttributeCheck }> {
    const [imageCount, activeSizeCount, defs] = await Promise.all([
      this.prisma.productMedia.count({
        where: { catalogProductId: product.id, mediaType: MediaType.IMAGE },
      }),
      this.prisma.productVariant.count({
        where: { catalogProductId: product.id, isActive: true },
      }),
      this.taxonomy.getCategoryAttributes(product.categoryId),
    ]);
    const attributes = checkAttributes(
      attributesObject(product.attributes),
      defs,
      true,
    );
    return {
      blockers: liveBlockers({ imageCount, activeSizeCount, attributes }),
      attributes,
    };
  }

  /**
   * Atomic status change: only from the status the caller checked, so two changes at once cannot
   * both win. Returns 1, or 0 when the status changed meanwhile. `db` may be a transaction.
   */
  async moveStatus(
    db: Pick<Prisma.TransactionClient, 'catalogProduct'>,
    product: Pick<CatalogProduct, 'id' | 'catalogStatus' | 'firstPublishedAt'>,
    target: CatalogStatus,
  ): Promise<number> {
    const { count } = await db.catalogProduct.updateMany({
      where: {
        id: product.id,
        deletedAt: null,
        catalogStatus: product.catalogStatus,
      },
      data: {
        catalogStatus: target,
        // Only the first time: coming back from draft is not a new arrival.
        ...(target === CatalogStatus.ACTIVE && !product.firstPublishedAt
          ? { firstPublishedAt: new Date() }
          : {}),
      },
    });
    return count;
  }

  /**
   * What making the product ACTIVE needs: brand and product type still approved for the seller,
   * then images, an active size and every mandatory detail (PRODUCT_INCOMPLETE with
   * `details.blockers`). Throws the first AppError.
   */
  async assertCanGoLive(sellerId: string, product: CatalogProduct) {
    await this.access.assertBrandSellable(sellerId, product.brandId);
    await this.access.assertCategorySellable(sellerId, product.categoryId);
    const readiness = await this.liveReadiness(product);
    if (readiness.blockers.length)
      throw new AppError('PRODUCT_INCOMPLETE', {
        params: { items: listToText(readiness.blockers) },
        errors: readiness.attributes.errors,
        details: { blockers: readiness.blockers },
      });
  }

  // ----------------------------------------------------------------- helpers

  private resolveHsn(
    input: string | undefined | null,
    fallback: string | null,
  ): string {
    const code = input || fallback;
    if (!code) throw new AppError('HSN_REQUIRED', { field: 'hsnCode' });
    if (!HSN_REGEX.test(code))
      throw new AppError('HSN_INVALID', { field: 'hsnCode' });
    return code;
  }

  /**
   * Values must fit the article type's attributes. Mandatory ones may still be empty in a draft,
   * not in an active product (`requireMandatory`).
   */
  private async cleanAttributes(
    categoryId: string,
    input: Record<string, unknown>,
    requireMandatory = false,
  ) {
    const defs = await this.taxonomy.getCategoryAttributes(categoryId);
    const check = checkAttributes(input, defs, requireMandatory);
    if (check.errors.length)
      throw new AppError('ATTRIBUTES_INVALID', { errors: check.errors });
    return check.value;
  }

  /**
   * A style group links the colours of one design: it must not reach into another seller's
   * products, and all its products share brand and article type.
   */
  private async assertStyleGroup(
    sellerId: string,
    code: string,
    brandId: string,
    categoryId: string,
    excludeProductId?: string,
  ) {
    const others = await this.prisma.catalogProduct.findMany({
      where: {
        styleGroupCode: code,
        deletedAt: null,
        ...(excludeProductId ? { id: { not: excludeProductId } } : {}),
      },
      select: { createdBySellerId: true, brandId: true, categoryId: true },
      take: 100,
    });
    if (others.some((o) => o.createdBySellerId !== sellerId))
      throw new AppError('STYLE_GROUP_TAKEN', { field: 'styleGroupCode' });
    if (
      others.some((o) => o.brandId !== brandId || o.categoryId !== categoryId)
    )
      throw new AppError('STYLE_GROUP_MISMATCH', { field: 'styleGroupCode' });
  }
}
