import {
  checkProducts,
  extraKeys,
  ExtraTargets,
  rewards,
} from '@/modules/coupons/targeting';
import { Injectable } from '@nestjs/common';
import {
  CouponAgreementStatus,
  CouponBudgetKind,
  CouponDiscountType,
  DiscountFunding,
  FunderType,
  Prisma,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import { sha256 } from '@/modules/checkout/checkout-token.service';
import {
  couponInclude as termsInclude,
  dailyKey,
  funderKey,
  sellerKey,
} from '@/modules/checkout/coupon-rules';
import { sellerTerms, sellerTermsHash } from '@/modules/checkout/coupon-terms';
import {
  CouponAgreementsService,
  CouponWithTerms,
  TERMS_INCLUDE,
  lockCoupon,
} from '@/modules/coupons/coupon-agreements.service';
import {
  CouponEconomicsService,
  NOT_INCLUDED,
} from '@/modules/coupons/coupon-economics.service';
import { istToday, toPaise } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import { paiseToAmount } from '../orders/order-rules';
import {
  AgreementListQueryDto,
  CouponListQueryDto,
  CouponState,
  CreateCouponDto,
  PageQueryDto,
  UpdateCouponDto,
} from './dto';

type Tx = Prisma.TransactionClient;
type TargetKind = 'sellerId' | 'brandId' | 'categoryId' | keyof ExtraTargets;

const CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

export const couponInclude = {
  targets: {
    include: {
      seller: { select: { id: true, displayName: true } },
      brand: { select: { id: true, name: true } },
      category: { select: { id: true, name: true, path: true } },
    },
  },
  funders: true,
} satisfies Prisma.CouponInclude;

export type AdminCouponRow = Prisma.CouponGetPayload<{
  include: typeof couponInclude;
}>;

const redemptionInclude = {
  user: { select: { id: true, name: true } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentMethod: true,
      grandTotal: true,
    },
  },
} satisfies Prisma.CouponRedemptionInclude;

export type RedemptionRow = Prisma.CouponRedemptionGetPayload<{
  include: typeof redemptionInclude;
}>;

const agreementInclude = {
  seller: { select: { id: true, displayName: true } },
} satisfies Prisma.CouponAgreementInclude;
export type AgreementRow = Prisma.CouponAgreementGetPayload<{
  include: typeof agreementInclude;
}>;

const alertInclude = {
  budget: {
    select: {
      key: true,
      kind: true,
      coupon: { select: { id: true, code: true, title: true } },
    },
  },
} satisfies Prisma.CouponBudgetAlertInclude;
export type AlertRow = Prisma.CouponBudgetAlertGetPayload<{
  include: typeof alertInclude;
}>;

const sent = (dto: object) =>
  Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
const unique = (ids: string[] | undefined) => ids && [...new Set(ids)];

