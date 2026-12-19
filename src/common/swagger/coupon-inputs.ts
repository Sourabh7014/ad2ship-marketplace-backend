import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';

/**
 * Examples for coupons, offers and seller campaigns in the API document. They follow one made-up
 * campaign: 20% off, at most ₹150, of which the sellers pay 60% and Ad2Ship 40%.
 */

const id = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const COUPON = id(20);
const SELLER = { id: id(6), name: 'Urban Threads' };
const HASH = '3f1a'.repeat(16);
const START = '2026-12-19T18:30:00.000Z';
const END = '2027-01-31T18:30:00.000Z';

const shown = {
  code: 'FEST20',
  title: '20% off, up to ₹150',
  description: 'On festive wear from Urban Threads',
  discountType: 'PERCENT',
  discountValue: 20,
  maxDiscount: 150,
  minOrderValue: 499,
  endsAt: END,
  paymentMethods: [],
  deliveryTypes: [],
  firstOrderOnly: false,
};
/** What shoppers see of it. */
const offer = { ...shown, scope: 'PLATFORM', seller: null };

const judged = {
  buyQuantity: null,
  rewardQuantity: null,
  repeatLimit: null,
  ...offer,
  isRecommended: true,
  isApplicable: true,
  discount: 150,
  savings: 150,
  deliveryFeeChange: 0,
  reason: null,
  message: null,
  missingAmount: null,
};

/** One unit at ₹499: the discount is 99.80, of which the seller pays 60%. */
const unit = {
  listingId: id(3),
  sellerId: SELLER.id,
  sellerName: SELLER.name,
  sku: 'UT-OXF-BLU-M',
  title: 'Slim Fit Oxford Shirt',
  size: 'M',
  sellingPrice: 499,
  customerDiscount: 99.8,
  customerPays: 399.2,
  sellerContribution: 59.88,
  platformContribution: 39.92,
  otherContribution: 0,
  estimatedCommission: 74.85,
  estimatedReceivable: 364.27,
};
const notIncluded = [
  'GST_ON_FEES',
  'GST_TCS',
  'TDS_194O',
  'SHIPPING',
  'RETURNS',
];

const spending = {
  limit: 10000,
  reserved: 120,
  confirmed: 3360,
  reversed: 240,
  net: 3120,
  remaining: 6760,
  usedPercent: 32,
};

const terms = {
  code: offer.code,
  discountType: 'PERCENT',
  discountValue: 20,
  maxDiscount: 150,
  minOrderValue: 499,
  startsAt: START,
  endsAt: END,
  usageLimit: 1000,
  usageLimitPerCustomer: 2,
  firstOrderOnly: false,
  paymentMethods: [],
  deliveryTypes: [],
  funding: [
    { type: 'PLATFORM', sharePercent: 40 },
    { type: 'SELLER', sharePercent: 60 },
  ],
  brandIds: [],
  categoryIds: [],
};

const agreement = {
  id: id(21),
  status: 'ACCEPTED',
  sharePercent: 60,
  maxCommitment: 10000,
  terms,
  spending,
  respondedAt: '2026-12-17T05:00:00.000Z',
  endedAt: null,
  reason: null,
  createdAt: '2026-12-16T06:30:00.000Z',
};

const coupon = {
  ownerSellerId: null,
  review: null,
  reviewReason: null,
  suspended: false,
  buyQuantity: null,
  rewardQuantity: null,
  repeatLimit: null,
  productIds: [],
  variantIds: [],
  listingIds: [],
  collectionIds: [],
  excludedProductIds: [],
  excludedListingIds: [],
  id: COUPON,
  ...shown,
  fundedBy: 'SHARED',
  funders: [
    { type: 'PLATFORM', sharePercent: 40, budget: 20000 },
    { type: 'SELLER', sharePercent: 60, budget: null },
  ],
  version: 1,
  totalBudget: 50000,
  dailyBudget: 5000,
  maxDiscountPerCustomer: 300,
  restoreLimitPerCustomer: 2,
  alertPercents: [50, 75, 90, 100],
  sellers: [SELLER],
  brands: [],
  categories: [],
  startsAt: START,
  usageLimit: 1000,
  usageLimitPerCustomer: 2,
  usedCount: 40,
  restoreOnCancel: true,
  isListed: true,
  isActive: true,
  state: 'ACTIVE',
  createdById: id(22),
  createdAt: '2026-12-16T06:30:00.000Z',
  updatedAt: '2026-12-16T06:30:00.000Z',
};

const alert = {
  id: id(23),
  percent: 50,
  seenAt: null,
  createdAt: '2026-12-24T11:15:00.000Z',
};

const totals = {
  uses: 40,
  orders: 40,
  customers: 38,
  eligibleSales: 52000,
  grossDiscount: 5600,
  shippingDiscount: 0,
  sellerFunded: 3360,
  platformFunded: 2240,
  otherFunded: 0,
  reversed: 400,
  reversedSellerFunded: 240,
  reversedPlatformFunded: 160,
  netDiscount: 5200,
  isBalanced: true,
};

