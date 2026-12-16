/// <reference types="jest" />

import {
  ApprovalStatus,
  AttributeInputType,
  CatalogStatus,
  CategoryLevel,
  InventoryMovementType,
  ListingStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import type { PrismaService } from '@/database/prisma.service';
import type { KycFileStorageService } from '@/common/storage/kyc-file-storage.service';
import { CatalogAccessService } from './catalog-access/catalog-access.service';
import { InventoryService } from './inventory/inventory.service';
import { ListingsService } from './listings/listings.service';
import { ProductVariantsService } from './products/product-variants.service';
import { ProductsService } from './products/products.service';
import type { SizeChartsService } from './products/size-charts.service';
import type { TaxonomyService } from './taxonomy/taxonomy.service';

/** Fixed UUIDs for fixtures: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const SELLER_ID = uid(1);
const actor = { sellerId: SELLER_ID, userId: uid(2) };
const PRODUCT_ID = '0193f2a4-5b6c-7d8e-9f01-23456789abcd';
const BRAND_ID = uid(20);
const CATEGORY_ID = uid(30);

// Jest mocks stand in for Prisma; services only see the calls they make.
/* eslint-disable @typescript-eslint/no-explicit-any */
const asPrisma = (db: object) => db as unknown as PrismaService;
const withTx = (db: Record<string, any>) => {
  db.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(db));
  return db;
};

const productRow = (over: Record<string, unknown> = {}) => ({
  id: PRODUCT_ID,
  brandId: BRAND_ID,
  categoryId: CATEGORY_ID,
  createdBySellerId: SELLER_ID,
  gender: 'MEN',
  catalogStatus: CatalogStatus.DRAFT,
  attributes: {},
  deletedAt: null,
  ...over,
});

// --------------------------------------------------------------- sizes

