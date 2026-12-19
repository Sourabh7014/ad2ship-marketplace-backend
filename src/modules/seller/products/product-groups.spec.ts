/// <reference types="jest" />

import { CatalogStatus, ListingStatus, Prisma } from '@prisma/client';
import type { PrismaService } from '@/database/prisma.service';
import type { ProductMediaService } from './product-media.service';
import type { ProductsService } from './products.service';
import type { TaxonomyService } from '../taxonomy/taxonomy.service';
import type { CatalogAccessService } from '../catalog-access/catalog-access.service';
import { ListingsService } from '../listings/listings.service';
import {
  CatalogProductsService,
  toAdminGroup,
} from '@/modules/admin/catalog/catalog-products.service';
import { productGroupKey, productGroupWhere } from './product-groups';
import {
  GroupProductRow,
  ProductGroupsService,
  assembleGroups,
  toSellerGroup,
} from './product-groups.service';

/** Fixed UUIDs: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SELLER_A = uid(1);
const SELLER_B = uid(2);
const BRAND = uid(10);
const CATEGORY = uid(20);

/* eslint-disable @typescript-eslint/no-explicit-any */
const product = (
  n: number,
  over: Record<string, unknown> = {},
  sizes: { size: string; listing?: Record<string, unknown> | null }[] = [],
) =>
  ({
    id: uid(100 + n),
    title: `Product ${n}`,
    baseColour: `Colour ${n}`,
    gender: 'MEN',
    brandId: BRAND,
    categoryId: CATEGORY,
    createdBySellerId: SELLER_A,
    styleGroupCode: null,
    brandStyleCode: null,
    catalogStatus: CatalogStatus.DRAFT,
    brand: { id: BRAND, name: 'Brand' },
    category: { id: CATEGORY, name: 'Kurtas' },
    media: [],
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    variants: sizes.map((s, i) => ({
      id: uid(1000 + n * 10 + i),
      catalogProductId: uid(100 + n),
      size: s.size,
      variantCode: `AD2-${n}-${s.size}`,
      sizeSortOrder: i,
      isActive: true,
      listings:
        s.listing === null || s.listing === undefined
          ? []
          : [
              {
                id: uid(5000 + n * 10 + i),
                sellerId: SELLER_A,
                sellerSku: `SKU-${n}-${s.size}`,
                mrp: 1000,
                sellingPrice: 800,
                listingStatus: ListingStatus.DRAFT,
                blockedReason: null,
                inventory: [],
                ...s.listing,
              },
            ],
    })),
    ...over,
  }) as unknown as GroupProductRow;

const keyOf = (p: GroupProductRow) => productGroupKey(p);

describe('product groups: which products are one design', () => {
  it('joins colours with the same valid style group code of one seller, brand and product type', () => {
    const red = product(1, { styleGroupCode: 'KURTA-01' });
    const blue = product(2, { styleGroupCode: 'KURTA-01' });
    expect(keyOf(red)).toBe(keyOf(blue));
  });

  it('never joins different sellers, brands or product types, even with the same code', () => {
    const a = product(1, { styleGroupCode: 'KURTA-01' });
    expect(
      keyOf(
        product(2, { styleGroupCode: 'KURTA-01', createdBySellerId: SELLER_B }),
      ),
    ).not.toBe(keyOf(a));
    expect(
      keyOf(product(3, { styleGroupCode: 'KURTA-01', brandId: uid(11) })),
    ).not.toBe(keyOf(a));
    expect(
      keyOf(product(4, { styleGroupCode: 'KURTA-01', categoryId: uid(21) })),
    ).not.toBe(keyOf(a));
  });

  it('keeps same-title products with different codes apart, and never groups by title', () => {
    const one = product(1, { title: 'Linen Shirt', styleGroupCode: 'SHIRT-A' });
    const two = product(2, { title: 'Linen Shirt', styleGroupCode: 'SHIRT-B' });
    const three = product(3, { title: 'Linen Shirt' });
    const four = product(4, { title: 'Linen Shirt' });
    expect(new Set([one, two, three, four].map(keyOf)).size).toBe(4);
  });

  it('treats a missing, old-format or seller-less code as a group of one', () => {
    expect(keyOf(product(1))).toBe(`p:${uid(101)}`);
    expect(keyOf(product(2, { styleGroupCode: 'kurta 01' }))).toBe(
      `p:${uid(102)}`,
    );
    expect(
      keyOf(product(3, { styleGroupCode: 'K1', createdBySellerId: null })),
    ).toBe(`p:${uid(103)}`);
  });
});

