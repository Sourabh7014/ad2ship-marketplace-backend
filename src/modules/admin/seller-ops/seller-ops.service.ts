import { Injectable } from '@nestjs/common';
import {
  ListingStatus,
  OnboardingEventType,
  Prisma,
  Seller,
  SellerAccountStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { SELLER_ACCOUNT_STATUS_LABEL } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult, PaginationMeta } from '@/common/utils/response-builder';
import { balanceInclude } from '@/modules/seller/inventory/inventory.service';
import {
  ListingRow,
  listingInclude,
} from '@/modules/seller/listings/listings.service';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  AdminInventoryQueryDto,
  AdminListingQueryDto,
  BlockListingDto,
  PageQueryDto,
  ReactivateSellerDto,
  SuspendSellerDto,
} from './dto';

type BalanceRow = Prisma.InventoryBalanceGetPayload<{
  include: typeof balanceInclude;
}>;

/** A product with the seller's listings (sizes) of it. */
export interface ListedProduct {
  id: string;
  listings: ListingRow[];
}

/**
 * An approved seller's account after onboarding: suspend / block and reactivate it, see its
 * listings and stock, block a listing that breaks policy.
 *
 * Suspending stops the seller panel at once (the seller JWT strategy checks account_status on
 * every request) and keeps listings as they are, so a temporary suspension is undone in one step.
 * Buyer-facing queries must therefore also require the seller's account_status = ACTIVE (as they
 * must require the product to be ACTIVE); a listing cannot be made live while it is not.
 */
