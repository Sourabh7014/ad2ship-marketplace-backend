import {
  ApprovalStatus,
  DocumentType,
  Prisma,
  PrismaClient,
  SellerOnboardingStatus,
  VerificationStatus,
} from '@prisma/client';
import { stateName } from '@/common/utils/india';
import {
  APPROVAL_STATUS_LABEL,
  BANK_ACCOUNT_TYPE_LABEL,
  CHECKLIST_STEP_LABEL,
  ChecklistStep,
  GST_TYPE_LABEL,
  NODE_STATUS_LABEL,
  NODE_TYPE_LABEL,
  SAME_DAY_STATUS_LABEL,
  VERIFICATION_STATUS_LABEL,
  DOCUMENT_TYPE_LABEL,
  documentLabel,
  lowerFirst,
} from '@/common/messages/labels';

/**
 * Onboarding rules shared by the seller KYC API and the admin review API:
 * which states allow edits, what "complete" means, and what blocks approval.
 */

export const DEFAULT_AGREEMENT_VERSION = '2026-12';

/** KYC data (profile, GST, documents, categories) is editable only in these states. */
export const SELLER_EDITABLE_STATUSES: SellerOnboardingStatus[] = [
  SellerOnboardingStatus.DRAFT,
  SellerOnboardingStatus.NEEDS_CORRECTION,
];

/** Bank accounts and warehouses can also change after approval — they go through re-verification. */
export const SELLER_OPERATIONAL_EDIT_STATUSES: SellerOnboardingStatus[] = [
  ...SELLER_EDITABLE_STATUSES,
  SellerOnboardingStatus.APPROVED,
];

type Db = PrismaClient | Prisma.TransactionClient;

const snapshotInclude = {
  gstRegistrations: { orderBy: { createdAt: 'asc' } },
  documents: { where: { isCurrent: true }, orderBy: { createdAt: 'asc' } },
  bankAccounts: {
    where: { supersededAt: null },
    orderBy: { createdAt: 'desc' },
  },
  warehouses: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
  sellerCategories: {
    include: { category: true },
    orderBy: { createdAt: 'asc' },
  },
  agreements: { orderBy: { acceptedAt: 'desc' } },
  addresses: true,
} satisfies Prisma.SellerInclude;

export type SnapshotSeller = Prisma.SellerGetPayload<{
  include: typeof snapshotInclude;
}>;

export interface OnboardingSnapshot {
  seller: SnapshotSeller;
  gstType: SnapshotSeller['gstRegistrations'][number]['type'] | null;
  requirements: Prisma.KycDocumentRequirementGetPayload<object>[];
}

export async function loadOnboardingSnapshot(
  db: Db,
  sellerId: bigint,
): Promise<OnboardingSnapshot | null> {
  const seller = await db.seller.findFirst({
    where: { id: sellerId, deletedAt: null },
    include: snapshotInclude,
  });
  if (!seller) return null;
  // All registrations of one seller share a type (enforced when adding them).
  const gstType = seller.gstRegistrations[0]?.type ?? null;
  const requirements =
    seller.businessType && gstType
      ? await db.kycDocumentRequirement.findMany({
          where: { businessType: seller.businessType, gstType },
          orderBy: { id: 'asc' },
        })
      : [];
  return { seller, gstType, requirements };
}

export interface DocumentSlot {
  documentType: DocumentType;
  isMandatory: boolean;
  gstRegistrationId: bigint | null;
  stateCode: string | null;
  document: SnapshotSeller['documents'][number] | null;
}

/** Expand the requirement matrix into concrete slots (per-state docs get one slot per GST registration). */
export function documentSlots(s: OnboardingSnapshot): DocumentSlot[] {
  const slots: DocumentSlot[] = [];
  for (const req of s.requirements) {
    if (req.perGstRegistration) {
      for (const reg of s.seller.gstRegistrations) {
        slots.push({
          documentType: req.documentType,
          isMandatory: req.isMandatory,
          gstRegistrationId: reg.id,
          stateCode: reg.stateCode,
          document:
            s.seller.documents.find(
              (d) =>
                d.documentType === req.documentType &&
                d.gstRegistrationId === reg.id,
            ) ?? null,
        });
      }
    } else {
      slots.push({
        documentType: req.documentType,
        isMandatory: req.isMandatory,
        gstRegistrationId: null,
        stateCode: null,
        document:
          s.seller.documents.find(
            (d) => d.documentType === req.documentType && d.brandId === null,
          ) ?? null,
      });
    }
  }
  return slots;
}

export interface MissingDocument {
  documentType: DocumentType;
  /** "GST certificate (Rajasthan)" */
  label: string;
  stateCode: string | null;
  gstRegistrationId: string | null;
  reason: 'MISSING' | 'REJECTED';
  rejectionReason: string | null;
  /** Ready-to-show instruction for the seller. */
  message: string;
}

