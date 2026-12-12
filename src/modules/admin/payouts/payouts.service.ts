import { Injectable } from '@nestjs/common';
import {
  LedgerDirection,
  LedgerEntryType,
  Payout,
  PayoutStatus,
  Prisma,
  SellerAccountStatus,
  VerificationStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { PAYOUT_STATUS_LABEL } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import {
  formatRupees,
  istDayStart,
  paiseToAmount,
} from '../orders/order-rules';
import {
  CreatePayoutDto,
  LedgerAdjustmentDto,
  LedgerQueryDto,
  MarkPayoutPaidDto,
  PayoutListQueryDto,
  PayoutReasonDto,
} from './dto';
import { PAYOUT_FROM, ledgerSummary } from './ledger-rules';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

const sellerRef = {
  select: { id: true, displayName: true, legalName: true },
} as const;

/** Never the encrypted account number: last 4 digits only. */
const payoutInclude = {
  seller: sellerRef,
  bankAccount: {
    select: {
      id: true,
      beneficiaryName: true,
      bankName: true,
      ifscCode: true,
      accountType: true,
      accountNumberLast4: true,
    },
  },
} satisfies Prisma.PayoutInclude;

export type PayoutRow = Prisma.PayoutGetPayload<{
  include: typeof payoutInclude;
}>;

/**
 * Seller payouts and the seller account statement (permission payout.release).
 * Creating a payout writes a PAYOUT debit for the whole payable balance at once, so the same money
 * can never be paid twice; a failed payout writes it back as an ADJUSTMENT credit (the ledger is
 * append-only). There is no bank integration yet: the transfer is made outside this API and
 * recorded with initiate / mark-paid / mark-failed.
 */
@Injectable()
export class AdminPayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  list(query: PayoutListQueryDto) {
    return paginate<PayoutRow>(
      this.prisma.payout,
      {
        where: { status: query.status, sellerId: query.sellerId },
        include: payoutInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** The payout, its ledger rows and who did what to it. */
  async detail(id: string) {
    const payout = await this.prisma.payout.findUnique({
      where: { id },
      include: {
        ...payoutInclude,
        ledgerEntries: { orderBy: [{ createdAt: 'asc' }] },
      },
    });
    if (!payout) throw new AppError('PAYOUT_NOT_FOUND');
    const history = await this.audit.forEntity('payout', id);
    return { ...payout, history };
  }

  async create(
    admin: AdminContext,
    dto: CreatePayoutDto,
  ): Promise<
    MessageResult<Awaited<ReturnType<AdminPayoutsService['detail']>>>
  > {
    const { payout, seller } = await this.prisma.$transaction(async (tx) => {
      // One payout run per seller at a time.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${dto.sellerId}`}::text))`;
      const seller = await tx.seller.findFirst({
        where: { id: dto.sellerId, deletedAt: null },
      });
      if (!seller)
        throw new AppError('SELLER_NOT_FOUND', { field: 'sellerId' });
      if (seller.accountStatus !== SellerAccountStatus.ACTIVE)
        throw new AppError('PAYOUT_SELLER_NOT_ACTIVE');

      const now = new Date();
      const bank = await tx.sellerBankAccount.findFirst({
        where: {
          sellerId: seller.id,
          isPrimary: true,
          verificationStatus: VerificationStatus.VERIFIED,
          supersededAt: null,
          OR: [
            { payoutsEnabledFrom: null },
            { payoutsEnabledFrom: { lte: now } },
          ],
        },
      });
      if (!bank) throw new AppError('PAYOUT_BANK_NOT_READY');

      const { payable } = await this.summary(tx, seller.id, now);
      if (payable <= 0) throw new AppError('PAYOUT_NOTHING_DUE');

      const [lastPayout, firstEntry] = await Promise.all([
        tx.payout.findFirst({
          where: { sellerId: seller.id, status: { not: PayoutStatus.FAILED } },
          orderBy: { periodTo: 'desc' },
        }),
        tx.sellerLedgerEntry.findFirst({
          where: { sellerId: seller.id },
          orderBy: { createdAt: 'asc' },
        }),
      ]);
      const payout = await tx.payout.create({
        data: {
          sellerId: seller.id,
          bankAccountId: bank.id,
          amount: paiseToAmount(payable),
          status: PayoutStatus.PENDING,
          periodFrom: lastPayout?.periodTo ?? firstEntry?.createdAt ?? now,
          periodTo: now,
        },
      });
      await tx.sellerLedgerEntry.create({
        data: {
          sellerId: seller.id,
          entryType: LedgerEntryType.PAYOUT,
          direction: LedgerDirection.DEBIT,
          amount: paiseToAmount(payable),
          payoutId: payout.id,
          note: dto.note?.trim() || 'Payout to bank account',
          createdById: admin.userId,
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'PAYOUT_CREATED',
          entityType: 'payout',
          entityId: payout.id,
          reason: dto.note,
          changes: { sellerId: seller.id, amount: payout.amount },
        },
        tx,
      );
      return { payout, seller };
    });
    return {
      message: successText('PAYOUT_CREATED', {
        amount: formatRupees(toPaise(payout.amount)),
        seller: seller.displayName,
      }),
      data: await this.detail(payout.id),
    };
  }

  /** PENDING → PROCESSING: the transfer was sent to the bank. */
  initiate(admin: AdminContext, id: string) {
    return this.move(admin, id, 'initiate', 'PAYOUT_INITIATED', () => ({
      status: PayoutStatus.PROCESSING,
      initiatedAt: new Date(),
    }));
  }

  markPaid(admin: AdminContext, id: string, dto: MarkPayoutPaidDto) {
    return this.move(
      admin,
      id,
      'paid',
      'PAYOUT_PAID',
      (p) => {
        const paidAt = dto.paidAt ? istDayStart(dto.paidAt) : new Date();
        return {
          status: PayoutStatus.PAID,
          utrNumber: dto.utrNumber.trim(),
          paidAt,
          initiatedAt: p.initiatedAt ?? paidAt,
        };
      },
      undefined,
      { utrNumber: dto.utrNumber.trim() },
    );
  }

  /** The amount goes back to the seller's balance (ADJUSTMENT credit) to be paid again. */
  markFailed(admin: AdminContext, id: string, dto: PayoutReasonDto) {
    const reason = dto.reason.trim();
    return this.move(
      admin,
      id,
      'failed',
      'PAYOUT_FAILED',
      () => ({ status: PayoutStatus.FAILED, failureReason: reason }),
      async (tx, p) => {
        await tx.sellerLedgerEntry.create({
          data: {
            sellerId: p.sellerId,
            entryType: LedgerEntryType.ADJUSTMENT,
            direction: LedgerDirection.CREDIT,
            amount: p.amount,
            payoutId: p.id,
            note: `Payout failed, amount added back: ${reason}`.slice(0, 1000),
            createdById: admin.userId,
          },
        });
      },
      undefined,
      reason,
    );
  }

  hold(admin: AdminContext, id: string, dto: PayoutReasonDto) {
    return this.move(
      admin,
      id,
      'hold',
      'PAYOUT_HELD',
      () => ({ status: PayoutStatus.ON_HOLD }),
      undefined,
      undefined,
      dto.reason.trim(),
    );
  }

  release(admin: AdminContext, id: string) {
    return this.move(admin, id, 'release', 'PAYOUT_RELEASED', () => ({
      status: PayoutStatus.PENDING,
    }));
  }

  // ------------------------------------------------------- seller statement

  /** Balance, payable amount and the entries (newest first). */
  async ledger(sellerId: string, query: LedgerQueryDto) {
    const seller = await this.prisma.seller.findFirst({
      where: { id: sellerId, deletedAt: null },
      select: { id: true, displayName: true, legalName: true },
    });
    if (!seller) throw new AppError('SELLER_NOT_FOUND');
    const [summary, page] = await Promise.all([
      this.summary(this.prisma, sellerId, new Date()),
      paginate(
        this.prisma.sellerLedgerEntry,
        {
          where: { sellerId, entryType: query.entryType },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        },
        { page: query.page, per_page: query.limit ?? 50 },
      ),
    ]);
    return {
      seller,
      summary: {
        balance: paiseToAmount(summary.balance),
        payable: paiseToAmount(summary.payable),
        onHold: paiseToAmount(summary.onHold),
      },
      entries: page.data,
      meta: page.meta,
    };
  }

  async adjust(
    admin: AdminContext,
    sellerId: string,
    dto: LedgerAdjustmentDto,
  ) {
    const seller = await this.prisma.seller.findFirst({
      where: { id: sellerId, deletedAt: null },
      select: { id: true },
    });
    if (!seller) throw new AppError('SELLER_NOT_FOUND');
    const amount = paiseToAmount(toPaise(dto.amount));
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.sellerLedgerEntry.create({
        data: {
          sellerId,
          entryType: LedgerEntryType.ADJUSTMENT,
          direction: LedgerDirection[dto.direction],
          amount,
          note: dto.note.trim(),
          createdById: admin.userId,
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'LEDGER_ADJUSTED',
          entityType: 'seller',
          entityId: sellerId,
          reason: dto.note,
          changes: { entryId: entry.id, direction: dto.direction, amount },
        },
        tx,
      );
      return entry;
    });
  }

  // ----------------------------------------------------------------- helpers

  private async summary(db: Db, sellerId: string, now: Date) {
    const [byDirection, eligible] = await Promise.all([
      db.sellerLedgerEntry.groupBy({
        by: ['direction'],
        where: { sellerId },
        _sum: { amount: true },
      }),
      db.sellerLedgerEntry.aggregate({
        where: {
          sellerId,
          direction: LedgerDirection.CREDIT,
          OR: [{ eligibleAt: null }, { eligibleAt: { lte: now } }],
        },
        _sum: { amount: true },
      }),
    ]);
    const sum = (d: LedgerDirection) =>
      toPaise(byDirection.find((r) => r.direction === d)?._sum.amount ?? 0);
    return ledgerSummary({
      credits: sum(LedgerDirection.CREDIT),
      debits: sum(LedgerDirection.DEBIT),
      eligibleCredits: toPaise(eligible._sum.amount ?? 0),
    });
  }

  /** One status move, only from the allowed statuses and only if nobody changed it meanwhile. */
  private async move(
    admin: AdminContext,
    id: string,
    step: keyof typeof PAYOUT_FROM,
    message:
      | 'PAYOUT_INITIATED'
      | 'PAYOUT_PAID'
      | 'PAYOUT_FAILED'
      | 'PAYOUT_HELD'
      | 'PAYOUT_RELEASED',
    data: (p: Payout) => Prisma.PayoutUpdateManyMutationInput,
    after?: (tx: Tx, p: Payout) => Promise<void>,
    changes?: Record<string, unknown>,
    reason?: string,
  ) {
    const payout = await this.prisma.payout.findUnique({ where: { id } });
    if (!payout) throw new AppError('PAYOUT_NOT_FOUND');
    if (!PAYOUT_FROM[step].includes(payout.status))
      throw new AppError('PAYOUT_STATUS_NOT_ALLOWED', {
        params: { status: PAYOUT_STATUS_LABEL[payout.status] },
      });
    const update = data(payout);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payout.updateMany({
        where: { id, status: payout.status },
        data: update,
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      if (after) await after(tx, payout);
      await this.audit.record(
        admin,
        {
          action: message,
          entityType: 'payout',
          entityId: id,
          reason,
          changes: { status: update.status, from: payout.status, ...changes },
        },
        tx,
      );
    });
    return { message: successText(message), data: await this.detail(id) };
  }
}
