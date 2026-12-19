/// <reference types="jest" />

import {
  CatalogStatus,
  ListingStatus,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import type { PrismaService } from '@/database/prisma.service';
import type { CatalogAccessService } from '../catalog-access/catalog-access.service';
import { ListingsService } from '../listings/listings.service';
import type { TaxonomyService } from '../taxonomy/taxonomy.service';
import { BulkPublishDto } from './dto/product.dto';
import { ProductBulkPublishService } from './product-bulk-publish.service';
import { ProductsService } from './products.service';
import type { SizeChartsService } from './size-charts.service';

/** Fixed UUIDs: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SELLER = uid(1);
const OTHER_SELLER = uid(2);
const actor = { sellerId: SELLER, userId: uid(3) };
const BRAND = uid(10);
const CATEGORY = uid(20);

/* eslint-disable @typescript-eslint/no-explicit-any */
type Size = {
  size: string;
  listing?: Record<string, unknown> | null;
  isActive?: boolean;
};

const product = (
  n: number,
  over: Record<string, unknown> = {},
  sizes: Size[] = [],
) => ({
  id: uid(100 + n),
  title: `Product ${n}`,
  baseColour: `Colour ${n}`,
  styleGroupCode: null,
  brandId: BRAND,
  categoryId: CATEGORY,
  createdBySellerId: SELLER,
  catalogStatus: CatalogStatus.DRAFT,
  firstPublishedAt: null,
  attributes: {},
  deletedAt: null,
  variants: sizes.map((s, i) => ({
    id: uid(1000 + n * 10 + i),
    catalogProductId: uid(100 + n),
    size: s.size,
    variantCode: `AD2-${n}-${s.size}`,
    isActive: s.isActive ?? true,
    listings:
      s.listing === null || s.listing === undefined
        ? []
        : [
            {
              id: uid(5000 + n * 10 + i),
              sellerId: SELLER,
              productVariantId: uid(1000 + n * 10 + i),
              sellerSku: `SKU-${n}-${s.size}`,
              mrp: new Prisma.Decimal(1000),
              sellingPrice: new Prisma.Decimal(800),
              listingStatus: ListingStatus.DRAFT,
              blockedReason: null,
              deletedAt: null,
              ...s.listing,
            },
          ],
  })),
  ...over,
});

type Row = ReturnType<typeof product>;

function setup(
  rows: Row[],
  opts: {
    images?: Record<string, number>;
    seller?: Partial<{
      onboardingStatus: SellerOnboardingStatus;
      accountStatus: SellerAccountStatus;
    }>;
  } = {},
) {
  const db: Record<string, any> = {
    catalogProduct: {
      // Ownership is in the where: rows of another seller never come back.
      findMany: jest.fn(({ where }: any) =>
        Promise.resolve(
          rows.filter(
            (r) =>
              where.id.in.includes(r.id) &&
              r.createdBySellerId === where.createdBySellerId &&
              !r.deletedAt,
          ),
        ),
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn(),
    },
    sellerListing: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn(),
    },
    seller: {
      findUnique: jest.fn().mockResolvedValue({
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        accountStatus: SellerAccountStatus.ACTIVE,
        deletedAt: null,
        ...opts.seller,
      }),
    },
    productMedia: {
      count: jest.fn(({ where }: any) =>
        Promise.resolve(opts.images?.[where.catalogProductId] ?? 1),
      ),
    },
    productVariant: { count: jest.fn().mockResolvedValue(1) },
    $queryRaw: jest.fn(),
  };
  db.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(db));
  const access = {
    assertBrandSellable: jest.fn().mockResolvedValue({}),
    assertCategorySellable: jest.fn().mockResolvedValue({}),
  };
  const taxonomy = {
    getCategoryAttributes: jest.fn().mockResolvedValue([]),
  } as unknown as TaxonomyService;
  const prisma = db as unknown as PrismaService;
  const products = new ProductsService(
    prisma,
    access as unknown as CatalogAccessService,
    taxonomy,
    {} as SizeChartsService,
  );
  const listings = new ListingsService(
    prisma,
    access as unknown as CatalogAccessService,
  );
  const service = new ProductBulkPublishService(prisma, products, listings);
  return { db, access, service };
}

const selected = (...ids: string[]): BulkPublishDto => ({
  scope: 'SELECTED',
  productIds: ids,
});

