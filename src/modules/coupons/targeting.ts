import { Prisma, CouponDiscountType } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';

export const extraKeys = [
  'productId',
  'variantId',
  'listingId',
  'collectionId',
  'excludedProductId',
  'excludedListingId',
] as const;
export type ExtraTargets = Partial<
  Record<(typeof extraKeys)[number], string[]>
>;

export function rewards(c: {
  discountType: CouponDiscountType;
  buyQuantity?: number | null;
  rewardQuantity?: number | null;
  repeatLimit?: number | null;
}) {
  const buy = c.discountType === 'BUY_X_GET_Y';
  if (
    buy
      ? !c.buyQuantity ||
        !c.rewardQuantity ||
        (c.repeatLimit != null && c.repeatLimit <= 0)
      : c.buyQuantity != null ||
        c.rewardQuantity != null ||
        c.repeatLimit != null
  )
    throw new AppError('COUPON_REWARD_INVALID');
}

/** One relation per dimension. Never accept a missing/deleted/foreign listing as a wildcard. */
export async function checkProducts(
  tx: Prisma.TransactionClient,
  targets: ExtraTargets,
  sellers?: string[],
) {
  const own: Prisma.SellerListingWhereInput = {
    deletedAt: null,
    ...(sellers?.length ? { sellerId: { in: sellers } } : {}),
  };
  for (const key of extraKeys) {
    const ids = targets[key];
    if (ids === undefined) continue;
    if (!ids?.length)
      throw new AppError('COUPON_TARGET_INVALID', { field: key + 's' });
    let count: number;
    if (key === 'collectionId')
      count = await tx.collection.count({
        where: { id: { in: ids }, isActive: true },
      });
    else {
      const byProduct = key === 'productId' || key === 'excludedProductId';
      const rows = await tx.sellerListing.findMany({
        where: {
          ...own,
          ...(byProduct
            ? { productVariant: { catalogProductId: { in: ids } } }
            : key === 'variantId'
              ? { productVariantId: { in: ids } }
              : { id: { in: ids } }),
        },
        select: {
          id: true,
          productVariantId: true,
          productVariant: { select: { catalogProductId: true } },
        },
      });
      count = new Set(
        rows.map((l) =>
          byProduct
            ? l.productVariant.catalogProductId
            : key === 'variantId'
              ? l.productVariantId
              : l.id,
        ),
      ).size;
    }
    if (count !== ids.length)
      throw new AppError('COUPON_TARGET_INVALID', { field: key + 's' });
  }
}
