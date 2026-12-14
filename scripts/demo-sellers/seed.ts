/**
 * Demo data for the test sellers listed in ./data.ts (matched by e-mail):
 *
 *  1. KYC, seller side: store name, registered address, a GST registration for every state the
 *     seller ships from, every document of the requirement matrix (a one-page PDF that says it is
 *     sample data), a bank account, categories and the seller agreement; then submits.
 *  2. KYC, admin side (as the first SUPER_ADMIN): starts the review, verifies every document,
 *     GST registration and the bank account, approves the categories, and approves the seller
 *     once approvalBlockers() — the admin API's own check — is empty. Warehouses become ACTIVE.
 *  3. Catalog: a private-label brand per seller and live products with free (CC0 / public-domain)
 *     photos, every size, an ACTIVE listing per size and opening stock in the default warehouse.
 *
 * Each step is the one the seller / admin APIs take, with the same rules (catalog-rules,
 * onboarding-snapshot) and the same onboarding events, KYC checks and inventory movements.
 * Sellers that are already APPROVED only get the catalog part. Safe to run again: whatever is
 * done is skipped (a product is recognised by its brand style code).
 *
 *   pnpm exec ts-node -r tsconfig-paths/register scripts/demo-sellers/seed.ts --dry-run
 *   pnpm exec ts-node -r tsconfig-paths/register scripts/demo-sellers/seed.ts [--only <email>]
 *
 * Reads DATABASE_URL, DATA_ENCRYPTION_KEY and R2_* from .env in the current folder.
 */