describe('product groups: seller rows', () => {
  it('shows a product with sizes S, M and L once, with the three sizes under it', () => {
    const p = product(1, {}, [
      { size: 'S', listing: { listingStatus: ListingStatus.ACTIVE } },
      { size: 'M', listing: {} },
      { size: 'L', listing: null },
    ]);
    const groups = assembleGroups(
      { groups: [{ key: keyOf(p), productIds: [p.id] }] },
      [p],
    ).map((g) => toSellerGroup(g.key, g.products));

    expect(groups).toHaveLength(1);
    const [g] = groups;
    expect(g).toMatchObject({
      productCount: 1,
      sizeCount: 3,
      listingCount: 2,
      liveListingCount: 1,
      sizesWithoutListing: 1,
      listingStatusCounts: { ACTIVE: 1, DRAFT: 1, PAUSED: 0, BLOCKED: 0 },
      styleGroupCode: null,
      // the draft product and its draft listing
      pendingCount: 2,
    });
    expect(
      g.products[0].sizes.map((s) => [
        s.size,
        s.listing?.listingStatus ?? null,
      ]),
    ).toEqual([
      ['S', 'ACTIVE'],
      ['M', 'DRAFT'],
      ['L', null],
    ]);
  });

  it('shows two colours of one style group as one row with both colours under it', () => {
    const red = product(
      1,
      {
        styleGroupCode: 'KURTA-01',
        catalogStatus: CatalogStatus.ACTIVE,
        updatedAt: new Date('2026-12-02'),
      },
      [
        { size: 'S', listing: {} },
        { size: 'M', listing: {} },
      ],
    );
    const blue = product(
      2,
      {
        styleGroupCode: 'KURTA-01',
        media: [{ id: uid(900), catalogProductId: uid(102), sortOrder: 0 }],
        updatedAt: new Date('2026-12-05'),
      },
      [{ size: 'S', listing: {} }],
    );
    const [g] = assembleGroups(
      { groups: [{ key: keyOf(red), productIds: [red.id, blue.id] }] },
      [blue, red],
    ).map((x) => toSellerGroup(x.key, x.products));

    expect(g.products.map((p) => p.baseColour)).toEqual([
      'Colour 1',
      'Colour 2',
    ]);
    expect(g).toMatchObject({
      styleGroupCode: 'KURTA-01',
      productCount: 2,
      liveProductCount: 1,
      draftProductCount: 1,
      sizeCount: 3,
      listingCount: 3,
      updatedAt: new Date('2026-12-05'),
    });
    expect(g.mainImage?.id).toBe(uid(900));
  });

  it('leaves out products deleted between the two queries, and empty groups', () => {
    const p = product(1);
    const groups = assembleGroups(
      {
        groups: [
          { key: 'g:x', productIds: [p.id, uid(999)] },
          { key: 'p:gone', productIds: [uid(998)] },
        ],
      },
      [p],
    );
    expect(groups).toEqual([{ key: 'g:x', products: [p] }]);
  });
});

describe('product groups: queries', () => {
  const sqlText = (q: Prisma.Sql) => q.text;

  it('filters by the signed-in seller and by the same rules as the product list', () => {
    const where = productGroupWhere({
      sellerId: SELLER_A,
      status: 'DRAFT',
      search: '50%_off',
    });
    expect(where.values).toEqual(
      expect.arrayContaining([
        SELLER_A,
        CatalogStatus.DRAFT,
        CatalogStatus.QC_PENDING,
        CatalogStatus.QC_REJECTED,
        CatalogStatus.PAUSED,
        // LIKE wildcards typed by the seller are matched as text
        '%50\\%\\_off%',
        '50%_OFF',
      ]),
    );
    expect(sqlText(where)).toContain('p.deleted_at IS NULL');
  });

  function sellerSetup(
    rows: GroupProductRow[],
    pageKeys: { key: string; product_ids: string[] }[],
  ) {
    const prisma = {
      $queryRaw: jest.fn((q: Prisma.Sql) => {
        const text = q.text;
        if (text.includes('array_agg')) return Promise.resolve(pageKeys);
        if (text.includes('"liveProducts"'))
          return Promise.resolve([
            {
              groups: 1,
              products: 2,
              liveProducts: 1,
              variants: 3,
              listings: 3,
              liveListings: 0,
              sellers: 1,
            },
          ]);
        return Promise.resolve([{ groups: pageKeys.length }]);
      }),
      catalogProduct: { findMany: jest.fn().mockResolvedValue(rows) },
    };
    return {
      prisma,
      service: new ProductGroupsService(prisma as unknown as PrismaService),
    };
  }

  it('pages groups (not products) and loads only the seller’s own products', async () => {
    const red = product(1, { styleGroupCode: 'KURTA-01' }, [
      { size: 'S', listing: {} },
    ]);
    const blue = product(2, { styleGroupCode: 'KURTA-01' }, [
      { size: 'S', listing: {} },
      { size: 'M', listing: {} },
    ]);
    const { prisma, service } = sellerSetup(
      [red, blue],
      [{ key: keyOf(red), product_ids: [red.id, blue.id] }],
    );
    const result = await service.list(SELLER_A, { page: 1, limit: 20 });

    expect(result.meta).toMatchObject({ total_items: 1, total_pages: 1 });
    expect(result.totals).toMatchObject({
      groups: 1,
      products: 2,
      variants: 3,
      listings: 3,
    });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].productCount).toBe(2);
    for (const [query] of prisma.$queryRaw.mock.calls)
      expect((query as Prisma.Sql).values).toContain(SELLER_A);
    expect(prisma.catalogProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: [red.id, blue.id] },
          createdBySellerId: SELLER_A,
          deletedAt: null,
        },
      }),
    );
    // listings and stock of this seller only
    const include = prisma.catalogProduct.findMany.mock.calls[0][0].include;
    expect(include.variants.include.listings.where).toEqual({
      sellerId: SELLER_A,
      deletedAt: null,
    });
  });
});

