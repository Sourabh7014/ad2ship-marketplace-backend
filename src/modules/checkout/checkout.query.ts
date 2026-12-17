import {
  ApprovalStatus,
  DeliveryType,
  MediaType,
  NodeStatus,
  Prisma,
} from '@prisma/client';
import { isValidPrice } from '@/modules/seller/products/catalog-rules';
import { accessIsCurrent } from '@/modules/seller/catalog-access/catalog-access.service';
import { SHIPPING_NODE } from '@/modules/user/shopping/delivery';
import { isOfferLive, isProductLive } from '@/modules/user/shopping/shop-rules';

/** The rows a checkout reads, and whether a listing may be sold at all. */

/** Works inside and outside a transaction. */
export type Db = Prisma.TransactionClient;

const CATEGORY_LINK = { id: true, isActive: true } as const;

export const CHECKOUT_LISTING_SELECT = {
  id: true,
  sellerId: true,
  sellerSku: true,
  mrp: true,
  sellingPrice: true,
  listingStatus: true,
  deletedAt: true,
  seller: {
    select: {
      id: true,
      displayName: true,
      legalName: true,
      accountStatus: true,
      onboardingStatus: true,
      deletedAt: true,
      sellerBrands: {
        where: { approvalStatus: ApprovalStatus.APPROVED },
        select: { brandId: true, approvalStatus: true, validUntil: true },
      },
      sellerCategories: {
        where: { approvalStatus: ApprovalStatus.APPROVED },
        select: { categoryId: true },
      },
    },
  },
  inventory: {
    where: { warehouse: { status: NodeStatus.ACTIVE, deletedAt: null } },
    select: { onHand: true, reserved: true, safetyStock: true },
  },
  productVariant: {
    select: {
      id: true,
      size: true,
      variantCode: true,
      isActive: true,
      catalogProduct: {
        select: {
          id: true,
          title: true,
          baseColour: true,
          gender: true,
          hsnCode: true,
          catalogStatus: true,
          deletedAt: true,
          brandId: true,
          brand: {
            select: {
              id: true,
              name: true,
              isActive: true,
              ownerSellerId: true,
            },
          },
          category: {
            select: {
              ...CATEGORY_LINK,
              parentId: true,
              parent: {
                select: {
                  ...CATEGORY_LINK,
                  parentId: true,
                  parent: { select: CATEGORY_LINK },
                },
              },
            },
          },
          media: {
            where: { mediaType: MediaType.IMAGE },
            orderBy: { sortOrder: 'asc' },
            take: 1,
            select: { id: true, fileKey: true },
          },
        },
      },
    },
  },
} satisfies Prisma.SellerListingSelect;

export type CheckoutListing = Prisma.SellerListingGetPayload<{
  select: typeof CHECKOUT_LISTING_SELECT;
}>;

/** The product type first, then its parents. */
export function categoryChain(listing: CheckoutListing) {
  const own = listing.productVariant.catalogProduct.category;
  return [own, own.parent, own.parent?.parent ?? null].filter(
    (c): c is NonNullable<typeof c> => !!c,
  );
}

/**
 * Live listing, size, product and seller, a valid price, and a seller that may still sell this
 * brand and category. Which of these failed is the seller's business: shoppers only learn that
 * the item cannot be bought.
 */
export function canBeSold(listing: CheckoutListing, today: Date): boolean {
  const { seller, productVariant } = listing;
  const product = productVariant.catalogProduct;
  const chain = categoryChain(listing);
  const brandAllowed =
    product.brand.ownerSellerId === seller.id ||
    seller.sellerBrands.some(
      (b) => b.brandId === product.brandId && accessIsCurrent(b, today),
    );
  return (
    isOfferLive(listing) &&
    productVariant.isActive &&
    isProductLive(product) &&
    isValidPrice(listing.mrp, listing.sellingPrice) &&
    product.brand.isActive &&
    brandAllowed &&
    chain.every((c) => c.isActive) &&
    chain.some((c) =>
      seller.sellerCategories.some((g) => g.categoryId === c.id),
    )
  );
}

const nodeSelect = (listingIds: string[], today: Date) =>
  ({
    id: true,
    deliveryType: true,
    tatHours: true,
    partnerCode: true,
    codAllowed: true,
    fulfillmentCost: true,
    warehouse: {
      select: {
        id: true,
        sellerId: true,
        name: true,
        code: true,
        city: true,
        state: true,
        stateCode: true,
        pincode: true,
        openTime: true,
        closeTime: true,
        weeklyOffDays: true,
        handlingDays: true,
        sameDayStatus: true,
        sameDayCutoff: true,
        sameDayHandlingMinutes: true,
        sameDayDailyCapacity: true,
        gstRegistration: {
          select: {
            id: true,
            type: true,
            gstin: true,
            stateCode: true,
            verificationStatus: true,
          },
        },
        capacities: {
          where: { date: today, deliveryType: DeliveryType.SAME_DAY },
          select: { maxOrders: true, bookedOrders: true },
        },
        inventory: {
          where: { sellerListingId: { in: listingIds } },
          select: {
            id: true,
            sellerListingId: true,
            onHand: true,
            reserved: true,
            safetyStock: true,
          },
        },
      },
    },
  }) satisfies Prisma.NodeServiceAreaSelect;

export type ServingArea = Prisma.NodeServiceAreaGetPayload<{
  select: ReturnType<typeof nodeSelect>;
}>;

/**
 * Warehouses that can ship (delivery.ts) and serve the pincode, of these sellers or of the
 * platform, with their stock of these listings. `today`: the Indian date.
 */
export function servingAreas(
  db: Db,
  pincode: string,
  sellerIds: string[],
  listingIds: string[],
  today: Date,
): Promise<ServingArea[]> {
  return db.nodeServiceArea.findMany({
    where: {
      pincode,
      isActive: true,
      warehouse: {
        AND: [
          SHIPPING_NODE,
          { OR: [{ sellerId: null }, { sellerId: { in: sellerIds } }] },
        ],
      },
    },
    select: nodeSelect(listingIds, today),
    orderBy: { id: 'asc' },
  });
}
