import { attachCollections } from '@/modules/checkout/coupon-collections';
import { Injectable } from '@nestjs/common';
import { CatalogStatus, Prisma } from '@prisma/client';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import { OFFER_SELECT, couponOffer } from '@/modules/checkout/coupon-offer';
import { CouponFinderService } from '@/modules/checkout/coupon-finder.service';
import {
  CouponLine,
  CouponRow,
  NO_USAGE,
  couponInclude,
  evaluateCoupon,
} from '@/modules/checkout/coupon-rules';
import { istToday, toPaise } from '@/modules/seller/products/catalog-rules';
import { isSameDayOn } from '../shopping/delivery';
import { PRODUCT_WITH_OFFERS_INCLUDE } from '../shopping/shop.query';
import { productOffers, rupees } from '../shopping/shop-rules';
import { OffersQueryDto } from './offers.dto';

/** Coupons compared per product list. Public offers are few; checkout compares every one. */
const PRODUCT_CANDIDATES = 200;
/** Offers shown on one product. */
const PER_PRODUCT = 5;

type OfferRow = Prisma.CouponGetPayload<{ select: typeof OFFER_SELECT }>;

const productInclude = {
  ...PRODUCT_WITH_OFFERS_INCLUDE,
  category: {
    select: {
      id: true,
      parent: { select: { id: true, parent: { select: { id: true } } } },
    },
  },
} satisfies Prisma.CatalogProductInclude;

/**
 * Public coupons for pages anybody can open. Nothing about the shopper is read or needed:
 * needsLogin says when only checkout can tell whether a coupon is for them.
 */
@Injectable()
export class UserOffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finder: CouponFinderService,
  ) {}

  /** Running public coupons for everything, or those that fit a seller, brand or category. */
  async list(query: OffersQueryDto) {
    const { sellerId, brandId, categoryId } = query;
    const chain = categoryId ? await this.categoryChain(categoryId) : [];
    const only = (
      field: 'sellerId' | 'brandId' | 'categoryId',
      ids: string[],
    ) =>
      ids.length
        ? [
            {
              OR: [
                { targets: { none: { [field]: { not: null } } } },
                { targets: { some: { [field]: { in: ids } } } },
              ],
            },
          ]
        : [];
    const { AND, ...running } = this.finder.publicWhere(
      new Date(),
      null,
      await isSameDayOn(this.prisma),
    );
    const { data, meta } = await paginate<OfferRow>(
      this.prisma.coupon,
      {
        where: {
          ...running,
          AND: [
            ...(AND as Prisma.CouponWhereInput[]),
            ...only('sellerId', sellerId ? [sellerId] : []),
            ...only('brandId', brandId ? [brandId] : []),
            ...only('categoryId', chain),
            ...(query.deliveryType
              ? [
                  {
                    OR: [
                      { deliveryTypes: { isEmpty: true } },
                      { deliveryTypes: { has: query.deliveryType } },
                    ],
                  },
                ]
              : []),
          ],
        },
        select: OFFER_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    return { data: data.map(couponOffer), meta };
  }

  /**
   * The offers of many products at once, for a product page or a page of a product list: one
   * query for the products and one for the coupons, however many products there are.
   */
  async forProducts(productIds: string[], now = new Date()) {
    const products = await this.prisma.catalogProduct.findMany({
      where: {
        id: { in: productIds },
        deletedAt: null,
        catalogStatus: CatalogStatus.ACTIVE,
      },
      include: productInclude,
    });
    const lines = products.flatMap((product) => {
      const best = productOffers(product).best;
      if (!best) return [];
      const { category } = product;
      const line: CouponLine = {
        productId: product.id,
        variantId: product.variants.find((v) =>
          v.listings.some((l) => l.id === best.offer.id),
        )?.id,
        listingId: best.offer.id,
        quantity: 1,
        sellerId: best.offer.seller.id,
        brandId: product.brandId,
        categoryChain: [
          category.id,
          category.parent?.id,
          category.parent?.parent?.id,
        ].filter((id): id is string => !!id),
        deliveryType: null,
        amount: toPaise(best.offer.sellingPrice),
      };
      return [{ productId: product.id, line }];
    });
    if (!lines.length) return [];

    const coupons: CouponRow[] = await this.prisma.coupon.findMany({
      where: this.finder.publicWhere(
        now,
        lines.map((l) => l.line),
        await isSameDayOn(this.prisma),
      ),
      include: couponInclude(
        istToday(now),
        lines.map((l) => l.line.sellerId),
      ),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PRODUCT_CANDIDATES,
    });
    await attachCollections(
      this.prisma,
      coupons,
      lines.map((l) => l.line),
    );
    return lines.map(({ productId, line }) => ({
      productId,
      price: rupees(line.amount),
      offers: coupons
        .flatMap((coupon) => {
          const result = evaluateCoupon(coupon, {
            now,
            lines: [line],
            usage: NO_USAGE,
            deliveryFees: null,
            taxPolicy: null,
          });
          // One unit may be below the minimum: the offer is still worth showing, without a price.
          if (!result.ok && result.reason !== 'MIN_ORDER_VALUE') return [];
          const discount = result.ok ? result.discount : 0;
          return [
            {
              ...couponOffer(coupon),
              discount: rupees(discount),
              priceWithCoupon:
                discount > 0 ? rupees(line.amount - discount) : null,
              missingAmount:
                !result.ok && result.missing ? rupees(result.missing) : null,
            },
          ];
        })
        .sort(
          (a, b) =>
            b.discount - a.discount ||
            (a.missingAmount ?? 0) - (b.missingAmount ?? 0) ||
            (a.code < b.code ? -1 : 1),
        )
        .slice(0, PER_PRODUCT),
    }));
  }

  private async categoryChain(id: string): Promise<string[]> {
    const row = await this.prisma.category.findUnique({
      where: { id },
      select: productInclude.category.select,
    });
    return row
      ? [row.id, row.parent?.id, row.parent?.parent?.id].filter(
          (v): v is string => !!v,
        )
      : [id];
  }
}
