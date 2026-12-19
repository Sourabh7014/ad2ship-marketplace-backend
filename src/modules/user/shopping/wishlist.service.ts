import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { UserCartService } from './cart.service';
import { AddToCartDto, WishlistQueryDto } from './dto/shopping.dto';
import { WISHLIST_ITEM_INCLUDE, WishlistItemRow } from './shop.query';
import {
  CartView,
  MAX_WISHLIST_ITEMS,
  WishlistItemView,
  isProductLive,
  wishlistItemView,
} from './shop-rules';

type Tx = Prisma.TransactionClient;

/**
 * Wishlist: products (styles) the shopper saved, newest first. A product that is no longer live
 * stays on the list with product.isAvailable = false, so the shopper can remove it.
 * `ref` in a route is the product id or the wishlist item id.
 */
@Injectable()
export class UserWishlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cart: UserCartService,
  ) {}

  async list(userId: string, query: WishlistQueryDto) {
    const { data, meta } = await paginate<WishlistItemRow>(
      this.prisma.wishlistItem,
      {
        where: { userId },
        include: WISHLIST_ITEM_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    return { data: data.map(wishlistItemView), meta };
  }

  /** Every wishlisted product id, so a product grid can fill its heart icons. */
  async productIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.wishlistItem.findMany({
      where: { userId },
      select: { catalogProductId: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => r.catalogProductId);
  }

  /** Adding a product that is already there is not an error: it answers with the saved item. */
  async add(
    userId: string,
    productId: string,
  ): Promise<MessageResult<WishlistItemView>> {
    const product = await this.prisma.catalogProduct.findUnique({
      where: { id: productId },
      select: { id: true, catalogStatus: true, deletedAt: true },
    });
    if (!product || !isProductLive(product))
      throw new AppError('PRODUCT_UNAVAILABLE', { field: 'productId' });

    const created = await this.prisma.$transaction((tx) =>
      this.addInTx(tx, userId, product.id),
    );
    const row = await this.prisma.wishlistItem.findUniqueOrThrow({
      where: {
        userId_catalogProductId: { userId, catalogProductId: product.id },
      },
      include: WISHLIST_ITEM_INCLUDE,
    });
    return {
      message: successText(
        created ? 'WISHLIST_ADDED' : 'WISHLIST_ALREADY_ADDED',
      ),
      data: wishlistItemView(row),
    };
  }

  async remove(userId: string, ref: string) {
    const item = await this.findOwn(this.prisma, userId, ref);
    await this.prisma.wishlistItem.delete({ where: { id: item.id } });
    return { id: item.id, productId: item.catalogProductId };
  }

  /** Adds the chosen size to the cart and takes the product off the wishlist, together. */
  async moveToCart(
    userId: string,
    ref: string,
    dto: AddToCartDto,
  ): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const item = await this.findOwn(tx, userId, ref);
      await this.cart.addInTx(tx, userId, {
        ...dto,
        productId: item.catalogProductId,
      });
      await tx.wishlistItem.delete({ where: { id: item.id } });
      return this.cart.view(userId, tx);
    });
  }

  /**
   * Cart → wishlist ("Save for later"). Works for items that are out of stock or no longer live:
   * that is when shoppers use it most.
   */
  async moveFromCart(userId: string, cartItemId: string): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const item = await this.cart.findOwn(tx, userId, cartItemId);
      const listing = await tx.sellerListing.findUniqueOrThrow({
        where: { id: item.sellerListingId },
        select: { productVariant: { select: { catalogProductId: true } } },
      });
      await this.addInTx(tx, userId, listing.productVariant.catalogProductId);
      await tx.cartItem.delete({ where: { id: item.id } });
      return this.cart.view(userId, tx);
    });
  }

  // -------------------------------------------------------------------------

  /** true when the product was added, false when it was already on the wishlist. */
  private async addInTx(tx: Tx, userId: string, productId: string) {
    const key = { userId, catalogProductId: productId };
    const existing = await tx.wishlistItem.findUnique({
      where: { userId_catalogProductId: key },
      select: { id: true },
    });
    if (existing) return false;
    const count = await tx.wishlistItem.count({ where: { userId } });
    if (count >= MAX_WISHLIST_ITEMS)
      throw new AppError('WISHLIST_FULL', {
        params: { max: MAX_WISHLIST_ITEMS },
      });
    await tx.wishlistItem.upsert({
      where: { userId_catalogProductId: key },
      create: key,
      update: {},
    });
    return true;
  }

  private async findOwn(db: Tx | PrismaService, userId: string, ref: string) {
    const item = await db.wishlistItem.findFirst({
      where: { userId, OR: [{ catalogProductId: ref }, { id: ref }] },
    });
    if (!item) throw new AppError('WISHLIST_ITEM_NOT_FOUND');
    return item;
  }
}
