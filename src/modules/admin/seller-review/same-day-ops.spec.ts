/// <reference types="jest" />

import {
  NodeStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AdminAuditService } from '../audit/admin-audit.service';
import { SameDayOpsService } from './same-day-ops.service';

const pending = {
  id: 'w1',
  code: 'WH-1',
  sellerId: 's1',
  status: NodeStatus.PENDING_VERIFICATION as NodeStatus,
  seller: {
    onboardingStatus: SellerOnboardingStatus.APPROVED as SellerOnboardingStatus,
    accountStatus: SellerAccountStatus.ACTIVE as SellerAccountStatus,
  },
};

function setup(row: typeof pending | null, updated = 1) {
  const warehouse = {
    findFirst: jest.fn().mockResolvedValue(row),
    updateMany: jest.fn().mockResolvedValue({ count: updated }),
    findUniqueOrThrow: jest
      .fn()
      .mockResolvedValue({ ...row, status: NodeStatus.ACTIVE }),
  };
  const tx = { warehouse };
  const prisma = {
    warehouse,
    $transaction: (run: (db: typeof tx) => unknown) => run(tx),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new SameDayOpsService(
    prisma as unknown as PrismaService,
    audit as unknown as AdminAuditService,
  );
  return { service, warehouse, audit, tx };
}

describe('SameDayOpsService.approve', () => {
  const admin = { userId: 'a1' };

  it('activates a pending warehouse, records who verified it and logs it', async () => {
    const { service, warehouse, audit, tx } = setup(pending);
    const result = await service.approve(admin, 'w1');
    expect(result.data.status).toBe(NodeStatus.ACTIVE);
    expect(result.message).toBe('Warehouse WH-1 approved. It is now active.');
    expect(warehouse.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'w1', status: NodeStatus.PENDING_VERIFICATION },
      data: { status: NodeStatus.ACTIVE, verifiedById: 'a1' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      admin,
      expect.objectContaining({ action: 'WAREHOUSE_APPROVED', entityId: 'w1' }),
      tx,
    );
  });

  it.each([
    ['WAREHOUSE_NOT_FOUND', null],
    ['WAREHOUSE_NOT_PENDING', { ...pending, status: NodeStatus.ACTIVE }],
    ['WAREHOUSE_NOT_PENDING', { ...pending, status: NodeStatus.INACTIVE }],
    [
      'WAREHOUSE_SELLER_NOT_ACTIVE',
      {
        ...pending,
        seller: {
          ...pending.seller,
          onboardingStatus: SellerOnboardingStatus.UNDER_REVIEW,
        },
      },
    ],
    [
      'WAREHOUSE_SELLER_NOT_ACTIVE',
      {
        ...pending,
        seller: {
          ...pending.seller,
          accountStatus: SellerAccountStatus.SUSPENDED,
        },
      },
    ],
  ])('answers %s and changes nothing', async (code, row) => {
    const { service, warehouse } = setup(row);
    await expect(service.approve(admin, 'w1')).rejects.toMatchObject({ code });
    expect(warehouse.updateMany).not.toHaveBeenCalled();
  });

  it('answers STATUS_CHANGED when another admin was faster', async () => {
    const { service, audit } = setup(pending, 0);
    await expect(service.approve(admin, 'w1')).rejects.toMatchObject({
      code: 'STATUS_CHANGED',
    });
    expect(audit.record).not.toHaveBeenCalled();
  });
});
