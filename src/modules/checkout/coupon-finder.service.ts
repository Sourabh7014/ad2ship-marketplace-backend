import { attachCollections } from '@/modules/checkout/coupon-collections';
import { Injectable } from '@nestjs/common';
import {
  CouponRedemptionStatus,
  DeliveryType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { istToday, toPaise } from '@/modules/seller/products/catalog-rules';
import type { Db } from './checkout.query';
import { NOT_ONLY_SAME_DAY } from './coupon-offer';
import { Basket, CouponValue, Quoter } from './coupon-quote';
import {
  CouponLine,
  CouponRow,
  CouponUsage,
  NO_USAGE,
  couponInclude,
} from './coupon-rules';

/** Coupons read at once. Every relevant one is looked at, but never all in memory. */
const BATCH = 200;

export interface RankedCoupon extends CouponValue {
  coupon: CouponRow;
}

/** Anything coupons are matched with: the lines of a checkout, or a product somebody looks at. */
type Scope = Pick<
  CouponLine,
  | 'sellerId'
  | 'brandId'
  | 'categoryChain'
  | 'productId'
  | 'variantId'
  | 'listingId'
>;

/** Finds the coupons that matter for some items, straight from their targets in the database. */
@Injectable()
export class CouponFinderService {
  /** Running public coupons whose targets fit at least one of the items. */
  publicWhere(
    now: Date,
    scope: Scope[] | null,
    sameDayOn = true,
  ): Prisma.CouponWhereInput {
    const ids = (values: string[]) => [...new Set(values)];
    const fits = (
      field:
        | 'sellerId'
        | 'brandId'
        | 'categoryId'
        | 'listingId'
        | 'productId'
        | 'variantId',
      own: string[],
    ): Prisma.CouponWhereInput => ({
      OR: [
        { targets: { none: { [field]: { not: null } } } },
        { targets: { some: { [field]: { in: ids(own) } } } },
      ],
    });
    return {
      isActive: true,
      isListed: true,
      startsAt: { lte: now },
      AND: [
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ...(sameDayOn ? [] : [NOT_ONLY_SAME_DAY]),
        ...(scope
          ? [
              fits(
                'listingId',
                scope.flatMap((l) => l.listingId ?? []),
              ),
              fits(
                'variantId',
                scope.flatMap((l) => l.variantId ?? []),
              ),
              fits(
                'productId',
                scope.flatMap((l) => l.productId ?? []),
              ),
              fits(
                'sellerId',
                scope.map((s) => s.sellerId),
              ),
              fits(
                'brandId',
                scope.map((s) => s.brandId),
              ),
              fits(
                'categoryId',
                scope.flatMap((s) => s.categoryChain),
              ),
            ]
          : []),
      ],
    };
  }

  /**
   * Every public coupon that fits the items, seller and platform coupons alike, by what the
   * shopper really saves with it alone; the ones that do not apply follow, the nearest to its
   * minimum order first. `limit`: how many of them to return.
   */
  rank(
    db: Db,
    userId: string,
    basket: Basket,
    limit: number,
  ): Promise<{ rows: RankedCoupon[]; total: number }> {
    return this.scan(
      db,
      userId,
      basket,
      this.publicWhere(basket.now, basket.lines, basket.sameDayOn),
      limit,
    );
  }

  /** The one that saves the most, or null. Never one that would stop the order. */
  async best(
    db: Db,
    userId: string,
    basket: Basket,
  ): Promise<RankedCoupon | null> {
    const total = basket.lines.reduce((n, l) => n + l.amount, 0);
    const types = [
      ...new Set(basket.lines.flatMap((l) => l.deliveryType ?? [])),
    ];
    const { AND, ...where } = this.publicWhere(
      basket.now,
      basket.lines,
      basket.sameDayOn,
    );
    const {
      rows: [best],
    } = await this.scan(
      db,
      userId,
      basket,
      {
        ...where,
        AND: [
          ...(AND as Prisma.CouponWhereInput[]),
          {
            OR: [
              { minOrderValue: null },
              { minOrderValue: { lte: total / 100 } },
            ],
          },
          ...(types.length
            ? [
                {
                  OR: [
                    { deliveryTypes: { isEmpty: true } },
                    { deliveryTypes: { hasSome: types } },
                  ],
                },
              ]
            : []),
          ...(basket.paymentMethod
            ? [
                {
                  OR: [
                    { paymentMethods: { isEmpty: true } },
                    { paymentMethods: { has: basket.paymentMethod } },
                  ],
                },
              ]
            : []),
        ],
      },
      1,
    );
    return best && usable(best) ? best : null;
  }

  /** How often a shopper used these coupons, what they saved, and whether they ever ordered. */
  async usage(
    db: Db,
    userId: string,
    coupons: CouponRow[],
  ): Promise<(coupon: CouponRow) => CouponUsage> {
    if (!coupons.length) return () => NO_USAGE;
    const rows = await db.couponRedemption.groupBy({
      by: ['couponId'],
      where: {
        userId,
        couponId: { in: coupons.map((c) => c.id) },
        status: { not: CouponRedemptionStatus.RELEASED },
      },
      _count: { _all: true },
      _sum: { discountAmount: true, reversedAmount: true },
    });
    const hasOrders =
      coupons.some((c) => c.firstOrderOnly) &&
      (await db.order.count({
        where: { userId, status: { not: OrderStatus.CANCELLED } },
      })) > 0;
    const byId = new Map(rows.map((r) => [r.couponId, r]));
    return (coupon) => {
      const row = byId.get(coupon.id);
      return {
        used: row?._count._all ?? 0,
        saved:
          toPaise(row?._sum.discountAmount ?? 0) -
          toPaise(row?._sum.reversedAmount ?? 0),
        hasOrders,
      };
    };
  }

  private async scan(
    db: Db,
    userId: string,
    basket: Basket,
    where: Prisma.CouponWhereInput,
    limit: number,
  ): Promise<{ rows: RankedCoupon[]; total: number }> {
    const quoter = new Quoter(basket);
    const sellerIds = [...new Set(basket.lines.map((l) => l.sellerId))];
    const include = couponInclude(istToday(basket.now), sellerIds);
    let best: RankedCoupon[] = [];
    let total = 0;
    let after: string | null = null;
    for (;;) {
      const batch: CouponRow[] = await db.coupon.findMany({
        where: after ? { ...where, id: { gt: after } } : where,
        include,
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      await attachCollections(db, batch, basket.lines);
      const usageOf = await this.usage(db, userId, batch);
      best = [
        ...best,
        ...batch.map((coupon) => ({
          coupon,
          ...quoter.value(coupon, usageOf(coupon)),
        })),
      ]
        .sort(byValue)
        .slice(0, limit);
      total += batch.length;
      if (batch.length < BATCH) return { rows: best, total };
      after = batch[batch.length - 1].id;
    }
  }
}

/** It applies, saves something, and the order can still be placed with it. */
export const usable = (c: CouponValue) =>
  c.result.ok && c.savings > 0 && !c.breaksMinimum;

const missing = (c: RankedCoupon) =>
  !c.result.ok && c.result.missing !== undefined ? c.result.missing : Infinity;

/** Ties go to the coupon that ends first, then to the code, so the answer never jumps. */
function byValue(a: RankedCoupon, b: RankedCoupon): number {
  const ends = (c: RankedCoupon) => c.coupon.endsAt?.getTime() ?? Infinity;
  const order = (x: number, y: number) => (x === y ? 0 : x < y ? -1 : 1);
  return (
    Number(usable(b)) - Number(usable(a)) ||
    b.savings - a.savings ||
    order(missing(a), missing(b)) ||
    order(ends(a), ends(b)) ||
    (a.coupon.code < b.coupon.code ? -1 : 1)
  );
}

/**
 * Lines as a basket before warehouses are known (the coupon list, the cart): one package per
 * seller and delivery type. Delivery fees do not depend on the address, so savings are real as
 * soon as the delivery type is chosen; GST is left out when it is not known.
 */
export function roughBasket(
  lines: (CouponLine & { quantity: number; price: number; mrp: number })[],
  config: Pick<Basket, 'rule' | 'limits' | 'sameDayOn'>,
  rest: Pick<Basket, 'now' | 'paymentMethod'>,
): Basket {
  const chosen = lines.every((l) => l.deliveryType !== null);
  const packages = [
    ...new Set(lines.map((l) => `${l.sellerId}|${l.deliveryType}`)),
  ];
  const { rule } = config;
  const priced =
    chosen &&
    rule !== null &&
    lines.every(
      (l) =>
        (l.deliveryType === DeliveryType.SAME_DAY
          ? rule.sameDayDeliveryFee
          : rule.standardDeliveryFee) !== null,
    );
  return {
    ...rest,
    lines,
    limits: config.limits,
    sameDayOn: config.sameDayOn,
    rule: priced ? rule : null,
    units: priced
      ? lines.map((l, line) => ({
          line,
          shipment: packages.indexOf(`${l.sellerId}|${l.deliveryType}`),
          deliveryType: l.deliveryType!,
          quantity: l.quantity,
          mrp: l.mrp,
          price: l.price,
          gstPercent: 0,
          sameState: true,
        }))
      : [],
  };
}
