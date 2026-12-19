import { Injectable } from '@nestjs/common';
import {
  ApprovalStatus,
  Brand,
  Category,
  CategoryLevel,
  DocumentType,
  Prisma,
  SellerBrand,
  VerificationStatus,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { KycFileStorageService } from '@/common/storage/kyc-file-storage.service';
import { paginate } from '@/common/utils/paginate';
import { MessageResult } from '@/common/utils/response-builder';
import {
  cleanName,
  displayDate,
  istToday,
  slugify,
} from '../products/catalog-rules';
import { SellerActor } from '../seller-access';
import {
  BrandListQueryDto,
  BrandRequestDto,
  CategoryRequestDto,
} from './catalog-access.dto';

/** Documents that prove a seller may sell a brand (uploaded through POST /seller/kyc/documents with brandId). */
export const BRAND_PROOF_TYPES: DocumentType[] = [
  DocumentType.TRADEMARK_CERTIFICATE,
  DocumentType.BRAND_AUTHORIZATION,
];

/** A brand as one seller sees it: its access request, whether it may sell it, and its proof documents. */
export type SellerBrandView = Brand & {
  isOwnBrand: boolean;
  access: SellerBrand | null;
  canSell: boolean;
  proofDocuments: unknown[];
};

/** An article type the seller may create products in. */
export type AllowedCategory = Category & {
  breadcrumb: string;
  approvedViaCategoryId: string;
};

const brandViewInclude = (sellerId: string) =>
  ({
    sellerBrands: { where: { sellerId } },
    documents: {
      where: {
        sellerId,
        isCurrent: true,
        documentType: { in: BRAND_PROOF_TYPES },
      },
      orderBy: { createdAt: 'desc' },
    },
  }) satisfies Prisma.BrandInclude;

type BrandWithAccess = Prisma.BrandGetPayload<{
  include: ReturnType<typeof brandViewInclude>;
}>;

/** Approved and not past its valid-until date (inclusive, Indian date). */
export function accessIsCurrent(
  access: Pick<SellerBrand, 'approvalStatus' | 'validUntil'> | null,
  today: Date = istToday(),
): boolean {
  return (
    access?.approvalStatus === ApprovalStatus.APPROVED &&
    (!access.validUntil || access.validUntil >= today)
  );
}

/**
 * Which brands and categories a seller may sell in, and the requests that change it.
 * Other catalog modules (products, size charts, listings) call the assert* methods.
 */
@Injectable()
export class CatalogAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kycFiles: KycFileStorageService,
  ) {}

  // ------------------------------------------------------------------ brands

  /** Every active brand (plus the seller's own private labels) with this seller's access. */
  async listBrands(sellerId: string, query: BrandListQueryDto) {
    const and: Prisma.BrandWhereInput[] = [
      { isActive: true },
      {
        OR: [
          { ownerSellerId: null },
          { ownerSellerId: sellerId },
          { sellerBrands: { some: { sellerId } } },
        ],
      },
    ];
    if (query.q) and.push({ name: { contains: query.q, mode: 'insensitive' } });
    if (query.access === 'OWN') and.push({ ownerSellerId: sellerId });
    else if (query.access === 'NONE')
      and.push(
        { ownerSellerId: null },
        { sellerBrands: { none: { sellerId } } },
      );
    else if (query.access)
      and.push({
        sellerBrands: {
          some: { sellerId, approvalStatus: query.access as ApprovalStatus },
        },
      });

    const { data, meta } = await paginate<BrandWithAccess>(
      this.prisma.brand,
      {
        where: { AND: and },
        include: brandViewInclude(sellerId),
        orderBy: [{ name: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 50 },
    );
    const today = istToday();
    return { data: data.map((b) => this.toView(sellerId, b, today)), meta };
  }

  /**
   * Ask to sell a brand. Proof (trademark certificate or authorisation letter) must already be
   * uploaded with POST /seller/kyc/documents and this brandId. A rejected or expired request can be
   * sent again.
   */
  async requestBrandAccess(
    actor: SellerActor,
    brandId: string,
  ): Promise<MessageResult<SellerBrandView>> {
    const { sellerId } = actor;
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, isActive: true },
      include: brandViewInclude(sellerId),
    });
    if (!brand) throw new AppError('BRAND_NOT_FOUND');
    if (brand.ownerSellerId === sellerId) throw new AppError('BRAND_IS_YOURS');
    if (brand.ownerSellerId) throw new AppError('BRAND_OF_ANOTHER_SELLER');

    const existing = brand.sellerBrands[0] ?? null;
    if (accessIsCurrent(existing))
      throw new AppError('BRAND_ACCESS_ALREADY_APPROVED', {
        params: { brand: brand.name },
      });
    if (existing?.approvalStatus === ApprovalStatus.PENDING)
      throw new AppError('BRAND_ACCESS_ALREADY_REQUESTED', {
        params: { brand: brand.name },
      });

    const proof = brand.documents.find(
      (d) => d.verificationStatus !== VerificationStatus.REJECTED,
    );
    if (!proof)
      throw new AppError('BRAND_PROOF_REQUIRED', {
        params: { brand: brand.name },
      });

    const reset = {
      approvalStatus: ApprovalStatus.PENDING,
      validUntil: null,
      decidedById: null,
      decidedAt: null,
      decisionReason: null,
    };
    await this.prisma.sellerBrand.upsert({
      where: { sellerId_brandId: { sellerId, brandId } },
      create: { sellerId, brandId, ...reset },
      update: reset,
    });

    const fresh = await this.prisma.brand.findUniqueOrThrow({
      where: { id: brandId },
      include: brandViewInclude(sellerId),
    });
    return {
      message: successText('BRAND_ACCESS_REQUESTED', { brand: brand.name }),
      data: this.toView(sellerId, fresh, istToday()),
    };
  }

  /** The brand, if this seller may sell it now (own brand, or approved access that has not expired). */
  async assertBrandSellable(
    sellerId: string,
    brandId: string,
    field = 'brandId',
  ): Promise<Brand> {
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, isActive: true },
      include: { sellerBrands: { where: { sellerId } } },
    });
    if (!brand) throw new AppError('BRAND_NOT_FOUND', { field });
    if (brand.ownerSellerId === sellerId) return brand;

    const access = brand.sellerBrands[0] ?? null;
    if (access?.approvalStatus !== ApprovalStatus.APPROVED)
      throw new AppError('BRAND_NOT_APPROVED', {
        params: { brand: brand.name },
        field,
      });
    if (!accessIsCurrent(access))
      throw new AppError('BRAND_ACCESS_EXPIRED', {
        params: { brand: brand.name, date: displayDate(access.validUntil!) },
        field,
      });
    return brand;
  }

  /** Ids of every brand this seller may sell now. */
  async sellableBrandIds(sellerId: string): Promise<Set<string>> {
    const today = istToday();
    const [owned, approved] = await Promise.all([
      this.prisma.brand.findMany({
        where: { ownerSellerId: sellerId, isActive: true },
        select: { id: true },
      }),
      this.prisma.sellerBrand.findMany({
        where: {
          sellerId,
          approvalStatus: ApprovalStatus.APPROVED,
          OR: [{ validUntil: null }, { validUntil: { gte: today } }],
          brand: { isActive: true },
        },
        select: { brandId: true },
      }),
    ]);
    return new Set([
      ...owned.map((b) => b.id),
      ...approved.map((a) => a.brandId),
    ]);
  }

  // ---------------------------------------------------------- brand requests

  listBrandRequests(sellerId: string) {
    return this.prisma.brandRequest.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createBrandRequest(actor: SellerActor, dto: BrandRequestDto) {
    const { sellerId } = actor;
    const name = cleanName(dto.proposedBrandName);
    const slug = slugify(name);

    const existing = await this.prisma.brand.findFirst({
      where: {
        OR: [{ slug }, { name: { equals: name, mode: 'insensitive' } }],
      },
    });
    if (existing) {
      if (existing.ownerSellerId && existing.ownerSellerId !== sellerId)
        throw new AppError('BRAND_OF_ANOTHER_SELLER', {
          field: 'proposedBrandName',
        });
      throw new AppError('BRAND_ALREADY_EXISTS', {
        params: { brand: existing.name },
        field: 'proposedBrandName',
        details: { brandId: existing.id },
      });
    }

    const pending = await this.prisma.brandRequest.findFirst({
      where: {
        sellerId,
        requestStatus: ApprovalStatus.PENDING,
        proposedBrandName: { equals: name, mode: 'insensitive' },
      },
    });
    if (pending)
      throw new AppError('BRAND_REQUEST_PENDING', {
        params: { brand: pending.proposedBrandName },
        field: 'proposedBrandName',
      });

    // Only a file this seller uploaded to its own private KYC folder.
    const evidence = dto.evidenceKey
      ? await this.kycFiles.inspectOwnedKycFile(sellerId, dto.evidenceKey)
      : null;

    const row = await this.prisma.brandRequest.create({
      data: {
        sellerId,
        proposedBrandName: name,
        evidenceKey: evidence?.fileKey ?? null,
      },
    });
    return {
      message: successText('BRAND_REQUESTED', { brand: name }),
      data: row,
    };
  }

  // -------------------------------------------------------- category requests

  listCategoryRequests(sellerId: string) {
    return this.prisma.categoryRequest.findMany({
      where: { sellerId },
      include: { parentCategory: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createCategoryRequest(actor: SellerActor, dto: CategoryRequestDto) {
    const { sellerId } = actor;
    const name = cleanName(dto.proposedName);

    if (dto.parentCategoryId) {
      const parent = await this.prisma.category.findFirst({
        where: { id: dto.parentCategoryId, isActive: true },
        select: { level: true },
      });
      if (!parent)
        throw new AppError('CATEGORY_NOT_FOUND', { field: 'parentCategoryId' });
      if (parent.level === CategoryLevel.ARTICLE_TYPE)
        throw new AppError('CATEGORY_PARENT_INVALID', {
          field: 'parentCategoryId',
        });
    }

    const pending = await this.prisma.categoryRequest.findFirst({
      where: {
        sellerId,
        requestStatus: ApprovalStatus.PENDING,
        parentCategoryId: dto.parentCategoryId ?? null,
        proposedName: { equals: name, mode: 'insensitive' },
      },
    });
    if (pending)
      throw new AppError('CATEGORY_REQUEST_PENDING', {
        params: { category: pending.proposedName },
        field: 'proposedName',
      });

    const row = await this.prisma.categoryRequest.create({
      data: {
        sellerId,
        proposedName: name,
        parentCategoryId: dto.parentCategoryId ?? null,
        rationale: dto.rationale ?? null,
      },
      include: { parentCategory: true },
    });
    return {
      message: successText('CATEGORY_REQUESTED', { category: name }),
      data: row,
    };
  }

  // ------------------------------------------------------ allowed categories

  /**
   * Article types under the seller's APPROVED seller_categories (approved at master or sub level,
   * so everything below counts). Only active categories whose whole parent chain is active.
   */
  async allowedArticleTypes(sellerId: string): Promise<AllowedCategory[]> {
    const [grants, categories] = await Promise.all([
      this.prisma.sellerCategory.findMany({
        where: { sellerId, approvalStatus: ApprovalStatus.APPROVED },
        select: { categoryId: true },
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
    ]);
    if (!grants.length) return [];

    const byId = new Map(categories.map((c) => [c.id, c]));
    const children = new Map<string, Category[]>();
    for (const c of categories) {
      if (c.parentId && byId.has(c.parentId))
        children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
    }
    /** Root-first names, or null when a parent is inactive (then the branch is hidden). */
    const breadcrumb = (c: Category): string[] | null => {
      const names: string[] = [];
      let node: Category | undefined = c;
      for (let depth = 0; node && depth < 6; depth++) {
        names.unshift(node.name);
        if (!node.parentId) return names;
        node = byId.get(node.parentId);
      }
      return null;
    };

    const result = new Map<string, AllowedCategory>();
    const visit = (node: Category, via: string, depth: number) => {
      if (depth > 5) return;
      if (node.level === CategoryLevel.ARTICLE_TYPE && !result.has(node.id)) {
        const crumbs = breadcrumb(node);
        if (crumbs)
          result.set(node.id, {
            ...node,
            breadcrumb: crumbs.join(' › '),
            approvedViaCategoryId: via,
          });
      }
      for (const child of children.get(node.id) ?? [])
        visit(child, via, depth + 1);
    };
    for (const g of grants) {
      const node = byId.get(g.categoryId);
      if (node) visit(node, g.categoryId, 0);
    }
    return [...result.values()].sort((a, b) =>
      a.breadcrumb.localeCompare(b.breadcrumb),
    );
  }

  async allowedArticleTypeIds(sellerId: string): Promise<Set<string>> {
    return new Set((await this.allowedArticleTypes(sellerId)).map((c) => c.id));
  }

  /** The article type, if this seller may create products / size charts / listings in it. */
  async assertCategorySellable(
    sellerId: string,
    categoryId: string,
    field = 'categoryId',
  ): Promise<Category> {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, isActive: true },
    });
    if (!category) throw new AppError('CATEGORY_NOT_FOUND', { field });
    if (category.level !== CategoryLevel.ARTICLE_TYPE)
      throw new AppError('CATEGORY_NOT_ARTICLE_TYPE', { field });

    const chain = [category.id];
    let parentId = category.parentId;
    for (let depth = 0; parentId && depth < 5; depth++) {
      const parent = await this.prisma.category.findFirst({
        where: { id: parentId, isActive: true },
        select: { id: true, parentId: true },
      });
      if (!parent) throw new AppError('CATEGORY_NOT_FOUND', { field });
      chain.push(parent.id);
      parentId = parent.parentId;
    }

    const grant = await this.prisma.sellerCategory.findFirst({
      where: {
        sellerId,
        approvalStatus: ApprovalStatus.APPROVED,
        categoryId: { in: chain },
      },
      select: { id: true },
    });
    if (!grant)
      throw new AppError('CATEGORY_NOT_APPROVED', {
        params: { category: category.name },
        field,
      });
    return category;
  }

  // ----------------------------------------------------------------- helpers

  private toView(
    sellerId: string,
    brand: BrandWithAccess,
    today: Date,
  ): SellerBrandView {
    const { sellerBrands, documents, ...rest } = brand;
    const access = sellerBrands[0] ?? null;
    const isOwnBrand = brand.ownerSellerId === sellerId;
    return {
      ...rest,
      isOwnBrand,
      access,
      canSell: isOwnBrand || accessIsCurrent(access, today),
      proofDocuments: documents,
    };
  }
}
