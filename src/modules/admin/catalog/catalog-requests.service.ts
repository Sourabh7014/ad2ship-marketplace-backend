import { Injectable, StreamableFile } from '@nestjs/common';
import {
  ApprovalStatus,
  Brand,
  Prisma,
  SellerDocument,
  VerificationStatus,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { KycFileStorageService } from '@/common/storage/kyc-file-storage.service';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import { BRAND_PROOF_TYPES } from '@/modules/seller/catalog-access/catalog-access.service';
import { cleanName, slugify } from '@/modules/seller/products/catalog-rules';
import { AdminContext } from '../seller-review/seller-review.service';
import {
  BrandAccessDecisionDto,
  BrandRequestDecisionDto,
  CatalogRequestListQueryDto,
  CategoryRequestDecisionDto,
} from './dto';

const sellerSelect = {
  select: { id: true, displayName: true, legalName: true },
} as const;

const accessInclude = {
  brand: { select: { id: true, name: true, slug: true } },
  seller: sellerSelect,
} satisfies Prisma.SellerBrandInclude;

type AccessRow = Prisma.SellerBrandGetPayload<{
  include: typeof accessInclude;
}>;

const brandRequestInclude = {
  seller: sellerSelect,
} satisfies Prisma.BrandRequestInclude;

type BrandRequestRow = Prisma.BrandRequestGetPayload<{
  include: typeof brandRequestInclude;
}>;

const categoryRequestInclude = {
  seller: sellerSelect,
  parentCategory: true,
} satisfies Prisma.CategoryRequestInclude;

type CategoryRequestRow = Prisma.CategoryRequestGetPayload<{
  include: typeof categoryRequestInclude;
}>;

const FILE_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Admin decisions on what sellers may sell: brand access (with its trademark / authorisation
 * documents), new brand requests and new category requests. Every decision is atomic on the
 * PENDING state, so two admins cannot decide the same request differently.
 */
@Injectable()
export class CatalogRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kycFiles: KycFileStorageService,
  ) {}

  // ------------------------------------------------------------ brand access

  async listBrandAccess(query: CatalogRequestListQueryDto) {
    const page = await paginate<AccessRow>(
      this.prisma.sellerBrand,
      {
        where: {
          approvalStatus: query.status ?? ApprovalStatus.PENDING,
          sellerId: query.sellerId,
          brandId: query.brandId,
        },
        include: accessInclude,
        orderBy: [{ updatedAt: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
    const docs = await this.proofDocuments(page.data);
    return {
      data: page.data.map((row) => ({
        ...row,
        proofDocuments: docs.filter(
          (d) => d.sellerId === row.sellerId && d.brandId === row.brandId,
        ),
      })),
      meta: page.meta,
    };
  }

  /**
   * Approve / reject a pending brand access. The seller's current proof documents for the brand
   * are verified / rejected with it, so the KYC document list shows the same outcome.
   */
  async decideBrandAccess(
    admin: AdminContext,
    id: string,
    dto: BrandAccessDecisionDto,
  ): Promise<MessageResult<unknown>> {
    const row = await this.prisma.sellerBrand.findUnique({
      where: { id },
      include: accessInclude,
    });
    if (!row) throw new AppError('BRAND_ACCESS_NOT_FOUND');
    if (row.approvalStatus !== ApprovalStatus.PENDING)
      throw new AppError('REQUEST_ALREADY_DECIDED');
    const approve = dto.status === 'APPROVED';
    const reason = this.reasonFor(dto.status, dto.reason);

    const proofs = await this.proofDocuments([row]);
    const validUntil = dto.validUntil
      ? new Date(dto.validUntil)
      : approve
        ? (proofs
            .map((d) => d.expiryDate)
            .filter((d): d is Date => Boolean(d))
            .sort((a, b) => b.getTime() - a.getTime())[0] ?? null)
        : null;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.sellerBrand.updateMany({
        where: { id, approvalStatus: ApprovalStatus.PENDING },
        data: {
          approvalStatus: dto.status as ApprovalStatus,
          validUntil,
          decidedById: admin.userId,
          decidedAt: now,
          decisionReason: reason,
        },
      });
      if (!count) throw new AppError('STATUS_CHANGED');
      await tx.sellerDocument.updateMany({
        where: {
          id: { in: proofs.map((d) => d.id) },
          verificationStatus: VerificationStatus.PENDING,
        },
        data: {
          verificationStatus: approve
            ? VerificationStatus.VERIFIED
            : VerificationStatus.REJECTED,
          rejectionReason: approve ? null : reason,
          reviewedById: admin.userId,
          reviewedAt: now,
        },
      });
    });

    const fresh = (await this.listBrandAccessById(id))!;
    return {
      message: successText(
        approve ? 'BRAND_ACCESS_APPROVED' : 'BRAND_ACCESS_REJECTED',
        { brand: row.brand.name },
      ),
      data: fresh,
    };
  }

  /** A proof document of this brand access (the file itself). */
  async brandAccessDocument(
    id: string,
    documentId: string,
  ): Promise<StreamableFile> {
    const row = await this.prisma.sellerBrand.findUnique({ where: { id } });
    if (!row) throw new AppError('BRAND_ACCESS_NOT_FOUND');
    const doc = await this.prisma.sellerDocument.findFirst({
      where: {
        id: documentId,
        sellerId: row.sellerId,
        brandId: row.brandId,
        documentType: { in: BRAND_PROOF_TYPES },
      },
    });
    if (!doc) throw new AppError('DOCUMENT_NOT_FOUND');
    const stream = await this.kycFiles.openForRead(doc.fileKey);
    return new StreamableFile(stream, {
      type: doc.fileMime ?? 'application/octet-stream',
      disposition: `inline; filename="${doc.documentType.toLowerCase()}-v${doc.version}.${doc.fileKey.split('.').pop()}"`,
    });
  }

  // ---------------------------------------------------------- brand requests

  listBrandRequests(query: CatalogRequestListQueryDto) {
    return paginate<BrandRequestRow>(
      this.prisma.brandRequest,
      {
        where: {
          requestStatus: query.status ?? ApprovalStatus.PENDING,
          sellerId: query.sellerId,
        },
        include: brandRequestInclude,
        orderBy: [{ createdAt: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  async brandRequestEvidence(id: string): Promise<StreamableFile> {
    const req = await this.prisma.brandRequest.findUnique({ where: { id } });
    if (!req) throw new AppError('BRAND_REQUEST_NOT_FOUND');
    if (!req.evidenceKey) throw new AppError('DOCUMENT_NOT_FOUND');
    const stream = await this.kycFiles.openForRead(req.evidenceKey);
    const ext = req.evidenceKey.split('.').pop() ?? '';
    return new StreamableFile(stream, {
      type: FILE_MIME[ext] ?? 'application/octet-stream',
      disposition: `inline; filename="brand-evidence.${ext}"`,
    });
  }

  /**
   * Approve: create the brand (or link an existing one with brandId) and let the seller sell it —
   * as the owner of a private label, or through an APPROVED seller_brands row. Reject: needs a reason.
   */
  async decideBrandRequest(
    admin: AdminContext,
    id: string,
    dto: BrandRequestDecisionDto,
  ): Promise<MessageResult<BrandRequestRow>> {
    const req = await this.prisma.brandRequest.findUnique({ where: { id } });
    if (!req) throw new AppError('BRAND_REQUEST_NOT_FOUND');
    if (req.requestStatus !== ApprovalStatus.PENDING)
      throw new AppError('REQUEST_ALREADY_DECIDED');
    const reason = this.reasonFor(dto.status, dto.reason);
    const now = new Date();
    const decided = {
      requestStatus: dto.status as ApprovalStatus,
      decidedById: admin.userId,
      decidedAt: now,
      decisionReason: reason,
    };

    if (dto.status === 'REJECTED') {
      await this.closeRequest(this.prisma, id, decided);
      return {
        message: successText('BRAND_REQUEST_REJECTED'),
        data: await this.getBrandRequest(id),
      };
    }

    const brand = await this.prisma.$transaction(async (tx) => {
      const target = dto.brandId
        ? await this.existingBrand(tx, dto.brandId)
        : await this.createBrand(
            tx,
            dto.brandName ?? req.proposedBrandName,
            dto.privateLabel ? req.sellerId : null,
          );
      if (target.ownerSellerId !== req.sellerId) {
        const approved = {
          approvalStatus: ApprovalStatus.APPROVED,
          decidedById: admin.userId,
          decidedAt: now,
          decisionReason: reason,
        };
        await tx.sellerBrand.upsert({
          where: {
            sellerId_brandId: { sellerId: req.sellerId, brandId: target.id },
          },
          create: { sellerId: req.sellerId, brandId: target.id, ...approved },
          update: approved,
        });
      }
      await this.closeRequest(tx, id, {
        ...decided,
        createdBrandId: target.id,
      });
      return target;
    });

    return {
      message: successText('BRAND_REQUEST_APPROVED', { brand: brand.name }),
      data: await this.getBrandRequest(id),
    };
  }

  // ------------------------------------------------------- category requests

  listCategoryRequests(query: CatalogRequestListQueryDto) {
    return paginate<CategoryRequestRow>(
      this.prisma.categoryRequest,
      {
        where: {
          requestStatus: query.status ?? ApprovalStatus.PENDING,
          sellerId: query.sellerId,
        },
        include: categoryRequestInclude,
        orderBy: [{ createdAt: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /**
   * Records the decision. Approving does not create the category: the taxonomy team adds it
   * (the schema has no link from a request to the category it became).
   */
  async decideCategoryRequest(
    admin: AdminContext,
    id: string,
    dto: CategoryRequestDecisionDto,
  ): Promise<MessageResult<CategoryRequestRow>> {
    const req = await this.prisma.categoryRequest.findUnique({ where: { id } });
    if (!req) throw new AppError('CATEGORY_REQUEST_NOT_FOUND');
    if (req.requestStatus !== ApprovalStatus.PENDING)
      throw new AppError('REQUEST_ALREADY_DECIDED');
    const reason = this.reasonFor(dto.status, dto.reason);

    const { count } = await this.prisma.categoryRequest.updateMany({
      where: { id, requestStatus: ApprovalStatus.PENDING },
      data: {
        requestStatus: dto.status as ApprovalStatus,
        decidedById: admin.userId,
        decidedAt: new Date(),
        decisionReason: reason,
      },
    });
    if (!count) throw new AppError('STATUS_CHANGED');
    return {
      message: successText(
        dto.status === 'APPROVED'
          ? 'CATEGORY_REQUEST_APPROVED'
          : 'CATEGORY_REQUEST_REJECTED',
      ),
      data: await this.prisma.categoryRequest.findUniqueOrThrow({
        where: { id },
        include: categoryRequestInclude,
      }),
    };
  }

  // ----------------------------------------------------------------- helpers

  /** A rejection needs a reason the seller will see; an approval may carry a note. */
  private reasonFor(status: 'APPROVED' | 'REJECTED', reason?: string) {
    const text = reason?.trim() || null;
    if (status === 'REJECTED' && !text)
      throw new AppError('REASON_REQUIRED', { field: 'reason' });
    return text;
  }

  /** Current brand proof documents of these (seller, brand) pairs. */
  private proofDocuments(
    rows: { sellerId: string; brandId: string }[],
  ): Promise<SellerDocument[]> {
    if (!rows.length) return Promise.resolve([]);
    return this.prisma.sellerDocument.findMany({
      where: {
        isCurrent: true,
        documentType: { in: BRAND_PROOF_TYPES },
        OR: rows.map((r) => ({ sellerId: r.sellerId, brandId: r.brandId })),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async listBrandAccessById(id: string) {
    const row = await this.prisma.sellerBrand.findUnique({
      where: { id },
      include: accessInclude,
    });
    if (!row) return null;
    return { ...row, proofDocuments: await this.proofDocuments([row]) };
  }

  private getBrandRequest(id: string) {
    return this.prisma.brandRequest.findUniqueOrThrow({
      where: { id },
      include: brandRequestInclude,
    });
  }

  private async closeRequest(
    db: Prisma.TransactionClient | PrismaService,
    id: string,
    data: Prisma.BrandRequestUncheckedUpdateManyInput,
  ) {
    const { count } = await db.brandRequest.updateMany({
      where: { id, requestStatus: ApprovalStatus.PENDING },
      data,
    });
    if (!count) throw new AppError('STATUS_CHANGED');
  }

  private async existingBrand(
    tx: Prisma.TransactionClient,
    brandId: string,
  ): Promise<Brand> {
    const brand = await tx.brand.findFirst({
      where: { id: brandId, isActive: true },
    });
    if (!brand) throw new AppError('BRAND_NOT_FOUND', { field: 'brandId' });
    return brand;
  }

  private async createBrand(
    tx: Prisma.TransactionClient,
    rawName: string,
    ownerSellerId: string | null,
  ): Promise<Brand> {
    const name = cleanName(rawName);
    const slug = slugify(name) || `brand-${randomBytes(3).toString('hex')}`;
    const taken = await tx.brand.findFirst({
      where: {
        OR: [{ slug }, { name: { equals: name, mode: 'insensitive' } }],
      },
    });
    if (taken)
      throw new AppError('BRAND_NAME_TAKEN', {
        params: { brand: taken.name },
        field: 'brandName',
        details: { brandId: taken.id },
      });
    return tx.brand.create({
      data: {
        name,
        slug,
        ownerSellerId,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });
  }
}
