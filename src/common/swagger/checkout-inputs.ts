import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';

/**
 * Examples for checkout, orders and checkout rules in the API document, and the choices
 * between fields that decorators cannot express. All values are made up: they are not defaults.
 */

const id = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ADDRESS = id(1);
const CART_ITEM = id(2);
const LISTING = id(3);
const ORDER = id(4);
const PART = id(5);
const TOKEN = 'token-from-the-preview';

const cartCheckout = {
  source: 'CART',
  cartItemIds: [CART_ITEM],
  addressId: ADDRESS,
  deliveryType: 'STANDARD',
  paymentMethod: 'COD',
  couponCode: 'WELCOME100',
};

const sources: SchemaObject[] = [
  {
    title: 'CART',
    description:
      'The whole cart, or the items in cartItemIds. Send deliveryType, deliverySelections or both.',
    properties: { source: { type: 'string', enum: ['CART'] } },
    required: ['source', 'addressId'],
  },
  {
    title: 'BUY_NOW',
    description: 'The items in `items`; the cart is not read or changed.',
    properties: { source: { type: 'string', enum: ['BUY_NOW'] } },
    required: ['source', 'addressId', 'items'],
  },
];

const fulfillment = {
  id: PART,
  fulfillmentNumber: 'AD261216-7K3M9QXZ-1',
  seller: { id: id(6), name: 'Urban Threads' },
  deliveryType: 'STANDARD',
  deliveryTypeLabel: 'Standard',
  status: 'CREATED',
  statusLabel: 'Waiting for seller',
  promisedBy: '2026-12-19T14:30:00.000Z',
  deliveredAt: null,
  cancelledAt: null,
  cancelReason: null,
  payableTotal: 987,
  canCancel: true,
};

const orderItem = {
  id: id(7),
  fulfillmentId: PART,
  productId: id(8),
  variantId: id(9),
  listingId: LISTING,
  title: 'Slim Fit Oxford Shirt',
  brandName: 'Roadster',
  size: 'M',
  colour: 'Blue',
  imageUrl: `/user/products/${id(8)}/media/${id(10)}/file`,
  quantity: 2,
  mrp: 999,
  sellingPrice: 499,
  couponDiscount: 100,
  lineTotal: 898,
  status: 'CONFIRMED',
  statusLabel: 'Confirmed',
};

const order = {
  id: ORDER,
  orderNumber: 'AD261216-7K3M9QXZ',
  status: 'CONFIRMED',
  statusLabel: 'Confirmed',
  paymentMethod: 'COD',
  paymentMethodLabel: 'Cash on delivery',
  paymentStatus: 'COD_PENDING',
  paymentStatusLabel: 'Cash to be collected',
  grandTotal: 987,
  payableTotal: 987,
  itemCount: 2,
  items: [orderItem],
  fulfillments: [fulfillment],
  canCancel: true,
  reservationExpiresAt: null,
  placedAt: '2026-12-16T06:30:00.000Z',
  createdAt: '2026-12-16T06:30:00.000Z',
};