describe('sizes (POST products/:id/variants)', () => {
  const sizeOptions = [
    { name: 'S', code: 'S', sortOrder: 0 },
    { name: 'M', code: 'M', sortOrder: 1 },
    { name: 'UK 8', code: 'UK-8', sortOrder: 2 },
  ];

  function setup(product = productRow(), existing: object[] = []) {
    const db = {
      productVariant: {
        findMany: jest.fn().mockResolvedValue(existing),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const products = {
      ownProduct: jest.fn().mockResolvedValue(product),
    } as unknown as ProductsService;
    const taxonomy = {
      getCategorySizeOptions: jest.fn().mockResolvedValue(sizeOptions),
    } as unknown as TaxonomyService;
    return {
      db,
      taxonomy,
      service: new ProductVariantsService(asPrisma(db), products, taxonomy),
    };
  }

  it('takes sizes from the article type, in any spelling, and builds short SKU codes', async () => {
    const { db, taxonomy, service } = setup();
    await service.add(actor, PRODUCT_ID, { sizes: ['m', 'uk8'] });

    expect(taxonomy.getCategorySizeOptions).toHaveBeenCalledWith(
      CATEGORY_ID,
      'MEN',
    );
    expect(db.productVariant.createMany).toHaveBeenCalledWith({
      data: [
        {
          catalogProductId: PRODUCT_ID,
          variantCode: 'AD2-23456789ABCD-M',
          size: 'M',
          sizeSortOrder: 1,
          barcode: null,
        },
        {
          catalogProductId: PRODUCT_ID,
          variantCode: 'AD2-23456789ABCD-UK-8',
          size: 'UK 8',
          sizeSortOrder: 2,
          barcode: null,
        },
      ],
    });
  });

  it('rejects sizes that are not in the size group', async () => {
    const { db, service } = setup();
    await expect(
      service.add(actor, PRODUCT_ID, { sizes: ['M', '42'] }),
    ).rejects.toMatchObject({ code: 'SIZE_NOT_IN_CATEGORY' });
    expect(db.productVariant.createMany).not.toHaveBeenCalled();
  });

  it('allows each size once per product', async () => {
    await expect(
      setup().service.add(actor, PRODUCT_ID, { sizes: ['M', 'm'] }),
    ).rejects.toMatchObject({ code: 'SIZE_REPEATED' });
    await expect(
      setup(productRow(), [{ size: 'M', barcode: null }]).service.add(
        actor,
        PRODUCT_ID,
        { sizes: ['M'] },
      ),
    ).rejects.toMatchObject({ code: 'VARIANT_SIZE_EXISTS' });
  });

  it('takes a barcode only with a single size', async () => {
    await expect(
      setup().service.add(actor, PRODUCT_ID, {
        sizes: ['S', 'M'],
        barcode: '8901234567890',
      }),
    ).rejects.toMatchObject({ code: 'BARCODE_ONE_SIZE' });
  });

  it('can be added to an active product too', async () => {
    const { db, service } = setup(
      productRow({ catalogStatus: CatalogStatus.ACTIVE }),
    );
    await service.add(actor, PRODUCT_ID, { sizes: ['M'] });
    expect(db.productVariant.createMany).toHaveBeenCalled();
  });

  it('is locked once the product is archived', async () => {
    await expect(
      setup(productRow({ catalogStatus: CatalogStatus.ARCHIVED })).service.add(
        actor,
        PRODUCT_ID,
        { sizes: ['M'] },
      ),
    ).rejects.toMatchObject({ code: 'PRODUCT_STATUS_NOT_ALLOWED' });
  });
});

// -------------------------------------------- product status, edit, delete

describe('products like Shopify (no admin check)', () => {
  const fabric = {
    code: 'fabric',
    label: 'Fabric',
    inputType: AttributeInputType.SELECT,
    allowedValues: ['Cotton'],
    isMandatory: true,
  };

  function setup(product = productRow(), counts = { images: 0, sizes: 0 }) {
    const db = withTx({
      catalogProduct: {
        // 1st call: the seller's own product; later calls: the detail answered back.
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(product)
          .mockResolvedValue({ ...product, variants: [] }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productMedia: { count: jest.fn().mockResolvedValue(counts.images) },
      productVariant: { count: jest.fn().mockResolvedValue(counts.sizes) },
      sellerListing: { findMany: jest.fn().mockResolvedValue([]) },
      inventoryBalance: { count: jest.fn().mockResolvedValue(0) },
    });
    const access = {
      assertBrandSellable: jest.fn().mockResolvedValue({}),
      assertCategorySellable: jest.fn().mockResolvedValue({}),
    };
    const taxonomy = {
      getCategoryAttributes: jest.fn().mockResolvedValue([fabric]),
    } as unknown as TaxonomyService;
    const service = new ProductsService(
      asPrisma(db),
      access as unknown as CatalogAccessService,
      taxonomy,
      {} as SizeChartsService,
    );
    return { db, access, service };
  }

  it('lists every missing piece instead of making it active', async () => {
    const { db, service } = setup();
    await expect(
      service.setStatus(actor, PRODUCT_ID, 'ACTIVE'),
    ).rejects.toMatchObject({
      code: 'PRODUCT_INCOMPLETE',
      details: {
        blockers: [
          'at least one image',
          'at least one size',
          'product details (Fabric)',
        ],
      },
    });
    expect(db.catalogProduct.updateMany).not.toHaveBeenCalled();
  });

  it('makes a complete draft active at once, with no admin step', async () => {
    const { db, access, service } = setup(
      productRow({ attributes: { fabric: 'Cotton' } }),
      { images: 1, sizes: 1 },
    );
    const { message } = await service.setStatus(actor, PRODUCT_ID, 'ACTIVE');
    expect(access.assertBrandSellable).toHaveBeenCalledWith(
      SELLER_ID,
      BRAND_ID,
    );
    expect(db.catalogProduct.updateMany).toHaveBeenCalledWith({
      where: {
        id: PRODUCT_ID,
        deletedAt: null,
        catalogStatus: CatalogStatus.DRAFT,
      },
      data: {
        catalogStatus: CatalogStatus.ACTIVE,
        firstPublishedAt: expect.any(Date),
      },
    });
    expect(message).toBe('Product is active. Its listings can now go live.');
  });

  it('keeps the first publication date when a product goes live again', async () => {
    const { db, service } = setup(
      productRow({
        attributes: { fabric: 'Cotton' },
        firstPublishedAt: new Date('2026-10-01T00:00:00Z'),
      }),
      { images: 1, sizes: 1 },
    );
    await service.setStatus(actor, PRODUCT_ID, 'ACTIVE');
    expect(db.catalogProduct.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { catalogStatus: CatalogStatus.ACTIVE },
      }),
    );
  });

  it('moves an active product back to draft without any checks', async () => {
    const { db, access, service } = setup(
      productRow({ catalogStatus: CatalogStatus.ACTIVE }),
    );
    await service.setStatus(actor, PRODUCT_ID, 'DRAFT');
    expect(access.assertBrandSellable).not.toHaveBeenCalled();
    expect(db.catalogProduct.updateMany).toHaveBeenCalledWith({
      where: {
        id: PRODUCT_ID,
        deletedAt: null,
        catalogStatus: CatalogStatus.ACTIVE,
      },
      data: { catalogStatus: CatalogStatus.DRAFT },
    });
  });

  it('edits an active product, but its mandatory details cannot be emptied', async () => {
    const { db, service } = setup(
      productRow({
        catalogStatus: CatalogStatus.ACTIVE,
        attributes: { fabric: 'Cotton' },
      }),
    );
    await expect(
      service.update(actor, PRODUCT_ID, { attributes: {} }),
    ).rejects.toMatchObject({
      code: 'ATTRIBUTES_INVALID',
      errors: [{ field: 'attributes.fabric' }],
    });
    expect(db.catalogProduct.updateMany).not.toHaveBeenCalled();

    const ok = setup(
      productRow({
        catalogStatus: CatalogStatus.ACTIVE,
        attributes: { fabric: 'Cotton' },
      }),
    );
    await ok.service.update(actor, PRODUCT_ID, { title: 'Slim fit tee' });
    expect(ok.db.catalogProduct.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: PRODUCT_ID,
          deletedAt: null,
          catalogStatus: CatalogStatus.ACTIVE,
        },
        data: expect.objectContaining({ title: 'Slim fit tee' }),
      }),
    );
  });

  it('deletes an active product, but not while units are reserved for orders', async () => {
    const { db, service } = setup(
      productRow({ catalogStatus: CatalogStatus.ACTIVE }),
    );
    db.catalogProduct.updateMany.mockResolvedValue({ count: 0 });
    db.inventoryBalance.count.mockResolvedValue(2);
    await expect(service.remove(actor, PRODUCT_ID)).rejects.toMatchObject({
      code: 'PRODUCT_HAS_RESERVED_STOCK',
    });

    const ok = setup(productRow({ catalogStatus: CatalogStatus.ACTIVE }));
    await expect(ok.service.remove(actor, PRODUCT_ID)).resolves.toEqual({
      id: PRODUCT_ID,
    });
  });
});

