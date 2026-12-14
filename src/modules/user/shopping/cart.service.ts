import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { AddToCartDto } from './dto/shopping.dto';
import {
  CART_ITEM_INCLUDE,
  CartItemRow,
  LISTING_FOR_SALE_INCLUDE,
  ListingForSale,
  VARIANT_FOR_SALE_INCLUDE,
} from './shop.query';
import {
  CartView,
  MAX_CART_ITEMS,
  assertQuantity,
  buildCartView,
  isOfferLive,
  isProductLive,
  offerStock,
  pickOffer,
} from './shop-rules';

type Tx = Prisma.TransactionClient;

/** What to add: a listing, or a size (then the best offer is chosen), of an optional product. */
export interface CartTarget extends AddToCartDto {
  /** Move-to-cart from the wishlist: the size must belong to this product. */
  productId?: string;
}

/**
 * The shopper's cart (one per user, created on first add). Items point at a seller's listing,
 * so the price is always the listing's current price. Stock is checked when an item is added or
 * its quantity changes, and shown again each time the cart is read (it may have run out since).
 */
@Injectable()
export class UserCartService {
  constructor(private readonly prisma: PrismaService) {}

  async view(userId: string, db: Tx | PrismaService = this.prisma) {
    const rows: CartItemRow[] = await db.cartItem.findMany({
      where: { cart: { userId } },
      include: CART_ITEM_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return buildCartView(rows);
  }

  /** For the cart badge: different items and units, without loading them. */
  async count(userId: string) {
    const { _count, _sum } = await this.prisma.cartItem.aggregate({
      where: { cart: { userId } },
      _count: { _all: true },
      _sum: { quantity: true },
    });
    return { itemCount: _count._all, totalQuantity: _sum.quantity ?? 0 };
  }

  /** Adding an item that is already in the cart raises its quantity. */
  async add(userId: string, dto: AddToCartDto): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      await this.addInTx(tx, userId, dto);
      return this.view(userId, tx);
    });
  }

  async addInTx(tx: Tx, userId: string, target: CartTarget): Promise<void> {
    const cart = await tx.cart.upsert({
      where: { userId },
      create: { userId },
      update: { updatedAt: new Date() },
      select: { id: true },
    });
    const { listingId, stock } = await this.resolveOffer(tx, cart.id, target);
    const key = { cartId: cart.id, sellerListingId: listingId };
    const existing = await tx.cartItem.findUnique({
      where: { cartId_sellerListingId: key },
      select: { quantity: true },
    });
    if (!existing) {
      const items = await tx.cartItem.count({ where: { cartId: cart.id } });
      if (items >= MAX_CART_ITEMS)
        throw new AppError('CART_FULL', { params: { max: MAX_CART_ITEMS } });
    }
    const quantity = (existing?.quantity ?? 0) + (target.quantity ?? 1);
    assertQuantity(quantity, stock);
    await tx.cartItem.upsert({
      where: { cartId_sellerListingId: key },
      create: { ...key, quantity },
      update: { quantity },
    });
  }

  /** Sets the quantity; it must be in stock (lowering it below the stock is how a shopper fixes NOT_ENOUGH_STOCK). */
  async setQuantity(
    userId: string,
    itemId: string,
    quantity: number,
  ): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const item = await this.findOwn(tx, userId, itemId);
      const listing = await tx.sellerListing.findUnique({
        where: { id: item.sellerListingId },
        include: LISTING_FOR_SALE_INCLUDE,
      });
      if (!listing || !isListingForSale(listing))
        throw new AppError('PRODUCT_UNAVAILABLE');
      assertQuantity(quantity, offerStock(listing));
      await tx.cartItem.update({ where: { id: item.id }, data: { quantity } });
      return this.view(userId, tx);
    });
  }

  async remove(userId: string, itemId: string): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const item = await this.findOwn(tx, userId, itemId);
      await tx.cartItem.delete({ where: { id: item.id } });
      return this.view(userId, tx);
    });
  }

  async clear(userId: string): Promise<CartView> {
    await this.prisma.cartItem.deleteMany({ where: { cart: { userId } } });
    return this.view(userId);
  }

  /** The user's cart row, or CART_ITEM_NOT_FOUND. */
  async findOwn(db: Tx | PrismaService, userId: string, itemId: string) {
    const item = await db.cartItem.findFirst({
      where: { id: itemId, cart: { userId } },
    });
    if (!item) throw new AppError('CART_ITEM_NOT_FOUND');
    return item;
  }

  // -------------------------------------------------------------------------

  /**
   * The listing to add and its stock. A size uses the listing already in the cart when it can
   * still be bought, else the best live offer (in stock, cheapest).
   */
  private async resolveOffer(
    tx: Tx,
    cartId: string,
    target: CartTarget,
  ): Promise<{ listingId: string; stock: number }> {
    if (target.listingId) {
      const listing = await tx.sellerListing.findUnique({
        where: { id: target.listingId },
        include: LISTING_FOR_SALE_INCLUDE,
      });
      if (!listing || !isListingForSale(listing))
        throw new AppError('PRODUCT_UNAVAILABLE', { field: 'listingId' });
      if (
        target.productId &&
        listing.productVariant.catalogProductId !== target.productId
      )
        throw new AppError('SIZE_NOT_OF_PRODUCT', { field: 'listingId' });
      return { listingId: listing.id, stock: offerStock(listing) };
    }

    if (!target.variantId)
      throw new AppError('SIZE_REQUIRED', { field: 'variantId' });
    const variant = await tx.productVariant.findUnique({
      where: { id: target.variantId },
      include: VARIANT_FOR_SALE_INCLUDE,
    });
    if (target.productId && variant?.catalogProductId !== target.productId)
      throw new AppError('SIZE_NOT_OF_PRODUCT', { field: 'variantId' });
    if (!variant || !variant.isActive || !isProductLive(variant.catalogProduct))
      throw new AppError('PRODUCT_UNAVAILABLE', { field: 'variantId' });

    const inCart = await tx.cartItem.findMany({
      where: { cartId, sellerListing: { productVariantId: variant.id } },
      select: { sellerListingId: true },
    });
    const current = pickOffer(
      variant.listings.filter((l) =>
        inCart.some((c) => c.sellerListingId === l.id),
      ),
    );
    if (current && current.stock > 0)
      return { listingId: current.offer.id, stock: current.stock };

    const best = pickOffer(variant.listings);
    if (!best)
      throw new AppError('PRODUCT_UNAVAILABLE', { field: 'variantId' });
    return { listingId: best.offer.id, stock: best.stock };
  }
}

/** The listing, its size and its product are all live. */
function isListingForSale(listing: ListingForSale): boolean {
  return (
    isOfferLive(listing) &&
    listing.productVariant.isActive &&
    isProductLive(listing.productVariant.catalogProduct)
  );
}
