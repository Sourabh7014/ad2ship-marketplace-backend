import { Injectable } from '@nestjs/common';
import {
  DeliveryType,
  NodeStatus,
  Prisma,
  SameDayStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import {
  DELIVERY_TYPE_LABEL,
  ONBOARDING_STATUS_LABEL,
  lowerFirst,
} from '@/common/messages/labels';
import { mapWarehouse } from '@/modules/seller/kyc/onboarding-snapshot';
import { AdminContext } from './seller-review.service';
import {
  ListWarehousesQueryDto,
  SameDayDecisionDto,
  ServiceAreasDto,
} from './dto';

/**
 * Same-day program operations: approve / reject / pause a warehouse for SAME_DAY,
 * and maintain the pincodes each warehouse serves (node_service_areas) — the input of the delivery promise.
 */
@Injectable()
export class SameDayOpsService {
  constructor(private readonly prisma: PrismaService) {}

  async listWarehouses(query: ListWarehousesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.WarehouseWhereInput = {
      deletedAt: null,
      ...(query.sameDayStatus ? { sameDayStatus: query.sameDayStatus } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.warehouse.count({ where }),
      this.prisma.warehouse.findMany({
        where,
        include: {
          seller: {
            select: { id: true, displayName: true, onboardingStatus: true },
          },
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map((w) => ({
        ...mapWarehouse(w),
        seller: w.seller && {
          id: w.seller.id.toString(),
          displayName: w.seller.displayName,
          onboardingStatus: w.seller.onboardingStatus,
          onboardingStatusLabel:
            ONBOARDING_STATUS_LABEL[w.seller.onboardingStatus],
        },
      })),
      meta: { page, limit, total },
    };
  }

  async decide(
    admin: AdminContext,
    warehouseId: bigint,
    dto: SameDayDecisionDto,
  ) {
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
      data: mapWarehouse(updated),
    };
  }

  async listServiceAreas(warehouseId: bigint) {
    const rows = await this.prisma.nodeServiceArea.findMany({
      where: { warehouseId },
      orderBy: [{ deliveryType: 'asc' }, { pincode: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id.toString(),
      pincode: r.pincode,
      deliveryType: r.deliveryType,
      deliveryTypeLabel: DELIVERY_TYPE_LABEL[r.deliveryType],
      tatHours: r.tatHours,
      partnerCode: r.partnerCode,
      codAllowed: r.codAllowed,
      isActive: r.isActive,
    }));
  }

  /** Replaces the pincode list of one delivery type for a warehouse (idempotent). */
  async replaceServiceAreas(warehouseId: bigint, dto: ServiceAreasDto) {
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
        warehouseId: warehouseId.toString(),
        deliveryType: dto.deliveryType,
        pincodes: pincodes.length,
      },
    };
  }
}