@Injectable()
export class SellerOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  // -------------------------------------------------------- account status

  async suspend(
    admin: AdminContext,
    sellerId: string,
    dto: SuspendSellerDto,
  ): Promise<MessageResult<Seller>> {
    const seller = await this.findSeller(sellerId);
    const target = SellerAccountStatus[dto.status ?? 'SUSPENDED'];
    if (seller.accountStatus === target)
      throw new AppError('SELLER_ALREADY_IN_STATUS', {
        params: { status: SELLER_ACCOUNT_STATUS_LABEL[target].toLowerCase() },
      });
    const data = await this.changeStatus(
      admin,
      seller,
      target,
      OnboardingEventType.ACCOUNT_SUSPENDED,
      dto.reason,
    );
    return {
      message: successText(
        target === SellerAccountStatus.BLOCKED
          ? 'SELLER_ACCOUNT_BLOCKED'
          : 'SELLER_ACCOUNT_SUSPENDED',
      ),
      data,
    };
  }

  async reactivate(
    admin: AdminContext,
    sellerId: string,
    dto: ReactivateSellerDto,
  ): Promise<MessageResult<Seller>> {
    const seller = await this.findSeller(sellerId);
    if (seller.accountStatus === SellerAccountStatus.ACTIVE)
      throw new AppError('SELLER_ALREADY_IN_STATUS', {
        params: { status: 'active' },
      });
    const data = await this.changeStatus(
      admin,
      seller,
      SellerAccountStatus.ACTIVE,
      OnboardingEventType.ACCOUNT_REACTIVATED,
      dto.reason,
    );
    return { message: successText('SELLER_ACCOUNT_REACTIVATED'), data };
  }

  // -------------------------------------------------------------- listings

  /** Every not-deleted listing of the seller, last changed first. */
  async listings(sellerId: string, query: AdminListingQueryDto) {
    await this.findSeller(sellerId);
    return paginate<ListingRow>(
      this.prisma.sellerListing,
      {
        where: this.listingWhere(sellerId, query),
        include: listingInclude,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /**
   * The same listings grouped by product. A listing is one size, so a seller has more listings
   * than products: pages and `meta.total_items` count products here, `listingCount` the listings.
   * Newest product first; with a filter, a product shows only the sizes that match it.
   */
  async listingsByProduct(
    sellerId: string,
    query: AdminListingQueryDto,
  ): Promise<{
    data: ListedProduct[];
    meta: PaginationMeta;
    listingCount: number;
  }> {
    await this.findSeller(sellerId);
    const where = this.listingWhere(sellerId, query);
    const [products, listingCount] = await Promise.all([
      paginate<{ id: string }>(
        this.prisma.catalogProduct,
        {
          where: { variants: { some: { listings: { some: where } } } },
          select: { id: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        },
        { page: query.page, per_page: query.limit ?? 20 },
      ),
      this.prisma.sellerListing.count({ where }),
    ]);
    const ids = products.data.map((p) => p.id);
    const rows: ListingRow[] = ids.length
      ? await this.prisma.sellerListing.findMany({
          where: {
            AND: [where, { productVariant: { catalogProductId: { in: ids } } }],
          },
          include: listingInclude,
          orderBy: [
            { productVariant: { sizeSortOrder: 'asc' } },
            { id: 'asc' },
          ],
        })
      : [];
    return {
      data: ids.flatMap((id) => {
        const listings = rows.filter(
          (r) => r.productVariant.catalogProductId === id,
        );
        return listings.length ? [{ id, listings }] : [];
      }),
      meta: products.meta,
      listingCount,
    };
  }

  private listingWhere(
    sellerId: string,
    query: AdminListingQueryDto,
  ): Prisma.SellerListingWhereInput {
    const where: Prisma.SellerListingWhereInput = {
      sellerId,
      deletedAt: null,
      listingStatus: query.status,
    };
    if (query.q)
      where.OR = [
        { sellerSku: { contains: query.q, mode: 'insensitive' } },
        {
          productVariant: {
            catalogProduct: {
              title: { contains: query.q, mode: 'insensitive' },
            },
          },
        },
        {
          productVariant: { variantCode: { contains: query.q.toUpperCase() } },
        },
      ];
    return where;
  }

  /** The seller cannot make a BLOCKED listing live (or delete and re-add it to escape the block). */
  async blockListing(
    admin: AdminContext,
    sellerId: string,
    listingId: string,
    dto: BlockListingDto,
  ): Promise<ListingRow> {
    const listing = await this.findListing(sellerId, listingId);
    if (listing.listingStatus === ListingStatus.BLOCKED)
      throw new AppError('LISTING_ALREADY_BLOCKED');
    const reason = dto.reason.trim();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.sellerListing.updateMany({
        where: {
          id: listingId,
          deletedAt: null,
          listingStatus: listing.listingStatus,
        },
        data: { listingStatus: ListingStatus.BLOCKED, blockedReason: reason },
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      await this.audit.record(
        admin,
        {
          action: 'LISTING_BLOCKED',
          entityType: 'seller_listing',
          entityId: listingId,
          reason,
          changes: { sellerId, from: listing.listingStatus },
        },
        tx,
      );
    });
    return this.getListing(listingId);
  }

  /** Back to PAUSED: the seller decides when it goes live again (with the usual checks). */
  async unblockListing(
    admin: AdminContext,
    sellerId: string,
    listingId: string,
  ): Promise<ListingRow> {
    const listing = await this.findListing(sellerId, listingId);
    if (listing.listingStatus !== ListingStatus.BLOCKED)
      throw new AppError('LISTING_NOT_BLOCKED');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.sellerListing.updateMany({
        where: {
          id: listingId,
          deletedAt: null,
          listingStatus: ListingStatus.BLOCKED,
        },
        data: { listingStatus: ListingStatus.PAUSED, blockedReason: null },
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      await this.audit.record(
        admin,
        {
          action: 'LISTING_UNBLOCKED',
          entityType: 'seller_listing',
          entityId: listingId,
          changes: { sellerId },
        },
        tx,
      );
    });
    return this.getListing(listingId);
  }

  // ------------------------------------------------------------- inventory

  /** Stock per (listing × warehouse) of the seller's not-deleted listings. */
  async inventory(sellerId: string, query: AdminInventoryQueryDto) {
    await this.findSeller(sellerId);
    return paginate<BalanceRow>(
      this.prisma.inventoryBalance,
      {
        where: {
          warehouseId: query.warehouseId,
          sellerListing: {
            sellerId,
            deletedAt: null,
            ...(query.q
              ? { sellerSku: { contains: query.q, mode: 'insensitive' } }
              : {}),
          },
        },
        include: balanceInclude,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** The append-only stock history of one balance, newest first. */
  async movements(sellerId: string, balanceId: string, query: PageQueryDto) {
    const balance = await this.prisma.inventoryBalance.findFirst({
      where: { id: balanceId, sellerListing: { sellerId } },
      select: { id: true },
    });
    if (!balance) throw new AppError('INVENTORY_NOT_FOUND');
    return paginate(
      this.prisma.inventoryMovement,
      {
        where: { inventoryBalanceId: balanceId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 50 },
    );
  }

  // ----------------------------------------------------------------- helpers

  private async changeStatus(
    admin: AdminContext,
    seller: Seller,
    to: SellerAccountStatus,
    eventType: OnboardingEventType,
    reason?: string,
  ): Promise<Seller> {
    const note = reason?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.seller.updateMany({
        where: { id: seller.id, accountStatus: seller.accountStatus },
        data: { accountStatus: to },
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      await tx.sellerOnboardingEvent.create({
        data: {
          sellerId: seller.id,
          eventType,
          actorId: admin.userId,
          reason: note,
          metadata: {
            fromAccountStatus: seller.accountStatus,
            toAccountStatus: to,
          },
        },
      });
      await this.audit.record(
        admin,
        {
          action:
            to === SellerAccountStatus.ACTIVE
              ? 'SELLER_REACTIVATED'
              : `SELLER_${to}`,
          entityType: 'seller',
          entityId: seller.id,
          reason: note,
          changes: { accountStatus: to, from: seller.accountStatus },
        },
        tx,
      );
    });
    return this.prisma.seller.findUniqueOrThrow({ where: { id: seller.id } });
  }

  private async findSeller(sellerId: string): Promise<Seller> {
    const seller = await this.prisma.seller.findFirst({
      where: { id: sellerId, deletedAt: null },
    });
    if (!seller) throw new AppError('SELLER_NOT_FOUND');
    return seller;
  }

  private async findListing(sellerId: string, listingId: string) {
    const listing = await this.prisma.sellerListing.findFirst({
      where: { id: listingId, sellerId, deletedAt: null },
    });
    if (!listing) throw new AppError('LISTING_NOT_FOUND');
    return listing;
  }

  private getListing(id: string) {
    return this.prisma.sellerListing.findUniqueOrThrow({
      where: { id },
      include: listingInclude,
    });
  }
}
