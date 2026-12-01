import { Injectable, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApprovalStatus,
  KycCheckStatus,
  NodeStatus,
  OnboardingEventType,
  Prisma,
  SellerOnboardingStatus,
  VerificationStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import { KycFileStorageService } from '@/common/storage/kyc-file-storage.service';
import { ONBOARDING_STATUS_CODE } from '@/common/enums/legacy-status-codes';
import { AppError } from '@/common/messages/app-error';
import { SuccessKey, successText } from '@/common/messages/catalog';
import {
  BUSINESS_TYPE_LABEL,
  GST_TYPE_LABEL,
  ONBOARDING_EVENT_LABEL,
  ONBOARDING_STATUS_LABEL,
  documentLabel,
} from '@/common/messages/labels';
import { nameMatchScore, stateName } from '@/common/utils/india';
import {
  DEFAULT_AGREEMENT_VERSION,
  approvalBlockers,
  computeChecklist,
  loadOnboardingSnapshot,
  mapAgreement,
  mapBankAccount,
  mapDocument,
  mapGstRegistration,
  mapSellerCategory,
  mapWarehouse,
} from '@/modules/seller/kyc/onboarding-snapshot';
import {
  CategoryDecisionDto,
  ListSellersQueryDto,
  OptionalReasonDto,
  ReasonDto,
  VerificationDecisionDto,
} from './dto';

export interface AdminContext {
  userId: bigint;
}

const IN_REVIEW: SellerOnboardingStatus[] = [
  SellerOnboardingStatus.SUBMITTED,
  SellerOnboardingStatus.UNDER_REVIEW,
];

const statusFields = (status: SellerOnboardingStatus) => ({
  onboardingStatus: status,
  onboardingStatusLabel: ONBOARDING_STATUS_LABEL[status],
  onboardingStatusCode: ONBOARDING_STATUS_CODE[status],
});

/**
 * Admin side of seller onboarding. Reviewers (seller.kyc.review) verify each item;
 * approvers (seller.kyc.approve) take the final APPROVE / REJECT decision.
 * Every action writes a SellerOnboardingEvent (and a KycVerification for checks).
 */
@Injectable()
export class SellerReviewService {
  private readonly agreementVersion: string;
  private readonly bankCoolOffHours: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly storage: KycFileStorageService,
    config: ConfigService,
  ) {
    this.agreementVersion =
      config.get<string>('SELLER_AGREEMENT_VERSION') ||
      DEFAULT_AGREEMENT_VERSION;
    this.bankCoolOffHours = Number(
      config.get<string>('BANK_CHANGE_COOLOFF_HOURS') ?? 48,
    );
  }

  // ------------------------------------------------------------------- reads

  async listSellers(query: ListSellersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const q = query.q;
    const where: Prisma.SellerWhereInput = {
      deletedAt: null,
      ...(query.onboardingStatus
        ? { onboardingStatus: query.onboardingStatus }
        : {}),
      ...(q
        ? {
            OR: [
              { legalName: { contains: q, mode: 'insensitive' } },
              { displayName: { contains: q, mode: 'insensitive' } },
              { email: { contains: q.toLowerCase() } },
              { phone: { contains: q } },
              { pan: q.toUpperCase() },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.seller.count({ where }),
      this.prisma.seller.findMany({
        where,
        orderBy: [
          { submittedAt: { sort: 'asc', nulls: 'last' } },
          { id: 'asc' },
        ], // oldest submission first
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map((s) => ({
        id: s.id.toString(),
        legalName: s.legalName,
        displayName: s.displayName,
        email: s.email,
        phone: s.phone,
        businessType: s.businessType,
        businessTypeLabel: s.businessType
          ? BUSINESS_TYPE_LABEL[s.businessType]
          : null,
        pan: s.pan,
        ...statusFields(s.onboardingStatus),
        accountStatus: s.accountStatus,
        riskLevel: s.riskLevel,
        submittedAt: s.submittedAt,
        createdAt: s.createdAt,
      })),
      meta: { page, limit, total },
    };
  }

  async getSellerDetail(sellerId: bigint) {
    const s = await loadOnboardingSnapshot(this.prisma, sellerId);
    if (!s) throw new AppError('SELLER_NOT_FOUND');
    const { seller } = s;

    const [owner, history, events, sameAccountElsewhere] = await Promise.all([
      this.prisma.sellerUser.findFirst({
        where: { sellerId, isOwner: true },
        include: { user: true },
      }),
      this.prisma.sellerDocument.findMany({
        where: { sellerId, isCurrent: false },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.sellerOnboardingEvent.findMany({
        where: { sellerId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      // Same bank account on another seller = strong fraud signal.
      this.prisma.sellerBankAccount.findMany({
        where: {
          accountNumberHash: {
            in: seller.bankAccounts.map((b) => b.accountNumberHash),
          },
          sellerId: { not: sellerId },
          supersededAt: null,
        },
        select: { sellerId: true, accountNumberHash: true },
      }),
    ]);
    const { checklist, steps, missingDocuments } = computeChecklist(
      s,
      this.agreementVersion,
    );
    const registered =
      seller.addresses.find((a) => a.addressType === 'REGISTERED') ?? null;

    return {
      seller: {
        id: seller.id.toString(),
        legalName: seller.legalName,
        displayName: seller.displayName,
        slug: seller.slug,
        email: seller.email,
        phone: seller.phone,
        businessType: seller.businessType,
        businessTypeLabel: seller.businessType
          ? BUSINESS_TYPE_LABEL[seller.businessType]
          : null,
        gstType: s.gstType,
        gstTypeLabel: s.gstType ? GST_TYPE_LABEL[s.gstType] : null,
        pan: seller.pan,
        accountStatus: seller.accountStatus,
        ...statusFields(seller.onboardingStatus),
        riskLevel: seller.riskLevel,
        submittedAt: seller.submittedAt,
        approvedAt: seller.approvedAt,
        decidedAt: seller.decidedAt,
        decisionReason: seller.decisionReason,
        createdAt: seller.createdAt,
        registeredAddress: registered && {
          addressLine1: registered.addressLine1,
          addressLine2: registered.addressLine2,
          city: registered.city,
          state: registered.state,
          pincode: registered.pincode,
        },
      },
      owner: owner && {
        id: owner.user.id.toString(),
        name: owner.user.name,
        email: owner.user.email,
        phone: owner.user.phone,
      },
      checklist,
      steps,
      missingDocuments,
      approvalBlockers: approvalBlockers(s, this.agreementVersion),
      gstRegistrations: seller.gstRegistrations.map(mapGstRegistration),
      documents: {
        current: seller.documents.map(mapDocument),
        history: history.map(mapDocument),
      },
      bankAccounts: seller.bankAccounts.map((b) => ({
        ...mapBankAccount(b),
        sameAccountUsedBySellerIds: sameAccountElsewhere
          .filter((d) => d.accountNumberHash === b.accountNumberHash)
          .map((d) => d.sellerId.toString()),
      })),
      warehouses: seller.warehouses.map(mapWarehouse),
      categories: seller.sellerCategories.map(mapSellerCategory),
      agreements: seller.agreements.map(mapAgreement),
      events: events.map((e) => ({
        id: e.id.toString(),
        eventType: e.eventType,
        eventLabel: ONBOARDING_EVENT_LABEL[e.eventType],
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        actorId: e.actorId?.toString() ?? null,
        reason: e.reason,
        metadata: e.metadata,
        createdAt: e.createdAt,
      })),
    };
  }

  async documentFile(
    sellerId: bigint,
    documentId: bigint,
  ): Promise<StreamableFile> {
    const doc = await this.prisma.sellerDocument.findFirst({
      where: { id: documentId, sellerId },
    });
    if (!doc) throw new AppError('DOCUMENT_NOT_FOUND');
    const stream = await this.storage.openForRead(doc.fileKey);
    const ext = doc.fileKey.split('.').pop();
    return new StreamableFile(stream, {
      type: doc.fileMime ?? 'application/octet-stream',
      disposition: `inline; filename="${doc.documentType.toLowerCase()}-v${doc.version}.${ext}"`,
    });
  }

  /** Full account number for manual verification — every reveal is written to the audit trail. */
  async revealBankAccountNumber(
    admin: AdminContext,
    sellerId: bigint,
    bankAccountId: bigint,
  ) {
    const account = await this.prisma.sellerBankAccount.findFirst({
      where: { id: bankAccountId, sellerId },
    });
    if (!account) throw new AppError('BANK_ACCOUNT_NOT_FOUND');
    const accountNumber = this.crypto.decrypt(account.accountNumberEncrypted);
    await this.prisma.sellerOnboardingEvent.create({
      data: {
        sellerId,
        eventType: 'SENSITIVE_DATA_VIEWED',
        actorId: admin.userId,
        reason: 'Bank account number shown for verification',
        metadata: {
          bankAccountId: bankAccountId.toString(),
          field: 'account_number',
        },
      },
    });
    return {
      message: successText('BANK_NUMBER_SHOWN'),
      data: {
        bankAccountId: account.id.toString(),
        accountNumber,
        ifscCode: account.ifscCode,
        beneficiaryName: account.beneficiaryName,
      },
    };
  }

  // ----------------------------------------------------------- item reviews

  async verifyDocument(
    admin: AdminContext,
    sellerId: bigint,
    documentId: bigint,
    dto: VerificationDecisionDto,
  ) {
    await this.sellerIn(sellerId, IN_REVIEW);
    const reason = this.reasonFor(dto.status, dto.reason);
    const doc = await this.prisma.sellerDocument.findFirst({
      where: { id: documentId, sellerId },
      include: { gstRegistration: { select: { stateCode: true } } },
    });
    if (!doc) throw new AppError('DOCUMENT_NOT_FOUND');
    if (!doc.isCurrent) throw new AppError('DOCUMENT_NOT_LATEST');

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerDocument.update({
        where: { id: doc.id },
        data: {
          verificationStatus: dto.status,
          rejectionReason: reason,
          reviewedById: admin.userId,
          reviewedAt: new Date(),
        },
      });
      await this.recordCheck(
        tx,
        admin,
        sellerId,
        'DOCUMENT_REVIEW',
        doc.id,
        dto.status,
        { reason },
      );
      await this.logEvent(
        tx,
        admin,
        sellerId,
        dto.status === 'VERIFIED' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED',
        {
          reason: reason ?? undefined,
          metadata: {
            documentId: doc.id.toString(),
            documentType: doc.documentType,
          },
        },
      );
      return row;
    });

    const document = documentLabel(
      doc.documentType,
      stateName(doc.gstRegistration?.stateCode),
    );
    return {
      message: successText(
        dto.status === 'VERIFIED' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED',
        { document },
      ),
      data: mapDocument(updated),
    };
  }

  async verifyBankAccount(
    admin: AdminContext,
    sellerId: bigint,
    bankAccountId: bigint,
    dto: VerificationDecisionDto,
  ) {
    // Bank changes after approval are verified here too.
    const seller = await this.sellerIn(sellerId, [
      ...IN_REVIEW,
      SellerOnboardingStatus.APPROVED,
    ]);
    const reason = this.reasonFor(dto.status, dto.reason);
    const account = await this.prisma.sellerBankAccount.findFirst({
      where: { id: bankAccountId, sellerId },
    });
    if (!account) throw new AppError('BANK_ACCOUNT_NOT_FOUND');
    if (account.supersededAt) throw new AppError('BANK_ACCOUNT_REPLACED');
    if (account.verificationStatus !== VerificationStatus.PENDING)
      throw new AppError('BANK_ACCOUNT_ALREADY_REVIEWED');

    const nameAtBank = dto.nameAtBank || null;
    const score = nameAtBank
      ? Math.max(
          nameMatchScore(nameAtBank, seller.legalName),
          nameMatchScore(nameAtBank, account.beneficiaryName),
        )
      : null;
    const now = new Date();

    const { updated, previousPrimaryId } = await this.prisma.$transaction(
      async (tx) => {
        let previousPrimaryId: bigint | null = null;
        let row;
        if (dto.status === 'VERIFIED') {
          const previous = await tx.sellerBankAccount.findFirst({
            where: { sellerId, isPrimary: true },
          });
          if (previous) {
            previousPrimaryId = previous.id;
            await tx.sellerBankAccount.update({
              where: { id: previous.id },
              data: { isPrimary: false, supersededAt: now },
            });
          }
          row = await tx.sellerBankAccount.update({
            where: { id: account.id },
            data: {
              verificationStatus: VerificationStatus.VERIFIED,
              rejectionReason: null,
              verifiedAt: now,
              verifiedById: admin.userId,
              isPrimary: true,
              nameAtBank,
              nameMatchScore: score,
              // Replacing a primary account → payouts wait out a cool-off (account-takeover protection).
              payoutsEnabledFrom: previous
                ? new Date(now.getTime() + this.bankCoolOffHours * 3_600_000)
                : now,
            },
          });
        } else {
          row = await tx.sellerBankAccount.update({
            where: { id: account.id },
            data: {
              verificationStatus: VerificationStatus.REJECTED,
              rejectionReason: reason,
              verifiedById: admin.userId,
              nameAtBank,
              nameMatchScore: score,
            },
          });
        }
        await this.recordCheck(
          tx,
          admin,
          sellerId,
          'BANK_PENNY_DROP',
          account.id,
          dto.status,
          { nameAtBank, nameMatchScore: score, reason },
        );
        await this.logEvent(
          tx,
          admin,
          sellerId,
          dto.status === 'VERIFIED'
            ? 'BANK_ACCOUNT_VERIFIED'
            : 'BANK_ACCOUNT_REJECTED',
          {
            reason: reason ?? undefined,
            metadata: {
              bankAccountId: account.id.toString(),
              previousPrimaryId: previousPrimaryId?.toString() ?? null,
            },
          },
        );
        return { updated: row, previousPrimaryId };
      },
    );

    const message =
      dto.status === 'REJECTED'
        ? successText('BANK_ACCOUNT_REJECTED')
        : previousPrimaryId
          ? successText('BANK_ACCOUNT_VERIFIED_COOL_OFF', {
              hours: this.bankCoolOffHours,
            })
          : successText('BANK_ACCOUNT_VERIFIED');
    return { message, data: mapBankAccount(updated) };
  }

  async verifyGstRegistration(
    admin: AdminContext,
    sellerId: bigint,
    gstId: bigint,
    dto: VerificationDecisionDto,
  ) {
    await this.sellerIn(sellerId, IN_REVIEW);
    const reason = this.reasonFor(dto.status, dto.reason);
    const reg = await this.prisma.sellerGstRegistration.findFirst({
      where: { id: gstId, sellerId },
    });
    if (!reg) throw new AppError('GST_REGISTRATION_NOT_FOUND');

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerGstRegistration.update({
        where: { id: reg.id },
        data: {
          verificationStatus: dto.status,
          rejectionReason: reason,
          verifiedAt: dto.status === 'VERIFIED' ? new Date() : null,
          verifiedById: admin.userId,
          legalNameAsPerGst: dto.legalNameAsPerGst || reg.legalNameAsPerGst,
        },
      });
      await this.recordCheck(tx, admin, sellerId, 'GSTIN', reg.id, dto.status, {
        reason,
        legalNameAsPerGst: row.legalNameAsPerGst,
      });
      await this.logEvent(
        tx,
        admin,
        sellerId,
        dto.status === 'VERIFIED'
          ? 'GST_REGISTRATION_VERIFIED'
          : 'GST_REGISTRATION_REJECTED',
        {
          reason: reason ?? undefined,
          metadata: {
            gstRegistrationId: reg.id.toString(),
            gstin: reg.gstin,
            enrolmentId: reg.enrolmentId,
          },
        },
      );
      return row;
    });
    return {
      message: successText(
        dto.status === 'VERIFIED' ? 'GST_VERIFIED' : 'GST_REJECTED',
      ),
      data: mapGstRegistration(updated),
    };
  }

  async decideCategory(
    admin: AdminContext,
    sellerId: bigint,
    sellerCategoryId: bigint,
    dto: CategoryDecisionDto,
  ) {
    await this.sellerIn(sellerId, [
      ...IN_REVIEW,
      SellerOnboardingStatus.APPROVED,
    ]);
    const reason =
      dto.status === 'REJECTED'
        ? this.reasonFor('REJECTED', dto.reason)
        : dto.reason || null;
    const sc = await this.prisma.sellerCategory.findFirst({
      where: { id: sellerCategoryId, sellerId },
    });
    if (!sc) throw new AppError('CATEGORY_REQUEST_NOT_FOUND');

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.sellerCategory.update({
        where: { id: sc.id },
        data: {
          approvalStatus: dto.status as ApprovalStatus,
          decidedById: admin.userId,
          decidedAt: new Date(),
          decisionReason: reason,
        },
        include: { category: true },
      });
      await this.logEvent(tx, admin, sellerId, 'CATEGORY_DECIDED', {
        reason: reason ?? undefined,
        metadata: {
          sellerCategoryId: sc.id.toString(),
          categoryId: sc.categoryId.toString(),
          status: dto.status,
        },
      });
      return row;
    });
    return {
      message: successText(
        dto.status === 'APPROVED' ? 'CATEGORY_APPROVED' : 'CATEGORY_REJECTED',
        { category: updated.category.name },
      ),
      data: mapSellerCategory(updated),
    };
  }

  // ---------------------------------------------------- status transitions

  startReview(admin: AdminContext, sellerId: bigint) {
    return this.transition(
      admin,
      sellerId,
      [SellerOnboardingStatus.SUBMITTED],
      SellerOnboardingStatus.UNDER_REVIEW,
      'REVIEW_STARTED',
      'REVIEW_STARTED',
      {},
    );
  }

  requestCorrection(admin: AdminContext, sellerId: bigint, dto: ReasonDto) {
    return this.transition(
      admin,
      sellerId,
      IN_REVIEW,
      SellerOnboardingStatus.NEEDS_CORRECTION,
      'CORRECTION_REQUESTED',
      'CORRECTION_REQUESTED',
      {
        reason: dto.reason,
      },
    );
  }

  reject(admin: AdminContext, sellerId: bigint, dto: ReasonDto) {
    return this.transition(
      admin,
      sellerId,
      IN_REVIEW,
      SellerOnboardingStatus.REJECTED,
      'REJECTED',
      'SELLER_REJECTED',
      { reason: dto.reason },
    );
  }

  async approve(admin: AdminContext, sellerId: bigint, dto: OptionalReasonDto) {
    const s = await loadOnboardingSnapshot(this.prisma, sellerId);
    if (!s) throw new AppError('SELLER_NOT_FOUND');
    if (s.seller.onboardingStatus === SellerOnboardingStatus.SUBMITTED)
      throw new AppError('REVIEW_NOT_STARTED');
    if (s.seller.onboardingStatus !== SellerOnboardingStatus.UNDER_REVIEW) {
      throw new AppError('SELLER_STATUS_NOT_ALLOWED', {
        params: { status: ONBOARDING_STATUS_LABEL[s.seller.onboardingStatus] },
      });
    }
    const blockers = approvalBlockers(s, this.agreementVersion);
    if (blockers.length)
      throw new AppError('APPROVAL_BLOCKED', {
        params: { items: blockers.join('; ') },
        details: { blockers },
      });

    return this.transition(
      admin,
      sellerId,
      [SellerOnboardingStatus.UNDER_REVIEW],
      SellerOnboardingStatus.APPROVED,
      'APPROVED',
      'SELLER_APPROVED',
      {
        reason: dto.reason,
        extraData: { approvedAt: s.seller.approvedAt ?? new Date() },
        // The seller's pickup locations were reviewed as part of KYC → they become live nodes.
        after: (tx) =>
          tx.warehouse.updateMany({
            where: {
              sellerId,
              deletedAt: null,
              status: NodeStatus.PENDING_VERIFICATION,
            },
            data: {
              status: NodeStatus.ACTIVE,
              verifiedAt: new Date(),
              verifiedById: admin.userId,
            },
          }),
      },
    );
  }

  // ----------------------------------------------------------------- helpers

  private async transition(
    admin: AdminContext,
    sellerId: bigint,
    from: SellerOnboardingStatus[],
    to: SellerOnboardingStatus,
    eventType: OnboardingEventType,
    successKey: SuccessKey,
    opts: {
      reason?: string;
      extraData?: Prisma.SellerUpdateManyMutationInput;
      after?: (tx: Prisma.TransactionClient) => Promise<unknown>;
    },
  ) {
    const seller = await this.sellerIn(sellerId, from);
    await this.prisma.$transaction(async (tx) => {
      // Conditional update: two admins acting at once cannot both move the seller.
      const res = await tx.seller.updateMany({
        where: { id: sellerId, onboardingStatus: { in: from } },
        data: {
          onboardingStatus: to,
          decidedAt: new Date(),
          decidedById: admin.userId,
          decisionReason: opts.reason ?? null,
          ...opts.extraData,
        },
      });
      if (res.count !== 1) throw new AppError('STATUS_CHANGED');
      await opts.after?.(tx);
      await this.logEvent(tx, admin, sellerId, eventType, {
        fromStatus: seller.onboardingStatus,
        toStatus: to,
        reason: opts.reason,
      });
    });
    return {
      message: successText(successKey),
      data: { sellerId: sellerId.toString(), ...statusFields(to) },
    };
  }

  private async sellerIn(sellerId: bigint, allowed: SellerOnboardingStatus[]) {
    const seller = await this.prisma.seller.findFirst({
      where: { id: sellerId, deletedAt: null },
    });
    if (!seller) throw new AppError('SELLER_NOT_FOUND');
    if (!allowed.includes(seller.onboardingStatus)) {
      throw new AppError('SELLER_STATUS_NOT_ALLOWED', {
        params: { status: ONBOARDING_STATUS_LABEL[seller.onboardingStatus] },
      });
    }
    return seller;
  }

  private reasonFor(
    status: 'VERIFIED' | 'REJECTED',
    reason?: string,
  ): string | null {
    if (status === 'REJECTED' && !reason)
      throw new AppError('REASON_REQUIRED', { field: 'reason' });
    return status === 'REJECTED' ? (reason as string) : null;
  }

  private recordCheck(
    tx: Prisma.TransactionClient,
    admin: AdminContext,
    sellerId: bigint,
    checkType: 'DOCUMENT_REVIEW' | 'BANK_PENNY_DROP' | 'GSTIN',
    subjectId: bigint,
    status: 'VERIFIED' | 'REJECTED',
    response: Prisma.InputJsonObject,
  ) {
    return tx.kycVerification.create({
      data: {
        sellerId,
        checkType,
        subjectId,
        provider: 'MANUAL',
        status:
          status === 'VERIFIED'
            ? KycCheckStatus.SUCCESS
            : KycCheckStatus.FAILED,
        response,
        createdById: admin.userId,
      },
    });
  }

  private logEvent(
    tx: Prisma.TransactionClient,
    admin: AdminContext,
    sellerId: bigint,
    eventType: OnboardingEventType,
    extra: {
      fromStatus?: SellerOnboardingStatus;
      toStatus?: SellerOnboardingStatus;
      reason?: string;
      metadata?: Prisma.InputJsonValue;
    },
  ) {
    return tx.sellerOnboardingEvent.create({
      data: {
        sellerId,
        eventType,
        actorId: admin.userId,
        fromStatus: extra.fromStatus ?? null,
        toStatus: extra.toStatus ?? null,
        reason: extra.reason ?? null,
        metadata: extra.metadata,
      },
    });
  }
}
