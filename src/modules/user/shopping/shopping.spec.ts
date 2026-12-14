/// <reference types="jest" />

import {
  CatalogStatus,
  Gender,
  ListingStatus,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { PrismaService } from '@/database/prisma.service';
import { UserCartService } from './cart.service';
import { AddToCartDto, UpdateCartItemDto } from './dto/shopping.dto';
import {
  CartItemInput,
  OfferInput,
  buildCartView,
  discountPercent,
  pickOffer,
  wishlistItemView,
} from './shop-rules';
import { CartResource } from './shopping.resource';
import { UserWishlistService } from './wishlist.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Fixed UUIDs for fixtures: uid(7) → 00000000-0000-7000-8000-000000000007. */
const uid = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const USER = uid(1);
const CART = uid(2);
const PRODUCT = uid(10);
const VARIANT_M = uid(30);
const VARIANT_L = uid(31);

const seller = (over: Record<string, unknown> = {}) => ({
  id: uid(3),
  displayName: 'Urban Threads',
  accountStatus: SellerAccountStatus.ACTIVE,
  onboardingStatus: SellerOnboardingStatus.APPROVED,
  deletedAt: null,
  ...over,
});

const units = (n: number) => [{ onHand: n, reserved: 0, safetyStock: 0 }];

const offer = (over: Partial<OfferInput> = {}): OfferInput => ({
  id: uid(20),
  listingStatus: ListingStatus.ACTIVE,
  deletedAt: null,
  mrp: new Prisma.Decimal('999'),
  sellingPrice: new Prisma.Decimal('499.50'),
  seller: seller(),
  inventory: units(5),
  ...over,
});

const product = (over: Record<string, unknown> = {}) => ({
  id: PRODUCT,
  title: 'Slim Fit Oxford Shirt',
  baseColour: 'Blue',
  gender: Gender.MEN,
  catalogStatus: CatalogStatus.ACTIVE,
  deletedAt: null,
  brand: { id: uid(11), name: 'Roadster' },
  media: [{ id: uid(12) }],
  ...over,
});

const variant = (over: Record<string, unknown> = {}) => ({
  id: VARIANT_M,
  size: 'M',
  variantCode: 'AD2-000000000010-M',
  isActive: true,
  ...over,
});

const cartItem = (
  over: {
    quantity?: number;
    offer?: Partial<OfferInput>;
    variant?: Record<string, unknown>;
    product?: Record<string, unknown>;
  } = {},
): CartItemInput => ({
  id: uid(40),
  quantity: over.quantity ?? 1,
  createdAt: new Date('2026-12-14T05:00:00Z'),
  sellerListing: {
    ...offer(over.offer),
    productVariant: {
      ...variant(over.variant),
      catalogProduct: product(over.product),
    },
  },
});

// Jest mocks stand in for Prisma; services only see the calls they make.
function mockDb() {
  const db: Record<string, any> = {
    cart: { upsert: jest.fn().mockResolvedValue({ id: CART }) },
    cartItem: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
      aggregate: jest.fn(),
    },
    sellerListing: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn() },
    productVariant: { findUnique: jest.fn() },
    catalogProduct: { findUnique: jest.fn() },
    wishlistItem: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
  };
  db.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(db));
  return db;
}

const services = (db: Record<string, any>) => {
  const cart = new UserCartService(db as unknown as PrismaService);
  const wishlist = new UserWishlistService(
    db as unknown as PrismaService,
    cart,
  );
  return { cart, wishlist };
};

/** A size with its product and live listings, as VARIANT_FOR_SALE_INCLUDE loads it. */
const variantForSale = (
  listings: OfferInput[],
  over: Record<string, unknown> = {},
) => ({
  ...variant(),
  catalogProductId: PRODUCT,
  catalogProduct: {
    id: PRODUCT,
    catalogStatus: CatalogStatus.ACTIVE,
    deletedAt: null,
  },
  listings,
  ...over,
});

/** One listing with its size and product, as LISTING_FOR_SALE_INCLUDE loads it. */
const listingForSale = (over: Partial<OfferInput> = {}) => ({
  ...offer(over),
  productVariant: {
    ...variant(),
    catalogProductId: PRODUCT,
    catalogProduct: {
      id: PRODUCT,
      catalogStatus: CatalogStatus.ACTIVE,
      deletedAt: null,
    },
  },
});

