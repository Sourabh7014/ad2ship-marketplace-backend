import { Injectable } from '@nestjs/common';
import { ApprovalStatus, Prisma, VerificationStatus } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { listToText } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import { cleanName, slugify } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import { BrandListQueryDto, CreateBrandDto, UpdateBrandDto } from './dto';

const sellerRef = {
  select: { id: true, displayName: true, legalName: true },
} as const;

const brandInclude = {
  ownerSeller: sellerRef,
  _count: {
    select: {
      products: { where: { deletedAt: null } },
      sellerBrands: { where: { approvalStatus: ApprovalStatus.APPROVED } },
    },
  },
} satisfies Prisma.BrandInclude;

export type AdminBrandRow = Prisma.BrandGetPayload<{
  include: typeof brandInclude;
}>;

const SLUG_MAX = 170;

/**
 * Brand master (permission catalog.taxonomy.manage). Marketplace brands can be sold by any seller
 * with approved access (seller_brands); a private label (owner_seller_id) only by its owner.
 * Brand access requests are decided in ../catalog.
 */
@Injectable()
export class AdminBrandsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  list(query: BrandListQueryDto) {
    const where: Prisma.BrandWhereInput = {
      isActive:
        query.status === 'ACTIVE'
          ? true
          : query.status === 'INACTIVE'
            ? false
            : undefined,
    };
    if (query.ownerSellerId) where.ownerSellerId = query.ownerSellerId;
    else if (query.type === 'PRIVATE_LABEL')
      where.ownerSellerId = { not: null };
    else if (query.type === 'MARKETPLACE') where.ownerSellerId = null;
    if (query.q)
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { slug: { contains: query.q.toLowerCase() } },
      ];
    return paginate<AdminBrandRow>(
      this.prisma.brand,
      {
        where,
        include: brandInclude,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      },
      { page: query.page, per_page: query.limit ?? 20 },
    );
  }

  /** The brand with every seller's access to it (newest decision first). */
  async detail(id: string) {
    const brand = await this.prisma.brand.findUnique({
      where: { id },
      include: {
        ...brandInclude,
        sellerBrands: {
          include: { seller: sellerRef },
          orderBy: [{ updatedAt: 'desc' }],
          take: 200,
        },
      },
    });
    if (!brand) throw new AppError('BRAND_NOT_FOUND');
    return brand;
  }

  async create(admin: AdminContext, dto: CreateBrandDto) {
    const name = cleanName(dto.name);
    await this.assertNameFree(name);
    const slug = dto.slug
      ? await this.givenSlug(dto.slug)
      : await this.autoSlug(name);
    if (dto.ownerSellerId) await this.assertSeller(dto.ownerSellerId);

    const brand = await this.prisma.$transaction(async (tx) => {
      const row = await tx.brand.create({
        data: {
          name,
          slug,
          description: dto.description?.trim() || null,
          ownerSellerId: dto.ownerSellerId ?? null,
          verificationStatus: VerificationStatus.VERIFIED,
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'BRAND_CREATED',
          entityType: 'brand',
          entityId: row.id,
          changes: { name, slug, ownerSellerId: row.ownerSellerId },
        },
        tx,
      );
      return row;
    });
    return this.detail(brand.id);
  }

  async update(admin: AdminContext, id: string, dto: UpdateBrandDto) {
    const brand = await this.prisma.brand.findUnique({ where: { id } });
    if (!brand) throw new AppError('BRAND_NOT_FOUND');

    const data: Prisma.BrandUncheckedUpdateInput = {};
    if (dto.name !== undefined) {
      const name = cleanName(dto.name);
      if (name.toLowerCase() !== brand.name.toLowerCase())
        await this.assertNameFree(name, id);
      data.name = name;
    }
    if (dto.slug !== undefined) {
      const slug = slugify(dto.slug, SLUG_MAX);
      if (slug !== brand.slug) data.slug = await this.givenSlug(dto.slug, id);
    }
    if (dto.description !== undefined)
      data.description = dto.description?.trim() || null;
    if (dto.status !== undefined) data.isActive = dto.status === 'ACTIVE';
    if (
      dto.ownerSellerId !== undefined &&
      dto.ownerSellerId !== brand.ownerSellerId
    ) {
      if (dto.ownerSellerId) {
        await this.assertSeller(dto.ownerSellerId);
        const others = await this.prisma.sellerBrand.count({
          where: {
            brandId: id,
            approvalStatus: ApprovalStatus.APPROVED,
            sellerId: { not: dto.ownerSellerId },
          },
        });
        if (others)
          throw new AppError('BRAND_HAS_OTHER_SELLERS', {
            params: { brand: brand.name },
            field: 'ownerSellerId',
          });
      }
      data.ownerSellerId = dto.ownerSellerId;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.brand.update({ where: { id }, data });
      await this.audit.record(
        admin,
        {
          action: 'BRAND_UPDATED',
          entityType: 'brand',
          entityId: id,
          changes: data as Record<string, unknown>,
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Only a brand nothing points at; otherwise turn it off. */
  async remove(admin: AdminContext, id: string) {
    const brand = await this.prisma.brand.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            products: true,
            sellerBrands: true,
            sizeCharts: true,
            documents: true,
            commissionRules: true,
            couponTargets: true,
          },
        },
      },
    });
    if (!brand) throw new AppError('BRAND_NOT_FOUND');
    const c = brand._count;
    const uses = [
      [c.products, 'products'],
      [c.sellerBrands, 'seller access requests'],
      [c.sizeCharts, 'size charts'],
      [c.documents, 'seller documents'],
      [c.commissionRules, 'commission rules'],
      [c.couponTargets, 'coupons'],
    ]
      .filter(([n]) => Number(n) > 0)
      .map(([n, what]) => `${n} ${what}`);
    if (uses.length)
      throw new AppError('BRAND_IN_USE', {
        params: { brand: brand.name, items: listToText(uses) },
        details: c,
      });

    await this.prisma.$transaction(async (tx) => {
      await tx.brand.delete({ where: { id } });
      await this.audit.record(
        admin,
        {
          action: 'BRAND_DELETED',
          entityType: 'brand',
          entityId: id,
          changes: { name: brand.name, slug: brand.slug },
        },
        tx,
      );
    });
    return { id };
  }

  // ----------------------------------------------------------------- helpers

  private async assertNameFree(name: string, exceptId?: string) {
    const taken = await this.prisma.brand.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (taken)
      throw new AppError('BRAND_NAME_EXISTS', {
        params: { brand: taken.name },
        field: 'name',
        details: { brandId: taken.id },
      });
  }

  private async givenSlug(text: string, exceptId?: string) {
    const slug = slugify(text, SLUG_MAX);
    if (!slug) throw new AppError('SLUG_INVALID', { field: 'slug' });
    const taken = await this.prisma.brand.findUnique({ where: { slug } });
    if (taken && taken.id !== exceptId)
      throw new AppError('BRAND_SLUG_TAKEN', {
        params: { slug },
        field: 'slug',
      });
    return slug;
  }

  /** From the name; a short random suffix when another brand already has it ("lakme" / "lakmé"). */
  private async autoSlug(name: string) {
    const base = slugify(name, SLUG_MAX - 5) || 'brand';
    if (!(await this.prisma.brand.findUnique({ where: { slug: base } })))
      return base;
    return `${base}-${randomBytes(2).toString('hex')}`;
  }

  private async assertSeller(sellerId: string) {
    const seller = await this.prisma.seller.findFirst({
      where: { id: sellerId, deletedAt: null },
      select: { id: true },
    });
    if (!seller)
      throw new AppError('SELLER_NOT_FOUND', { field: 'ownerSellerId' });
  }
}
