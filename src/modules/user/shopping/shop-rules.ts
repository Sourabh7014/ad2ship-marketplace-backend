import {
  CatalogStatus,
  Gender,
  ListingStatus,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import {
  availableUnits,
  toPaise,
} from '@/modules/seller/products/catalog-rules';

/**
 * Shopping rules: what a shopper may buy, how much, what the cart adds up to, and how products,
 * cart and wishlist items are shown.
 * Pure functions on the rows shop.query.ts loads, so they are easy to unit test.
 */

/** Different items (rows) a cart can hold. */
export const MAX_CART_ITEMS = 50;
/** Units of one item per order. Also caps the stock the app is told about. */
export const MAX_QUANTITY_PER_ITEM = 10;
/** Products a wishlist can hold. */
export const MAX_WISHLIST_ITEMS = 500;
/** At or below this many units the cart says "Only 2 left." */
export const LOW_STOCK_UNITS = 3;

type Money = number | string | { toString(): string };

export interface ProductInput {
  id: string;
  title: string;
  baseColour: string;
  gender: Gender;
  catalogStatus: CatalogStatus;
  deletedAt: Date | null;
  brand: { id: string; name: string };
  /** The first image (shop.query.ts loads at most one). */
  media: { id: string }[];
}

export interface VariantInput {
  id: string;
  size: string;
  variantCode: string;
  isActive: boolean;
}

/** A seller's offer on one size, with its stock in active warehouses only. */
export interface OfferInput {
  id: string;
  listingStatus: ListingStatus;
  deletedAt: Date | null;
  mrp: Money;
  sellingPrice: Money;
  seller: {
    id: string;
    displayName: string;
    accountStatus: SellerAccountStatus;
    onboardingStatus: SellerOnboardingStatus;
    deletedAt: Date | null;
  };
  inventory: { onHand: number; reserved: number; safetyStock: number }[];
}

// ----------------------------------------------------------- availability

/** Shoppers see a product only while it is active (the seller can move it back to draft). */
export function isProductLive(product: {
  catalogStatus: CatalogStatus;
  deletedAt: Date | null;
}): boolean {
  return !product.deletedAt && product.catalogStatus === CatalogStatus.ACTIVE;
}

/**
 * The listing is live and its seller may sell. Suspending a seller does not pause its listings,
 * so the seller's status is checked here as well.
 */
export function isOfferLive(offer: OfferInput): boolean {
  const { seller } = offer;
  return (
    !offer.deletedAt &&
    offer.listingStatus === ListingStatus.ACTIVE &&
    !seller.deletedAt &&
    seller.onboardingStatus === SellerOnboardingStatus.APPROVED &&
    seller.accountStatus === SellerAccountStatus.ACTIVE
  );
}

/** Units that can be sold now, summed over the listing's warehouses. */
export function offerStock(offer: Pick<OfferInput, 'inventory'>): number {
  return offer.inventory.reduce((n, row) => n + availableUnits(row), 0);
}

/**
 * The offer a shopper gets for a size: a live one in stock before one out of stock, then the
 * lowest price. null when no offer is live.
 */
export function pickOffer<T extends OfferInput>(
  offers: T[],
): { offer: T; stock: number } | null {
  const live = offers
    .filter(isOfferLive)
    .map((offer) => ({ offer, stock: offerStock(offer) }));
  live.sort(
    (a, b) =>
      Number(b.stock > 0) - Number(a.stock > 0) ||
      toPaise(a.offer.sellingPrice) - toPaise(b.offer.sellingPrice) ||
      a.offer.id.localeCompare(b.offer.id),
  );
  return live[0] ?? null;
}

/** Throws the error the shopper should see when `quantity` of this item cannot be bought. */
export function assertQuantity(quantity: number, stock: number): void {
  if (quantity > MAX_QUANTITY_PER_ITEM)
    throw new AppError('QUANTITY_LIMIT', {
      params: { max: MAX_QUANTITY_PER_ITEM },
      field: 'quantity',
    });
  if (stock <= 0) throw new AppError('SIZE_OUT_OF_STOCK');
  if (quantity > stock)
    throw new AppError('QUANTITY_NOT_AVAILABLE', {
      params: { available: stock },
      field: 'quantity',
    });
}

// ---------------------------------------------------------------- prices

/** Paise → rupees for the response (the API sends prices as rupee numbers, e.g. 499.5). */
export const rupees = (paise: number) => paise / 100;

/** Whole percent off MRP, rounded down so a discount is never overstated. */
export function discountPercent(mrp: Money, sellingPrice: Money): number {
  const m = toPaise(mrp);
  const s = toPaise(sellingPrice);
  return m > 0 && s < m ? Math.floor(((m - s) * 100) / m) : 0;
}

export interface PriceView {
  mrp: number;
  sellingPrice: number;
  discountPercent: number;
}

export function priceOf(
  offer: Pick<OfferInput, 'mrp' | 'sellingPrice'>,
): PriceView {
  return {
    mrp: rupees(toPaise(offer.mrp)),
    sellingPrice: rupees(toPaise(offer.sellingPrice)),
    discountPercent: discountPercent(offer.mrp, offer.sellingPrice),
  };
}

// ---------------------------------------------------------- product card

/** Streams a product image without a token (UserProductImageController). */
export const productImageUrl = (productId: string, mediaId: string) =>
  `/user/products/${productId}/media/${mediaId}/file`;

export interface ProductCardView {
  id: string;
  title: string;
  brand: { id: string; name: string };
  baseColour: string;
  gender: Gender;
  imageUrl: string | null;
  isAvailable: boolean;
}

export function productCard(product: ProductInput): ProductCardView {
  const image = product.deletedAt ? undefined : product.media[0];
  return {
    id: product.id,
    title: product.title,
    brand: { id: product.brand.id, name: product.brand.name },
    baseColour: product.baseColour,
    gender: product.gender,
    imageUrl: image ? productImageUrl(product.id, image.id) : null,
    isAvailable: isProductLive(product),
  };
}

// ------------------------------------------------------------------ cart

export type CartItemStatus =
  /** Can be bought in this quantity. */
  | 'AVAILABLE'
  /** In stock, but fewer units than in the cart: lower the quantity to check out. */
  | 'NOT_ENOUGH_STOCK'
  | 'OUT_OF_STOCK'
  /** The product, size, listing or seller is no longer live. */
  | 'UNAVAILABLE';

export interface CartItemInput {
  id: string;
  quantity: number;
  createdAt: Date;
  sellerListing: OfferInput & {
    productVariant: VariantInput & { catalogProduct: ProductInput };
  };
}

export interface CartItemView extends PriceView {
  id: string;
  quantity: number;
  listingId: string;
  variantId: string;
  size: string;
  sku: string;
  product: ProductCardView;
  seller: { id: string; name: string };
  /** mrp × quantity and sellingPrice × quantity. */
  lineMrp: number;
  lineTotal: number;
  /** The most the quantity picker should offer (0 when the item cannot be bought). */
  maxQuantity: number;
  status: CartItemStatus;
  /** A short note for the shopper, e.g. "Only 2 left." */
  statusMessage: string | null;
  addedAt: Date;
}

export interface CartSummaryView {
  /** Different items in the cart, and units across all of them. */
  itemCount: number;
  totalQuantity: number;
  /** Totals of the items that can be bought (status AVAILABLE). Delivery is added at checkout. */
  totalMrp: number;
  totalDiscount: number;
  totalAmount: number;
  hasUnavailableItems: boolean;
  /** Every item can be bought in its quantity. */
  canCheckout: boolean;
}

export interface CartView {
  items: CartItemView[];
  summary: CartSummaryView;
}

export function cartItemStatus(
  live: boolean,
  stock: number,
  quantity: number,
): CartItemStatus {
  if (!live) return 'UNAVAILABLE';
  if (stock <= 0) return 'OUT_OF_STOCK';
  return quantity > stock ? 'NOT_ENOUGH_STOCK' : 'AVAILABLE';
}

function statusMessage(status: CartItemStatus, stock: number): string | null {
  switch (status) {
    case 'UNAVAILABLE':
      return 'This item is no longer available.';
    case 'OUT_OF_STOCK':
      return 'Out of stock.';
    case 'NOT_ENOUGH_STOCK':
      return `Only ${stock} left. Lower the quantity to continue.`;
    default:
      return stock <= LOW_STOCK_UNITS ? `Only ${stock} left.` : null;
  }
}

export function cartItemView(item: CartItemInput): CartItemView {
  const listing = item.sellerListing;
  const variant = listing.productVariant;
  const product = variant.catalogProduct;
  const live =
    isOfferLive(listing) && variant.isActive && isProductLive(product);
  const stock = live ? offerStock(listing) : 0;
  const status = cartItemStatus(live, stock, item.quantity);
  return {
    id: item.id,
    quantity: item.quantity,
    listingId: listing.id,
    variantId: variant.id,
    size: variant.size,
    sku: variant.variantCode,
    product: productCard(product),
    seller: { id: listing.seller.id, name: listing.seller.displayName },
    ...priceOf(listing),
    lineMrp: rupees(toPaise(listing.mrp) * item.quantity),
    lineTotal: rupees(toPaise(listing.sellingPrice) * item.quantity),
    maxQuantity: Math.min(stock, MAX_QUANTITY_PER_ITEM),
    status,
    statusMessage: statusMessage(status, stock),
    addedAt: item.createdAt,
  };
}

export function buildCartView(items: CartItemInput[]): CartView {
  const views = items.map(cartItemView);
  let mrp = 0;
  let amount = 0;
  for (const [i, view] of views.entries()) {
    if (view.status !== 'AVAILABLE') continue;
    const listing = items[i].sellerListing;
    mrp += toPaise(listing.mrp) * view.quantity;
    amount += toPaise(listing.sellingPrice) * view.quantity;
  }
  const buyable = views.filter((v) => v.status === 'AVAILABLE').length;
  return {
    items: views,
    summary: {
      itemCount: views.length,
      totalQuantity: views.reduce((n, v) => n + v.quantity, 0),
      totalMrp: rupees(mrp),
      totalDiscount: rupees(mrp - amount),
      totalAmount: rupees(amount),
      hasUnavailableItems: buyable < views.length,
      canCheckout: views.length > 0 && buyable === views.length,
    },
  };
}

// -------------------------------------------------------- product offers

export type VariantWithOffers = VariantInput & { listings: OfferInput[] };
export type ProductWithOffersInput = ProductInput & {
  variants: VariantWithOffers[];
};

/**
 * The sizes a shopper can pick (none once the product is off sale), each with the offer it would
 * be bought from, and the best offer across all of them (in stock first, then cheapest).
 */
export function productOffers<V extends VariantWithOffers>(
  product: ProductInput & { variants: V[] },
) {
  const variants = isProductLive(product)
    ? product.variants.filter((v) => v.isActive)
    : [];
  return {
    sizes: variants.map((variant) => ({
      variant,
      best: pickOffer(variant.listings),
    })),
    best: pickOffer(variants.flatMap((v) => v.listings)),
  };
}

// -------------------------------------------------------------- wishlist

export interface WishlistItemInput {
  id: string;
  createdAt: Date;
  catalogProduct: ProductWithOffersInput;
}

export interface WishlistSizeView {
  variantId: string;
  size: string;
  /** The offer "Move to cart" would use; null when no seller sells this size now. */
  listingId: string | null;
  inStock: boolean;
  price: PriceView | null;
}

export interface WishlistItemView {
  id: string;
  productId: string;
  product: ProductCardView;
  /** The best offer across sizes (in stock first, then cheapest); null when none is live. */
  price: PriceView | null;
  inStock: boolean;
  /** Sizes for the "Move to cart" size picker, in size order. */
  sizes: WishlistSizeView[];
  addedAt: Date;
}

export function wishlistItemView(item: WishlistItemInput): WishlistItemView {
  const product = item.catalogProduct;
  const offers = productOffers(product);
  const sizes = offers.sizes.map(({ variant, best }): WishlistSizeView => ({
    variantId: variant.id,
    size: variant.size,
    listingId: best?.offer.id ?? null,
    inStock: (best?.stock ?? 0) > 0,
    price: best ? priceOf(best.offer) : null,
  }));
  return {
    id: item.id,
    productId: product.id,
    product: productCard(product),
    price: offers.best ? priceOf(offers.best.offer) : null,
    inStock: sizes.some((s) => s.inStock),
    sizes,
    addedAt: item.createdAt,
  };
}

// ------------------------------------------------------- product list

export interface ProductTileView extends ProductCardView {
  /** The best offer across sizes; null when no size is on sale. */
  price: PriceView | null;
  inStock: boolean;
  /** Sizes in stock, in size order, e.g. ["S", "M", "XL"]. */
  sizes: string[];
}

export function productTileView(
  product: ProductWithOffersInput,
): ProductTileView {
  const { sizes, best } = productOffers(product);
  return {
    ...productCard(product),
    price: best ? priceOf(best.offer) : null,
    inStock: (best?.stock ?? 0) > 0,
    sizes: sizes
      .filter((s) => (s.best?.stock ?? 0) > 0)
      .map((s) => s.variant.size),
  };
}

// ------------------------------------------------------- product page

/** Other colours of the same style shown on the product page. */
export const MAX_OTHER_COLOURS = 20;

interface NamedRef {
  id: string;
  name: string;
}

export interface ProductDetailInput extends ProductWithOffersInput {
  description: string | null;
  countryOfOrigin: string;
  manufacturerDetails: string;
  packerDetails: string | null;
  importerDetails: string | null;
  /** { code: value } as the seller filled them in; checked against the category's attributes. */
  attributes: unknown;
  /** null → the category's default. */
  isReturnable: boolean | null;
  isExchangeable: boolean | null;
  returnWindowDays: number | null;
  /** Every image, in display order. */
  media: { id: string; altText: string | null }[];
  category: NamedRef & {
    isReturnable: boolean;
    isExchangeable: boolean;
    returnWindowDays: number;
    attributes: { code: string; label: string }[];
    parent: (NamedRef & { parent: NamedRef | null }) | null;
  };
  sizeChart: { name: string; unit: string; measurements: unknown } | null;
}

export interface OtherColourInput {
  id: string;
  baseColour: string;
  media: { id: string }[];
}

export interface ProductSizeView {
  variantId: string;
  size: string;
  /** Platform SKU of the size. */
  sku: string;
  /** The offer "Add to bag" should send; null when no seller sells this size now. */
  listingId: string | null;
  inStock: boolean;
  price: PriceView | null;
  /** "Sold by"; null when no seller sells this size now. */
  seller: { id: string; name: string } | null;
  /** The most the quantity picker should offer (0 when out of stock). */
  maxQuantity: number;
  /** "Only 2 left." when stock is low; otherwise null. */
  stockMessage: string | null;
}

export interface ProductSpecView {
  code: string;
  label: string;
  value: string;
}

export interface ReturnPolicyView {
  isReturnable: boolean;
  isExchangeable: boolean;
  /** Days after delivery; null when the product can be neither returned nor exchanged. */
  returnWindowDays: number | null;
}

export interface ProductDetailView {
  id: string;
  title: string;
  description: string | null;
  brand: { id: string; name: string };
  /** The product type, e.g. T-Shirts. */
  category: NamedRef;
  /** Main category → sub-category → product type, e.g. Apparel › Topwear › T-Shirts. */
  breadcrumbs: NamedRef[];
  gender: Gender;
  baseColour: string;
  images: { id: string; url: string; altText: string | null }[];
  price: PriceView | null;
  inStock: boolean;
  sizes: ProductSizeView[];
  specifications: ProductSpecView[];
  sizeChart: { name: string; unit: string; measurements: unknown } | null;
  returnPolicy: ReturnPolicyView;
  /** Declarations the Legal Metrology rules require on the product page. */
  manufacturing: {
    countryOfOrigin: string;
    manufacturerDetails: string;
    packerDetails: string | null;
    importerDetails: string | null;
  };
  /** Same design in other colours ("More colours"). */
  otherColours: { id: string; baseColour: string; imageUrl: string | null }[];
}

/** An attribute value as text: lists joined with commas, true/false as Yes/No; null when empty. */
export function attributeText(value: unknown): string | null {
  if (Array.isArray(value)) {
    const parts = value
      .map(attributeText)
      .filter((v): v is string => v !== null);
    return parts.length ? parts.join(', ') : null;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number')
    return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') return value.trim() || null;
  return null;
}

/** Filled-in attributes, labelled and in the category's order. Unknown codes are left out. */
export function specifications(
  attributes: unknown,
  defs: { code: string; label: string }[],
): ProductSpecView[] {
  const values =
    attributes && typeof attributes === 'object' && !Array.isArray(attributes)
      ? (attributes as Record<string, unknown>)
      : {};
  return defs.flatMap((d) => {
    const value = attributeText(values[d.code]);
    return value === null ? [] : [{ code: d.code, label: d.label, value }];
  });
}

/** The product's own return settings, or its category's where it has none. */
export function returnPolicy(
  product: Pick<
    ProductDetailInput,
    'isReturnable' | 'isExchangeable' | 'returnWindowDays'
  >,
  category: Pick<
    ProductDetailInput['category'],
    'isReturnable' | 'isExchangeable' | 'returnWindowDays'
  >,
): ReturnPolicyView {
  const isReturnable = product.isReturnable ?? category.isReturnable;
  const isExchangeable = product.isExchangeable ?? category.isExchangeable;
  return {
    isReturnable,
    isExchangeable,
    returnWindowDays:
      isReturnable || isExchangeable
        ? (product.returnWindowDays ?? category.returnWindowDays)
        : null,
  };
}

function breadcrumbs(category: ProductDetailInput['category']): NamedRef[] {
  const chain: NamedRef[] = [];
  const sub = category.parent;
  if (sub?.parent) chain.push({ id: sub.parent.id, name: sub.parent.name });
  if (sub) chain.push({ id: sub.id, name: sub.name });
  chain.push({ id: category.id, name: category.name });
  return chain;
}

export function productDetailView(
  product: ProductDetailInput,
  otherColours: OtherColourInput[] = [],
): ProductDetailView {
  const offers = productOffers(product);
  const sizes = offers.sizes.map(({ variant, best }): ProductSizeView => {
    const stock = best?.stock ?? 0;
    return {
      variantId: variant.id,
      size: variant.size,
      sku: variant.variantCode,
      listingId: best?.offer.id ?? null,
      inStock: stock > 0,
      price: best ? priceOf(best.offer) : null,
      seller: best
        ? { id: best.offer.seller.id, name: best.offer.seller.displayName }
        : null,
      maxQuantity: Math.min(stock, MAX_QUANTITY_PER_ITEM),
      stockMessage:
        stock > 0 && stock <= LOW_STOCK_UNITS ? `Only ${stock} left.` : null,
    };
  });
  const { category } = product;
  return {
    id: product.id,
    title: product.title,
    description: product.description,
    brand: { id: product.brand.id, name: product.brand.name },
    category: { id: category.id, name: category.name },
    breadcrumbs: breadcrumbs(category),
    gender: product.gender,
    baseColour: product.baseColour,
    images: product.media.map((m) => ({
      id: m.id,
      url: productImageUrl(product.id, m.id),
      altText: m.altText,
    })),
    price: offers.best ? priceOf(offers.best.offer) : null,
    inStock: sizes.some((s) => s.inStock),
    sizes,
    specifications: specifications(product.attributes, category.attributes),
    sizeChart: product.sizeChart
      ? {
          name: product.sizeChart.name,
          unit: product.sizeChart.unit,
          measurements: product.sizeChart.measurements,
        }
      : null,
    returnPolicy: returnPolicy(product, category),
    manufacturing: {
      countryOfOrigin: product.countryOfOrigin,
      manufacturerDetails: product.manufacturerDetails,
      packerDetails: product.packerDetails,
      importerDetails: product.importerDetails,
    },
    otherColours: otherColours.map((c) => ({
      id: c.id,
      baseColour: c.baseColour,
      imageUrl: c.media[0] ? productImageUrl(c.id, c.media[0].id) : null,
    })),
  };
}