// ------------------------------------------------------------------ rules

describe('cart rules', () => {
  it('marks each item by what can be bought, and totals only those', () => {
    const view = buildCartView([
      cartItem({ quantity: 3 }), // 5 in stock
      cartItem({ quantity: 4, offer: { id: uid(21), inventory: units(2) } }),
      cartItem({ offer: { id: uid(22), inventory: units(0) } }),
      cartItem({
        offer: {
          id: uid(23),
          seller: seller({ accountStatus: SellerAccountStatus.SUSPENDED }),
        },
      }),
    ]);

    expect(view.items.map((i) => i.status)).toEqual([
      'AVAILABLE',
      'NOT_ENOUGH_STOCK',
      'OUT_OF_STOCK',
      'UNAVAILABLE',
    ]);
    expect(view.items.map((i) => i.maxQuantity)).toEqual([5, 2, 0, 0]);
    expect(view.items[1].statusMessage).toBe(
      'Only 2 left. Lower the quantity to continue.',
    );
    // 3 × 499.50 and 3 × 999, worked out in paise.
    expect(view.items[0]).toMatchObject({
      mrp: 999,
      sellingPrice: 499.5,
      discountPercent: 50,
      lineMrp: 2997,
      lineTotal: 1498.5,
    });
    expect(view.summary).toEqual({
      itemCount: 4,
      totalQuantity: 9,
      totalMrp: 2997,
      totalDiscount: 1498.5,
      totalAmount: 1498.5,
      hasUnavailableItems: true,
      canCheckout: false,
    });
  });

  it('treats a product moved back to draft or a switched-off size as unavailable', () => {
    const drafted = cartItem({
      product: { catalogStatus: CatalogStatus.DRAFT },
    });
    const sizeOff = cartItem({ variant: { isActive: false } });
    expect(
      buildCartView([drafted, sizeOff]).items.map((i) => i.status),
    ).toEqual(['UNAVAILABLE', 'UNAVAILABLE']);
  });

  it('caps the quantity picker at 10 and says when stock is low', () => {
    const plenty = buildCartView([
      cartItem({ offer: { inventory: units(40) } }),
    ]);
    expect(plenty.items[0]).toMatchObject({
      maxQuantity: 10,
      statusMessage: null,
    });
    expect(plenty.summary.canCheckout).toBe(true);

    const low = buildCartView([cartItem({ offer: { inventory: units(3) } })]);
    expect(low.items[0].statusMessage).toBe('Only 3 left.');
  });

  it('counts only stock that can be sold (minus reserved and safety stock)', () => {
    const view = buildCartView([
      cartItem({
        quantity: 2,
        offer: { inventory: [{ onHand: 5, reserved: 2, safetyStock: 2 }] },
      }),
    ]);
    expect(view.items[0]).toMatchObject({
      status: 'NOT_ENOUGH_STOCK',
      maxQuantity: 1,
    });
  });

  it('never overstates a discount', () => {
    expect(discountPercent(999, 500)).toBe(49); // 49.95 %
    expect(discountPercent(1000, 1000)).toBe(0);
  });

  it('picks a live offer in stock first, then the cheapest', () => {
    const cheapButEmpty = offer({
      id: uid(50),
      sellingPrice: 300,
      inventory: units(0),
    });
    const inStock = offer({ id: uid(51), sellingPrice: 450 });
    const cheaperInStock = offer({ id: uid(52), sellingPrice: 400 });
    const paused = offer({
      id: uid(53),
      sellingPrice: 100,
      listingStatus: ListingStatus.PAUSED,
    });

    expect(
      pickOffer([cheapButEmpty, inStock, cheaperInStock, paused])?.offer.id,
    ).toBe(uid(52));
    expect(pickOffer([cheapButEmpty])).toMatchObject({ stock: 0 });
    expect(pickOffer([paused])).toBeNull();
  });

  it('sends only the fields of the response contract', () => {
    const body = CartResource.transform(buildCartView([cartItem()]));
    const item = body.items[0] as unknown as Record<string, unknown>;

    expect(item.seller).toEqual({ id: uid(3), name: 'Urban Threads' });
    expect(item).not.toHaveProperty('sellerListing');
    expect(item).not.toHaveProperty('inventory');
    expect(item.product).toEqual({
      id: PRODUCT,
      title: 'Slim Fit Oxford Shirt',
      brand: { id: uid(11), name: 'Roadster' },
      baseColour: 'Blue',
      gender: Gender.MEN,
      imageUrl: `/user/products/${PRODUCT}/media/${uid(12)}/file`,
      isAvailable: true,
    });
  });
});

