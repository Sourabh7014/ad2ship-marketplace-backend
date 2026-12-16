import { ListingStatus, MediaType, NodeStatus, Prisma } from '@prisma/client';

/** What a cart or wishlist card shows: brand and the first image. */
export const PRODUCT_CARD_INCLUDE = {
  brand: { select: { id: true, name: true } },
  media: {
    where: { mediaType: MediaType.IMAGE },
    orderBy: { sortOrder: 'asc' },
    take: 1,
    select: { id: true },
  },
} satisfies Prisma.CatalogProductInclude;

/** A listing with its seller's status and its stock in active warehouses only. */
export const OFFER_INCLUDE = {
  seller: {
    select: {
      id: true,
      displayName: true,
      accountStatus: true,
      onboardingStatus: true,
      deletedAt: true,
    },
  },
  inventory: {
    where: { warehouse: { status: NodeStatus.ACTIVE, deletedAt: null } },
    select: { onHand: true, reserved: true, safetyStock: true },
  },
} satisfies Prisma.SellerListingInclude;

/** Live listings of a size; shop-rules still checks each one's seller. */
export const LIVE_LISTINGS = {
  where: { listingStatus: ListingStatus.ACTIVE, deletedAt: null },
  include: OFFER_INCLUDE,
} satisfies Prisma.ProductVariant$listingsArgs;

export const CART_ITEM_INCLUDE = {
  sellerListing: {
    include: {
      ...OFFER_INCLUDE,
      productVariant: {
        include: { catalogProduct: { include: PRODUCT_CARD_INCLUDE } },
      },
    },
  },
} satisfies Prisma.CartItemInclude;

/** A product card with every size and its live listings, to work out price and stock. */
export const PRODUCT_WITH_OFFERS_INCLUDE = {
  ...PRODUCT_CARD_INCLUDE,
  variants: {
    orderBy: { sizeSortOrder: 'asc' },
    include: { listings: LIVE_LISTINGS },
  },
} satisfies Prisma.CatalogProductInclude;

/**
 * PRODUCT_WITH_OFFERS_INCLUDE with the stock of these warehouses only, so shop-rules.ts picks the
 * price and sizes a same-day order would get. undefined = every active warehouse.
 */
export function productWithOffersInclude(
  nodeIds?: string[],
): typeof PRODUCT_WITH_OFFERS_INCLUDE {
  if (!nodeIds) return PRODUCT_WITH_OFFERS_INCLUDE;
  const { where, select } = OFFER_INCLUDE.inventory;
  // Same shape, one more condition: the row type stays ProductWithOffersRow.
  return {
    ...PRODUCT_CARD_INCLUDE,
    variants: {
      ...PRODUCT_WITH_OFFERS_INCLUDE.variants,
      include: {
        listings: {
          ...LIVE_LISTINGS,
          include: {
            ...OFFER_INCLUDE,
            inventory: {
              where: { ...where, warehouseId: { in: nodeIds } } as typeof where,
              select,
            },
          },
        },
      },
    },
  };
}

export const WISHLIST_ITEM_INCLUDE = {
  catalogProduct: { include: PRODUCT_WITH_OFFERS_INCLUDE },
} satisfies Prisma.WishlistItemInclude;

/** Everything the product page shows, apart from the other colours. */
export const PRODUCT_DETAIL_INCLUDE = {
  ...PRODUCT_WITH_OFFERS_INCLUDE,
  media: {
    where: { mediaType: MediaType.IMAGE },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, altText: true },
  },
  category: {
    select: {
      id: true,
      name: true,
      isReturnable: true,
      isExchangeable: true,
      returnWindowDays: true,
      attributes: {
        orderBy: { sortOrder: 'asc' },
        select: { code: true, label: true },
      },
      parent: {
        select: {
          id: true,
          name: true,
          parent: { select: { id: true, name: true } },
        },
      },
    },
  },
  sizeChart: { select: { name: true, unit: true, measurements: true } },
} satisfies Prisma.CatalogProductInclude;

/** Other colours of a style: the first image is enough. */
export const OTHER_COLOUR_SELECT = {
  id: true,
  baseColour: true,
  media: PRODUCT_CARD_INCLUDE.media,
} satisfies Prisma.CatalogProductSelect;

/** A size with its product and live listings, to add it to the cart. */
export const VARIANT_FOR_SALE_INCLUDE = {
  catalogProduct: {
    select: { id: true, catalogStatus: true, deletedAt: true },
  },
  listings: LIVE_LISTINGS,
} satisfies Prisma.ProductVariantInclude;

/** One listing with its size and product, to add it to the cart or change its quantity. */
export const LISTING_FOR_SALE_INCLUDE = {
  ...OFFER_INCLUDE,
  productVariant: {
    include: {
      catalogProduct: {
        select: { id: true, catalogStatus: true, deletedAt: true },
      },
    },
  },
} satisfies Prisma.SellerListingInclude;

export type CartItemRow = Prisma.CartItemGetPayload<{
  include: typeof CART_ITEM_INCLUDE;
}>;
export type WishlistItemRow = Prisma.WishlistItemGetPayload<{
  include: typeof WISHLIST_ITEM_INCLUDE;
}>;
export type ListingForSale = Prisma.SellerListingGetPayload<{
  include: typeof LISTING_FOR_SALE_INCLUDE;
}>;
export type ProductWithOffersRow = Prisma.CatalogProductGetPayload<{
  include: typeof PRODUCT_WITH_OFFERS_INCLUDE;
}>;
export type ProductDetailRow = Prisma.CatalogProductGetPayload<{
  include: typeof PRODUCT_DETAIL_INCLUDE;
}>;
export type OtherColourRow = Prisma.CatalogProductGetPayload<{
  select: typeof OTHER_COLOUR_SELECT;
}>;
