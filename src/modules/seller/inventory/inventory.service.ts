import { Injectable } from '@nestjs/common';
import {
  InventoryBalance,
  InventoryMovement,
  InventoryMovementType,
  NodeStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { SellerActor } from '../seller-access';
import {
  AdjustStockDto,
  InventoryListQueryDto,
  MovementListQueryDto,
  SetStockDto,
} from './inventory.dto';

export const balanceInclude = {
  warehouse: { select: { id: true, name: true, code: true } },
  sellerListing: {
    select: {
      id: true,
      sellerSku: true,
      listingStatus: true,
      productVariant: {
        select: {
          id: true,
          size: true,
          variantCode: true,
          catalogProduct: {
            select: { id: true, title: true, baseColour: true },
          },
        },
      },
    },
  },
} satisfies Prisma.InventoryBalanceInclude;

export type BalanceRow = Prisma.InventoryBalanceGetPayload<{
  include: typeof balanceInclude;
}>;

type Tx = Prisma.TransactionClient;

/**
 * Stock per (listing × warehouse). Every change is one atomic UPDATE … WHERE (so two requests can
 * never lose each other's update, and stock never drops below the reserved units) plus exactly one
 * inventory_movements row in the same transaction — the movement ledger is append-only.
 * available = on_hand − reserved − safety_stock.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  list(sellerId: string, query: InventoryListQueryDto) {
    const listing: Prisma.SellerListingWhereInput = {
      sellerId,
      deletedAt: null,
    };
    if (query.productId)
      listing.productVariant = { catalogProductId: query.productId };
    if (query.q)
      listing.OR = [
        { sellerSku: { contains: query.q, mode: 'insensitive' } },
        {
          productVariant: {
            catalogProduct: {
              title: { contains: query.q, mode: 'insensitive' },
            },
          },
        },
      ];
    return paginate<BalanceRow>(
      this.prisma.inventoryBalance,
      {
        where: {
          sellerListing: listing,
          sellerListingId: query.sellerListingId,
          warehouseId: query.warehouseId,
        },
        include: balanceInclude,
        orderBy: [{ updatedAt: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** Set the absolute stock count (and optionally the safety stock). */
  async setStock(
    actor: SellerActor,
    dto: SetStockDto,
  ): Promise<MessageResult<BalanceRow>> {
    const { sellerId } = actor;
    await this.ownListing(sellerId, dto.sellerListingId);
    await this.ownWarehouse(sellerId, dto.warehouseId);

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryBalance.findUnique({
        where: {
          sellerListingId_warehouseId: {
            sellerListingId: dto.sellerListingId,
            warehouseId: dto.warehouseId,
          },
        },
      });

      if (!current) {
        const created = await this.createBalance(tx, dto);
        await this.writeMovement(tx, actor, created.id, {
          movementType: InventoryMovementType.INITIAL,
          onHandDelta: dto.onHand,
          note: dto.note,
        });
        return { id: created.id, changed: true };
      }

      const safetyStock = dto.safetyStock ?? current.safetyStock;
      if (dto.onHand === current.onHand && safetyStock === current.safetyStock)
        return { id: current.id, changed: false };
      if (dto.onHand < current.reserved)
        throw new AppError('STOCK_BELOW_RESERVED', {
          params: { reserved: current.reserved },
          field: 'onHand',
        });

      // Atomic compare-and-set: only if nobody changed on_hand meanwhile, and never below reserved.
      const { count } = await tx.inventoryBalance.updateMany({
        where: {
          id: current.id,
          onHand: current.onHand,
          reserved: { lte: dto.onHand },
        },
        data: { onHand: dto.onHand, safetyStock },
      });
      if (!count) await this.explainFailedUpdate(tx, current.id, dto.onHand);

      await this.writeMovement(tx, actor, current.id, {
        movementType: InventoryMovementType.ADJUSTMENT,
        onHandDelta: dto.onHand - current.onHand,
        note:
          dto.note ??
          (safetyStock !== current.safetyStock
            ? `Safety stock ${current.safetyStock} → ${safetyStock}`
            : null),
      });
      return { id: current.id, changed: true };
    });

    return {
      message: successText(result.changed ? 'STOCK_SAVED' : 'STOCK_UNCHANGED'),
      data: await this.getRow(result.id),
    };
  }

  /** Relative change: ADJUSTMENT (± units) or MARKED_DAMAGED (units move from on hand to damaged). */
  async adjust(actor: SellerActor, dto: AdjustStockDto): Promise<BalanceRow> {
    const balance = await this.resolveBalance(actor.sellerId, dto);

    let onHandDelta: number;
    let damagedDelta = 0;
    if (dto.type === 'MARKED_DAMAGED') {
      if (dto.delta <= 0)
        throw new AppError('DAMAGED_DELTA_INVALID', { field: 'delta' });
      onHandDelta = -dto.delta;
      damagedDelta = dto.delta;
    } else {
      if (dto.delta === 0)
        throw new AppError('STOCK_DELTA_INVALID', { field: 'delta' });
      onHandDelta = dto.delta;
    }

    await this.prisma.$transaction(async (tx) => {
      // The schema's atomic pattern: 0 rows ⇒ the change would take stock below the reserved units.
      const rows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE inventory_balances
        SET on_hand = on_hand + ${onHandDelta},
            damaged = damaged + ${damagedDelta},
            updated_at = now()
        WHERE id = ${balance.id}::uuid
          AND on_hand + ${onHandDelta} >= reserved
        RETURNING id`;
      if (!rows.length) {
        const now = await tx.inventoryBalance.findUnique({
          where: { id: balance.id },
          select: { reserved: true },
        });
        throw new AppError('STOCK_BELOW_RESERVED', {
          params: { reserved: now?.reserved ?? balance.reserved },
          field: 'delta',
        });
      }
      await this.writeMovement(tx, actor, balance.id, {
        movementType: InventoryMovementType[dto.type],
        onHandDelta,
        damagedDelta,
        note: dto.note,
      });
    });
    return this.getRow(balance.id);
  }

  async movements(
    sellerId: string,
    balanceId: string,
    query: MovementListQueryDto,
  ) {
    await this.ownBalance(sellerId, balanceId);
    return paginate<InventoryMovement>(
      this.prisma.inventoryMovement,
      {
        where: { inventoryBalanceId: balanceId },
        orderBy: [{ createdAt: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 50 },
    );
  }

  // ----------------------------------------------------------------- helpers

  private getRow(id: string) {
    return this.prisma.inventoryBalance.findUniqueOrThrow({
      where: { id },
      include: balanceInclude,
    });
  }

  private async ownListing(sellerId: string, id: string) {
    const listing = await this.prisma.sellerListing.findFirst({
      where: { id, sellerId, deletedAt: null },
      select: { id: true },
    });
    if (!listing)
      throw new AppError('LISTING_NOT_FOUND', { field: 'sellerListingId' });
  }

  private async ownWarehouse(sellerId: string, id: string) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id, sellerId, deletedAt: null },
      select: { status: true },
    });
    if (!warehouse)
      throw new AppError('WAREHOUSE_NOT_FOUND', { field: 'warehouseId' });
    if (warehouse.status === NodeStatus.INACTIVE)
      throw new AppError('WAREHOUSE_INACTIVE', { field: 'warehouseId' });
  }

  private async ownBalance(
    sellerId: string,
    id: string,
  ): Promise<InventoryBalance> {
    const balance = await this.prisma.inventoryBalance.findFirst({
      where: { id, sellerListing: { sellerId } },
    });
    if (!balance) throw new AppError('INVENTORY_NOT_FOUND');
    return balance;
  }

  private async resolveBalance(sellerId: string, dto: AdjustStockDto) {
    if (dto.inventoryBalanceId)
      return this.ownBalance(sellerId, dto.inventoryBalanceId);
    if (!dto.sellerListingId || !dto.warehouseId)
      throw new AppError('INVENTORY_TARGET_REQUIRED', {
        field: 'inventoryBalanceId',
      });
    const balance = await this.prisma.inventoryBalance.findFirst({
      where: {
        sellerListingId: dto.sellerListingId,
        warehouseId: dto.warehouseId,
        sellerListing: { sellerId },
      },
    });
    // No record yet: set the opening stock with PUT /seller/inventory first.
    if (!balance) throw new AppError('INVENTORY_NOT_FOUND');
    return balance;
  }

  /** A parallel request may create the same record first — answer "refresh and try again". */
  private async createBalance(tx: Tx, dto: SetStockDto) {
    try {
      return await tx.inventoryBalance.create({
        data: {
          sellerListingId: dto.sellerListingId,
          warehouseId: dto.warehouseId,
          onHand: dto.onHand,
          safetyStock: dto.safetyStock ?? 0,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      )
        throw new AppError('STATUS_CHANGED');
      throw err;
    }
  }

  private async explainFailedUpdate(
    tx: Tx,
    id: string,
    onHand: number,
  ): Promise<never> {
    const now = await tx.inventoryBalance.findUnique({
      where: { id },
      select: { reserved: true },
    });
    if (now && now.reserved > onHand)
      throw new AppError('STOCK_BELOW_RESERVED', {
        params: { reserved: now.reserved },
        field: 'onHand',
      });
    throw new AppError('STATUS_CHANGED');
  }

  private writeMovement(
    tx: Tx,
    actor: SellerActor,
    inventoryBalanceId: string,
    m: {
      movementType: InventoryMovementType;
      onHandDelta?: number;
      damagedDelta?: number;
      note?: string | null;
    },
  ) {
    return tx.inventoryMovement.create({
      data: {
        inventoryBalanceId,
        movementType: m.movementType,
        onHandDelta: m.onHandDelta ?? 0,
        damagedDelta: m.damagedDelta ?? 0,
        actorId: actor.userId,
        note: m.note ?? null,
      },
    });
  }
}