describe('wishlist rules', () => {
  const item = (productOver: Record<string, unknown> = {}) => ({
    id: uid(60),
    createdAt: new Date('2026-12-14T05:00:00Z'),
    catalogProduct: {
      ...product(productOver),
      variants: [
        {
          ...variant(),
          listings: [offer({ id: uid(20), sellingPrice: 600 })],
        },
        {
          ...variant({ id: VARIANT_L, size: 'L' }),
          listings: [offer({ id: uid(21), inventory: units(0) })],
        },
        {
          ...variant({ id: uid(32), size: 'XL', isActive: false }),
          listings: [],
        },
      ],
    },
  });

  it('lists each active size with the offer "Move to cart" would use', () => {
    const view = wishlistItemView(item());

    expect(view.sizes).toEqual([
      {
        variantId: VARIANT_M,
        size: 'M',
        listingId: uid(20),
        inStock: true,
        price: { mrp: 999, sellingPrice: 600, discountPercent: 39 },
      },
      {
        variantId: VARIANT_L,
        size: 'L',
        listingId: uid(21),
        inStock: false,
        price: { mrp: 999, sellingPrice: 499.5, discountPercent: 50 },
      },
    ]);
    // The card price is the best offer in stock, not the cheaper one that ran out.
    expect(view.price).toEqual({
      mrp: 999,
      sellingPrice: 600,
      discountPercent: 39,
    });
    expect(view.inStock).toBe(true);
  });

  it('keeps a product that went off sale, marked unavailable and without sizes', () => {
    const view = wishlistItemView(item({ catalogStatus: CatalogStatus.DRAFT }));
    expect(view).toMatchObject({
      product: { isAvailable: false },
      price: null,
      inStock: false,
      sizes: [],
    });
  });
});

// --------------------------------------------------------------- services