// ------------------------------------------------------------ listings

describe('listings', () => {
  function setup(over: Record<string, any> = {}) {
    const db = withTx({
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: uid(50),
            size: 'M',
            isActive: true,
            catalogProductId: PRODUCT_ID,
            catalogProduct: productRow(),
          },
        ]),
        findUniqueOrThrow: jest.fn(),
      },
      sellerListing: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        create: jest.fn(({ data }: { data: object }) =>
          Promise.resolve({ id: uid(60), ...data }),
        ),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: uid(60) }),
      },
      seller: { findUnique: jest.fn() },
      ...over,
    });
    const access = {
      assertBrandSellable: jest.fn().mockResolvedValue({}),
      assertCategorySellable: jest.fn().mockResolvedValue({}),
    };
    return {
      db,
      access,
      service: new ListingsService(
        asPrisma(db),
        access as unknown as CatalogAccessService,
      ),
    };
  }

  const item = {
    productVariantId: uid(50),
    sellerSku: 'TEE-M',
    mrp: 999,
    sellingPrice: 499,
  };

  it('enforces 0 < selling price ≤ MRP before touching the database', async () => {
    const { db, service } = setup();
    await expect(
      service.create(actor, { ...item, sellingPrice: 1200 }),
    ).rejects.toMatchObject({
      code: 'PRICE_INVALID',
      errors: [{ field: 'sellingPrice' }],
    });
    expect(db.productVariant.findMany).not.toHaveBeenCalled();
  });

  it('names the row of a bulk request that is wrong', async () => {
    const { service } = setup();
    await expect(
      service.create(actor, {
        items: [
          item,
          { ...item, productVariantId: uid(51), sellerSku: 'TEE-M' },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'SELLER_SKU_REPEATED',
      errors: [{ field: 'items.1.sellerSku' }],
    });
  });

  it("cannot list on another seller's product before it is live", async () => {
    const { db, service } = setup();
    db.productVariant.findMany.mockResolvedValue([
      {
        id: uid(50),
        size: 'M',
        isActive: true,
        catalogProductId: PRODUCT_ID,
        catalogProduct: productRow({ createdBySellerId: uid(99) }),
      },
    ]);
    await expect(service.create(actor, item)).rejects.toMatchObject({
      code: 'PRODUCT_NOT_LISTABLE',
    });
  });

  it('checks brand approval for every listing', async () => {
    const { access, service } = setup();
    access.assertBrandSellable.mockRejectedValue(
      Object.assign(new Error('x'), { code: 'BRAND_NOT_APPROVED' }),
    );
    await expect(service.create(actor, item)).rejects.toMatchObject({
      code: 'BRAND_NOT_APPROVED',
    });
  });

  it('creates new listings as drafts', async () => {
    const { db, service } = setup();
    await service.create(actor, item);
    expect(db.sellerListing.create).toHaveBeenCalledWith({
      data: {
        sellerSku: 'TEE-M',
        mrp: 999,
        sellingPrice: 499,
        listingStatus: ListingStatus.DRAFT,
        sellerId: SELLER_ID,
        productVariantId: uid(50),
      },
    });
  });

  describe('going live', () => {
    const listing = {
      id: uid(60),
      sellerId: SELLER_ID,
      productVariantId: uid(50),
      sellerSku: 'TEE-M',
      mrp: 999,
      sellingPrice: 499,
      listingStatus: ListingStatus.DRAFT,
      deletedAt: null,
    };
    const approvedSeller = {
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      accountStatus: SellerAccountStatus.ACTIVE,
      deletedAt: null,
    };

    it('needs an approved seller', async () => {
      const { db, service } = setup();
      db.sellerListing.findFirst.mockResolvedValue(listing);
      db.seller.findUnique.mockResolvedValue({
        ...approvedSeller,
        onboardingStatus: SellerOnboardingStatus.UNDER_REVIEW,
      });
      await expect(
        service.setStatus(actor, listing.id, 'ACTIVE'),
      ).rejects.toMatchObject({ code: 'LISTING_SELLER_NOT_APPROVED' });
    });

    it('needs an active product', async () => {
      const { db, service } = setup();
      db.sellerListing.findFirst.mockResolvedValue(listing);
      db.seller.findUnique.mockResolvedValue(approvedSeller);
      db.productVariant.findUniqueOrThrow.mockResolvedValue({
        isActive: true,
        catalogProduct: productRow({ catalogStatus: CatalogStatus.DRAFT }),
      });
      await expect(
        service.setStatus(actor, listing.id, 'ACTIVE'),
      ).rejects.toMatchObject({ code: 'LISTING_PRODUCT_NOT_LIVE' });
    });

    it('switches DRAFT → ACTIVE atomically', async () => {
      const { db, service } = setup();
      db.sellerListing.findFirst.mockResolvedValue(listing);
      db.seller.findUnique.mockResolvedValue(approvedSeller);
      db.productVariant.findUniqueOrThrow.mockResolvedValue({
        isActive: true,
        catalogProduct: productRow({ catalogStatus: CatalogStatus.ACTIVE }),
      });
      await service.setStatus(actor, listing.id, 'ACTIVE');
      expect(db.sellerListing.updateMany).toHaveBeenCalledWith({
        where: {
          id: listing.id,
          deletedAt: null,
          listingStatus: { in: [ListingStatus.DRAFT, ListingStatus.PAUSED] },
        },
        data: { listingStatus: ListingStatus.ACTIVE },
      });
    });
  });
});

