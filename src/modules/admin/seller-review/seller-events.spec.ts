/// <reference types="jest" />

import { ConfigService } from '@nestjs/config';
import { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import { KycFileStorageService } from '@/common/storage/kyc-file-storage.service';
import { PrismaService } from '@/database/prisma.service';
import { SellerReviewService } from './seller-review.service';

function setup(seller: { id: string } | null = { id: 's1' }) {
  const prisma = {
    seller: { findFirst: jest.fn().mockResolvedValue(seller) },
    sellerOnboardingEvent: {
      count: jest.fn().mockResolvedValue(37),
      findMany: jest.fn().mockResolvedValue([{ id: 'e1' }]),
    },
  };
  const service = new SellerReviewService(
    prisma as unknown as PrismaService,
    {} as FieldEncryptionService,
    {} as KycFileStorageService,
    { get: jest.fn() } as unknown as ConfigService,
  );
  return { service, events: prisma.sellerOnboardingEvent };
}

describe('SellerReviewService.listEvents', () => {
  it('loads the newest 10 when no page or limit is given', async () => {
    const { service, events } = setup();
    const { meta } = await service.listEvents('s1', {});
    expect(events.findMany.mock.calls[0][0]).toMatchObject({
      where: { sellerId: 's1' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 10,
    });
    expect(meta).toEqual({
      total_pages: 4,
      total_items: 37,
      current_page: 1,
      per_page: 10,
    });
  });

  it('moves to the asked page', async () => {
    const { service, events } = setup();
    await service.listEvents('s1', { page: 3, limit: 5 });
    expect(events.findMany.mock.calls[0][0]).toMatchObject({
      skip: 10,
      take: 5,
    });
  });

  it('answers SELLER_NOT_FOUND for an unknown seller', async () => {
    const { service, events } = setup(null);
    await expect(service.listEvents('s1', {})).rejects.toMatchObject({
      code: 'SELLER_NOT_FOUND',
    });
    expect(events.findMany).not.toHaveBeenCalled();
  });
});