import type { ConfigService } from '@nestjs/config';
import {
  ApprovalStatus,
  Brand,
  CatalogStatus,
  Category,
  CategoryLevel,
  DocumentType,
  GstRegistrationType,
  InventoryMovementType,
  KycCheckStatus,
  ListingStatus,
  MediaType,
  NodeStatus,
  OnboardingEventType,
  Prisma,
  PrismaClient,
  Seller,
  SellerOnboardingStatus,
  SellerUser,
  VerificationStatus,
  Warehouse,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import process from 'node:process';
import { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import { documentLabel } from '@/common/messages/labels';
import { sniffFileType } from '@/common/storage/file-type';
import { kycFolder } from '@/common/storage/kyc-file-storage.service';
import { MAX_PRODUCT_IMAGE_BYTES } from '@/common/storage/product-media-storage.service';
import { R2StorageService } from '@/common/storage/r2-storage.service';
import {
  IFSC_REGEX,
  PAN_REGEX,
  PINCODE_REGEX,
  gstinChecksumChar,
  nameMatchScore,
  stateCodeFromName,
  stateName,
  validateGstin,
} from '@/common/utils/india';
import type { PrismaService } from '@/database/prisma.service';
import {
  DEFAULT_AGREEMENT_VERSION,
  SELLER_EDITABLE_STATUSES,
  approvalBlockers,
  computeChecklist,
  documentSlots,
  loadOnboardingSnapshot,
} from '@/modules/seller/kyc/onboarding-snapshot';
import {
  HSN_REGEX,
  checkAttributes,
  isValidPrice,
  liveBlockers,
  sizeKey,
  sizeToken,
  slugify,
  variantCode,
} from '@/modules/seller/products/catalog-rules';
import { TaxonomyService } from '@/modules/seller/taxonomy/taxonomy.service';
import { DEMO_SELLERS, DemoProduct, DemoSeller } from './data';

const SEED = 'demo-sellers';
const TX = { timeout: 60_000, maxWait: 20_000 };
type Tx = Prisma.TransactionClient;
type EventExtra = Parameters<typeof event>[4];

interface Ctx {
  prisma: PrismaClient;
  r2: R2StorageService;
  crypto: FieldEncryptionService;
  taxonomy: TaxonomyService;
  adminId: string;
  agreementVersion: string;
  dryRun: boolean;
}

const log = (sellerTag: string, text: string) =>
  console.log(`  [${sellerTag}] ${text}`);

// ------------------------------------------------------------------ helpers

function event(
  tx: Tx,
  sellerId: string,
  actorId: string,
  eventType: OnboardingEventType,
  extra: {
    fromStatus?: SellerOnboardingStatus;
    toStatus?: SellerOnboardingStatus;
    reason?: string;
    metadata?: Record<string, unknown>;
  } = {},
) {
  return tx.sellerOnboardingEvent.create({
    data: {
      sellerId,
      eventType,
      actorId,
      fromStatus: extra.fromStatus ?? null,
      toStatus: extra.toStatus ?? null,
      reason: extra.reason ?? null,
      metadata: { ...extra.metadata, seed: SEED } as Prisma.InputJsonObject,
    },
  });
}

function kycCheck(
  tx: Tx,
  ctx: Ctx,
  sellerId: string,
  checkType: 'DOCUMENT_REVIEW' | 'BANK_PENNY_DROP' | 'GSTIN',
  subjectId: string,
  response: Prisma.InputJsonObject,
) {
  return tx.kycVerification.create({
    data: {
      sellerId,
      checkType,
      subjectId,
      provider: 'MANUAL',
      status: KycCheckStatus.SUCCESS,
      response: { ...response, seed: SEED },
      createdById: ctx.adminId,
    },
  });
}

/** GSTIN for a PAN in a state: entity number 1, "Z", and the mod-36 checksum. */
function gstinFor(stateCode: string, pan: string): string {
  const first14 = `${stateCode}${pan}1Z`;
  return first14 + gstinChecksumChar(first14);
}

/** A one-page PDF (Helvetica text only) that says plainly it is sample data. */
function samplePdf(lines: string[]): Buffer {
  const esc = (s: string) =>
    s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7E]/g, '?');
  const content = lines
    .map(
      (line, i) =>
        `BT /F1 ${i === 0 ? 18 : 11} Tf 56 ${780 - i * 24} Td (${esc(line)}) Tj ET`,
    )
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function download(url: string): Promise<Buffer> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'ad2ship-demo-seed/1.0' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
    }
  }
  throw new Error(
    `Could not download ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

/** Opening stock between 8 and 48, the same on every run. */
function openingStock(styleCode: string, size: string): number {
  const h = createHash('sha256').update(`${styleCode}:${size}`).digest();
  return 8 + (h[0] % 41);
}

// --------------------------------------------------------- 1. KYC, seller

async function fillKyc(
  ctx: Ctx,
  tag: string,
  seller: Seller,
  owner: SellerUser,
  def: DemoSeller,
) {
  const { prisma, r2 } = ctx;
  const sellerId = seller.id;
  const ev = (tx: Tx, type: OnboardingEventType, extra: EventExtra = {}) =>
    event(tx, sellerId, owner.id, type, extra);

  // Profile and registered address
  const pan = seller.pan ?? def.pan;
  if (!PAN_REGEX.test(pan)) throw new Error(`PAN ${pan} is not valid`);
  const panOwner = await prisma.seller.findFirst({
    where: { pan, NOT: { id: sellerId } },
    select: { id: true },
  });
  if (panOwner) throw new Error(`PAN ${pan} belongs to another seller`);
  const a = def.registeredAddress;
  if (!PINCODE_REGEX.test(a.pincode))
    throw new Error(`Pincode ${a.pincode} is not valid`);
  const legalName = seller.businessType
    ? seller.legalName
    : (def.legalName ?? seller.legalName);

  await prisma.$transaction(async (tx) => {
    await tx.seller.update({
      where: { id: sellerId },
      data: {
        legalName,
        displayName: def.displayName,
        businessType: seller.businessType ?? def.businessType,
        pan,
      },
    });
    const address = {
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2 ?? null,
      city: a.city,
      state: a.state,
      pincode: a.pincode,
    };
    await tx.sellerAddress.upsert({
      where: {
        sellerId_addressType: { sellerId, addressType: 'REGISTERED' },
      },
      create: { sellerId, addressType: 'REGISTERED', ...address },
      update: {},
    });
    await ev(tx, 'PROFILE_UPDATED');
  }, TX);
  log(tag, `profile: ${legalName} / "${def.displayName}", PAN ${pan}`);

  // GST: one REGULAR registration per state the seller ships from (and its registered office)
  const regs = await prisma.sellerGstRegistration.findMany({
    where: { sellerId },
  });
  const warehouses = await prisma.warehouse.findMany({
    where: { sellerId, deletedAt: null },
  });
  if (regs.some((r) => r.type === GstRegistrationType.UNREGISTERED_ENROLLED)) {
    log(tag, 'GST: enrolled (non-GST) seller, registrations left as they are');
  } else {
    const states = new Set<string>();
    if (!regs.length) {
      const office = stateCodeFromName(a.state);
      if (office) states.add(office);
    }
    for (const w of warehouses) {
      const code = w.stateCode ?? stateCodeFromName(w.state);
      if (code) states.add(code);
    }
    for (const stateCode of states) {
      if (regs.some((r) => r.stateCode === stateCode)) continue;
      const check = validateGstin(gstinFor(stateCode, pan));
      if (!check.ok) throw new Error(`GSTIN for ${stateCode}: ${check.code}`);
      if (
        await prisma.sellerGstRegistration.findUnique({
          where: { gstin: check.gstin },
        })
      )
        throw new Error(`GSTIN ${check.gstin} is already registered`);
      await prisma.$transaction(async (tx) => {
        const row = await tx.sellerGstRegistration.create({
          data: {
            sellerId,
            type: GstRegistrationType.REGULAR,
            gstin: check.gstin,
            stateCode,
            legalNameAsPerGst: legalName,
            tradeName: def.displayName,
          },
        });
        await ev(tx, 'GST_REGISTRATION_ADDED', {
          metadata: {
            gstRegistrationId: row.id,
            type: row.type,
            stateCode,
          },
        });
      }, TX);
      log(tag, `GST: added ${check.gstin} (${stateName(stateCode)})`);
    }
  }
  // Warehouses invoice under the registration of their state.
  for (const reg of await prisma.sellerGstRegistration.findMany({
    where: { sellerId },
  })) {
    await prisma.warehouse.updateMany({
      where: {
        sellerId,
        stateCode: reg.stateCode,
        gstRegistrationId: null,
        deletedAt: null,
      },
      data: { gstRegistrationId: reg.id },
    });
  }

  // Documents: every slot of the requirement matrix, mandatory or optional
  const snapshot = await loadOnboardingSnapshot(prisma, sellerId);
  if (!snapshot?.requirements.length)
    throw new Error('No KYC document requirements — run `pnpm prisma db seed`');
  const regsById = new Map(
    snapshot.seller.gstRegistrations.map((r) => [r.id, r]),
  );
  let uploaded = 0;
  for (const slot of documentSlots(snapshot)) {
    if (
      slot.document &&
      slot.document.verificationStatus !== VerificationStatus.REJECTED
    )
      continue;
    const type = slot.documentType;
    const label = documentLabel(type, stateName(slot.stateCode));
    const documentNumber =
      type === DocumentType.PAN_CARD
        ? pan
        : type === DocumentType.GST_CERTIFICATE
          ? (regsById.get(slot.gstRegistrationId ?? '')?.gstin ?? null)
          : type === DocumentType.OWNER_ID_PROOF
            ? `XXXXXXXX${pan.slice(5, 9)}` // masked Aadhaar, as the API stores it
            : type === DocumentType.CERTIFICATE_OF_INCORPORATION
              ? (def.cin ?? null)
              : null;
    const body = samplePdf([
      'SAMPLE DOCUMENT - DEMO DATA',
      'Not a real KYC document. Created by scripts/demo-sellers/seed.ts.',
      `Document: ${label}`,
      `Seller: ${legalName} (${def.displayName})`,
      `Number: ${documentNumber ?? '-'}`,
    ]);
    const fileKey = `${kycFolder(sellerId)}${randomUUID()}.pdf`;
    await r2.put(fileKey, body, 'application/pdf');
    await prisma.$transaction(async (tx) => {
      if (slot.document)
        await tx.sellerDocument.update({
          where: { id: slot.document.id },
          data: { isCurrent: false },
        });
      const doc = await tx.sellerDocument.create({
        data: {
          sellerId,
          documentType: type,
          documentNumber,
          fileKey,
          fileMime: 'application/pdf',
          fileSizeBytes: body.length,
          gstRegistrationId: slot.gstRegistrationId,
          version: (slot.document?.version ?? 0) + 1,
          uploadedById: owner.id,
        },
      });
      await ev(tx, 'DOCUMENT_UPLOADED', {
        metadata: {
          documentId: doc.id,
          documentType: type,
          version: doc.version,
        },
      });
    }, TX);
    uploaded++;
  }
  log(tag, `documents: ${uploaded} uploaded`);

  // Bank account
  const bank = await prisma.sellerBankAccount.findFirst({
    where: {
      sellerId,
      supersededAt: null,
      verificationStatus: { not: VerificationStatus.REJECTED },
    },
  });
  if (!bank) {
    const b = def.bank;
    if (!IFSC_REGEX.test(b.ifscCode) || !/^[0-9]{9,18}$/.test(b.accountNumber))
      throw new Error(`Bank details for ${def.email} are not valid`);
    await prisma.$transaction(async (tx) => {
      const row = await tx.sellerBankAccount.create({
        data: {
          sellerId,
          beneficiaryName: legalName,
          bankName: b.bankName,
          ifscCode: b.ifscCode,
          accountType: b.accountType,
          accountNumberEncrypted: ctx.crypto.encrypt(b.accountNumber),
          accountNumberLast4: b.accountNumber.slice(-4),
          accountNumberHash: ctx.crypto.blindIndex(b.accountNumber),
          createdById: owner.id,
        },
      });
      await ev(tx, 'BANK_ACCOUNT_ADDED', {
        metadata: {
          bankAccountId: row.id,
          last4: row.accountNumberLast4,
          afterApproval: false,
        },
      });
    }, TX);
    log(tag, `bank: ${b.bankName} ••${b.accountNumber.slice(-4)} added`);
  }

  // Categories
  const requested = await prisma.sellerCategory.count({
    where: { sellerId, approvalStatus: { not: ApprovalStatus.REJECTED } },
  });
  if (!requested) {
    const cats = await prisma.category.findMany({
      where: {
        slug: { in: def.categories },
        isActive: true,
        level: { in: [CategoryLevel.MASTER, CategoryLevel.SUB] },
      },
    });
    if (cats.length !== def.categories.length)
      throw new Error(`Unknown category in ${def.categories.join(', ')}`);
    await prisma.$transaction(async (tx) => {
      await tx.sellerCategory.createMany({
        data: cats.map((c) => ({ sellerId, categoryId: c.id })),
        skipDuplicates: true,
      });
      await ev(tx, 'CATEGORIES_REQUESTED', {
        metadata: { categoryIds: cats.map((c) => c.id) },
      });
    }, TX);
    log(tag, `categories requested: ${cats.map((c) => c.name).join(', ')}`);
  }

  // Seller agreement
  const accepted = await prisma.sellerAgreement.findUnique({
    where: {
      sellerId_agreementVersion: {
        sellerId,
        agreementVersion: ctx.agreementVersion,
      },
    },
  });
  if (!accepted) {
    await prisma.$transaction(async (tx) => {
      await tx.sellerAgreement.create({
        data: {
          sellerId,
          agreementVersion: ctx.agreementVersion,
          acceptedById: owner.id,
          ipAddress: '127.0.0.1',
          userAgent: 'ad2ship-demo-seed/1.0',
        },
      });
      await ev(tx, 'AGREEMENT_ACCEPTED', {
        metadata: { agreementVersion: ctx.agreementVersion },
      });
    }, TX);
    log(tag, `agreement ${ctx.agreementVersion} accepted`);
  }

  // Submit — the same checklist the seller API checks
  const ready = await loadOnboardingSnapshot(prisma, sellerId);
  const { checklist, steps, missingDocuments } = computeChecklist(
    ready!,
    ctx.agreementVersion,
  );
  if (!checklist.readyToSubmit)
    throw new Error(
      `KYC still incomplete: ${[
        ...steps.filter((s) => !s.done).map((s) => s.label),
        ...missingDocuments.map((m) => m.label),
      ].join(', ')}`,
    );
  const from = ready!.seller.onboardingStatus;
  if (SELLER_EDITABLE_STATUSES.includes(from)) {
    await prisma.$transaction(async (tx) => {
      const res = await tx.seller.updateMany({
        where: {
          id: sellerId,
          onboardingStatus: { in: SELLER_EDITABLE_STATUSES },
        },
        data: {
          onboardingStatus: SellerOnboardingStatus.SUBMITTED,
          submittedAt: new Date(),
        },
      });
      if (res.count !== 1) throw new Error('Status changed meanwhile');
      await ev(tx, 'SUBMITTED', {
        fromStatus: from,
        toStatus: SellerOnboardingStatus.SUBMITTED,
        reason: 'Seller submitted KYC for verification',
      });
    }, TX);
    log(tag, 'KYC submitted');
  }
}

// ---------------------------------------------------------- 2. KYC, admin

async function reviewAndApprove(ctx: Ctx, tag: string, sellerId: string) {
  const { prisma, adminId } = ctx;
  const ev = (tx: Tx, type: OnboardingEventType, extra: EventExtra = {}) =>
    event(tx, sellerId, adminId, type, extra);

  let seller = await prisma.seller.findUniqueOrThrow({
    where: { id: sellerId },
  });
  if (seller.onboardingStatus === SellerOnboardingStatus.SUBMITTED) {
    await prisma.$transaction(async (tx) => {
      await tx.seller.update({
        where: { id: sellerId },
        data: {
          onboardingStatus: SellerOnboardingStatus.UNDER_REVIEW,
          decidedAt: new Date(),
          decidedById: adminId,
          decisionReason: null,
        },
      });
      await ev(tx, 'REVIEW_STARTED', {
        fromStatus: SellerOnboardingStatus.SUBMITTED,
        toStatus: SellerOnboardingStatus.UNDER_REVIEW,
      });
    }, TX);
    seller = await prisma.seller.findUniqueOrThrow({ where: { id: sellerId } });
  }
  if (seller.onboardingStatus !== SellerOnboardingStatus.UNDER_REVIEW)
    throw new Error(`Cannot review a seller in ${seller.onboardingStatus}`);

  const counts = { documents: 0, gst: 0, bank: 0, categories: 0 };
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const docs = await tx.sellerDocument.findMany({
      where: {
        sellerId,
        isCurrent: true,
        verificationStatus: VerificationStatus.PENDING,
      },
    });
    for (const doc of docs) {
      await tx.sellerDocument.update({
        where: { id: doc.id },
        data: {
          verificationStatus: VerificationStatus.VERIFIED,
          rejectionReason: null,
          reviewedById: adminId,
          reviewedAt: now,
        },
      });
      await kycCheck(tx, ctx, sellerId, 'DOCUMENT_REVIEW', doc.id, {
        reason: null,
      });
      await ev(tx, 'DOCUMENT_VERIFIED', {
        metadata: { documentId: doc.id, documentType: doc.documentType },
      });
      counts.documents++;
    }

    const regs = await tx.sellerGstRegistration.findMany({
      where: { sellerId, verificationStatus: VerificationStatus.PENDING },
    });
    for (const reg of regs) {
      const row = await tx.sellerGstRegistration.update({
        where: { id: reg.id },
        data: {
          verificationStatus: VerificationStatus.VERIFIED,
          rejectionReason: null,
          verifiedAt: now,
          verifiedById: adminId,
          legalNameAsPerGst: reg.legalNameAsPerGst ?? seller.legalName,
        },
      });
      await kycCheck(tx, ctx, sellerId, 'GSTIN', reg.id, {
        reason: null,
        legalNameAsPerGst: row.legalNameAsPerGst,
      });
      await ev(tx, 'GST_REGISTRATION_VERIFIED', {
        metadata: {
          gstRegistrationId: reg.id,
          gstin: reg.gstin,
          enrolmentId: reg.enrolmentId,
        },
      });
      counts.gst++;
    }

    // The newest pending account becomes the primary one (penny-drop name = beneficiary).
    const account = await tx.sellerBankAccount.findFirst({
      where: {
        sellerId,
        supersededAt: null,
        verificationStatus: VerificationStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (account) {
      const previous = await tx.sellerBankAccount.findFirst({
        where: { sellerId, isPrimary: true, id: { not: account.id } },
      });
      if (previous)
        await tx.sellerBankAccount.update({
          where: { id: previous.id },
          data: { isPrimary: false, supersededAt: now },
        });
      const nameAtBank = account.beneficiaryName;
      const score = Math.max(
        nameMatchScore(nameAtBank, seller.legalName),
        nameMatchScore(nameAtBank, account.beneficiaryName),
      );
      await tx.sellerBankAccount.update({
        where: { id: account.id },
        data: {
          verificationStatus: VerificationStatus.VERIFIED,
          rejectionReason: null,
          verifiedAt: now,
          verifiedById: adminId,
          isPrimary: true,
          nameAtBank,
          nameMatchScore: score,
          payoutsEnabledFrom: now,
        },
      });
      await kycCheck(tx, ctx, sellerId, 'BANK_PENNY_DROP', account.id, {
        nameAtBank,
        nameMatchScore: score,
        reason: null,
      });
      await ev(tx, 'BANK_ACCOUNT_VERIFIED', {
        metadata: {
          bankAccountId: account.id,
          previousPrimaryId: previous?.id ?? null,
        },
      });
      counts.bank++;
    }

    const cats = await tx.sellerCategory.findMany({
      where: { sellerId, approvalStatus: ApprovalStatus.PENDING },
    });
    for (const sc of cats) {
      await tx.sellerCategory.update({
        where: { id: sc.id },
        data: {
          approvalStatus: ApprovalStatus.APPROVED,
          decidedById: adminId,
          decidedAt: now,
          decisionReason: null,
        },
      });
      await ev(tx, 'CATEGORY_DECIDED', {
        metadata: {
          sellerCategoryId: sc.id,
          categoryId: sc.categoryId,
          status: ApprovalStatus.APPROVED,
        },
      });
      counts.categories++;
    }
  }, TX);
  log(
    tag,
    `verified: ${counts.documents} documents, ${counts.gst} GST, ${counts.bank} bank, ${counts.categories} categories`,
  );

  // Approve — only when the admin API would allow it
  const snapshot = await loadOnboardingSnapshot(prisma, sellerId);
  const blockers = approvalBlockers(snapshot!, ctx.agreementVersion);
  if (blockers.length)
    throw new Error(`Approval blocked: ${blockers.join('; ')}`);
  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const res = await tx.seller.updateMany({
      where: {
        id: sellerId,
        onboardingStatus: SellerOnboardingStatus.UNDER_REVIEW,
      },
      data: {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        decidedAt: now,
        decidedById: adminId,
        decisionReason: 'KYC verified',
        approvedAt: seller.approvedAt ?? now,
      },
    });
    if (res.count !== 1) throw new Error('Status changed meanwhile');
    // Pickup locations were reviewed with the KYC: they become live nodes.
    await tx.warehouse.updateMany({
      where: {
        sellerId,
        deletedAt: null,
        status: NodeStatus.PENDING_VERIFICATION,
      },
      data: {
        status: NodeStatus.ACTIVE,
        verifiedAt: now,
        verifiedById: adminId,
      },
    });
    await ev(tx, 'APPROVED', {
      fromStatus: SellerOnboardingStatus.UNDER_REVIEW,
      toStatus: SellerOnboardingStatus.APPROVED,
      reason: 'KYC verified',
    });
  }, TX);
  log(tag, 'APPROVED');
}

// --------------------------------------------------------------- 3. catalog

async function ensureBrand(
  ctx: Ctx,
  tag: string,
  sellerId: string,
  def: DemoSeller,
) {
  const { prisma } = ctx;
  const slug = slugify(def.brand.name);
  const existing = await prisma.brand.findUnique({ where: { slug } });
  if (existing) {
    if (existing.ownerSellerId !== sellerId)
      throw new Error(
        `Brand "${existing.name}" already exists and is not this seller's`,
      );
    return existing;
  }
  const brand = await prisma.$transaction(async (tx) => {
    const row = await tx.brand.create({
      data: {
        name: def.brand.name,
        slug,
        description: def.brand.description,
        ownerSellerId: sellerId,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
    // As if the seller asked for the brand and an admin approved it as a private label.
    await tx.brandRequest.create({
      data: {
        sellerId,
        proposedBrandName: def.brand.name,
        requestStatus: ApprovalStatus.APPROVED,
        createdBrandId: row.id,
        decidedById: ctx.adminId,
        decidedAt: new Date(),
        decisionReason: 'Approved as a private label',
      },
    });
    return row;
  }, TX);
  log(tag, `brand "${brand.name}" created (private label)`);
  return brand;
}

/** The article type must sit under a category approved for the seller (as assertCategorySellable). */
async function assertCategoryAllowed(
  prisma: PrismaClient,
  sellerId: string,
  category: Category,
) {
  const chain = [category.id];
  let parentId = category.parentId;
  for (let depth = 0; parentId && depth < 5; depth++) {
    const parent = await prisma.category.findFirst({
      where: { id: parentId, isActive: true },
      select: { id: true, parentId: true },
    });
    if (!parent)
      throw new Error(`Category ${category.slug} has an inactive parent`);
    chain.push(parent.id);
    parentId = parent.parentId;
  }
  const grant = await prisma.sellerCategory.findFirst({
    where: {
      sellerId,
      approvalStatus: ApprovalStatus.APPROVED,
      categoryId: { in: chain },
    },
  });
  if (!grant)
    throw new Error(`Category ${category.slug} is not approved for the seller`);
}

async function createProduct(
  ctx: Ctx,
  tag: string,
  seller: Seller,
  owner: SellerUser,
  brand: Brand,
  warehouse: Warehouse,
  manufacturer: string,
  def: DemoProduct,
) {
  const { prisma, r2, taxonomy } = ctx;

  // Checks first, as the products API does them
  const category = await prisma.category.findUnique({
    where: { slug: def.category },
  });
  if (!category?.isActive || category.level !== CategoryLevel.ARTICLE_TYPE)
    throw new Error(
      `${def.styleCode}: ${def.category} is not an active article type`,
    );
  await assertCategoryAllowed(prisma, seller.id, category);
  const hsnCode = def.hsn ?? category.defaultHsnCode;
  if (!hsnCode || !HSN_REGEX.test(hsnCode))
    throw new Error(`${def.styleCode}: HSN code missing or invalid`);
  const attributes = checkAttributes(
    def.attributes ?? {},
    await taxonomy.getCategoryAttributes(category.id),
    true,
  );
  if (attributes.errors.length)
    throw new Error(
      `${def.styleCode}: ${attributes.errors.map((e) => `${e.field} ${e.message}`).join('; ')}`,
    );
  const options = await taxonomy.getCategorySizeOptions(
    category.id,
    def.gender,
  );
  const sizes = def.sizes.map((s) => {
    const option = options.find(
      (o) => sizeKey(o.name) === sizeKey(s) || sizeKey(o.code) === sizeKey(s),
    );
    if (!option) throw new Error(`${def.styleCode}: size ${s} is not offered`);
    return option;
  });
  if (!isValidPrice(def.mrp, def.price))
    throw new Error(`${def.styleCode}: price must be > 0 and ≤ MRP`);
  if (!def.images.length) throw new Error(`${def.styleCode}: no image`);

  // Photos into the seller's catalog folder in R2 (as POST /seller/products/media/upload)
  const media: { fileKey: string }[] = [];
  for (const image of def.images) {
    const body = await download(image.url);
    const type = sniffFileType(body.subarray(0, 16));
    if (!type || type.ext === 'pdf')
      throw new Error(
        `${def.styleCode}: ${image.url} is not a JPG / PNG / WEBP`,
      );
    if (body.length > MAX_PRODUCT_IMAGE_BYTES)
      throw new Error(`${def.styleCode}: ${image.url} is larger than 5 MB`);
    const fileKey = `catalog/${seller.id.toLowerCase()}/${randomUUID()}.${type.ext}`;
    await r2.put(fileKey, body, type.mime);
    media.push({ fileKey });
  }

  const [length, breadth, height] = def.packageCm;
  const totals = await prisma.$transaction(async (tx) => {
    const product = await tx.catalogProduct.create({
      data: {
        brandId: brand.id,
        categoryId: category.id,
        createdBySellerId: seller.id,
        brandStyleCode: def.styleCode,
        title: def.title,
        description: def.description,
        gender: def.gender,
        baseColour: def.baseColour,
        hsnCode,
        countryOfOrigin: 'IN',
        manufacturerDetails: manufacturer,
        packerDetails: manufacturer,
        attributes: attributes.value as Prisma.InputJsonValue,
        packageWeightGrams: def.packageWeightGrams,
        packageLengthCm: length,
        packageBreadthCm: breadth,
        packageHeightCm: height,
        catalogStatus: CatalogStatus.DRAFT,
      },
    });
    await tx.productMedia.createMany({
      data: media.map((m, i) => ({
        catalogProductId: product.id,
        mediaType: MediaType.IMAGE,
        fileKey: m.fileKey,
        altText: (i === 0 ? def.title : `${def.title} – view ${i + 1}`).slice(
          0,
          200,
        ),
        sortOrder: i,
      })),
    });
    await tx.productVariant.createMany({
      data: sizes.map((o) => ({
        catalogProductId: product.id,
        variantCode: variantCode(product.id, o.code),
        size: o.name,
        sizeSortOrder: o.sortOrder,
      })),
    });
    const variants = await tx.productVariant.findMany({
      where: { catalogProductId: product.id },
      orderBy: { sizeSortOrder: 'asc' },
    });

    // DRAFT → ACTIVE with the products API's own readiness rule
    const blockers = liveBlockers({
      imageCount: media.length,
      activeSizeCount: variants.length,
      attributes,
    });
    if (blockers.length)
      throw new Error(
        `${def.styleCode}: cannot go live, needs ${blockers.join(', ')}`,
      );
    await tx.catalogProduct.update({
      where: { id: product.id },
      data: { catalogStatus: CatalogStatus.ACTIVE },
    });

    let units = 0;
    for (const v of variants) {
      const listing = await tx.sellerListing.create({
        data: {
          sellerId: seller.id,
          productVariantId: v.id,
          sellerSku: `${def.styleCode}-${sizeToken(v.size)}`,
          mrp: def.mrp,
          sellingPrice: def.price,
          listingStatus: ListingStatus.ACTIVE,
        },
      });
      const onHand = openingStock(def.styleCode, v.size);
      const balance = await tx.inventoryBalance.create({
        data: {
          sellerListingId: listing.id,
          warehouseId: warehouse.id,
          onHand,
        },
      });
      await tx.inventoryMovement.create({
        data: {
          inventoryBalanceId: balance.id,
          movementType: InventoryMovementType.INITIAL,
          onHandDelta: onHand,
          actorId: owner.id,
          note: 'Opening stock',
        },
      });
      units += onHand;
    }
    return { sizes: variants.length, units };
  }, TX);
  log(
    tag,
    `+ ${def.title} — ${totals.sizes} size(s), ${media.length} photo(s), ${totals.units} units`,
  );
}

async function seedCatalog(
  ctx: Ctx,
  tag: string,
  sellerId: string,
  owner: SellerUser,
  def: DemoSeller,
) {
  const { prisma } = ctx;
  const seller = await prisma.seller.findUniqueOrThrow({
    where: { id: sellerId },
    include: { addresses: true },
  });
  if (seller.onboardingStatus !== SellerOnboardingStatus.APPROVED)
    throw new Error('Seller is not approved; products cannot go live');

  const warehouse =
    (await prisma.warehouse.findFirst({
      where: {
        sellerId,
        deletedAt: null,
        status: NodeStatus.ACTIVE,
        isDefault: true,
      },
    })) ??
    (await prisma.warehouse.findFirst({
      where: { sellerId, deletedAt: null, status: NodeStatus.ACTIVE },
      orderBy: { createdAt: 'asc' },
    }));
  if (!warehouse) throw new Error('Seller has no active warehouse for stock');

  const brand = await ensureBrand(ctx, tag, sellerId, def);
  const office =
    seller.addresses.find((x) => x.addressType === 'REGISTERED') ??
    def.registeredAddress;
  const manufacturer = [
    seller.legalName,
    office.addressLine1,
    office.addressLine2,
    `${office.city}, ${office.state} - ${office.pincode}`,
    'India',
  ]
    .filter(Boolean)
    .join(', ');

  let created = 0;
  for (const p of def.products) {
    const existing = await prisma.catalogProduct.findFirst({
      where: {
        createdBySellerId: sellerId,
        brandStyleCode: p.styleCode,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (existing) continue;
    await createProduct(
      ctx,
      tag,
      seller,
      owner,
      brand,
      warehouse,
      manufacturer,
      p,
    );
    created++;
  }
  log(
    tag,
    `catalog: ${created} new, ${def.products.length - created} already there`,
  );
}

// ------------------------------------------------------------------- main

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const onlyAt = args.indexOf('--only');
  const only = onlyAt >= 0 ? args[onlyAt + 1]?.toLowerCase() : undefined;

  const env = (name: string) => process.env[name];
  const config = {
    get: env,
    getOrThrow: (name: string) => {
      const value = env(name);
      if (!value) throw new Error(`${name} is not set in .env`);
      return value;
    },
  } as unknown as ConfigService;

  const prisma = new PrismaClient();
  try {
    const admin = await prisma.admin.findFirst({
      where: {
        deletedAt: null,
        status: 'ACTIVE',
        role: { code: 'SUPER_ADMIN' },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!admin) throw new Error('No active SUPER_ADMIN to act as the reviewer');

    const ctx: Ctx = {
      prisma,
      r2: new R2StorageService(config),
      crypto: new FieldEncryptionService(config),
      taxonomy: new TaxonomyService(prisma as unknown as PrismaService),
      adminId: admin.id,
      agreementVersion:
        env('SELLER_AGREEMENT_VERSION') || DEFAULT_AGREEMENT_VERSION,
      dryRun,
    };

    const defs = DEMO_SELLERS.filter((d) => !only || d.email === only);
    console.log(
      `${dryRun ? '[dry run] ' : ''}Demo sellers: ${defs.length}, reviewer ${admin.email}, agreement ${ctx.agreementVersion}`,
    );
    const failed: string[] = [];

    for (const def of defs) {
      const tag = def.email.split('@')[0];
      const seller = await prisma.seller.findFirst({
        where: { email: def.email, deletedAt: null },
        include: { members: { where: { isOwner: true }, take: 1 } },
      });
      if (!seller) {
        log(tag, 'no such seller — skipped');
        continue;
      }
      const owner = seller.members[0];
      if (!owner) {
        log(tag, 'seller has no owner login — skipped');
        continue;
      }
      if (seller.onboardingStatus === SellerOnboardingStatus.REJECTED) {
        log(tag, 'KYC was rejected — skipped');
        continue;
      }
      const productsThere = await prisma.catalogProduct.count({
        where: {
          createdBySellerId: seller.id,
          deletedAt: null,
          brandStyleCode: { in: def.products.map((p) => p.styleCode) },
        },
      });
      if (dryRun) {
        log(
          tag,
          `${seller.onboardingStatus} → ${seller.onboardingStatus === 'APPROVED' ? 'catalog only' : 'fill + verify + approve KYC'}; ` +
            `${def.products.length - productsThere} of ${def.products.length} products to create`,
        );
        continue;
      }

      try {
        if (seller.onboardingStatus !== SellerOnboardingStatus.APPROVED) {
          if (seller.onboardingStatus !== SellerOnboardingStatus.UNDER_REVIEW)
            await fillKyc(ctx, tag, seller, owner, def);
          await reviewAndApprove(ctx, tag, seller.id);
        }
        await seedCatalog(ctx, tag, seller.id, owner, def);
      } catch (err) {
        failed.push(def.email);
        console.error(
          `  [${tag}] FAILED: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (failed.length) {
      console.error(`Failed for: ${failed.join(', ')} — fix and run again.`);
      process.exitCode = 1;
    } else {
      console.log('Done.');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