const byState = (
  state: CouponState | undefined,
  now: Date,
): Prisma.CouponWhereInput => {
  const notOver = { OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
  switch (state) {
    case 'INACTIVE':
      return { isActive: false };
    case 'UPCOMING':
      return { isActive: true, startsAt: { gt: now }, ...notOver };
    case 'EXPIRED':
      return { endsAt: { lte: now } };
    case 'ACTIVE':
      return { isActive: true, startsAt: { lte: now }, ...notOver };
    default:
      return {};
  }
};

/** Everything that decides an order's discount. A change of it is a new version of the coupon. */
const termsMark = (c: CouponWithTerms) =>
  sha256([
    sellerTerms(c),
    c.targets.flatMap((t) => t.sellerId ?? []).sort(),
    c.restoreOnCancel,
    c.restoreLimitPerCustomer,
  ]);

interface Funding {
  fundedBy: DiscountFunding;
  sellerSharePercent?: number;
  platformBudget?: number | null;
  sellerBudget?: number | null;
}

/** Brand and bank money needs a verified sponsor first, so no route creates those funders yet. */
function fundersOf(f: Funding) {
  const seller = (sharePercent: number) => ({
    type: FunderType.SELLER,
    sharePercent,
    budget: f.sellerBudget ?? null,
  });
  const platform = (sharePercent: number) => ({
    type: FunderType.PLATFORM,
    sharePercent,
    budget: f.platformBudget ?? null,
  });
  switch (f.fundedBy) {
    case DiscountFunding.PLATFORM:
      return [platform(100)];
    case DiscountFunding.SELLER:
      return [seller(100)];
    default:
      return [
        seller(f.sellerSharePercent!),
        platform((10_000 - toPaise(f.sellerSharePercent!)) / 100),
      ];
  }
}

/**
 * Coupons (coupon.read / coupon.manage). What a used coupon was worth, who paid for it and what
 * it was for never changes afterwards, so orders, refunds and settlements stay explainable.
 */
@Injectable()
export class CouponsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly agreements: CouponAgreementsService,
    private readonly economics: CouponEconomicsService,
  ) {}

  list(query: CouponListQueryDto) {
    const text = query.q && {
      contains: query.q,
      mode: Prisma.QueryMode.insensitive,
    };
    return paginate<AdminCouponRow>(
      this.prisma.coupon,
      {
        where: {
          AND: [
            byState(query.state, new Date()),
            text ? { OR: [{ code: text }, { title: text }] } : {},
          ],
          fundedBy: query.fundedBy,
          ...(query.sellerId
            ? { targets: { some: { sellerId: query.sellerId } } }
            : {}),
        },
        include: couponInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  async detail(id: string): Promise<AdminCouponRow> {
    const row = await this.prisma.coupon.findUnique({
      where: { id },
      include: couponInclude,
    });
    if (!row) throw new AppError('COUPON_NOT_FOUND');
    return row;
  }

  async create(admin: AdminContext, dto: CreateCouponDto) {
    const {
      productIds,
      variantIds,
      listingIds,
      collectionIds,
      excludedProductIds,
      excludedListingIds,
      sellerIds,
      brandIds,
      categoryIds,
      sellerSharePercent,
      platformBudget,
      sellerBudget,
      ...fields
    } = dto;
    const code = this.code(dto.code);
    const targets = {
      productId: unique(productIds) ?? [],
      variantId: unique(variantIds) ?? [],
      listingId: unique(listingIds) ?? [],
      collectionId: unique(collectionIds) ?? [],
      excludedProductId: unique(excludedProductIds) ?? [],
      excludedListingId: unique(excludedListingIds) ?? [],
      sellerId: unique(sellerIds) ?? [],
      brandId: unique(brandIds) ?? [],
      categoryId: unique(categoryIds) ?? [],
    };
    rewards(fields);
    await checkProducts(
      this.prisma,
      {
        productId: unique(productIds),
        variantId: unique(variantIds),
        listingId: unique(listingIds),
        collectionId: unique(collectionIds),
        excludedProductId: unique(excludedProductIds),
        excludedListingId: unique(excludedListingIds),
      },
      targets.sellerId,
    );
    this.assertValid({
      ...fields,
      sellerSharePercent,
      sellers: targets.sellerId.length,
    });
    await this.assertTargets(targets);
    return this.save(admin, 'COUPON_CREATED', sent(dto), code, async (tx) => {
      const row = await tx.coupon.create({
        data: {
          ...fields,
          code,
          maxDiscount: this.cap(fields.discountType, fields.maxDiscount),
          alertPercents: this.percents(fields.alertPercents),
          createdById: admin.userId,
          targets: { create: rows(targets) },
          funders: {
            create: fundersOf({
              fundedBy: fields.fundedBy,
              sellerSharePercent,
              platformBudget,
              sellerBudget,
            }),
          },
        },
        include: couponInclude,
      });
      await this.agreements.sync(tx, row, new Date());
      return row;
    });
  }

  /**
   * Changed terms are a new version. Sellers who agreed to the old terms are asked again, and
   * until they agree their items do not get the coupon.
   */
  async update(admin: AdminContext, id: string, dto: UpdateCouponDto) {
    const {
      productIds,
      variantIds,
      listingIds,
      collectionIds,
      excludedProductIds,
      excludedListingIds,
      sellerIds,
      brandIds,
      categoryIds,
      sellerSharePercent,
      platformBudget,
      sellerBudget,
      ...fields
    } = dto;
    const code = dto.code === undefined ? undefined : this.code(dto.code);
    const wanted = {
      productId: unique(productIds),
      variantId: unique(variantIds),
      listingId: unique(listingIds),
      collectionId: unique(collectionIds),
      excludedProductId: unique(excludedProductIds),
      excludedListingId: unique(excludedListingIds),
      sellerId: unique(sellerIds),
      brandId: unique(brandIds),
      categoryId: unique(categoryIds),
    };
    await this.assertTargets(wanted);

    return this.save(
      admin,
      'COUPON_UPDATED',
      sent(dto),
      code ?? '',
      async (tx) => {
        // Placing an order takes the same lock, so the coupon cannot be used while it changes.
        await lockCoupon(tx, id);
        const row = await tx.coupon.findUnique({
          where: { id },
          include: couponInclude,
        });
        if (!row) throw new AppError('COUPON_NOT_FOUND');
        if (row.ownerSellerId) throw new AppError('COUPON_REVIEW_CONFLICT');
        const own = (kind: TargetKind) =>
          row.targets.flatMap((t) => t[kind] ?? []);
        await checkProducts(
          tx,
          Object.fromEntries(
            extraKeys.map((k) => [
              k,
              wanted[k] ?? (own(k).length ? own(k) : undefined),
            ]),
          ),
          wanted.sellerId ?? own('sellerId'),
        );
        if (
          dto.discountType &&
          dto.discountType !== 'BUY_X_GET_Y' &&
          row.discountType === 'BUY_X_GET_Y'
        ) {
          Object.assign(fields, {
            buyQuantity: null,
            rewardQuantity: null,
            repeatLimit: null,
          });
        }
        rewards({ ...row, ...sent(fields) } as AdminCouponRow);
        const oldFunder = (type: FunderType) =>
          row.funders.find((f) => f.type === type);
        const share =
          sellerSharePercent ??
          (row.fundedBy === DiscountFunding.SHARED
            ? Number(oldFunder(FunderType.SELLER)!.sharePercent)
            : undefined);
        const used = await tx.couponRedemption.count({
          where: { couponId: id },
        });
        if (
          used &&
          ((['buyQuantity', 'rewardQuantity', 'repeatLimit'] as const).some(
            (k) => fields[k] !== undefined && fields[k] !== row[k],
          ) ||
            this.changesWorth(row, { ...fields, code }, wanted, own) ||
            (sellerSharePercent !== undefined &&
              toPaise(sellerSharePercent) !==
                toPaise(oldFunder(FunderType.SELLER)?.sharePercent ?? 0)))
        )
          throw new AppError('COUPON_ALREADY_USED');
        if (dto.usageLimit != null && dto.usageLimit < row.usedCount)
          throw new AppError('COUPON_USAGE_TOO_LOW', {
            params: { used: row.usedCount },
            field: 'usageLimit',
          });
        const discountType = dto.discountType ?? row.discountType;
        const fundedBy = dto.fundedBy ?? row.fundedBy;
        this.assertValid({
          discountType,
          discountValue: dto.discountValue ?? row.discountValue,
          fundedBy,
          sellerSharePercent: share,
          startsAt: dto.startsAt ?? row.startsAt,
          endsAt: dto.endsAt === undefined ? row.endsAt : dto.endsAt,
          sellers: (wanted.sellerId ?? own('sellerId')).length,
        });

        for (const kind of Object.keys(wanted) as TargetKind[]) {
          const ids = wanted[kind];
          if (!ids) continue;
          await tx.couponTarget.deleteMany({
            where: { couponId: id, [kind]: { not: null } },
          });
          if (ids.length)
            await tx.couponTarget.createMany({
              data: ids.map((value) => ({ couponId: id, [kind]: value })),
            });
        }
        await tx.couponFunder.deleteMany({ where: { couponId: id } });
        const keep = (
          sentValue: number | null | undefined,
          type: FunderType,
        ) =>
          sentValue === undefined
            ? (oldFunder(type)?.budget?.toNumber() ?? null)
            : sentValue;
        const funders = fundersOf({
          fundedBy,
          sellerSharePercent: share,
          platformBudget: keep(platformBudget, FunderType.PLATFORM),
          sellerBudget: keep(sellerBudget, FunderType.SELLER),
        });
        await tx.couponFunder.createMany({
          data: funders.map((f) => ({ ...f, couponId: id })),
        });
        const next = await tx.coupon.update({
          where: { id },
          data: {
            ...fields,
            code,
            maxDiscount: this.cap(discountType, fields.maxDiscount),
            alertPercents:
              fields.alertPercents && this.percents(fields.alertPercents),
          },
          include: couponInclude,
        });
        await this.syncLimits(tx, next);
        if (termsMark(next) === termsMark(row)) return next;
        const versioned = await tx.coupon.update({
          where: { id },
          data: { version: { increment: 1 } },
          include: couponInclude,
        });
        await this.agreements.sync(tx, versioned, new Date());
        return versioned;
      },
    );
  }

  /** A coupon that sellers pay for needs at least one seller who agreed to its present terms. */
  async activate(admin: AdminContext, id: string) {
    const row = await this.detail(id);
    if (row.ownerSellerId) throw new AppError('COUPON_REVIEW_CONFLICT');
    if (row.endsAt && row.endsAt <= new Date())
      throw new AppError('COUPON_EXPIRED');
    if (row.funders.some((f) => f.type === FunderType.SELLER)) {
      const agreed = await this.prisma.couponAgreement.count({
        where: {
          couponId: id,
          status: CouponAgreementStatus.ACCEPTED,
          termsHash: sellerTermsHash(row),
        },
      });
      if (!agreed) throw new AppError('COUPON_NO_AGREEMENT');
    }
    return this.turn(admin, id, true);
  }

  /** Orders that already use it keep their discount. */
  async deactivate(admin: AdminContext, id: string) {
    if ((await this.detail(id)).ownerSellerId)
      throw new AppError('COUPON_REVIEW_CONFLICT');
    return this.turn(admin, id, false);
  }

  async redemptions(id: string, query: PageQueryDto) {
    await this.detail(id);
    return paginate<RedemptionRow>(
      this.prisma.couponRedemption,
      {
        where: { couponId: id },
        include: redemptionInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  // ------------------------------------------------------- sellers & money

  /** Each agreement with what that seller has paid for so far. */
  async sellerAgreements(id: string, query: AgreementListQueryDto) {
    await this.detail(id);
    const { data, meta } = await paginate<AgreementRow>(
      this.prisma.couponAgreement,
      {
        where: { couponId: id, status: query.status },
        include: agreementInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    const budgets = await this.prisma.couponBudget.findMany({
      where: {
        couponId: id,
        key: { in: data.map((a) => sellerKey(a.sellerId)) },
      },
    });
    return {
      meta,
      data: data.map((a) => ({
        ...a,
        budget: budgets.find((b) => b.key === sellerKey(a.sellerId)) ?? null,
      })),
    };
  }

  async invite(admin: AdminContext, id: string, sellerId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockCoupon(tx, id);
      const row = await tx.coupon.findUnique({
        where: { id },
        include: TERMS_INCLUDE,
      });
      if (!row) throw new AppError('COUPON_NOT_FOUND');
      if (row.ownerSellerId) throw new AppError('COUPON_REVIEW_CONFLICT');
      const agreement = await this.agreements.invite(tx, row, sellerId);
      await this.audit.record(
        admin,
        {
          action: 'COUPON_SELLER_INVITED',
          entityType: 'coupon',
          entityId: id,
          changes: { sellerId },
        },
        tx,
      );
      return tx.couponAgreement.findUniqueOrThrow({
        where: { id: agreement.id },
        include: agreementInclude,
      });
    });
  }

  /** What was spent against every limit, with the alerts that were reached. */
  async budget(id: string) {
    const coupon = await this.detail(id);
    const budgets = await this.prisma.couponBudget.findMany({
      where: {
        couponId: id,
        OR: [
          { kind: { not: CouponBudgetKind.DAILY } },
          { key: dailyKey(istToday()) },
        ],
      },
      include: { alerts: { orderBy: { percent: 'asc' } } },
      orderBy: [{ kind: 'asc' }, { key: 'asc' }],
    });
    const names = await this.prisma.seller.findMany({
      where: {
        id: {
          in: budgets.flatMap((b) =>
            b.kind === CouponBudgetKind.SELLER ? [b.key.slice(7)] : [],
          ),
        },
      },
      select: { id: true, displayName: true },
    });
    return {
      coupon,
      budgets: budgets.map((b) => ({
        ...b,
        seller:
          b.kind === CouponBudgetKind.SELLER
            ? names.find((n) => sellerKey(n.id) === b.key)
            : null,
      })),
    };
  }

  /** Before publishing: what one unit of each covered item would mean for everybody. */
  async impact(id: string, query: PageQueryDto) {
    const coupon = await this.prisma.coupon.findUnique({
      where: { id },
      include: termsInclude(istToday()),
    });
    if (!coupon) throw new AppError('COUPON_NOT_FOUND');
    const { data, meta } = await this.economics.perUnit(coupon, query);
    const limits = coupon.agreements.map((a) => toPaise(a.maxCommitment ?? 0));
    return {
      meta,
      data: {
        isEstimate: true,
        notIncluded: [...NOT_INCLUDED],
        minOrderValue: coupon.minOrderValue,
        maxSellerCommitment: paiseToAmount(limits.reduce((a, b) => a + b, 0)),
        agreedSellers: limits.length,
        items: data,
      },
    };
  }

  // ----------------------------------------------------------------- alerts

  alerts(query: PageQueryDto & { seen?: boolean }) {
    return paginate<AlertRow>(
      this.prisma.couponBudgetAlert,
      {
        where:
          query.seen === undefined
            ? {}
            : { seenAt: query.seen ? { not: null } : null },
        include: alertInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  async markAlertSeen(admin: AdminContext, id: string): Promise<AlertRow> {
    const row = await this.prisma.couponBudgetAlert.findUnique({
      where: { id },
    });
    if (!row) throw new AppError('COUPON_ALERT_NOT_FOUND');
    await this.prisma.couponBudgetAlert.updateMany({
      where: { id, seenAt: null },
      data: { seenAt: new Date(), seenById: admin.userId },
    });
    return this.prisma.couponBudgetAlert.findUniqueOrThrow({
      where: { id },
      include: alertInclude,
    });
  }

  // ----------------------------------------------------------------- helpers

  /** Limits live on the spending rows too, where orders check them. */
  private async syncLimits(tx: Tx, coupon: AdminCouponRow) {
    const set = (where: Prisma.CouponBudgetWhereInput, limitAmount: unknown) =>
      tx.couponBudget.updateMany({
        where: { couponId: coupon.id, ...where },
        data: { limitAmount: limitAmount as Prisma.Decimal | null },
      });
    await set({ kind: CouponBudgetKind.TOTAL }, coupon.totalBudget);
    await set(
      { kind: CouponBudgetKind.DAILY, key: { gte: dailyKey(istToday()) } },
      coupon.dailyBudget,
    );
    for (const f of coupon.funders)
      await set({ key: funderKey(f.type) }, f.budget);
  }

  private turn(admin: AdminContext, id: string, isActive: boolean) {
    return this.save(
      admin,
      isActive ? 'COUPON_ACTIVATED' : 'COUPON_DEACTIVATED',
      { isActive },
      '',
      (tx) =>
        tx.coupon.update({
          where: { id },
          data: { isActive },
          include: couponInclude,
        }),
    );
  }

  private code(input: string) {
    const code = input.trim().toUpperCase();
    if (!CODE_REGEX.test(code))
      throw new AppError('COUPON_CODE_INVALID', { field: 'code' });
    return code;
  }

  /** Only a percentage needs a cap; on a fixed amount it would only confuse. */
  private cap(type: CouponDiscountType, max: number | null | undefined) {
    return type === CouponDiscountType.FIXED ? null : max;
  }

  private percents(values: number[] | undefined) {
    return values && [...new Set(values)].sort((a, b) => a - b);
  }

  private assertValid(c: {
    discountType: CouponDiscountType;
    discountValue: number | Prisma.Decimal;
    fundedBy: DiscountFunding;
    sellerSharePercent?: number;
    startsAt: Date;
    endsAt?: Date | null;
    sellers: number;
  }) {
    if (
      c.discountType !== CouponDiscountType.FIXED &&
      Number(c.discountValue) > 100
    )
      throw new AppError('COUPON_PERCENT_INVALID', { field: 'discountValue' });
    if (c.endsAt && c.endsAt <= c.startsAt)
      throw new AppError('DATE_RANGE_INVALID', { field: 'endsAt' });
    if (
      c.discountType === CouponDiscountType.FREE_SHIPPING &&
      c.fundedBy !== DiscountFunding.PLATFORM
    )
      throw new AppError('COUPON_SHIPPING_FUNDING', { field: 'fundedBy' });
    if (c.fundedBy !== DiscountFunding.PLATFORM && !c.sellers)
      throw new AppError('COUPON_SELLER_REQUIRED', { field: 'sellerIds' });
    if (c.fundedBy === DiscountFunding.SELLER && c.sellers > 1)
      throw new AppError('COUPON_ONE_SELLER', { field: 'sellerIds' });
    if (
      c.fundedBy === DiscountFunding.SHARED &&
      c.sellerSharePercent === undefined
    )
      throw new AppError('COUPON_SHARE_REQUIRED', {
        field: 'sellerSharePercent',
      });
  }

  private async assertTargets(targets: Partial<Record<TargetKind, string[]>>) {
    const where = (ids: string[] = []) => ({ id: { in: ids } });
    const [sellers, brands, categories] = await Promise.all([
      this.prisma.seller.count({
        where: { ...where(targets.sellerId), deletedAt: null },
      }),
      this.prisma.brand.count({ where: where(targets.brandId) }),
      this.prisma.category.count({ where: where(targets.categoryId) }),
    ]);
    if (sellers !== (targets.sellerId?.length ?? 0))
      throw new AppError('SELLER_NOT_FOUND', { field: 'sellerIds' });
    if (brands !== (targets.brandId?.length ?? 0))
      throw new AppError('BRAND_NOT_FOUND', { field: 'brandIds' });
    if (categories !== (targets.categoryId?.length ?? 0))
      throw new AppError('CATEGORY_NOT_FOUND', { field: 'categoryIds' });
  }

  /** Forms send every field back, so only a different value counts as a change. */
  private changesWorth(
    row: AdminCouponRow,
    dto: Pick<
      UpdateCouponDto,
      'code' | 'discountType' | 'discountValue' | 'maxDiscount' | 'fundedBy'
    >,
    wanted: Partial<Record<TargetKind, string[]>>,
    own: (kind: TargetKind) => string[],
  ) {
    const money = (a: number | null | undefined, b: Prisma.Decimal | null) =>
      a !== undefined &&
      (a === null ? null : toPaise(a)) !== (b === null ? null : toPaise(b));
    const list = (ids: string[]) => [...ids].sort().join();
    return (
      (dto.code !== undefined && dto.code !== row.code) ||
      (dto.discountType !== undefined &&
        dto.discountType !== row.discountType) ||
      money(dto.discountValue, row.discountValue) ||
      money(dto.maxDiscount, row.maxDiscount) ||
      (dto.fundedBy !== undefined && dto.fundedBy !== row.fundedBy) ||
      (Object.keys(wanted) as TargetKind[]).some(
        (kind) =>
          wanted[kind] !== undefined && list(wanted[kind]!) !== list(own(kind)),
      )
    );
  }

  private async save(
    admin: AdminContext,
    action: string,
    changes: Record<string, unknown>,
    code: string,
    write: (tx: Tx) => Promise<AdminCouponRow>,
  ): Promise<AdminCouponRow> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await write(tx);
        await this.audit.record(
          admin,
          { action, entityType: 'coupon', entityId: row.id, changes },
          tx,
        );
        return row;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new AppError('COUPON_CODE_TAKEN', {
          params: { code },
          field: 'code',
        });
      throw error;
    }
  }
}

const rows = (targets: Record<TargetKind, string[]>) =>
  (Object.keys(targets) as TargetKind[]).flatMap((kind) =>
    targets[kind].map((id) => ({ [kind]: id })),
  );
