import { DeliveryType } from '@prisma/client';
import { DELIVERY_TYPE_LABEL } from '@/common/messages/labels';
import type { CheckoutCalculation } from '@/modules/checkout/checkout.types';
import { sum } from '@/modules/checkout/money';
import type { DeliveryCharge } from '@/modules/checkout/pricing';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import {
  MAX_QUANTITY_PER_ITEM,
  priceOf,
  productImageUrl,
  rupees,
} from '../shopping/shop-rules';

/** The checkout as the app and the website show it: rupees, and nothing about warehouses. */

const rupeesOrNull = (paise: number | null) =>
  paise === null ? null : rupees(paise);

function chargeView(charge: DeliveryCharge | null) {
  if (!charge)
    return {
      fee: null,
      isFree: false,
      freeDeliveryAbove: null,
      minOrderValue: null,
      amountForFreeDelivery: null,
    };
  return {
    fee: rupees(charge.fee),
    isFree: charge.fee === 0,
    freeDeliveryAbove: rupeesOrNull(charge.freeAbove),
    minOrderValue: rupeesOrNull(charge.minimum),
    amountForFreeDelivery:
      charge.freeAbove !== null && !charge.isFree && charge.standardFee > 0
        ? rupees(charge.freeAbove - charge.orderValue)
        : null,
  };
}

/** Totals of what can be bought while a price is still missing; what is not known is null. */
function knownPrices(calc: CheckoutCalculation) {
  const sellable = calc.lines.filter((l) => l.sellable);
  const total = (field: 'mrp' | 'sellingPrice') =>
    sum(sellable.map((l) => toPaise(l.listing[field]) * l.quantity));
  const mrp = total('mrp');
  const items = total('sellingPrice');
  return {
    currency: 'INR',
    totalMrp: rupees(mrp),
    productDiscount: rupees(mrp - items),
    itemsTotal: rupees(items),
    couponDiscount: 0,
    shippingFee: null,
    shippingDiscount: 0,
    codFee: null,
    tax: null,
    grandTotal: null,
    totalSavings: rupees(mrp - items),
  };
}

function pricingView(calc: CheckoutCalculation) {
  const p = calc.pricing;
  if (!p) return knownPrices(calc);
  return {
    currency: 'INR',
    totalMrp: rupees(p.totalMrp),
    productDiscount: rupees(p.productDiscount),
    itemsTotal: rupees(p.itemsTotal),
    couponDiscount: rupees(p.couponDiscount),
    shippingFee: rupees(p.shippingFee),
    shippingDiscount: rupees(p.shippingDiscount),
    codFee: rupees(p.codFee),
    tax: {
      taxableValue: rupees(p.tax.taxable),
      cgst: rupees(p.tax.cgst),
      sgst: rupees(p.tax.sgst),
      igst: rupees(p.tax.igst),
      total: rupees(p.tax.gst),
      isIncludedInPrices: calc.config.rule!.pricesIncludeGst,
    },
    grandTotal: rupees(p.grandTotal),
    totalSavings: rupees(p.totalSavings),
  };
}

export function checkoutView(
  calc: CheckoutCalculation,
  token: { value: string; expiresAt: Date } | null,
) {
  const { address, coupon } = calc;
  const unitsOf = (line: CheckoutCalculation['lines'][number]) =>
    calc.units.flatMap((u, i) =>
      u.line === line && calc.pricing ? [calc.pricing.units[i]] : [],
    );
  return {
    checkoutToken: token?.value ?? null,
    expiresAt: token?.expiresAt ?? null,
    canPlaceOrder: token !== null,
    source: calc.lines[0].cartItemId ? 'CART' : 'BUY_NOW',
    address: { ...address, addressType: address.label },
    items: calc.lines.map((line, i) => {
      const { listing } = line;
      const variant = listing.productVariant;
      const product = variant.catalogProduct;
      const image = product.media[0];
      const priced = unitsOf(line);
      return {
        cartItemId: line.cartItemId,
        listingId: line.listingId,
        variantId: variant.id,
        productId: product.id,
        title: product.title,
        brand: { id: product.brand.id, name: product.brand.name },
        size: variant.size,
        colour: product.baseColour,
        sku: variant.variantCode,
        imageUrl: image ? productImageUrl(product.id, image.id) : null,
        seller: { id: listing.seller.id, name: listing.seller.displayName },
        quantity: line.quantity,
        maxQuantity: line.sellable
          ? Math.min(line.stock, MAX_QUANTITY_PER_ITEM)
          : 0,
        ...priceOf(listing),
        lineMrp: rupees(toPaise(listing.mrp) * line.quantity),
        lineTotal: rupees(toPaise(listing.sellingPrice) * line.quantity),
        couponDiscount: rupees(sum(priced.map((p) => p.discount))),
        payable: priced.length
          ? rupees(sum(priced.map((p) => p.lineTotal)))
          : null,
        deliveryType: line.deliveryType,
        deliveryOptions: calc.lineOptions[i].map(labelled),
        isAvailable: !calc.issues.some((x) => x.listingId === line.listingId),
      };
    }),
    deliveryOptions: calc.deliveryOptions.map(({ charge, ...option }) => ({
      ...labelled(option),
      ...chargeView(charge),
    })),
    fulfillments: calc.shipments.map((s, i) => ({
      number: i + 1,
      seller: {
        id: s.sellerId,
        name: calc.units.find((u) => u.shipment === i)!.line.listing.seller
          .displayName,
      },
      ...labelled({ deliveryType: s.deliveryType }),
      promisedBy: s.schedule.promisedBy,
      items: calc.units
        .filter((u) => u.shipment === i)
        .map((u) => ({
          cartItemId: u.line.cartItemId,
          listingId: u.line.listingId,
          quantity: u.quantity,
        })),
    })),
    paymentOptions: calc.paymentOptions.map((o) => ({
      ...o,
      fee: rupees(o.fee),
    })),
    coupon: coupon && {
      code: coupon.code,
      title: coupon.row?.isActive ? coupon.row.title : null,
      isApplied: coupon.result.ok && calc.pricing !== null,
      isAutomatic: coupon.isAutomatic,
      discount: rupees(
        (calc.pricing?.couponDiscount ?? 0) +
          (calc.pricing?.shippingDiscount ?? 0),
      ),
      reason: coupon.result.ok ? null : coupon.result.reason,
      message:
        calc.issues.find((x) => x.code === 'COUPON_NOT_APPLICABLE')?.message ??
        null,
    },
    pricing: pricingView(calc),
    issues: calc.issues,
  };
}

const labelled = <T extends { deliveryType: DeliveryType }>(option: T) => ({
  ...option,
  deliveryTypeLabel: DELIVERY_TYPE_LABEL[option.deliveryType],
});
