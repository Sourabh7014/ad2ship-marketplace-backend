import { Injectable } from '@nestjs/common';
import { CouponReview, Prisma } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import {
  AdminCouponRow,
  couponInclude,
} from '@/modules/admin/coupons/coupons.service';
import { PageQueryDto } from '@/modules/admin/coupons/dto';
import {
  CHECKOUT_LISTING_SELECT,
  canBeSold,
  categoryChain,
} from '@/modules/checkout/checkout.query';
import { attachCollections } from '@/modules/checkout/coupon-collections';
import {
  couponInclude as quoteInclude,
  evaluateCoupon,
  NO_USAGE,
  sellerKey,
  TOTAL_KEY,
} from '@/modules/checkout/coupon-rules';
import { sellerTerms, sellerTermsHash } from '@/modules/checkout/coupon-terms';
import { CouponReportsService } from '@/modules/coupons/coupon-reports.service';
import { checkProducts, extraKeys, rewards } from '@/modules/coupons/targeting';
import { istToday, toPaise } from '../products/catalog-rules';
import { SellerActor } from '../seller-access';
import {
  CouponTargetQueryDto,
  CouponPreviewItemsDto,
  EditSellerCouponDto,
  SellerCouponDto,
  SubmitCouponDto,
} from './dto';

type Tx = Prisma.TransactionClient;
type Operation =
  | 'pause'
  | 'resume'
  | 'archive'
  | 'submit'
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'cancel';
const conflict = (): never => {
  throw new AppError('COUPON_REVIEW_CONFLICT');
};
const invalid = (field: string): never => {
  throw new AppError('COUPON_TARGET_INVALID', { field });
};
const keys = ['brandId', 'categoryId', ...extraKeys] as const;
const plain = (value: unknown): Prisma.InputJsonObject =>
  JSON.parse(JSON.stringify(value));
const include = { ...couponInclude, budgets: { where: { key: TOTAL_KEY } } };
type Owned = Prisma.CouponGetPayload<{ include: typeof include }>;

function view(c: Owned) {
  const spent = c.budgets.reduce(
    (sum, b) =>
      sum + toPaise(b.reserved) + toPaise(b.confirmed) - toPaise(b.reversed),
    0,
  );
  const remaining = toPaise(c.totalBudget!) - spent;
  const now = new Date();
  let status: string | null = c.review;
  if (c.review === 'APPROVED') {
    if (c.endsAt && c.endsAt <= now) status = 'EXPIRED';
    else if (!c.isActive) status = 'PAUSED';
    else if (
      remaining <= 0 ||
      (c.usageLimit !== null && c.usedCount >= c.usageLimit)
    )
      status = 'EXHAUSTED';
    else status = c.startsAt > now ? 'SCHEDULED' : 'ACTIVE';
  }
  return { ...c, status, remainingBudget: remaining / 100 };
}

export function autoApprove(c: AdminCouponRow) {
  const read = (key: string) => {
    const value = process.env[key] ?? '';
    return /^\d{1,10}(\.\d{1,2})?$/.test(value) ? toPaise(value) : 0;
  };
  const budget = read('SELLER_COUPON_AUTO_MAX_BUDGET');
  const perOrder = read('SELLER_COUPON_AUTO_MAX_DISCOUNT');
  const max = c.discountType === 'FIXED' ? c.discountValue : c.maxDiscount;
  return !!(
    budget &&
    perOrder &&
    max &&
    c.totalBudget &&
    toPaise(c.totalBudget) <= budget &&
    toPaise(max) <= perOrder
  );
}

@Injectable()
export class OwnedCouponService {
  constructor(
    private readonly db: PrismaService,
    private readonly reports: CouponReportsService,
  ) {}

