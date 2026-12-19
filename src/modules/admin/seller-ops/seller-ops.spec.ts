/// <reference types="jest" />

import { ListingStatus } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AdminAuditService } from '../audit/admin-audit.service';
import { SellerOpsService } from './seller-ops.service';

const listing = (id: string, catalogProductId: string) => ({
  id,
  productVariant: { catalogProductId },
});

function setup(products: string[], listings: ReturnType<typeof listing>[]) {
  const prisma = {
    seller: { findFirst: jest.fn().mockResolvedValue({ id: 's1' }) },
    catalogProduct: {
      count: jest.fn().mockResolvedValue(22),
      findMany: jest.fn().mockResolvedValue(products.map((id) => ({ id }))),
    },
    sellerListing: {
      count: jest.fn().mockResolvedValue(64),
      findMany: jest.fn().mockResolvedValue(listings),
    },
  };
  const service = new SellerOpsService(
    prisma as unknown as PrismaService,
    {} as AdminAuditService,
  );
  return { prisma, service };
}

describe('SellerOpsService.listingsByProduct', () => {
  it('pages count products, and each product holds its sizes', async () => {
    const { service } = setup(
      ['p2', 'p1'],
      [listing('a', 'p1'), listing('b', 'p2'), listing('c', 'p1')],
    );
    const result = await service.listingsByProduct('s1', {});
    expect(result.meta).toMatchObject({ total_items: 22, total_pages: 2 });
    expect(result.listingCount).toBe(64);
    expect(result.data.map((p) => [p.id, p.listings.map((l) => l.id)])).toEqual(
      [
        ['p2', ['b']],
        ['p1', ['a', 'c']],
      ],
    );
  });

  it('applies the same filter to the products and to their sizes', async () => {
    const { prisma, service } = setup(['p1'], [listing('a', 'p1')]);
    await service.listingsByProduct('s1', { status: ListingStatus.DRAFT });
    const where = expect.objectContaining({
      sellerId: 's1',
      deletedAt: null,
      listingStatus: ListingStatus.DRAFT,
    });
    expect(prisma.catalogProduct.findMany.mock.calls[0][0].where).toEqual({
      variants: { some: { listings: { some: where } } },
    });
    expect(prisma.sellerListing.findMany.mock.calls[0][0].where).toEqual({
      AND: [where, { productVariant: { catalogProductId: { in: ['p1'] } } }],
    });
  });

  it('does not load listings for an empty page', async () => {
    const { prisma, service } = setup([], []);
    const result = await service.listingsByProduct('s1', { page: 9 });
    expect(result.data).toEqual([]);
    expect(prisma.sellerListing.findMany).not.toHaveBeenCalled();
  });
});