export const couponInputs: Record<string, SchemaObject> = {
  // Shoppers
  CheckoutCouponResource: { example: judged },
  ApplyCartCouponDto: {
    description:
      'One coupon per cart: a valid one replaces the coupon that is there, a refused one leaves it.',
    example: { code: 'FEST20', deliveryType: 'STANDARD', paymentMethod: 'COD' },
  },
  CartCouponStateResource: {
    example: { coupon: { ...judged, chosenAt: '2026-12-21T09:00:00.000Z' } },
  },
  CouponOfferResource: { example: { id: COUPON, ...offer, needsLogin: true } },
  ProductOffersResource: {
    example: {
      productId: id(8),
      price: 499,
      offers: [
        {
          id: COUPON,
          ...offer,
          needsLogin: true,
          discount: 99.8,
          priceWithCoupon: 399.2,
          missingAmount: null,
        },
      ],
    },
  },

  // Admins
  CreateCouponDto: {
    description:
      'The example only shows the format. Budgets, limits and shares have to come from finance.',
    example: {
      code: 'FEST20',
      title: offer.title,
      description: offer.description,
      discountType: 'PERCENT',
      discountValue: 20,
      maxDiscount: 150,
      minOrderValue: 499,
      fundedBy: 'SHARED',
      sellerSharePercent: 60,
      sellerIds: [SELLER.id],
      totalBudget: 50000,
      dailyBudget: 5000,
      platformBudget: 20000,
      maxDiscountPerCustomer: 300,
      restoreLimitPerCustomer: 2,
      startsAt: '2026-12-20T00:00:00+05:30',
      endsAt: '2027-02-01T00:00:00+05:30',
      usageLimit: 1000,
      usageLimitPerCustomer: 2,
      restoreOnCancel: true,
    },
  },
  UpdateCouponDto: {
    example: { endsAt: '2027-03-01T00:00:00+05:30', totalBudget: 75000 },
  },
  InviteSellerDto: { example: { sellerId: SELLER.id } },
  CouponResource: { example: coupon },
  AdminCouponAgreementResource: {
    example: { ...agreement, seller: SELLER, couponVersion: 1 },
  },
  CouponBudgetStateResource: {
    example: {
      coupon,
      budgets: [
        {
          ...spending,
          id: id(24),
          kind: 'SELLER',
          label: 'Seller commitment',
          seller: SELLER,
          alerts: [],
        },
      ],
    },
  },
  CouponImpactResource: {
    example: {
      isEstimate: true,
      notIncluded,
      minOrderValue: 499,
      agreedSellers: 1,
      maxSellerCommitment: 10000,
      items: [unit],
    },
  },
  CouponAlertResource: {
    example: {
      ...alert,
      usedAmount: 25060,
      limitAmount: 50000,
      budgetLabel: 'Campaign',
      coupon: { id: COUPON, code: offer.code, title: offer.title },
    },
  },
  CouponReportResource: {
    example: {
      ...totals,
      couponId: COUPON,
      code: offer.code,
      title: offer.title,
      fundedBy: 'SHARED',
      isActive: true,
      totalBudget: 50000,
      remainingBudget: 44600,
    },
  },
  CouponDayReportResource: { example: { day: '2026-12-24', ...totals } },

  SellerCouponDto: {
    example: {
      code: 'PAIR',
      title: 'Buy two, get one free',
      discountType: 'BUY_X_GET_Y',
      discountValue: 100,
      buyQuantity: 2,
      rewardQuantity: 1,
      repeatLimit: 1,
      startsAt: START,
      endsAt: END,
      totalBudget: 2500,
      restoreOnCancel: true,
      targetMode: 'SELECTED',
      listingIds: [id(3)],
    },
  },
  EditSellerCouponDto: { example: { version: 1, title: 'Weekend pairs' } },
  CouponPreviewItemsDto: {
    example: { items: [{ listingId: id(3), quantity: 3 }] },
  },
  CouponVersionDto: { example: { version: 2 } },
  CouponDecisionDto: {
    example: { version: 2, reason: 'Listing and budget reviewed.' },
  },
  SubmitCouponDto: { example: { version: 2, maxCommitment: 2500 } },
  OwnedCouponResource: {
    example: {
      ...coupon,
      ownerSellerId: SELLER.id,
      review: 'PENDING_REVIEW',
      remainingBudget: 50000,
      status: 'PENDING_REVIEW',
      usedCount: 0,
      fundedBy: 'SELLER',
      funders: [{ type: 'SELLER', sharePercent: 100, budget: null }],
      isActive: false,
      state: 'INACTIVE',
      createdById: null,
    },
  },
  SellerCouponPreviewResource: {
    example: {
      applicable: true,
      reason: null,
      missingAmount: null,
      eligibleSubtotal: 1497,
      discount: 499,
      items: [{ listingId: id(3), quantity: 3, subtotal: 1497, discount: 499 }],
    },
  },
  // Sellers
  SellerCampaignResource: {
    example: {
      ...agreement,
      termsHash: HASH,
      coupon: {
        id: COUPON,
        code: offer.code,
        title: offer.title,
        description: offer.description,
        fundedBy: 'SHARED',
        isActive: true,
      },
    },
  },
  CampaignEstimateResource: {
    example: {
      isEstimate: true,
      notIncluded,
      minOrderValue: 499,
      items: [unit],
    },
  },
  AcceptCampaignDto: { example: { maxCommitment: 10000, termsHash: HASH } },
  LeaveCampaignDto: { example: { reason: 'Stock is running low' } },
  SellerCampaignReportResource: {
    example: {
      couponId: COUPON,
      code: offer.code,
      title: offer.title,
      orders: 40,
      units: 52,
      sales: 52000,
      customerDiscount: 5600,
      sellerFunded: 3360,
      platformFunded: 2240,
      reversedSellerFunded: 240,
      netSellerFunded: 3120,
    },
  },
};