// ----------------------------------------------------------- inventory

describe('inventory', () => {
  const balance = {
    id: uid(70),
    sellerListingId: uid(60),
    warehouseId: uid(80),
    onHand: 10,
    reserved: 4,
    damaged: 0,
    safetyStock: 0,
  };

  function setup() {
    const db = withTx({
      sellerListing: {
        findFirst: jest.fn().mockResolvedValue({ id: uid(60) }),
      },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      inventoryBalance: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(balance),
        findUniqueOrThrow: jest.fn().mockResolvedValue(balance),
        create: jest.fn().mockResolvedValue({ id: uid(71) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      inventoryMovement: { create: jest.fn() },
      $queryRaw: jest.fn(),
    });
    return { db, service: new InventoryService(asPrisma(db)) };
  }

  it('first stock count creates the record and an opening-stock movement', async () => {
    const { db, service } = setup();
    db.inventoryBalance.findUnique.mockResolvedValue(null);
    await service.setStock(actor, {
      sellerListingId: uid(60),
      warehouseId: uid(80),
      onHand: 25,
    });
    expect(db.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        inventoryBalanceId: uid(71),
        movementType: InventoryMovementType.INITIAL,
        onHandDelta: 25,
        actorId: actor.userId,
      }),
    });
  });

  it('sets a new count with a compare-and-set update and logs the difference', async () => {
    const { db, service } = setup();
    db.inventoryBalance.findUnique.mockResolvedValue(balance);
    await service.setStock(actor, {
      sellerListingId: uid(60),
      warehouseId: uid(80),
      onHand: 15,
    });
    expect(db.inventoryBalance.updateMany).toHaveBeenCalledWith({
      where: { id: balance.id, onHand: 10, reserved: { lte: 15 } },
      data: { onHand: 15, safetyStock: 0 },
    });
    expect(db.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        movementType: InventoryMovementType.ADJUSTMENT,
        onHandDelta: 5,
      }),
    });
  });

  it('never sets stock below the reserved units', async () => {
    const { db, service } = setup();
    db.inventoryBalance.findUnique.mockResolvedValue(balance);
    await expect(
      service.setStock(actor, {
        sellerListingId: uid(60),
        warehouseId: uid(80),
        onHand: 2,
      }),
    ).rejects.toMatchObject({ code: 'STOCK_BELOW_RESERVED' });
    expect(db.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('marks damaged units with one atomic UPDATE … WHERE and one movement', async () => {
    const { db, service } = setup();
    db.$queryRaw.mockResolvedValue([{ id: balance.id }]);
    await service.adjust(actor, {
      inventoryBalanceId: balance.id,
      delta: 3,
      type: 'MARKED_DAMAGED',
    });
    const [sql, ...values] = db.$queryRaw.mock.calls[0];
    expect(sql.join('?')).toContain('on_hand + ? >= reserved');
    expect(values).toEqual([-3, 3, balance.id, -3]);
    expect(db.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        movementType: InventoryMovementType.MARKED_DAMAGED,
        onHandDelta: -3,
        damagedDelta: 3,
      }),
    });
  });

  it('writes no movement when the atomic update finds too little stock', async () => {
    const { db, service } = setup();
    db.$queryRaw.mockResolvedValue([]);
    db.inventoryBalance.findUnique.mockResolvedValue({ reserved: 4 });
    await expect(
      service.adjust(actor, {
        inventoryBalanceId: balance.id,
        delta: -8,
        type: 'ADJUSTMENT',
      }),
    ).rejects.toMatchObject({ code: 'STOCK_BELOW_RESERVED' });
    expect(db.inventoryMovement.create).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------- brand / category access

describe('brand and category access', () => {
  function setup(db: Record<string, any>) {
    return new CatalogAccessService(asPrisma(db), {} as KycFileStorageService);
  }

  const brand = (over: Record<string, unknown> = {}) => ({
    id: BRAND_ID,
    name: 'Nike',
    ownerSellerId: null,
    isActive: true,
    sellerBrands: [],
    documents: [],
    ...over,
  });

  it('own private label needs no approval', async () => {
    const service = setup({
      brand: {
        findFirst: jest
          .fn()
          .mockResolvedValue(brand({ ownerSellerId: SELLER_ID })),
      },
    });
    await expect(
      service.assertBrandSellable(SELLER_ID, BRAND_ID),
    ).resolves.toMatchObject({ id: BRAND_ID });
  });

  it('pending or expired access cannot sell', async () => {
    const pending = setup({
      brand: {
        findFirst: jest.fn().mockResolvedValue(
          brand({
            sellerBrands: [{ approvalStatus: ApprovalStatus.PENDING }],
          }),
        ),
      },
    });
    await expect(
      pending.assertBrandSellable(SELLER_ID, BRAND_ID),
    ).rejects.toMatchObject({ code: 'BRAND_NOT_APPROVED' });

    const expired = setup({
      brand: {
        findFirst: jest.fn().mockResolvedValue(
          brand({
            sellerBrands: [
              {
                approvalStatus: ApprovalStatus.APPROVED,
                validUntil: new Date('2020-01-01T00:00:00Z'),
              },
            ],
          }),
        ),
      },
    });
    await expect(
      expired.assertBrandSellable(SELLER_ID, BRAND_ID),
    ).rejects.toMatchObject({ code: 'BRAND_ACCESS_EXPIRED' });
  });

  it('asking for access needs a proof document first', async () => {
    const service = setup({
      brand: { findFirst: jest.fn().mockResolvedValue(brand()) },
      sellerBrand: { upsert: jest.fn() },
    });
    await expect(
      service.requestBrandAccess(actor, BRAND_ID),
    ).rejects.toMatchObject({ code: 'BRAND_PROOF_REQUIRED' });
  });

  it('an approved master category opens every article type below it', async () => {
    const cat = (
      id: number,
      parent: number | null,
      level: CategoryLevel,
      name: string,
    ) => ({
      id: uid(id),
      parentId: parent ? uid(parent) : null,
      level,
      name,
    });
    const service = setup({
      sellerCategory: {
        findMany: jest.fn().mockResolvedValue([{ categoryId: uid(1) }]),
      },
      category: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            cat(1, null, CategoryLevel.MASTER, 'Apparel'),
            cat(2, 1, CategoryLevel.SUB, 'Topwear'),
            cat(3, 2, CategoryLevel.ARTICLE_TYPE, 'T-Shirts'),
            cat(4, 2, CategoryLevel.ARTICLE_TYPE, 'Shirts'),
            cat(5, null, CategoryLevel.MASTER, 'Footwear'),
            cat(6, 5, CategoryLevel.ARTICLE_TYPE, 'Sneakers'),
          ]),
      },
    });
    const rows = await service.allowedArticleTypes(SELLER_ID);
    expect(rows.map((r) => r.breadcrumb)).toEqual([
      'Apparel › Topwear › Shirts',
      'Apparel › Topwear › T-Shirts',
    ]);
    expect(rows.every((r) => r.approvedViaCategoryId === uid(1))).toBe(true);
  });
});
