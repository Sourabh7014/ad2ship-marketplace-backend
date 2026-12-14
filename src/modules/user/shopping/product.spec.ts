/// <reference types="jest" />

import {
  CatalogStatus,
  Gender,
  ListingStatus,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { PrismaService } from '@/database/prisma.service';
import { ProductListQueryDto } from './dto/shopping.dto';
import {
  parseSearchText,
  productSearchSql,
  toProductSearch,
} from './product-search';
import { UserProductService } from './product.service';
import {
  OfferInput,
  ProductDetailInput,
  attributeText,
  productDetailView,
  productTileView,
  returnPolicy,
} from './shop-rules';
import { ProductDetailResource } from './shopping.resource';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Fixed UUIDs for fixtures: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const PRODUCT = uid(10);

const seller = (over: Record<string, unknown> = {}) => ({
  id: uid(3),
  displayName: 'Urban Threads',
  accountStatus: SellerAccountStatus.ACTIVE,
  onboardingStatus: SellerOnboardingStatus.APPROVED,
  deletedAt: null,
  ...over,
});

const offer = (over: Partial<OfferInput> = {}): OfferInput => ({
  id: uid(20),
  listingStatus: ListingStatus.ACTIVE,
  deletedAt: null,
  mrp: new Prisma.Decimal('999'),
  sellingPrice: new Prisma.Decimal('499.50'),
  seller: seller(),
  inventory: [{ onHand: 5, reserved: 0, safetyStock: 0 }],
  ...over,
});

const units = (n: number) => [{ onHand: n, reserved: 0, safetyStock: 0 }];

const variant = (
  id: number,
  size: string,
  listings: OfferInput[],
  over: Record<string, unknown> = {},
) => ({
  id: uid(id),
  size,
  variantCode: `AD2-000000000010-${size}`,
  isActive: true,
  listings,
  ...over,
});

/** S: out of stock; M: two sellers, the cheaper one in stock with 2 left; L: nobody sells it. */
const detailProduct = (
  over: Partial<ProductDetailInput> = {},
): ProductDetailInput => ({
  id: PRODUCT,
  title: 'Slim Fit Oxford Shirt',
  description: 'A crisp cotton shirt.',
  baseColour: 'Blue',
  gender: Gender.MEN,
  catalogStatus: CatalogStatus.ACTIVE,
  deletedAt: null,
  brand: { id: uid(11), name: 'Roadster' },
  media: [
    { id: uid(12), altText: 'Front' },
    { id: uid(13), altText: null },
  ],
  countryOfOrigin: 'IN',
  manufacturerDetails: 'Roadster Apparel, Bengaluru',
  packerDetails: null,
  importerDetails: null,
  attributes: {
    fabric: 'Cotton',
    occasion: ['Casual', 'Party'],
    stretchable: false,
    unknown_code: 'dropped',
    fit: '  ',
  },
  isReturnable: null,
  isExchangeable: false,
  returnWindowDays: null,
  category: {
    id: uid(50),
    name: 'Shirts',
    isReturnable: true,
    isExchangeable: true,
    returnWindowDays: 14,
    attributes: [
      { code: 'fabric', label: 'Fabric' },
      { code: 'fit', label: 'Fit' },
      { code: 'occasion', label: 'Occasion' },
      { code: 'stretchable', label: 'Stretchable' },
    ],
    parent: {
      id: uid(51),
      name: 'Topwear',
      parent: { id: uid(52), name: 'Apparel' },
    },
  },
  sizeChart: {
    name: 'Roadster shirts',
    unit: 'INCH',
    measurements: [{ size: 'M', chest: 40 }],
  },
  variants: [
    variant(30, 'S', [offer({ id: uid(21), inventory: units(0) })]),
    variant(31, 'M', [
      offer({
        id: uid(22),
        sellingPrice: new Prisma.Decimal('599'),
        seller: seller({ id: uid(4), displayName: 'Other Seller' }),
      }),
      offer({ id: uid(23), inventory: units(2) }),
    ]),
    variant(32, 'L', []),
    variant(33, 'XL', [offer({ id: uid(24) })], { isActive: false }),
  ],
  ...over,
});

describe('product list input (GET /user/products)', () => {
  const parse = async (query: Record<string, unknown>) => {
    const dto = plainToInstance(ProductListQueryDto, query);
    const errors = (await validate(dto)).map((e) => e.property);
    return { dto, errors };
  };

  it('reads lists as comma-separated text or repeated parameters', async () => {
    const { dto, errors } = await parse({
      gender: 'men, women,MEN',
      brandId: [uid(11).toUpperCase(), uid(12)],
      size: 'M,,L',
      sort: 'price_asc',
      page: '2',
    });
    expect(errors).toEqual([]);
    expect(dto.gender).toEqual(['MEN', 'WOMEN']);
    expect(dto.brandId).toEqual([uid(11), uid(12)]);
    expect(dto.size).toEqual(['M', 'L']);
    expect(dto.sort).toBe('PRICE_ASC');
    expect(dto.page).toBe(2);
  });

  it('leaves out empty filters', async () => {
    const { dto, errors } = await parse({ gender: '', colour: ' , ' });
    expect(errors).toEqual([]);
    expect(dto.gender).toBeUndefined();
    expect(dto.colour).toBeUndefined();
  });

  it('refuses unknown values', async () => {
    const { errors } = await parse({
      gender: 'aliens',
      brandId: 'abc',
      sort: 'popular',
      minDiscount: '100',
      size: 'x'.repeat(21),
    });
    expect(errors.sort()).toEqual(
      ['brandId', 'gender', 'minDiscount', 'size', 'sort'].sort(),
    );
  });
});

describe('product search SQL', () => {
  const terms = (q?: string) => parseSearchText(q).terms;

  it('escapes LIKE wildcards in search words and keeps at most 5', () => {
    expect(terms('  Blue  shirt blue ')).toEqual(['%blue%', '%shirt%']);
    expect(terms('100% cot_ton')).toEqual(['%100\\%%', '%cot\\_ton%']);
    expect(terms('a b c d e f g')).toHaveLength(5);
    expect(parseSearchText(undefined)).toEqual({ terms: [], genders: [] });
  });

  it('gender words filter by gender, so "men" does not find women\'s products', () => {
    expect(parseSearchText("Men's  shirt")).toEqual({
      terms: ['%shirt%'],
      genders: [Gender.MEN, Gender.UNISEX],
    });
    expect(parseSearchText('kids ladies kurta').genders.sort()).toEqual(
      [Gender.BOYS, Gender.GIRLS, Gender.WOMEN, Gender.UNISEX].sort(),
    );
    expect(parseSearchText('menswear').terms).toEqual(['%menswear%']);

    const f = toProductSearch({ q: 'men shirt', gender: [Gender.MEN] });
    const sql = productSearchSql(f, { limit: 20, offset: 0 });
    expect(sql.page.values).toContainEqual([Gender.MEN, Gender.UNISEX]);
    expect(sql.page.values).not.toContain('%men%');
  });

  it('sends every shopper value as a parameter, never as SQL text', () => {
    const sql = productSearchSql(
      {
        terms: ["%'; drop table users; --%"],
        categoryIds: [uid(50)],
        genders: [Gender.MEN],
        brandIds: [uid(11)],
        sizes: ['uk 8'],
        colours: [' Navy Blue'],
        minPrice: 100,
        maxPrice: 900,
        minDiscount: 20,
        sort: 'PRICE_DESC',
      },
      { limit: 20, offset: 40 },
    );
    expect(sql.page.sql).not.toContain('drop table');
    expect(sql.page.values).toEqual(
      expect.arrayContaining([
        [uid(50)],
        ['MEN'],
        [uid(11)],
        ['UK8'],
        ['navy blue'],
        100,
        900,
        20,
        "%'; drop table users; --%",
        20,
        40,
      ]),
    );
    expect(sql.page.sql).toContain(
      'ORDER BY COALESCE(best.in_stock, FALSE) DESC, best.selling_price DESC NULLS LAST',
    );
    expect(sql.count.sql).toContain('COUNT(*)');
    expect(sql.count.sql).not.toContain('LIMIT');
  });

  it('lists every live product, in stock first and newest first by default', () => {
    const sql = productSearchSql({ terms: [] }, { limit: 20, offset: 0 });
    // Products without a live listing have no `best` row and must still be listed.
    expect(sql.page.sql).toContain('LEFT JOIN best ON best.product_id = p.id');
    expect(sql.page.sql).toContain(
      'ORDER BY COALESCE(best.in_stock, FALSE) DESC, p.created_at DESC, p.id DESC',
    );
    expect(sql.page.sql).not.toContain('ILIKE');
    expect(sql.page.sql).not.toContain('p.brand_id = ANY');
    expect(sql.page.values).toEqual([20, 0]);
  });
});

describe('product views', () => {
  it('a list card shows the best in-stock price and the sizes in stock', () => {
    const tile = productTileView(detailProduct());
    expect(tile.price).toEqual({
      mrp: 999,
      sellingPrice: 499.5,
      discountPercent: 50,
    });
    expect(tile.inStock).toBe(true);
    expect(tile.sizes).toEqual(['M']);
    expect(tile.imageUrl).toBe(
      `/user/products/${PRODUCT}/media/${uid(12)}/file`,
    );
  });

  it('a live product with no live listing yet is listed without a price', () => {
    const tile = productTileView(
      detailProduct({
        variants: [
          variant(30, 'S', [offer({ listingStatus: ListingStatus.DRAFT })]),
        ],
      }),
    );
    expect(tile).toMatchObject({
      price: null,
      inStock: false,
      sizes: [],
      isAvailable: true,
    });
  });

  it('a product taken off sale has no price or sizes', () => {
    const tile = productTileView(
      detailProduct({ catalogStatus: CatalogStatus.DRAFT }),
    );
    expect(tile).toMatchObject({
      price: null,
      inStock: false,
      sizes: [],
      isAvailable: false,
    });
  });

  it('the product page shows each active size with the offer it would be bought from', () => {
    const view = productDetailView(detailProduct(), [
      { id: uid(60), baseColour: 'Black', media: [{ id: uid(61) }] },
      { id: uid(62), baseColour: 'White', media: [] },
    ]);
    expect(view.sizes).toEqual([
      expect.objectContaining({
        size: 'S',
        listingId: uid(21),
        inStock: false,
        maxQuantity: 0,
        stockMessage: null,
      }),
      {
        variantId: uid(31),
        size: 'M',
        sku: 'AD2-000000000010-M',
        listingId: uid(23),
        inStock: true,
        price: { mrp: 999, sellingPrice: 499.5, discountPercent: 50 },
        seller: { id: uid(3), name: 'Urban Threads' },
        maxQuantity: 2,
        stockMessage: 'Only 2 left.',
      },
      expect.objectContaining({
        size: 'L',
        listingId: null,
        price: null,
        seller: null,
      }),
    ]);
    expect(view.inStock).toBe(true);
    expect(view.breadcrumbs.map((b) => b.name)).toEqual([
      'Apparel',
      'Topwear',
      'Shirts',
    ]);
    expect(view.images).toEqual([
      {
        id: uid(12),
        url: `/user/products/${PRODUCT}/media/${uid(12)}/file`,
        altText: 'Front',
      },
      {
        id: uid(13),
        url: `/user/products/${PRODUCT}/media/${uid(13)}/file`,
        altText: null,
      },
    ]);
    expect(view.specifications).toEqual([
      { code: 'fabric', label: 'Fabric', value: 'Cotton' },
      { code: 'occasion', label: 'Occasion', value: 'Casual, Party' },
      { code: 'stretchable', label: 'Stretchable', value: 'No' },
    ]);
    expect(view.returnPolicy).toEqual({
      isReturnable: true,
      isExchangeable: false,
      returnWindowDays: 14,
    });
    expect(view.otherColours).toEqual([
      {
        id: uid(60),
        baseColour: 'Black',
        imageUrl: `/user/products/${uid(60)}/media/${uid(61)}/file`,
      },
      { id: uid(62), baseColour: 'White', imageUrl: null },
    ]);
  });

  it('breadcrumbs start at a sub-category when there is no main category above it', () => {
    const product = detailProduct();
    product.category.parent = { id: uid(51), name: 'Topwear', parent: null };
    expect(productDetailView(product).breadcrumbs.map((b) => b.name)).toEqual([
      'Topwear',
      'Shirts',
    ]);
  });

  it('return window is left out when nothing can be returned or exchanged', () => {
    const category = {
      isReturnable: true,
      isExchangeable: true,
      returnWindowDays: 14,
    };
    expect(
      returnPolicy(
        { isReturnable: false, isExchangeable: false, returnWindowDays: 30 },
        category,
      ),
    ).toEqual({
      isReturnable: false,
      isExchangeable: false,
      returnWindowDays: null,
    });
    expect(
      returnPolicy(
        { isReturnable: null, isExchangeable: null, returnWindowDays: 7 },
        category,
      ).returnWindowDays,
    ).toBe(7);
  });

  it('attribute values read as text', () => {
    expect(attributeText(42)).toBe('42');
    expect(attributeText(true)).toBe('Yes');
    expect(attributeText([])).toBeNull();
    expect(attributeText({ nested: 1 })).toBeNull();
  });

  it('the response keeps the size chart rows as they are', () => {
    const json = ProductDetailResource.transform(
      productDetailView(detailProduct()),
    );
    expect(json.sizeChart?.measurements).toEqual([{ size: 'M', chest: 40 }]);
    expect(json.sizes[1].seller).toEqual({ id: uid(3), name: 'Urban Threads' });
    expect(json.manufacturing.countryOfOrigin).toBe('IN');
    expect(Object.keys(json)).not.toContain('variants');
  });
});

describe('products (GET /user/products and /user/products/:id)', () => {
  function mockDb() {
    const db: Record<string, any> = {
      $queryRaw: jest.fn(),
      catalogProduct: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      category: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    return db;
  }
  const serviceOf = (db: Record<string, any>) =>
    new UserProductService(db as unknown as PrismaService);

  it('lists the page in the order the search returned, with paging', async () => {
    const db = mockDb();
    const second = { ...detailProduct(), id: uid(70) };
    db.$queryRaw
      .mockResolvedValueOnce([{ id: uid(70) }, { id: PRODUCT }])
      .mockResolvedValueOnce([{ total: 45 }]);
    db.catalogProduct.findMany.mockResolvedValue([detailProduct(), second]);

    const { data, meta } = await serviceOf(db).list({ page: 2, limit: 20 });
    expect(data.map((p) => p.id)).toEqual([uid(70), PRODUCT]);
    expect(meta).toEqual({
      total_pages: 3,
      total_items: 45,
      current_page: 2,
      per_page: 20,
    });
    const [pageSql] = db.$queryRaw.mock.calls[0];
    expect(pageSql.values.slice(-2)).toEqual([20, 20]);
  });

  it('a main category lists the products of every type under it', async () => {
    const db = mockDb();
    db.category.findFirst.mockResolvedValue({ id: uid(52), path: 'apparel' });
    db.category.findMany.mockResolvedValue([{ id: uid(51) }, { id: uid(50) }]);
    db.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: 0 }]);

    const { data } = await serviceOf(db).list({ categoryId: uid(52) });
    expect(data).toEqual([]);
    expect(db.category.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { path: { startsWith: 'apparel/' }, isActive: true },
      }),
    );
    const [pageSql] = db.$queryRaw.mock.calls[0];
    expect(pageSql.values).toContainEqual([uid(52), uid(51), uid(50)]);
    expect(db.catalogProduct.findMany).not.toHaveBeenCalled();
  });

  it('refuses an unknown category and a price range the wrong way round', async () => {
    const service = serviceOf(mockDb());
    await expect(service.list({ categoryId: uid(99) })).rejects.toMatchObject({
      code: 'CATEGORY_NOT_FOUND',
    });
    await expect(
      service.list({ minPrice: 900, maxPrice: 100 }),
    ).rejects.toMatchObject({ code: 'PRICE_RANGE_INVALID' });
  });

  it('a product that is not live is not found', async () => {
    const db = mockDb();
    db.catalogProduct.findUnique.mockResolvedValue(
      detailProduct({ catalogStatus: CatalogStatus.DRAFT }),
    );
    await expect(serviceOf(db).detail(PRODUCT)).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });
    db.catalogProduct.findUnique.mockResolvedValue(null);
    await expect(serviceOf(db).detail(PRODUCT)).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });
  });

  it('other colours come from the same style group, live ones only', async () => {
    const db = mockDb();
    db.catalogProduct.findUnique.mockResolvedValue({
      ...detailProduct(),
      styleGroupCode: 'OXF-01',
    });
    db.catalogProduct.findMany.mockResolvedValue([
      { id: uid(60), baseColour: 'Black', media: [] },
    ]);

    const view = await serviceOf(db).detail(PRODUCT);
    expect(view.otherColours).toEqual([
      { id: uid(60), baseColour: 'Black', imageUrl: null },
    ]);
    expect(db.catalogProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          styleGroupCode: 'OXF-01',
          id: { not: PRODUCT },
          deletedAt: null,
          catalogStatus: CatalogStatus.ACTIVE,
        },
      }),
    );
  });

  it('a product without a style group skips the other-colours query', async () => {
    const db = mockDb();
    db.catalogProduct.findUnique.mockResolvedValue({
      ...detailProduct(),
      styleGroupCode: null,
    });
    const view = await serviceOf(db).detail(PRODUCT);
    expect(view.otherColours).toEqual([]);
    expect(db.catalogProduct.findMany).not.toHaveBeenCalled();
  });
});