export const checkoutInputs: Record<string, SchemaObject> = {
  CheckoutPreviewDto: { oneOf: sources, example: cartCheckout },
  PlaceOrderDto: {
    oneOf: sources,
    example: { ...cartCheckout, checkoutToken: TOKEN },
  },
  DeliverySelectionDto: {
    anyOf: [{ required: ['cartItemId'] }, { required: ['listingId'] }],
    example: { cartItemId: CART_ITEM, deliveryType: 'SAME_DAY' },
  },
  CancelMyOrderDto: { example: { reason: 'Ordered the wrong size' } },
  CheckoutPreviewResource: {
    example: {
      checkoutToken: TOKEN,
      expiresAt: '2026-12-16T06:45:00.000Z',
      canPlaceOrder: true,
      source: 'CART',
      address: {
        id: ADDRESS,
        name: 'Asha Verma',
        phone: '9876543210',
        addressLine1: '12 MI Road',
        addressLine2: null,
        landmark: null,
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
        addressType: 'HOME',
      },
      items: [
        {
          cartItemId: CART_ITEM,
          listingId: LISTING,
          variantId: id(9),
          productId: id(8),
          title: 'Slim Fit Oxford Shirt',
          brand: { id: id(11), name: 'Roadster' },
          size: 'M',
          colour: 'Blue',
          sku: 'AD2-000000000008-M',
          imageUrl: `/user/products/${id(8)}/media/${id(10)}/file`,
          seller: { id: id(6), name: 'Urban Threads' },
          quantity: 2,
          maxQuantity: 10,
          mrp: 999,
          sellingPrice: 499,
          discountPercent: 50,
          lineMrp: 1998,
          lineTotal: 998,
          couponDiscount: 100,
          payable: 898,
          deliveryType: 'STANDARD',
          deliveryOptions: [
            {
              deliveryType: 'STANDARD',
              deliveryTypeLabel: 'Standard',
              isAvailable: true,
              reason: null,
              message: null,
              promisedBy: '2026-12-19T14:30:00.000Z',
            },
            {
              deliveryType: 'SAME_DAY',
              deliveryTypeLabel: 'Same-day',
              isAvailable: false,
              reason: 'CUTOFF_PASSED',
              message: 'It is too late for delivery today.',
              promisedBy: null,
            },
          ],
          isAvailable: true,
        },
      ],
      deliveryOptions: [
        {
          deliveryType: 'STANDARD',
          deliveryTypeLabel: 'Standard',
          isAvailable: true,
          reason: null,
          message: null,
          promisedBy: '2026-12-19T14:30:00.000Z',
          fee: 49,
          isFree: false,
          freeDeliveryAbove: 1099,
          minOrderValue: null,
          amountForFreeDelivery: 101,
        },
        {
          deliveryType: 'SAME_DAY',
          deliveryTypeLabel: 'Same-day',
          isAvailable: false,
          reason: 'CUTOFF_PASSED',
          message: 'It is too late for delivery today.',
          promisedBy: null,
          fee: 99,
          isFree: false,
          freeDeliveryAbove: null,
          minOrderValue: null,
          amountForFreeDelivery: null,
        },
      ],
      fulfillments: [
        {
          number: 1,
          seller: { id: id(6), name: 'Urban Threads' },
          deliveryType: 'STANDARD',
          deliveryTypeLabel: 'Standard',
          promisedBy: '2026-12-19T14:30:00.000Z',
          items: [{ cartItemId: CART_ITEM, listingId: LISTING, quantity: 2 }],
        },
      ],
      paymentOptions: [
        {
          method: 'PREPAID',
          isAvailable: false,
          reason: 'PREPAID_NOT_READY',
          message: 'Online payment is not available yet.',
          fee: 0,
        },
        {
          method: 'COD',
          isAvailable: true,
          reason: null,
          message: null,
          fee: 40,
        },
      ],
      coupon: {
        code: 'WELCOME100',
        title: '₹100 off',
        isApplied: true,
        isAutomatic: false,
        discount: 100,
        reason: null,
        message: null,
      },
      pricing: {
        currency: 'INR',
        totalMrp: 1998,
        productDiscount: 1000,
        itemsTotal: 998,
        couponDiscount: 100,
        shippingFee: 49,
        shippingDiscount: 0,
        codFee: 40,
        tax: {
          taxableValue: 930.66,
          cgst: 28.17,
          sgst: 28.17,
          igst: 0,
          total: 56.34,
          isIncludedInPrices: true,
        },
        grandTotal: 987,
        totalSavings: 1100,
      },
      issues: [],
    },
  },
  PlacedOrderResource: {
    example: {
      orderId: ORDER,
      orderNumber: 'AD261216-7K3M9QXZ',
      status: 'CONFIRMED',
      paymentMethod: 'COD',
      paymentStatus: 'COD_PENDING',
      grandTotal: 987,
      placedAt: '2026-12-16T06:30:00.000Z',
      reservationExpiresAt: null,
      fulfillments: [
        {
          id: PART,
          fulfillmentNumber: 'AD261216-7K3M9QXZ-1',
          sellerName: 'Urban Threads',
          deliveryType: 'STANDARD',
          promisedBy: '2026-12-19T14:30:00.000Z',
          itemCount: 2,
        },
      ],
    },
  },
  MyOrderListItemResource: { example: order },
  MyOrderDetailResource: {
    example: {
      ...order,
      address: {
        name: 'Asha Verma',
        phone: '9876543210',
        addressLine1: '12 MI Road',
        addressLine2: null,
        landmark: null,
        city: 'Jaipur',
        state: 'Rajasthan',
        pincode: '302001',
      },
      pricing: {
        currency: 'INR',
        totalMrp: 1998,
        productDiscount: 1000,
        itemsTotal: 998,
        couponCode: 'WELCOME100',
        couponDiscount: 100,
        shippingFee: 49,
        codFee: 40,
        taxTotal: 56.34,
        grandTotal: 987,
        payableTotal: 987,
        paid: 0,
        refunded: 0,
        refundInProgress: 0,
      },
      refunds: [],
      timeline: [
        {
          id: id(12),
          type: 'ORDER_PLACED',
          title: 'Order placed',
          note: null,
          fulfillmentId: null,
          at: '2026-12-16T06:30:00.000Z',
        },
      ],
      cancelledAt: null,
      cancelReason: null,
    },
  },
  CreateCheckoutRuleDto: {
    description:
      'The example only shows the format. Fees, limits and tax choices have to come from finance.',
    example: {
      name: 'Example rule',
      standardDeliveryFee: 49,
      sameDayDeliveryFee: 99,
      feeGstPercent: 18,
      pricesIncludeGst: true,
      sellerDiscountReducesTax: true,
      platformDiscountReducesTax: false,
      allowNonGstSellers: false,
      limitsAfterCoupon: true,
      codEnabled: true,
      codFee: 40,
      codMaxOrderValue: 10000,
      prepaidEnabled: false,
      reservationMinutes: 15,
      refundFeesOnPartialCancel: true,
      autoApplyCoupons: false,
      effectiveFrom: '2027-01-01',
    },
  },
  UpdateCheckoutRuleDto: {
    example: { standardDeliveryFee: 39, codMaxOrderValue: null },
  },
  EndCheckoutRuleDto: { example: { effectiveTo: '2027-04-01' } },
  CheckoutRulePreviewDto: {
    example: {
      standardItemsTotal: 998,
      gstPercent: 5,
      couponDiscount: 100,
      couponFundedBy: 'PLATFORM',
      paymentMethod: 'COD',
    },
  },
};