function missingDocumentMessage(
  label: string,
  reason: MissingDocument['reason'],
  rejectionReason: string | null,
): string {
  if (reason === 'MISSING') return `Upload your ${lowerFirst(label)}.`;
  const why = rejectionReason?.trim().replace(/[.\s]+$/, '');
  return `Your ${lowerFirst(label)} was rejected${why ? `: ${why}` : ''}. Please upload it again.`;
}

export function computeChecklist(
  s: OnboardingSnapshot,
  agreementVersion: string,
) {
  const { seller } = s;
  const slots = documentSlots(s);
  const missingDocuments: MissingDocument[] = slots
    .filter(
      (x) =>
        x.isMandatory &&
        (!x.document ||
          x.document.verificationStatus === VerificationStatus.REJECTED),
    )
    .map((x) => {
      const label = documentLabel(x.documentType, stateName(x.stateCode));
      const reason: MissingDocument['reason'] = x.document
        ? 'REJECTED'
        : 'MISSING';
      const rejectionReason = x.document?.rejectionReason ?? null;
      return {
        documentType: x.documentType,
        label,
        stateCode: x.stateCode,
        gstRegistrationId: x.gstRegistrationId?.toString() ?? null,
        reason,
        rejectionReason,
        message: missingDocumentMessage(label, reason, rejectionReason),
      };
    });

  const profile = Boolean(
    seller.legalName &&
    seller.displayName &&
    seller.email &&
    seller.phone &&
    seller.businessType &&
    seller.pan,
  );
  const gst = seller.gstRegistrations.length > 0;
  const requirementsConfigured = s.requirements.length > 0;
  const documents =
    profile && gst && requirementsConfigured && missingDocuments.length === 0;
  const bankAccount = seller.bankAccounts.some(
    (b) => b.verificationStatus !== VerificationStatus.REJECTED,
  );
  const warehouse = seller.warehouses.some((w) => w.isPickupEnabled);
  const categories = seller.sellerCategories.some(
    (c) => c.approvalStatus !== ApprovalStatus.REJECTED,
  );
  const agreement = seller.agreements.some(
    (a) => a.agreementVersion === agreementVersion,
  );

  const checklist = {
    profile,
    gst,
    documents,
    bankAccount,
    warehouse,
    categories,
    agreement,
    readyToSubmit:
      profile &&
      gst &&
      documents &&
      bankAccount &&
      warehouse &&
      categories &&
      agreement,
  };
  const steps = (Object.keys(CHECKLIST_STEP_LABEL) as ChecklistStep[]).map(
    (key) => ({
      key,
      label: CHECKLIST_STEP_LABEL[key],
      done: checklist[key],
    }),
  );

  return { checklist, steps, requirementsConfigured, missingDocuments, slots };
}

/** Everything that must be true before an admin may approve, as readable sentences. Empty = approvable. */
export function approvalBlockers(
  s: OnboardingSnapshot,
  agreementVersion: string,
): string[] {
  const { steps, missingDocuments, slots } = computeChecklist(
    s,
    agreementVersion,
  );
  const blockers: string[] = [];
  for (const step of steps) {
    if (!step.done) blockers.push(`${step.label} not completed`);
  }
  for (const m of missingDocuments) {
    blockers.push(
      `${m.label} ${m.reason === 'MISSING' ? 'not uploaded' : 'rejected'}`,
    );
  }
  for (const slot of slots) {
    if (
      slot.isMandatory &&
      slot.document?.verificationStatus === VerificationStatus.PENDING
    ) {
      blockers.push(
        `${documentLabel(slot.documentType, stateName(slot.stateCode))} not verified yet`,
      );
    }
  }
  for (const reg of s.seller.gstRegistrations) {
    if (reg.verificationStatus !== VerificationStatus.VERIFIED) {
      blockers.push(
        `GST details for ${stateName(reg.stateCode) ?? reg.stateCode} not verified yet`,
      );
    }
  }
  if (
    !s.seller.bankAccounts.some(
      (b) =>
        b.isPrimary && b.verificationStatus === VerificationStatus.VERIFIED,
    )
  ) {
    blockers.push('Bank account not verified yet');
  }
  if (
    !s.seller.sellerCategories.some(
      (c) => c.approvalStatus === ApprovalStatus.APPROVED,
    )
  ) {
    blockers.push('No category approved yet');
  }
  return blockers;
}

// ---------------------------------------------------------------------------
// Response mappers: BigInt → string, Decimal → number, sensitive data masked,
// and a readable *Label next to every enum value.
// ---------------------------------------------------------------------------

type GstRow = SnapshotSeller['gstRegistrations'][number];
type DocRow = SnapshotSeller['documents'][number];
type BankRow = SnapshotSeller['bankAccounts'][number];
type WarehouseRow = SnapshotSeller['warehouses'][number];
type SellerCategoryRow = SnapshotSeller['sellerCategories'][number];
type AgreementRow = SnapshotSeller['agreements'][number];