describe('cart (POST /user/cart/items and friends)', () => {
  it('adds a size from its cheapest seller that has stock', async () => {
    const db = mockDb();
    db.productVariant.findUnique.mockResolvedValue(
      variantForSale([
        offer({ id: uid(20), sellingPrice: 450 }),
        offer({ id: uid(21), sellingPrice: 420, inventory: units(0) }),
        offer({ id: uid(22), sellingPrice: 430 }),
      ]),
    );

    await services(db).cart.add(USER, { variantId: VARIANT_M });

    expect(db.cart.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: USER } }),
    );
    expect(db.cartItem.upsert).toHaveBeenCalledWith({
      where: {
        cartId_sellerListingId: { cartId: CART, sellerListingId: uid(22) },
      },
      create: { cartId: CART, sellerListingId: uid(22), quantity: 1 },
      update: { quantity: 1 },
    });
  });

  it('keeps using the seller already in the cart for that size', async () => {
    const db = mockDb();
    db.productVariant.findUnique.mockResolvedValue(
      variantForSale([
        offer({ id: uid(20), sellingPrice: 450 }),
        offer({ id: uid(22), sellingPrice: 430 }),
      ]),
    );
    db.cartItem.findMany.mockResolvedValueOnce([{ sellerListingId: uid(20) }]);
    db.cartItem.findUnique.mockResolvedValue({ quantity: 1 });

    await services(db).cart.add(USER, { variantId: VARIANT_M, quantity: 2 });

    expect(db.cartItem.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { quantity: 3 } }),
    );
    expect(db.cartItem.upsert.mock.calls[0][0].where).toEqual({
      cartId_sellerListingId: { cartId: CART, sellerListingId: uid(20) },
    });
  });

  it('refuses more than the stock or more than 10 units', async () => {
    const db = mockDb();
    db.sellerListing.findUnique.mockResolvedValue(
      listingForSale({ inventory: units(4) }),
    );
    db.cartItem.findUnique.mockResolvedValue({ quantity: 3 });
    const { cart } = services(db);

    await expect(
      cart.add(USER, { listingId: uid(20), quantity: 2 }),
    ).rejects.toMatchObject({
      code: 'QUANTITY_NOT_AVAILABLE',
      message: 'Only 4 left in stock. Please choose a smaller quantity.',
    });

    db.sellerListing.findUnique.mockResolvedValue(
      listingForSale({ inventory: units(50) }),
    );
    db.cartItem.findUnique.mockResolvedValue({ quantity: 9 });
    await expect(
      cart.add(USER, { listingId: uid(20), quantity: 2 }),
    ).rejects.toMatchObject({ code: 'QUANTITY_LIMIT' });
    expect(db.cartItem.upsert).not.toHaveBeenCalled();
  });

  it('answers clearly when a size cannot be bought', async () => {
    const db = mockDb();
    const { cart } = services(db);

    await expect(cart.add(USER, {})).rejects.toMatchObject({
      code: 'SIZE_REQUIRED',
    });

    db.productVariant.findUnique.mockResolvedValue(
      variantForSale([offer({ inventory: units(0) })]),
    );
    await expect(
      cart.add(USER, { variantId: VARIANT_M }),
    ).rejects.toMatchObject({ code: 'SIZE_OUT_OF_STOCK' });

    db.productVariant.findUnique.mockResolvedValue(
      variantForSale([
        offer({
          seller: seller({ accountStatus: SellerAccountStatus.BLOCKED }),
        }),
      ]),
    );
    await expect(
      cart.add(USER, { variantId: VARIANT_M }),
    ).rejects.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });

    db.sellerListing.findUnique.mockResolvedValue(
      listingForSale({ listingStatus: ListingStatus.PAUSED }),
    );
    await expect(cart.add(USER, { listingId: uid(20) })).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });
  });

  it('stops at 50 different items', async () => {
    const db = mockDb();
    db.sellerListing.findUnique.mockResolvedValue(listingForSale());
    db.cartItem.count.mockResolvedValue(50);

    await expect(
      services(db).cart.add(USER, { listingId: uid(20) }),
    ).rejects.toMatchObject({ code: 'CART_FULL' });
  });

  it('changes only the signed-in shopper’s items', async () => {
    const db = mockDb();
    const { cart } = services(db);

    await expect(cart.setQuantity(USER, uid(40), 2)).rejects.toMatchObject({
      code: 'CART_ITEM_NOT_FOUND',
    });
    expect(db.cartItem.findFirst).toHaveBeenCalledWith({
      where: { id: uid(40), cart: { userId: USER } },
    });
    await expect(cart.remove(USER, uid(40))).rejects.toMatchObject({
      code: 'CART_ITEM_NOT_FOUND',
    });
    expect(db.cartItem.update).not.toHaveBeenCalled();
    expect(db.cartItem.delete).not.toHaveBeenCalled();
  });

  it('lowers a quantity to what is in stock', async () => {
    const db = mockDb();
    db.cartItem.findFirst.mockResolvedValue({
      id: uid(40),
      sellerListingId: uid(20),
      quantity: 4,
    });
    db.sellerListing.findUnique.mockResolvedValue(
      listingForSale({ inventory: units(2) }),
    );

    await services(db).cart.setQuantity(USER, uid(40), 2);

    expect(db.cartItem.update).toHaveBeenCalledWith({
      where: { id: uid(40) },
      data: { quantity: 2 },
    });
  });
});

