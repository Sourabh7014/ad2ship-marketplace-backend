import { Injectable } from '@nestjs/common';
import { SellerOnboardingStatus } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { SellerActor } from '@/modules/seller/seller-access';
import {
  CatalogActor,
  CatalogRole,
  SellerCatalogActor,
} from '../auth/catalog-role';

/**
 * Whose product a change is made for. Sellers: only their own (403 otherwise). Admins: any
 * seller's — the change then runs as that seller, so the seller's brand / category approvals
 * still apply. `userId` is the admin's id then; the product services do not store it.
 */
export function productOwner(
  actor: CatalogActor,
  ownerSellerId: string | null,
): SellerActor {
  if (actor.role === CatalogRole.SELLER) {
    if (ownerSellerId !== actor.sellerId)
      throw new AppError('PRODUCT_NOT_OWNER');
    return { sellerId: actor.sellerId, userId: actor.userId };
  }
  if (!ownerSellerId) throw new AppError('PRODUCT_WITHOUT_SELLER');
  return { sellerId: ownerSellerId, userId: actor.adminId };
}

/**
 * Who may add and change products on the shared /products routes. Handlers never repeat these
 * checks: they call this policy, then the seller product service does the work.
 */
@Injectable()
export class ProductPolicy {
  constructor(private readonly prisma: PrismaService) {}

  /** Sellers add products once their KYC is approved. */
  assertCanCreate(actor: SellerCatalogActor): SellerActor {
    if (actor.onboardingStatus !== SellerOnboardingStatus.APPROVED)
      throw new AppError('PRODUCT_SELLER_NOT_APPROVED');
    return { sellerId: actor.sellerId, userId: actor.userId };
  }

  /** 404 for a missing or deleted product, then productOwner(). */
  async assertCanModify(
    actor: CatalogActor,
    productId: string,
  ): Promise<SellerActor> {
    const product = await this.prisma.catalogProduct.findFirst({
      where: { id: productId, deletedAt: null },
      select: { createdBySellerId: true },
    });
    if (!product) throw new AppError('PRODUCT_NOT_FOUND');
    return productOwner(actor, product.createdBySellerId);
  }
}