export const mapGstRegistration = (g: GstRow) => ({
  id: g.id.toString(),
  type: g.type,
  typeLabel: GST_TYPE_LABEL[g.type],
  gstin: g.gstin,
  enrolmentId: g.enrolmentId,
  stateCode: g.stateCode,
  stateName: stateName(g.stateCode),
  legalNameAsPerGst: g.legalNameAsPerGst,
  tradeName: g.tradeName,
  verificationStatus: g.verificationStatus,
  verificationStatusLabel: VERIFICATION_STATUS_LABEL[g.verificationStatus],
  rejectionReason: g.rejectionReason,
  verifiedAt: g.verifiedAt,
});

export const mapDocument = (d: DocRow) => ({
  id: d.id.toString(),
  documentType: d.documentType,
  documentTypeLabel: DOCUMENT_TYPE_LABEL[d.documentType],
  documentNumber: d.documentNumber,
  fileKey: d.fileKey,
  fileMime: d.fileMime,
  fileSizeBytes: d.fileSizeBytes,
  gstRegistrationId: d.gstRegistrationId?.toString() ?? null,
  brandId: d.brandId?.toString() ?? null,
  version: d.version,
  isCurrent: d.isCurrent,
  verificationStatus: d.verificationStatus,
  verificationStatusLabel: VERIFICATION_STATUS_LABEL[d.verificationStatus],
  rejectionReason: d.rejectionReason,
  expiryDate: d.expiryDate,
  reviewedAt: d.reviewedAt,
  createdAt: d.createdAt,
});

export const mapSellerCategory = (c: SellerCategoryRow) => ({
  id: c.id.toString(),
  categoryId: c.categoryId.toString(),
  name: c.category.name,
  slug: c.category.slug,
  level: c.category.level,
  approvalStatus: c.approvalStatus,
  approvalStatusLabel: APPROVAL_STATUS_LABEL[c.approvalStatus],
  decisionReason: c.decisionReason,
});

export const mapAgreement = (a: AgreementRow) => ({
  id: a.id.toString(),
  agreementVersion: a.agreementVersion,
  acceptedAt: a.acceptedAt,
  acceptedById: a.acceptedById.toString(),
});

export const maskAccountNumber = (last4: string) => `XXXXXX${last4}`;

export const mapBankAccount = (b: BankRow) => ({
  id: b.id.toString(),
  beneficiaryName: b.beneficiaryName,
  bankName: b.bankName,
  accountNumberMasked: maskAccountNumber(b.accountNumberLast4),
  accountType: b.accountType,
  accountTypeLabel: BANK_ACCOUNT_TYPE_LABEL[b.accountType],
  ifscCode: b.ifscCode,
  verificationStatus: b.verificationStatus,
  verificationStatusLabel: VERIFICATION_STATUS_LABEL[b.verificationStatus],
  rejectionReason: b.rejectionReason,
  isPrimary: b.isPrimary,
  payoutsEnabledFrom: b.payoutsEnabledFrom,
  nameAtBank: b.nameAtBank,
  nameMatchScore: b.nameMatchScore,
  verifiedAt: b.verifiedAt,
  supersededAt: b.supersededAt,
  createdAt: b.createdAt,
});

export const mapWarehouse = (w: WarehouseRow) => ({
  id: w.id.toString(),
  code: w.code,
  warehouseName: w.name,
  type: w.type,
  typeLabel: NODE_TYPE_LABEL[w.type],
  status: w.status,
  statusLabel: NODE_STATUS_LABEL[w.status],
  contactPerson: w.contactName,
  contactPhone: w.contactPhone,
  addressLine1: w.addressLine1,
  addressLine2: w.addressLine2,
  landmark: w.landmark,
  city: w.city,
  state: w.state,
  stateCode: w.stateCode,
  pincode: w.pincode,
  country: w.country,
  latitude: w.latitude?.toNumber() ?? null,
  longitude: w.longitude?.toNumber() ?? null,
  isDefault: w.isDefault,
  isPickupEnabled: w.isPickupEnabled,
  isReturnEnabled: w.isReturnEnabled,
  openTime: w.openTime,
  closeTime: w.closeTime,
  weeklyOffDays: w.weeklyOffDays,
  handlingDays: w.handlingDays,
  gstRegistrationId: w.gstRegistrationId?.toString() ?? null,
  sameDay: {
    status: w.sameDayStatus,
    statusLabel: SAME_DAY_STATUS_LABEL[w.sameDayStatus],
    cutoff: w.sameDayCutoff,
    handlingMinutes: w.sameDayHandlingMinutes,
    dailyCapacity: w.sameDayDailyCapacity,
    decisionReason: w.sameDayDecisionReason,
  },
});
