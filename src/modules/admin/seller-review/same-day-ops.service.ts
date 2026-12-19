import { Injectable } from '@nestjs/common';
import {
  DeliveryType,
  NodeStatus,
  Prisma,
  SameDayStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
  Warehouse,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { DELIVERY_TYPE_LABEL, lowerFirst } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { AdminAuditService } from '../audit/admin-audit.service';
import { AdminContext } from './seller-review.service';

const warehouseSellerInclude = {
  seller: { select: { id: true, displayName: true, onboardingStatus: true } },
} satisfies Prisma.WarehouseInclude;

type WarehouseWithSeller = Prisma.WarehouseGetPayload<{
  include: typeof warehouseSellerInclude;
}>;
import {
  ListWarehousesQueryDto,
  SameDayDecisionDto,
  ServiceAreasDto,
} from './dto';

/**
 * Warehouse operations: approve a warehouse the seller added or moved after onboarding,
 * approve / reject / pause a warehouse for SAME_DAY, and maintain the pincodes each warehouse serves (node_service_areas) — the input of the delivery promise.
 * Returns rows; the controller shapes them with ./seller-review.resource.ts.
 */
@Injectable()
export class SameDayOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  listWarehouses(query: ListWarehousesQueryDto) {
    const where: Prisma.WarehouseWhereInput = {
      deletedAt: null,
      ...(query.sameDayStatus ? { sameDayStatus: query.sameDayStatus } : {}),
    };
    return paginate<WarehouseWithSeller>(
      this.prisma.warehouse,
      {
        where,
        include: warehouseSellerInclude,
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /**
   * PENDING_VERIFICATION → ACTIVE. Seller approval activates the warehouses of that moment; one
   * added or moved later waits for this. Same-day delivery has its own decision and is unchanged.
   */
  async approve(
    admin: AdminContext,
    warehouseId: string,
  ): Promise<MessageResult<Warehouse>> {
    const wh = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, deletedAt: null },
      include: { seller: true },
    });
    if (!wh) throw new AppError('WAREHOUSE_NOT_FOUND');
    if (wh.status !== NodeStatus.PENDING_VERIFICATION)
      throw new AppError('WAREHOUSE_NOT_PENDING');
    if (
      wh.seller &&
      (wh.seller.onboardingStatus !== SellerOnboardingStatus.APPROVED ||
        wh.seller.accountStatus !== SellerAccountStatus.ACTIVE)
    )
      throw new AppError('WAREHOUSE_SELLER_NOT_ACTIVE');

    const data = await this.prisma.$transaction(async (tx) => {
      // Conditional update: two admins acting at once cannot both approve it.
      const res = await tx.warehouse.updateMany({
        where: {
          id: wh.id,
          deletedAt: null,
          status: NodeStatus.PENDING_VERIFICATION,
        },
        data: {
          status: NodeStatus.ACTIVE,
          verifiedAt: new Date(),
          verifiedById: admin.userId,
        },
      });
      if (res.count !== 1) throw new AppError('STATUS_CHANGED');
      await this.audit.record(
        admin,
        {
          action: 'WAREHOUSE_APPROVED',
          entityType: 'warehouse',
          entityId: wh.id,
          changes: { status: NodeStatus.ACTIVE, sellerId: wh.sellerId },
        },
        tx,
      );
      return tx.warehouse.findUniqueOrThrow({ where: { id: wh.id } });
    });
    return {
      message: successText('WAREHOUSE_APPROVED', { code: wh.code }),
      data,
    };
  }

  async decide(
    admin: AdminContext,
    warehouseId: string,
    dto: SameDayDecisionDto,
  ): Promise<MessageResult<Warehouse>> {
    const wh = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, deletedAt: null },
      include: { seller: true },
    });
    if (!wh) throw new AppError('WAREHOUSE_NOT_FOUND');
    const reason = dto.reason || null;
    let data: Prisma.WarehouseUpdateInput;

    if (dto.decision === 'APPROVE') {
      if (
        !(
          [SameDayStatus.REQUESTED, SameDayStatus.SUSPENDED] as SameDayStatus[]
        ).includes(wh.sameDayStatus)
      ) {
        throw new AppError('SAME_DAY_NOTHING_TO_APPROVE');
      }
      if (wh.status !== NodeStatus.ACTIVE)
        throw new AppError('WAREHOUSE_NOT_VERIFIED');
      if (
        wh.seller &&
        (wh.seller.onboardingStatus !== SellerOnboardingStatus.APPROVED ||
          wh.seller.accountStatus !== SellerAccountStatus.ACTIVE)
      ) {
        throw new AppError('SAME_DAY_SELLER_NOT_ACTIVE');
      }
      if (wh.latitude === null || wh.longitude === null)
        throw new AppError('SAME_DAY_NO_LOCATION');
      const cutoff = dto.cutoff ?? wh.sameDayCutoff;
      if (!cutoff || !(cutoff > wh.openTime && cutoff < wh.closeTime)) {
        throw new AppError('SAME_DAY_CUTOFF_OUTSIDE_HOURS', {
          params: { open: wh.openTime, close: wh.closeTime },
          field: 'cutoff',
        });
      }
      const capacity = dto.dailyCapacity ?? wh.sameDayDailyCapacity;
      if (!capacity)
        throw new AppError('SAME_DAY_CAPACITY_REQUIRED', {
          field: 'dailyCapacity',
        });
      data = {
        sameDayStatus: SameDayStatus.APPROVED,
        sameDayCutoff: cutoff,
        sameDayDailyCapacity: capacity,
        sameDayHandlingMinutes:
          dto.handlingMinutes ?? wh.sameDayHandlingMinutes,
      };
    } else if (dto.decision === 'REJECT') {
      if (wh.sameDayStatus !== SameDayStatus.REQUESTED)
        throw new AppError('SAME_DAY_REJECT_NOT_PENDING');
      if (!reason) throw new AppError('REASON_REQUIRED', { field: 'reason' });
      data = { sameDayStatus: SameDayStatus.REJECTED };
    } else {
      if (wh.sameDayStatus !== SameDayStatus.APPROVED)
        throw new AppError('SAME_DAY_PAUSE_NOT_ACTIVE');
      if (!reason) throw new AppError('REASON_REQUIRED', { field: 'reason' });
      data = { sameDayStatus: SameDayStatus.SUSPENDED };
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.warehouse.update({
        where: { id: wh.id },
        data: {
          ...data,
          sameDayDecidedById: admin.userId,
          sameDayDecidedAt: new Date(),
          sameDayDecisionReason: reason,
        },
      });
      if (wh.sellerId) {
        await tx.sellerOnboardingEvent.create({
          data: {
            sellerId: wh.sellerId,
            eventType: 'SAME_DAY_DECIDED',
            actorId: admin.userId,
            reason,
            metadata: {
              warehouseId: wh.id.toString(),
              decision: dto.decision,
              sameDayStatus: row.sameDayStatus,
            },
          },
        });
      }
      return row;
    });

    const key =
      dto.decision === 'APPROVE'
        ? 'SAME_DAY_APPROVED'
        : dto.decision === 'REJECT'
          ? 'SAME_DAY_REJECTED'
          : 'SAME_DAY_PAUSED';
    return {
      message: successText(key, { code: wh.code }),
      data: updated,
    };
  }

  listServiceAreas(warehouseId: string) {
    return this.prisma.nodeServiceArea.findMany({
      where: { warehouseId },
      orderBy: [{ deliveryType: 'asc' }, { pincode: 'asc' }],
    });
  }

  /** Replaces the pincode list of one delivery type for a warehouse (idempotent). */
  async replaceServiceAreas(warehouseId: string, dto: ServiceAreasDto) {
    const wh = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, deletedAt: null },
    });
    if (!wh) throw new AppError('WAREHOUSE_NOT_FOUND');
    if (
      dto.deliveryType === DeliveryType.SAME_DAY &&
      wh.sameDayStatus !== SameDayStatus.APPROVED
    ) {
      throw new AppError('SAME_DAY_NOT_ACTIVE_FOR_AREAS');
    }
    const pincodes = [...new Set(dto.pincodes)];
    const fields = {
      tatHours: dto.tatHours,
      partnerCode: dto.partnerCode ?? null,
      codAllowed: dto.codAllowed ?? true,
      fulfillmentCost: dto.fulfillmentCost ?? null,
      isActive: true,
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.nodeServiceArea.deleteMany({
        where: {
          warehouseId,
          deliveryType: dto.deliveryType,
          pincode: { notIn: pincodes },
        },
      });
      await tx.nodeServiceArea.updateMany({
        where: {
          warehouseId,
          deliveryType: dto.deliveryType,
          pincode: { in: pincodes },
        },
        data: fields,
      });
      await tx.nodeServiceArea.createMany({
        data: pincodes.map((pincode) => ({
          warehouseId,
          pincode,
          deliveryType: dto.deliveryType,
          ...fields,
        })),
        skipDuplicates: true,
      });
    });
    return {
      message: successText('SERVICE_AREAS_SAVED', {
        count: pincodes.length,
        type: lowerFirst(DELIVERY_TYPE_LABEL[dto.deliveryType]),
        code: wh.code,
      }),
      data: {
        warehouseId,
        deliveryType: dto.deliveryType,
        pincodes: pincodes.length,
      },
    };
  }
}
