import { collectionProducts } from '@/modules/checkout/coupon-collections';
import { Injectable } from '@nestjs/common';
import {
  CatalogStatus,
  FunderType,
  ListingStatus,
  Prisma,
  SellerAccountStatus,
  SellerOnboardingStatus,
} from '@prisma/client';
import { PaginationResult, paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import {
  commissionPaise,
  pickCommissionRule,
  ruleActiveAt,
} from '@/modules/admin/settings/settings-rules';
import {
  CouponRow,
  NO_USAGE,
  evaluateCoupon,
  partOf,
} from '@/modules/checkout/coupon-rules';
import { toPaise } from '@/modules/seller/products/catalog-rules';

/** What is left out of the estimate, because settlement decides it later. */
export const NOT_INCLUDED = [
  'GST_ON_FEES',
  'GST_TCS',
  'TDS_194O',
  'SHIPPING',
  'RETURNS',
] as const;

const category = { select: { id: true, parentId: true } } as const;

const LISTING_SELECT = {
  id: true,
  sellerId: true,
  sellerSku: true,
  sellingPrice: true,
  seller: { select: { displayName: true } },
  productVariant: {
    select: {
      id: true,
      size: true,
      catalogProduct: {
        select: {
          id: true,
          title: true,
          brandId: true,
          category: {
            select: {
              ...category.select,
              parent: {
                select: {
                  ...category.select,
                  parent: { select: { id: true } },
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.SellerListingSelect;
type ListingRow = Prisma.SellerListingGetPayload<{
  select: typeof LISTING_SELECT;
}>;

/** One unit sold with the coupon, in rupees. An estimate: never a settlement amount. */
export interface UnitEconomics {
  listingId: string;
  sellerId: string;
  sellerName: string;
  sku: string;
  title: string;
  size: string;
  sellingPrice: number;
  customerDiscount: number;
  customerPays: number;
  sellerContribution: number;
  platformContribution: number;
  otherContribution: number;
  /** null: no commission rule covers it, so nothing is guessed. */
  estimatedCommission: number | null;
  estimatedReceivable: number | null;
}

const rupees = (paise: number) => paise / 100;

/**
 * What a campaign would mean per item, shown before an admin publishes it and before a seller
 * agrees. Uses the checkout's own coupon calculation and the commission rules that run now.
 */
@Injectable()
export class CouponEconomicsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `sellerId`: only this seller's items. */
  async perUnit(
    coupon: CouponRow,
    query: { sellerId?: string; page?: number; limit?: number },
    now = new Date(),
  ): Promise<PaginationResult<UnitEconomics>> {
    const ids = coupon.targets.flatMap((t) => t.collectionId ?? []);
    const members = await collectionProducts(this.prisma, ids);
    const { data, meta } = await paginate<ListingRow>(
      this.prisma.sellerListing,
      {
        where: this.covered(
          coupon,
          query.sellerId,
          ids.length ? members.map((m) => m.product) : undefined,
        ),
        select: LISTING_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    const rules = data.length
      ? (
          await this.prisma.commissionRule.findMany({
            where: { effectiveFrom: { lte: now } },
          })
        ).filter((r) => ruleActiveAt(r, now))
      : [];
    return {
      meta,
      data: data.map((listing): UnitEconomics => {
        const product = listing.productVariant.catalogProduct;
        const own = product.category;
        const chain = [own.id, own.parent?.id, own.parent?.parent?.id].filter(
          (id): id is string => !!id,
        );
        const price = toPaise(listing.sellingPrice);
        const result = evaluateCoupon(coupon, {
          now,
          estimate: true,
          lines: [
            {
              productId: product.id,
              listingId: listing.id,
              variantId: listing.productVariant.id,
              collectionIds: members
                .filter((m) => m.product === product.id)
                .map((m) => m.collection),
              sellerId: listing.sellerId,
              brandId: product.brandId,
              categoryChain: chain,
              deliveryType: null,
              amount: price,
            },
          ],
          usage: NO_USAGE,
          deliveryFees: null,
          taxPolicy: null,
        });
        const line = result.ok ? result.lines[0] : null;
        const discount = line?.amount ?? 0;
        const seller = line ? partOf(line, FunderType.SELLER) : 0;
        const platform = line ? partOf(line, FunderType.PLATFORM) : 0;
        const rule = pickCommissionRule(rules, {
          sellerId: listing.sellerId,
          brandId: product.brandId,
          categoryChain: chain,
          sellingPrice: listing.sellingPrice,
          at: now,
        });
        const commission = rule
          ? commissionPaise(rule, listing.sellingPrice)
          : null;
        return {
          listingId: listing.id,
          sellerId: listing.sellerId,
          sellerName: listing.seller.displayName,
          sku: listing.sellerSku,
          title: product.title,
          size: listing.productVariant.size,
          sellingPrice: rupees(price),
          customerDiscount: rupees(discount),
          customerPays: rupees(price - discount),
          sellerContribution: rupees(seller),
          platformContribution: rupees(platform),
          otherContribution: rupees(discount - seller - platform),
          estimatedCommission: commission === null ? null : rupees(commission),
          estimatedReceivable:
            commission === null ? null : rupees(price - seller - commission),
        };
      }),
    };
  }

  /** Live listings of the coupon's targets. */
  private covered(
    coupon: CouponRow,
    sellerId?: string,
    products?: string[],
  ): Prisma.SellerListingWhereInput {
    const ids = (
      field:
        | 'sellerId'
        | 'brandId'
        | 'categoryId'
        | 'productId'
        | 'variantId'
        | 'listingId'
        | 'excludedListingId'
        | 'excludedProductId',
    ) => coupon.targets.flatMap((t) => t[field] ?? []);
    const sellers = ids('sellerId');
    const brands = ids('brandId');
    const categories = ids('categoryId');
    return {
      AND: [
        sellers.length ? { sellerId: { in: sellers } } : {},
        sellerId ? { sellerId } : {},
        coupon.ownerSellerId ? { sellerId: coupon.ownerSellerId } : {},
        products
          ? { productVariant: { catalogProductId: { in: products } } }
          : {},
        ids('productId').length
          ? { productVariant: { catalogProductId: { in: ids('productId') } } }
          : {},
        ids('variantId').length
          ? { productVariantId: { in: ids('variantId') } }
          : {},
        ids('listingId').length ? { id: { in: ids('listingId') } } : {},
        {
          id: { notIn: ids('excludedListingId') },
          productVariant: {
            catalogProductId: { notIn: ids('excludedProductId') },
          },
        },
      ],
      listingStatus: ListingStatus.ACTIVE,
      deletedAt: null,
      seller: {
        deletedAt: null,
        accountStatus: SellerAccountStatus.ACTIVE,
        onboardingStatus: SellerOnboardingStatus.APPROVED,
      },
      productVariant: {
        isActive: true,
        catalogProduct: {
          deletedAt: null,
          catalogStatus: CatalogStatus.ACTIVE,
          ...(brands.length ? { brandId: { in: brands } } : {}),
          ...(categories.length
            ? {
                category: {
                  OR: [
                    { id: { in: categories } },
                    { parentId: { in: categories } },
                    { parent: { parentId: { in: categories } } },
                  ],
                },
              }
            : {}),
        },
      },
    };
  }
}