describe('wishlist (POST /user/wishlist and moves)', () => {
  const liveProduct = {
    id: PRODUCT,
    catalogStatus: CatalogStatus.ACTIVE,
    deletedAt: null,
  };
  const savedRow = {
    id: uid(60),
    createdAt: new Date('2026-12-14T05:00:00Z'),
    catalogProduct: { ...product(), variants: [] },
  };

  it('adds a live product once; adding it again is not an error', async () => {
    const db = mockDb();
    db.catalogProduct.findUnique.mockResolvedValue(liveProduct);
    db.wishlistItem.findUniqueOrThrow.mockResolvedValue(savedRow);
    const { wishlist } = services(db);

    const first = await wishlist.add(USER, PRODUCT);
    expect(first.message).toBe('Added to wishlist.');
    expect(db.wishlistItem.upsert).toHaveBeenCalledTimes(1);

    db.wishlistItem.findUnique.mockResolvedValue({ id: uid(60) });
    const again = await wishlist.add(USER, PRODUCT);
    expect(again.message).toBe('This product is already in your wishlist.');
    expect(again.data.productId).toBe(PRODUCT);
    expect(db.wishlistItem.upsert).toHaveBeenCalledTimes(1);
  });

  it('refuses a product that is not on sale, and a full wishlist', async () => {
    const db = mockDb();
    const { wishlist } = services(db);

    db.catalogProduct.findUnique.mockResolvedValue({
      ...liveProduct,
      catalogStatus: CatalogStatus.DRAFT,
    });
    await expect(wishlist.add(USER, PRODUCT)).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });

    db.catalogProduct.findUnique.mockResolvedValue(liveProduct);
    db.wishlistItem.count.mockResolvedValue(500);
    await expect(wishlist.add(USER, PRODUCT)).rejects.toMatchObject({
      code: 'WISHLIST_FULL',
    });
  });

  it('removes by product id or wishlist item id', async () => {
    const db = mockDb();
    db.wishlistItem.findFirst.mockResolvedValue({
      id: uid(60),
      catalogProductId: PRODUCT,
    });

    await expect(services(db).wishlist.remove(USER, PRODUCT)).resolves.toEqual({
      id: uid(60),
      productId: PRODUCT,
    });
    expect(db.wishlistItem.findFirst).toHaveBeenCalledWith({
      where: {
        userId: USER,
        OR: [{ catalogProductId: PRODUCT }, { id: PRODUCT }],
      },
    });
  });

  it('moves to the cart only a size of the same product', async () => {
    const db = mockDb();
    db.wishlistItem.findFirst.mockResolvedValue({
      id: uid(60),
      catalogProductId: PRODUCT,
    });
    db.productVariant.findUnique.mockResolvedValue(
      variantForSale([offer()], { catalogProductId: uid(99) }),
    );
    const { wishlist } = services(db);

    await expect(
      wishlist.moveToCart(USER, PRODUCT, { variantId: VARIANT_M }),
    ).rejects.toMatchObject({ code: 'SIZE_NOT_OF_PRODUCT' });
    expect(db.wishlistItem.delete).not.toHaveBeenCalled();

    db.productVariant.findUnique.mockResolvedValue(variantForSale([offer()]));
    await wishlist.moveToCart(USER, PRODUCT, { variantId: VARIANT_M });
    expect(db.cartItem.upsert).toHaveBeenCalledTimes(1);
    expect(db.wishlistItem.delete).toHaveBeenCalledWith({
      where: { id: uid(60) },
    });
  });

  it('saves a cart item for later, even when it is out of stock', async () => {
    const db = mockDb();
    db.cartItem.findFirst.mockResolvedValue({
      id: uid(40),
      sellerListingId: uid(20),
    });
    db.sellerListing.findUniqueOrThrow.mockResolvedValue({
      productVariant: { catalogProductId: PRODUCT },
    });

    await services(db).wishlist.moveFromCart(USER, uid(40));

    expect(db.wishlistItem.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { userId: USER, catalogProductId: PRODUCT },
      }),
    );
    expect(db.cartItem.delete).toHaveBeenCalledWith({ where: { id: uid(40) } });
  });
});

// ------------------------------------------------------------ input parsing

describe('cart input', () => {
  const errorsOf = async (cls: any, body: Record<string, unknown>) =>
    (await validate(plainToInstance(cls, body))).map((e) => e.property);

  it('accepts a quantity from 1 to 10, also as form text', async () => {
    expect(await errorsOf(UpdateCartItemDto, { quantity: '3' })).toEqual([]);
    expect(await errorsOf(UpdateCartItemDto, { quantity: 0 })).toEqual([
      'quantity',
    ]);
    expect(await errorsOf(UpdateCartItemDto, { quantity: 11 })).toEqual([
      'quantity',
    ]);
  });

  it('checks the ids it is given', async () => {
    expect(
      await errorsOf(AddToCartDto, { variantId: VARIANT_M.toUpperCase() }),
    ).toEqual([]);
    expect(await errorsOf(AddToCartDto, { listingId: 'abc' })).toEqual([
      'listingId',
    ]);
  });
});
