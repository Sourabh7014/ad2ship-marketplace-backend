import { Injectable } from '@nestjs/common';
import {
  CouponAgreementStatus,
  CouponBudgetKind,
  FunderType,
  Prisma,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { PrismaService } from '@/database/prisma.service';
import { paiseToAmount } from '@/modules/admin/orders/order-rules';
import { sellerKey } from '@/modules/checkout/coupon-rules';
import { sellerTerms, sellerTermsHash } from '@/modules/checkout/coupon-terms';
import { toPaise } from '@/modules/seller/products/catalog-rules';

type Tx = Prisma.TransactionClient;

const OPEN = [CouponAgreementStatus.INVITED, CouponAgreementStatus.ACCEPTED];

export const TERMS_INCLUDE = {
  funders: true,
  targets: true,
} satisfies Prisma.CouponInclude;
export type CouponWithTerms = Prisma.CouponGetPayload<{
  include: typeof TERMS_INCLUDE;
}>;

/** The coupon row, for as long as the transaction runs. Placing an order takes the same lock. */
export const lockCoupon = (tx: Tx, id: string) =>
  tx.$queryRaw`SELECT id FROM coupons WHERE id = ${id}::uuid FOR UPDATE`;

/**
 * Sellers' consent to pay for coupons. An agreement holds the exact terms a seller was shown. It
 * is answered once and never edited: changed terms or another commitment end it and start a new
 * one, so every discount a seller paid for can be traced to what was agreed at the time.
 */
@Injectable()
export class CouponAgreementsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Invites every seller of the coupon that has no open agreement for its present terms, and ends
   * the open ones that no longer match. Called in the transaction that changes the coupon.
   */
  async sync(tx: Tx, coupon: CouponWithTerms, now: Date): Promise<void> {
    const share = coupon.funders.find((f) => f.type === FunderType.SELLER);
    const sellers = share
      ? coupon.targets.flatMap((t) => t.sellerId ?? [])
      : [];
    const hash = sellerTermsHash(coupon);
    const open = await tx.couponAgreement.findMany({
      where: { couponId: coupon.id, status: { in: OPEN } },
      select: { id: true, sellerId: true, termsHash: true },
    });
    const outdated = open.filter(
      (a) => a.termsHash !== hash || !sellers.includes(a.sellerId),
    );
    if (outdated.length)
      await tx.couponAgreement.updateMany({
        where: { id: { in: outdated.map((a) => a.id) } },
        data: {
          status: CouponAgreementStatus.ENDED,
          endedAt: now,
          reason: 'The terms of the campaign changed.',
        },
      });
    const covered = open.filter((a) => !outdated.includes(a));
    const missing = sellers.filter(
      (id) => !covered.some((a) => a.sellerId === id),
    );
    if (missing.length)
      await tx.couponAgreement.createMany({
        data: missing.map((sellerId) => this.invitation(coupon, sellerId)),
      });
  }

  /** Once more after a seller declined or left. */
  async invite(tx: Tx, coupon: CouponWithTerms, sellerId: string) {
    if (
      !coupon.funders.some((f) => f.type === FunderType.SELLER) ||
      !coupon.targets.some((t) => t.sellerId === sellerId)
    )
      throw new AppError('CAMPAIGN_SELLER_NOT_INCLUDED', { field: 'sellerId' });
    const open = await tx.couponAgreement.count({
      where: { couponId: coupon.id, sellerId, status: { in: OPEN } },
    });
    if (open) throw new AppError('CAMPAIGN_ALREADY_INVITED');
    return tx.couponAgreement.create({
      data: this.invitation(coupon, sellerId),
    });
  }

  /**
   * The seller agrees to pay its share, up to maxCommitment. `termsHash` is the one that was on
   * the screen: if the terms changed meanwhile, nothing is agreed. Accepting again changes the
   * commitment by replacing the agreement.
   */
  async accept(
    sellerId: string,
    userId: string,
    id: string,
    input: { maxCommitment: number; termsHash: string },
  ): Promise<string> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const agreement = await this.own(tx, sellerId, id);
      const coupon = await tx.coupon.findUniqueOrThrow({
        where: { id: agreement.couponId },
        include: TERMS_INCLUDE,
      });
      if (!(OPEN as string[]).includes(agreement.status))
        throw new AppError('CAMPAIGN_NOT_OPEN');
      if (coupon.endsAt && coupon.endsAt <= now)
        throw new AppError('COUPON_EXPIRED');
      const hash = sellerTermsHash(coupon);
      if (agreement.termsHash !== hash || input.termsHash !== hash)
        throw new AppError('CAMPAIGN_TERMS_CHANGED');

      const key = sellerKey(sellerId);
      const budget = await tx.couponBudget.findUnique({
        where: { couponId_key: { couponId: coupon.id, key } },
      });
      const spent = budget
        ? toPaise(budget.reserved) +
          toPaise(budget.confirmed) -
          toPaise(budget.reversed)
        : 0;
      const limit = toPaise(input.maxCommitment);
      if (limit < spent)
        throw new AppError('CAMPAIGN_COMMITMENT_TOO_LOW', {
          params: { amount: paiseToAmount(spent) },
          field: 'maxCommitment',
        });

      const answer = {
        status: CouponAgreementStatus.ACCEPTED,
        maxCommitment: paiseToAmount(limit),
        respondedById: userId,
        respondedAt: now,
      };
      let current = agreement.id;
      if (agreement.status === CouponAgreementStatus.INVITED)
        await tx.couponAgreement.update({ where: { id }, data: answer });
      else {
        await tx.couponAgreement.update({
          where: { id },
          data: {
            status: CouponAgreementStatus.ENDED,
            endedAt: now,
            reason: 'Replaced by another commitment.',
          },
        });
        const next = await tx.couponAgreement.create({
          data: { ...this.invitation(coupon, sellerId), ...answer },
        });
        current = next.id;
      }
      await tx.couponBudget.upsert({
        where: { couponId_key: { couponId: coupon.id, key } },
        create: {
          couponId: coupon.id,
          kind: CouponBudgetKind.SELLER,
          key,
          limitAmount: paiseToAmount(limit),
        },
        update: { limitAmount: paiseToAmount(limit) },
      });
      return current;
    });
  }

  /** Says no, or leaves. Orders that were placed stay as they are and are still paid for. */
  async leave(
    sellerId: string,
    userId: string,
    id: string,
    reason: string | null,
    from: CouponAgreementStatus,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const agreement = await this.own(tx, sellerId, id);
      if (agreement.status !== from) throw new AppError('CAMPAIGN_NOT_OPEN');
      const now = new Date();
      await tx.couponAgreement.update({
        where: { id },
        data:
          from === CouponAgreementStatus.INVITED
            ? {
                status: CouponAgreementStatus.DECLINED,
                respondedById: userId,
                respondedAt: now,
                reason,
              }
            : {
                status: CouponAgreementStatus.ENDED,
                endedAt: now,
                reason: reason ?? 'The seller left the campaign.',
              },
      });
    });
  }

  // ----------------------------------------------------------------- helpers

  /** The seller's own agreement, with its coupon locked. */
  private async own(tx: Tx, sellerId: string, id: string) {
    const row = await tx.couponAgreement.findFirst({
      where: { id, sellerId, coupon: { ownerSellerId: null } },
      select: { couponId: true },
    });
    if (!row) throw new AppError('SELLER_CAMPAIGN_NOT_FOUND');
    await lockCoupon(tx, row.couponId);
    return tx.couponAgreement.findUniqueOrThrow({ where: { id } });
  }

  private invitation(coupon: CouponWithTerms, sellerId: string) {
    return {
      couponId: coupon.id,
      sellerId,
      couponVersion: coupon.version,
      sharePercent: coupon.funders.find((f) => f.type === FunderType.SELLER)!
        .sharePercent,
      terms: sellerTerms(coupon) as unknown as Prisma.InputJsonObject,
      termsHash: sellerTermsHash(coupon),
    };
  }
}