describe('listings by product (GET /seller/listings/by-product)', () => {
  it("pages the signed-in seller's products and counts listings (sizes) separately", async () => {
    const prisma = {
      catalogProduct: {
        count: jest.fn().mockResolvedValue(22),
        findMany: jest.fn().mockResolvedValue([{ id: 'p1' }]),
      },
      sellerListing: {
        count: jest.fn().mockResolvedValue(64),
        findMany: jest.fn().mockResolvedValue([
          { id: 'a', productVariant: { catalogProductId: 'p1' } },
          { id: 'b', productVariant: { catalogProductId: 'p1' } },
        ]),
      },
    };
    const service = new ListingsService(
      prisma as unknown as PrismaService,
      {} as CatalogAccessService,
    );
    const result = await service.listByProduct(SELLER_A, {
      status: ListingStatus.DRAFT,
    });
    expect(result.meta).toMatchObject({ total_items: 22, total_pages: 2 });
    expect(result.listingCount).toBe(64);
    expect(result.data).toEqual([{ id: 'p1', listings: expect.any(Array) }]);
    expect(result.data[0].listings.map((l) => l.id)).toEqual(['a', 'b']);
    const where = expect.objectContaining({
      sellerId: SELLER_A,
      deletedAt: null,
      listingStatus: ListingStatus.DRAFT,
    });
    expect(prisma.sellerListing.count).toHaveBeenCalledWith({ where });
    expect(prisma.catalogProduct.findMany.mock.calls[0][0].where).toEqual({
      variants: { some: { listings: { some: where } } },
    });
  });
});

describe('product groups: admin rows', () => {
  const adminRow = (
    n: number,
    seller: string,
    listings: { sellerId: string; status: ListingStatus }[],
  ) =>
    ({
      ...product(n, { createdBySellerId: seller, styleGroupCode: 'KURTA-01' }),
      createdBySeller: {
        id: seller,
        displayName: `Seller ${seller.slice(-1)}`,
        legalName: 'Legal',
      },
      _count: { media: 0 },
      variants: [
        {
          id: uid(3000 + n),
          size: 'M',
          variantCode: `AD2-${n}-M`,
          sizeSortOrder: 0,
          isActive: true,
          listings: listings.map((l, i) => ({
            id: uid(6000 + n * 10 + i),
            sellerId: l.sellerId,
            sellerSku: 'SKU',
            mrp: 1000,
            sellingPrice: 900,
            listingStatus: l.status,
            blockedReason: null,
          })),
        },
      ],
    }) as any;

  it("shows the owner's listing per size and counts other sellers' listings separately", () => {
    const row = adminRow(1, SELLER_A, [
      { sellerId: SELLER_B, status: ListingStatus.ACTIVE },
      { sellerId: SELLER_A, status: ListingStatus.DRAFT },
    ]);
    const g = toAdminGroup(productGroupKey(row), [row]);
    expect(g.seller?.id).toBe(SELLER_A);
    expect(g).toMatchObject({
      sizeCount: 1,
      listingCount: 2,
      liveListingCount: 1,
      ownerListingCount: 1,
    });
    expect(g.products[0].sizes[0].ownerListing?.sellerId).toBe(SELLER_A);
    expect(g.products[0].sizes[0].otherSellerListings).toBe(1);
  });

  function adminSetup() {
    const prisma = {
      $queryRaw: jest.fn((q: Prisma.Sql) =>
        Promise.resolve(
          q.text.includes('"liveProducts"')
            ? [{ groups: 0 }]
            : q.text.includes('array_agg')
              ? []
              : [{ groups: 0 }],
        ),
      ),
      catalogProduct: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CatalogProductsService(
      prisma as unknown as PrismaService,
      {} as ProductsService,
      {} as ProductMediaService,
      {} as TaxonomyService,
    );
    return { prisma, service };
  }

  it('narrows to one seller with ?sellerId', async () => {
    const { prisma, service } = adminSetup();
    await service.listGroups({ sellerId: SELLER_B });
    for (const [query] of prisma.$queryRaw.mock.calls) {
      expect((query as Prisma.Sql).values).toContain(SELLER_B);
      expect((query as Prisma.Sql).text).toContain('p.created_by_seller_id =');
    }
    expect(prisma.catalogProduct.findMany).not.toHaveBeenCalled();
  });

  it('lists every seller without ?sellerId, still grouping within each seller', async () => {
    const { prisma, service } = adminSetup();
    await service.listGroups({});
    for (const [query] of prisma.$queryRaw.mock.calls) {
      const text = (query as Prisma.Sql).text;
      expect(text).not.toContain('p.created_by_seller_id = $');
      // the group key itself always holds the seller
      expect(text).toContain("'g:' || p.created_by_seller_id::text");
    }
  });
});