const sizesOf = (item: {
  sizes: { size: string; result: string; code: string | null }[];
}) => item.sizes.map((s) => [s.size, s.result, s.code]);

describe('bulk publish (POST /seller/products/bulk-publish)', () => {
  it('publishes a ready product and its listings, and shows why one size is blocked', async () => {
    const p = product(1, {}, [
      { size: 'S', listing: {} },
      {
        size: 'M',
        listing: {
          listingStatus: ListingStatus.PAUSED,
          sellingPrice: new Prisma.Decimal(1200),
        },
      },
      { size: 'L', listing: null },
    ]);
    const { db, service } = setup([p]);
    const { data, message } = await service.publish(actor, selected(p.id));

    expect(data.outcome).toBe('PARTIAL');
    expect(data.items[0]).toMatchObject({
      productId: p.id,
      result: 'PUBLISHED',
    });
    expect(sizesOf(data.items[0])).toEqual([
      ['S', 'PUBLISHED', null],
      ['M', 'BLOCKED', 'PRICE_INVALID'],
      ['L', 'SKIPPED', 'LISTING_MISSING'],
    ]);
    expect(data.items[0].sizes[1].message).toMatch(/selling price/i);
    expect(data.products).toMatchObject({ PUBLISHED: 1, BLOCKED: 0 });
    expect(data.listings).toMatchObject({ PUBLISHED: 1, BLOCKED: 1 });
    expect(data.sizesWithoutListing).toBe(1);
    expect(message).toBe(
      '1 product and 1 listing are now live. 1 item could not be published; see the reasons.',
    );

    // Only from the status that was checked, as the single routes do.
    expect(db.catalogProduct.updateMany).toHaveBeenCalledWith({
      where: { id: p.id, deletedAt: null, catalogStatus: CatalogStatus.DRAFT },
      data: {
        catalogStatus: CatalogStatus.ACTIVE,
        firstPublishedAt: expect.any(Date),
      },
    });
    expect(db.sellerListing.updateMany).toHaveBeenCalledTimes(1);
    expect(db.sellerListing.updateMany).toHaveBeenCalledWith({
      where: {
        id: p.variants[0].listings[0].id,
        sellerId: SELLER,
        deletedAt: null,
        listingStatus: { in: [ListingStatus.DRAFT, ListingStatus.PAUSED] },
      },
      data: { listingStatus: ListingStatus.ACTIVE },
    });
  });

  it('keeps an incomplete product as a draft with its blockers, and still publishes the others', async () => {
    const ready = product(1, {}, [{ size: 'M', listing: {} }]);
    const incomplete = product(2, {}, [
      { size: 'M', listing: {} },
      { size: 'L' },
    ]);
    const { db, service } = setup([ready, incomplete], {
      images: { [incomplete.id]: 0 },
    });
    const { data } = await service.publish(
      actor,
      selected(ready.id, incomplete.id),
    );

    expect(data.outcome).toBe('PARTIAL');
    expect(data.items[1]).toMatchObject({
      result: 'BLOCKED',
      code: 'PRODUCT_INCOMPLETE',
      blockers: ['at least one image'],
    });
    expect(sizesOf(data.items[1])).toEqual([
      ['M', 'SKIPPED', 'LISTING_PRODUCT_NOT_LIVE'],
      ['L', 'SKIPPED', 'LISTING_MISSING'],
    ]);
    expect(data.items[0].result).toBe('PUBLISHED');
    // the incomplete product and its listing were never written
    const touched = db.catalogProduct.updateMany.mock.calls.map(
      (c: any) => c[0].where.id,
    );
    expect(touched).toEqual([ready.id]);
    expect(db.sellerListing.updateMany).toHaveBeenCalledTimes(1);
  });

  it('can be repeated: live items are reported as already live and nothing is written', async () => {
    const p = product(1, { catalogStatus: CatalogStatus.ACTIVE }, [
      { size: 'S', listing: { listingStatus: ListingStatus.ACTIVE } },
      { size: 'M', listing: { listingStatus: ListingStatus.ACTIVE } },
    ]);
    const { db, service } = setup([p]);
    const { data, message } = await service.publish(
      actor,
      selected(p.id, p.id),
    );

    expect(data.outcome).toBe('NOTHING_TO_DO');
    expect(data.items).toHaveLength(1); // the same id twice is one product
    expect(data.items[0].result).toBe('ALREADY_LIVE');
    expect(sizesOf(data.items[0])).toEqual([
      ['S', 'ALREADY_LIVE', null],
      ['M', 'ALREADY_LIVE', null],
    ]);
    expect(message).toBe('Everything you chose is already live.');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.catalogProduct.updateMany).not.toHaveBeenCalled();
    expect(db.sellerListing.updateMany).not.toHaveBeenCalled();
  });

  it("never touches another seller's product: it answers PRODUCT_NOT_FOUND", async () => {
    const theirs = product(9, { createdBySellerId: OTHER_SELLER }, [
      { size: 'M', listing: { sellerId: OTHER_SELLER } },
    ]);
    const { db, service } = setup([theirs]);
    const { data } = await service.publish(actor, selected(theirs.id));

    expect(db.catalogProduct.findMany.mock.calls[0][0].where).toEqual({
      id: { in: [theirs.id] },
      createdBySellerId: SELLER,
      deletedAt: null,
    });
    expect(data.items[0]).toMatchObject({
      result: 'BLOCKED',
      code: 'PRODUCT_NOT_FOUND',
      title: null,
      sizes: [],
    });
    expect(data.outcome).toBe('NOTHING_PUBLISHED');
    expect(db.catalogProduct.updateMany).not.toHaveBeenCalled();
    expect(db.sellerListing.updateMany).not.toHaveBeenCalled();
  });

  it('ignores a sellerId in the request: the seller always comes from the login', async () => {
    const theirs = product(9, { createdBySellerId: OTHER_SELLER });
    const { db, service } = setup([theirs]);
    await service.publish(actor, {
      ...selected(theirs.id),
      sellerId: OTHER_SELLER,
    } as BulkPublishDto);
    expect(
      db.catalogProduct.findMany.mock.calls[0][0].where.createdBySellerId,
    ).toBe(SELLER);
  });

  it("shows a listing blocked by our team with the team's reason, and leaves it blocked", async () => {
    const p = product(1, { catalogStatus: CatalogStatus.ACTIVE }, [
      {
        size: 'M',
        listing: {
          listingStatus: ListingStatus.BLOCKED,
          blockedReason: 'Fake brand photos',
        },
      },
    ]);
    const { db, service } = setup([p]);
    const { data } = await service.publish(actor, selected(p.id));
    expect(data.items[0].sizes[0]).toMatchObject({
      result: 'BLOCKED',
      code: 'LISTING_BLOCKED',
      reason: 'Fake brand photos',
    });
    expect(db.sellerListing.updateMany).not.toHaveBeenCalled();
  });

  it('uses the listing rules: seller not approved, size turned off', async () => {
    const p = product(1, {}, [
      { size: 'S', listing: {} },
      { size: 'M', listing: {} },
    ]);
    const { db, service } = setup([p], {
      seller: { onboardingStatus: SellerOnboardingStatus.UNDER_REVIEW },
    });
    const { data } = await service.publish(actor, selected(p.id));
    // the product itself may go live (as POST products/:id/status allows) …
    expect(data.items[0].result).toBe('PUBLISHED');
    // … its listings may not, and the seller is looked up once for all of them
    expect(sizesOf(data.items[0])).toEqual([
      ['S', 'BLOCKED', 'LISTING_SELLER_NOT_APPROVED'],
      ['M', 'BLOCKED', 'LISTING_SELLER_NOT_APPROVED'],
    ]);
    expect(db.seller.findUnique).toHaveBeenCalledTimes(1);

    const off = product(2, { catalogStatus: CatalogStatus.ACTIVE }, [
      { size: 'M', listing: {}, isActive: false },
    ]);
    const second = setup([off]);
    const r2 = await second.service.publish(actor, selected(off.id));
    expect(sizesOf(r2.data.items[0])).toEqual([
      ['M', 'BLOCKED', 'VARIANT_INACTIVE'],
    ]);
  });

  it('asks brand and product type approval once per brand / type, not per size', async () => {
    const p = product(1, { catalogStatus: CatalogStatus.ACTIVE }, [
      { size: 'S', listing: {} },
      { size: 'M', listing: {} },
      { size: 'L', listing: {} },
    ]);
    const { access, service } = setup([p]);
    const { data } = await service.publish(actor, selected(p.id));
    expect(data.listings.PUBLISHED).toBe(3);
    expect(access.assertBrandSellable).toHaveBeenCalledTimes(1);
    expect(access.assertCategorySellable).toHaveBeenCalledTimes(1);
  });

  it('reports a listing someone made live meanwhile as already live', async () => {
    const p = product(1, { catalogStatus: CatalogStatus.ACTIVE }, [
      { size: 'M', listing: {} },
    ]);
    const { db, service } = setup([p]);
    db.sellerListing.updateMany.mockResolvedValue({ count: 0 });
    db.sellerListing.findFirst.mockResolvedValue({
      listingStatus: ListingStatus.ACTIVE,
    });
    const { data } = await service.publish(actor, selected(p.id));
    expect(sizesOf(data.items[0])).toEqual([['M', 'ALREADY_LIVE', null]]);
    expect(data.outcome).toBe('NOTHING_TO_DO');
  });

  it('reports a product changed meanwhile and saves none of its listings', async () => {
    const p = product(1, {}, [{ size: 'M', listing: {} }]);
    const { db, service } = setup([p]);
    db.catalogProduct.updateMany.mockResolvedValue({ count: 0 });
    db.catalogProduct.findFirst.mockResolvedValue({
      catalogStatus: CatalogStatus.ARCHIVED,
    });
    const { data } = await service.publish(actor, selected(p.id));
    expect(data.items[0]).toMatchObject({
      result: 'BLOCKED',
      code: 'STATUS_CHANGED',
    });
    expect(sizesOf(data.items[0])).toEqual([
      ['M', 'SKIPPED', 'LISTING_PRODUCT_NOT_LIVE'],
    ]);
    expect(db.sellerListing.updateMany).not.toHaveBeenCalled();
  });

  it('needs at least one product when publishing a selection', async () => {
    const { service } = setup([]);
    await expect(service.publish(actor, selected())).rejects.toMatchObject({
      code: 'BULK_PUBLISH_NOTHING_SELECTED',
    });
  });

  describe('everything matching a filter', () => {
    const filtered = (expectedGroupCount?: number): BulkPublishDto => ({
      scope: 'FILTER',
      filter: { status: 'DRAFT' },
      expectedGroupCount,
    });

    it('needs the number of groups the list showed', async () => {
      const { service } = setup([]);
      await expect(service.publish(actor, filtered())).rejects.toMatchObject({
        code: 'BULK_PUBLISH_EXPECTED_COUNT',
      });
    });

    it('publishes every match of the signed-in seller, not just one page', async () => {
      const rows = [1, 2, 3].map((n) =>
        product(n, {}, [{ size: 'M', listing: {} }]),
      );
      const { db, service } = setup(rows);
      db.$queryRaw.mockResolvedValue(
        rows.map((r) => ({ id: r.id, group_key: `p:${r.id}` })),
      );
      const { data } = await service.publish(actor, filtered(3));

      const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
      expect(query.values).toContain(SELLER);
      expect(query.values).toContain(CatalogStatus.DRAFT);
      expect(data.items.map((i) => i.result)).toEqual([
        'PUBLISHED',
        'PUBLISHED',
        'PUBLISHED',
      ]);
    });

    it('publishes nothing when the list changed since the seller looked', async () => {
      const rows = [1, 2].map((n) => product(n));
      const { db, service } = setup(rows);
      db.$queryRaw.mockResolvedValue(
        rows.map((r) => ({ id: r.id, group_key: 'g:same' })),
      );
      await expect(service.publish(actor, filtered(2))).rejects.toMatchObject({
        code: 'BULK_SCOPE_CHANGED',
        details: { groups: 1, products: 2 },
      });
      expect(db.catalogProduct.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a filter matching more than 200 products instead of publishing some of them', async () => {
      const { db, service } = setup([]);
      db.$queryRaw.mockResolvedValue(
        Array.from({ length: 201 }, (_, i) => ({
          id: uid(10_000 + i),
          group_key: `p:${i}`,
        })),
      );
      await expect(service.publish(actor, filtered(201))).rejects.toMatchObject(
        {
          code: 'BULK_PUBLISH_TOO_MANY',
        },
      );
      expect(db.catalogProduct.findMany).not.toHaveBeenCalled();
    });
  });
});