  async options(sellerId: string, q: CouponTargetQueryDto) {
    const text = {
      contains: q.q?.trim() ?? '',
      mode: Prisma.QueryMode.insensitive,
    };
    const page = { take: 30, skip: ((q.page ?? 1) - 1) * 30 };
    if (q.kind === 'COLLECTION') {
      const rows = await this.db.collection.findMany({
        where: { isActive: true, title: text },
        select: { id: true, title: true },
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        ...page,
      });
      return rows.map((c) => ({ id: c.id, label: c.title }));
    }
    const rows = await this.db.sellerListing.findMany({
      where: {
        sellerId,
        deletedAt: null,
        listingStatus: 'ACTIVE',
        OR: [
          { sellerSku: text },
          {
            productVariant: {
              catalogProduct: {
                OR: [
                  { title: text },
                  { brand: { name: text } },
                  { category: { name: text } },
                ],
              },
            },
          },
        ],
      },
      select: {
        id: true,
        sellerSku: true,
        productVariant: {
          select: {
            id: true,
            size: true,
            catalogProduct: {
              select: {
                id: true,
                title: true,
                brand: { select: { id: true, name: true } },
                category: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: [{ sellerSku: 'asc' }, { id: 'asc' }],
      ...page,
    });
    return rows.map((l) => {
      const p = l.productVariant.catalogProduct;
      return {
        id: l.id,
        label: [p.title, l.productVariant.size, l.sellerSku].join(' · '),
        productId: p.id,
        variantId: l.productVariant.id,
        brandId: p.brand.id,
        brand: p.brand.name,
        categoryId: p.category.id,
        category: p.category.name,
      };
    });
  }
  async list(ownerSellerId: string, q: PageQueryDto) {
    const { data, meta } = await paginate<Owned>(
      this.db.coupon,
      {
        where: { ownerSellerId },
        include,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: q.page, per_page: q.limit ?? 20 },
    );
    return { data: data.map(view), meta };
  }
  private async get(tx: Tx, id: string, sellerId?: string, version?: number) {
    const ownerSellerId = sellerId ?? { not: null };
    if (version !== undefined) {
      const owner = sellerId
        ? Prisma.sql`owner_seller_id=${sellerId}::uuid`
        : Prisma.sql`owner_seller_id IS NOT NULL`;
      await tx.$queryRaw`SELECT id FROM coupons WHERE id=${id}::uuid AND ${owner} FOR UPDATE`;
    }
    const row = await tx.coupon.findFirst({
      where: { id, ownerSellerId },
      include,
    });
    if (!row) throw new AppError('COUPON_NOT_FOUND');
    if (version !== undefined && row.version !== version) conflict();
    return row;
  }
  async detail(sellerId: string, id: string) {
    return view(await this.get(this.db, id, sellerId));
  }
  async report(sellerId: string, id: string) {
    const c = await this.detail(sellerId, id);
    const { data } = await this.reports.seller(sellerId, { couponId: id });
    return (
      data[0] ?? {
        couponId: id,
        code: c.code,
        title: c.title,
        orders: 0,
        units: 0,
        sales: 0,
        customerDiscount: 0,
        sellerFunded: 0,
        platformFunded: 0,
        reversedSellerFunded: 0,
        netSellerFunded: 0,
      }
    );
  }
  private async record(tx: Tx, c: Owned, actorId: string, action: string) {
    await tx.couponEvent.create({
      data: {
        couponId: c.id,
        version: c.version,
        actorId,
        action,
        snapshot: plain(c),
      },
    });
    return view(c);
  }

  async save(
    actor: SellerActor,
    input: SellerCouponDto | EditSellerCouponDto,
    id?: string,
  ) {
    const { sellerId, userId } = actor;
    const {
      targetMode,
      brandIds,
      categoryIds,
      productIds,
      variantIds,
      listingIds,
      collectionIds,
      excludedProductIds,
      excludedListingIds,
      version,
      ...rest
    } = input as EditSellerCouponDto;
    const groups = {
      brandId: brandIds,
      categoryId: categoryIds,
      productId: productIds,
      variantId: variantIds,
      listingId: listingIds,
      collectionId: collectionIds,
      excludedProductId: excludedProductIds,
      excludedListingId: excludedListingIds,
    };
    // Explicitly allow only seller-editable scalar values even for callers
    // outside the HTTP validation pipe. Ownership and funding are server fields.
    const fields: Record<string, unknown> = {};
    for (const key of [
      'title',
      'description',
      'discountType',
      'discountValue',
      'totalBudget',
      'dailyBudget',
      'maxDiscount',
      'minOrderValue',
      'startsAt',
      'endsAt',
      'usageLimit',
      'usageLimitPerCustomer',
      'firstOrderOnly',
      'isListed',
      'restoreOnCancel',
      'buyQuantity',
      'rewardQuantity',
      'repeatLimit',
    ] as const) {
      if (rest[key] !== undefined) fields[key] = rest[key];
    }
    if (id && !version) conflict();
    if (input.code === null) throw new AppError('COUPON_CODE_INVALID');
    const code = input.code?.trim().toUpperCase();
    try {
      return await this.db.$transaction(async (tx) => {
        const old = id ? await this.get(tx, id, sellerId, version) : null;
        if (
          old &&
          (old.suspended ||
            !['DRAFT', 'REJECTED', 'APPROVED'].includes(old.review!))
        )
          conflict();
        if (
          old &&
          (await tx.couponRedemption.count({ where: { couponId: old.id } }))
        )
          throw new AppError('COUPON_ALREADY_USED');
        const value = { ...old, ...fields } as AdminCouponRow;
        if (
          [
            'code',
            'title',
            'discountType',
            'discountValue',
            'totalBudget',
            'startsAt',
            'restoreOnCancel',
            'isListed',
            'firstOrderOnly',
          ].some((k) => fields[k] === null)
        )
          throw new AppError('VALIDATION_FAILED');
        if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code ?? value.code ?? ''))
          throw new AppError('COUPON_CODE_INVALID');
        if (
          !value.totalBudget ||
          !value.title ||
          !value.startsAt ||
          !value.discountValue ||
          !['FIXED', 'PERCENT', 'BUY_X_GET_Y'].includes(value.discountType)
        )
          throw new AppError('VALIDATION_FAILED');
        if (value.discountType !== 'FIXED' && Number(value.discountValue) > 100)
          throw new AppError('COUPON_PERCENT_INVALID');
        if (value.endsAt && value.endsAt <= value.startsAt)
          throw new AppError('DATE_RANGE_INVALID');
        if (
          value.discountType !== 'BUY_X_GET_Y' &&
          old?.discountType === 'BUY_X_GET_Y'
        ) {
          Object.assign(fields, {
            buyQuantity: null,
            rewardQuantity: null,
            repeatLimit: null,
          });
        }
        rewards({ ...value, ...fields });
        if (value.discountType === 'FIXED') fields.maxDiscount = null;
        const replace =
          targetMode !== undefined || keys.some((k) => groups[k] !== undefined);
        if (replace || !old) {
          if (
            !targetMode ||
            keys.some((k) => groups[k] !== undefined && !groups[k]?.length)
          )
            invalid('targetMode');
          const selected = keys.some(
            (k) => !k.startsWith('excluded') && groups[k]?.length,
          );
          if ((targetMode === 'SELECTED') !== selected) invalid('targetMode');
          await checkProducts(tx, groups, [sellerId]);
          if (
            brandIds &&
            (await tx.brand.count({
              where: { id: { in: brandIds }, isActive: true },
            })) !== brandIds.length
          )
            invalid('brandIds');
          if (
            categoryIds &&
            (await tx.category.count({
              where: { id: { in: categoryIds }, isActive: true },
            })) !== categoryIds.length
          )
            invalid('categoryIds');
        }
        const create = [
          { sellerId },
          ...keys.flatMap((k) => (groups[k] ?? []).map((v) => ({ [k]: v }))),
        ];
        if (old) await this.endAgreement(tx, old.id);
        const data = {
          ...fields,
          code,
          review: CouponReview.DRAFT,
          isActive: false,
          reviewReason: null,
        };
        const row = old
          ? await tx.coupon.update({
              where: { id: old.id },
              data: {
                ...data,
                version: { increment: 1 },
                ...(replace ? { targets: { deleteMany: {}, create } } : {}),
              },
              include,
            })
          : await tx.coupon.create({
              data: {
                ...data,
                code: code!,
                title: input.title!,
                discountType: input.discountType!,
                discountValue: input.discountValue!,
                startsAt: input.startsAt!,
                restoreOnCancel: input.restoreOnCancel!,
                ownerSellerId: sellerId,
                fundedBy: 'SELLER',
                targets: { create },
                funders: { create: { type: 'SELLER', sharePercent: 100 } },
              },
              include,
            });
        return this.record(
          tx,
          row,
          userId,
          old ? 'SELLER_EDIT' : 'SELLER_CREATE',
        );
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new AppError('COUPON_CODE_TAKEN', {
          params: { code: code ?? '' },
        });
      throw e;
    }
  }
  private endAgreement(tx: Tx, couponId: string) {
    return tx.couponAgreement.updateMany({
      where: { couponId, status: 'ACCEPTED' },
      data: { status: 'ENDED', endedAt: new Date() },
    });
  }

  async change(
    tx: Tx,
    actor: { userId: string; sellerId?: string },
    id: string,
    action: Operation,
    input: { version: number; reason?: string; maxCommitment?: number },
  ) {
    if (!input.version) conflict();
    const c = await this.get(tx, id, actor.sellerId, input.version);
    const admin = ['approve', 'reject', 'suspend', 'cancel'].includes(action);
    if (
      admin === !!actor.sellerId ||
      (!admin && c.suspended) ||
      ['ARCHIVED', 'CANCELLED'].includes(c.review!)
    )
      conflict();
    const approved = c.review === 'APPROVED',
      pending = c.review === 'PENDING_REVIEW';
    const expired = c.endsAt && c.endsAt <= new Date();
    const data: Prisma.CouponUpdateInput = {};
    let event = action.toUpperCase();
    switch (action) {
      case 'submit': {
        if (
          c.review !== 'DRAFT' ||
          toPaise(c.totalBudget!) !== toPaise(input.maxCommitment ?? 0)
        )
          conflict();
        if (expired) throw new AppError('COUPON_EXPIRED');
        const auto = autoApprove(c);
        await tx.couponAgreement.create({
          data: {
            couponId: id,
            sellerId: c.ownerSellerId!,
            couponVersion: c.version,
            sharePercent: 100,
            maxCommitment: c.totalBudget,
            status: 'ACCEPTED',
            respondedAt: new Date(),
            respondedById: actor.userId,
            termsHash: sellerTermsHash(c),
            terms: plain(sellerTerms(c)),
          },
        });
        await tx.couponBudget.upsert({
          where: {
            couponId_key: { couponId: id, key: sellerKey(c.ownerSellerId!) },
          },
          create: {
            couponId: id,
            key: sellerKey(c.ownerSellerId!),
            kind: 'SELLER',
            limitAmount: c.totalBudget,
          },
          update: { limitAmount: c.totalBudget },
        });
        data.review = auto ? 'APPROVED' : 'PENDING_REVIEW';
        data.isActive = auto;
        if (auto) event = 'AUTO_APPROVE';
        break;
      }
      case 'approve':
      case 'reject':
      case 'suspend':
      case 'cancel':
        if (!input.reason?.trim()) throw new AppError('VALIDATION_FAILED');
        if (action === 'approve' && expired)
          throw new AppError('COUPON_EXPIRED');
        if (
          action === 'suspend'
            ? !approved || c.suspended
            : action === 'cancel'
              ? !(approved || pending)
              : !(pending || (action === 'approve' && c.suspended))
        )
          conflict();
        data.review =
          action === 'reject'
            ? 'REJECTED'
            : action === 'cancel'
              ? 'CANCELLED'
              : 'APPROVED';
        data.suspended = action === 'suspend';
        data.isActive = action === 'approve';
        data.reviewReason = input.reason.trim();
        if (action === 'reject' || action === 'cancel')
          await this.endAgreement(tx, id);
        break;
      case 'archive':
        data.review = 'ARCHIVED';
        data.isActive = false;
        await this.endAgreement(tx, id);
        break;
      case 'pause':
      case 'resume':
        if (!approved || c.isActive !== (action === 'pause')) conflict();
        if (action === 'resume' && expired)
          throw new AppError('COUPON_EXPIRED');
        data.isActive = action === 'resume';
        break;
    }
    const next = await tx.coupon.update({ where: { id }, data, include });
    return this.record(
      tx,
      next,
      actor.userId,
      (admin ? 'ADMIN_' : 'SELLER_') + event,
    );
  }
  sellerAction(
    actor: SellerActor,
    id: string,
    action: 'submit' | 'pause' | 'resume' | 'archive',
    input: { version: number } | SubmitCouponDto,
  ) {
    return this.db.$transaction((tx) =>
      this.change(tx, actor, id, action, input),
    );
  }

  async preview(sellerId: string, id: string, body: CouponPreviewItemsDto) {
    const today = istToday();
    const c = await this.db.coupon.findFirst({
      where: { id, ownerSellerId: sellerId },
      include: quoteInclude(today, [sellerId]),
    });
    if (!c) throw new AppError('COUPON_NOT_FOUND');
    const rows = await this.db.sellerListing.findMany({
      where: { sellerId, id: { in: body.items.map((i) => i.listingId) } },
      select: CHECKOUT_LISTING_SELECT,
    });
    if (
      rows.length !== body.items.length ||
      rows.some((l) => !canBeSold(l, today))
    )
      invalid('items');
    const lines = body.items.map(({ listingId, quantity }) => {
      const l = rows.find((r) => r.id === listingId)!;
      const p = l.productVariant.catalogProduct;
      return {
        listingId,
        sellerId: l.sellerId,
        variantId: l.productVariant.id,
        productId: p.id,
        brandId: p.brandId,
        categoryChain: categoryChain(l).map((v) => v.id),
        amount: toPaise(l.sellingPrice) * quantity,
        quantity,
        deliveryType: null,
      };
    });
    await attachCollections(this.db, [c], lines);
    // Model the current draft as signed, without writing an agreement or a redemption.
    const simulated = {
      ...c,
      isActive: true,
      startsAt: new Date(0),
      endsAt: null,
    };
    simulated.agreements = [
      {
        id: 'preview',
        sellerId,
        termsHash: sellerTermsHash(simulated),
        maxCommitment: c.totalBudget,
      },
    ];
    simulated.budgets = simulated.budgets.map((b) =>
      b.key === sellerKey(sellerId) ? { ...b, limitAmount: c.totalBudget } : b,
    );
    const r = evaluateCoupon(simulated, {
      now: new Date(),
      lines,
      usage: NO_USAGE,
      deliveryFees: null,
      taxPolicy: null,
    });
    return {
      applicable: r.ok,
      reason: r.ok ? null : r.reason,
      missingAmount: !r.ok && r.missing ? r.missing / 100 : null,
      eligibleSubtotal: r.ok ? r.eligibleAmount / 100 : null,
      discount: r.ok ? r.discount / 100 : 0,
      items: lines.map((l, i) => ({
        listingId: l.listingId,
        quantity: l.quantity,
        subtotal: l.amount / 100,
        discount: r.ok ? (r.lines[i]?.amount ?? 0) / 100 : 0,
      })),
    };
  }
}
