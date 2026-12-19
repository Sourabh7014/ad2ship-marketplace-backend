import { Injectable } from '@nestjs/common';
import {
  CommissionScope,
  DeliveryType,
  Prisma,
  StatutoryRateCode,
} from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { STATUTORY_RATE_LABEL } from '@/common/messages/labels';
import { paginate } from '@/common/utils/paginate';
import {
  displayDate,
  istToday,
  toPaise,
} from '@/modules/seller/products/catalog-rules';
import { isSameDayOn } from '@/modules/user/shopping/delivery';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import { istDayStart, paiseToAmount } from '../orders/order-rules';
import {
  CommissionPreviewQueryDto,
  CommissionRuleQueryDto,
  CreateCommissionRuleDto,
  CreateStatutoryRateDto,
  CreateTaxRuleDto,
  EndRuleDto,
  StatutoryRateQueryDto,
  TaxPreviewQueryDto,
  TaxRuleQueryDto,
  UpdateCommissionRuleDto,
} from './dto';
import {
  SCOPE_TARGET,
  addDays,
  commissionPaise,
  dateOnly,
  dateRangesOverlap,
  periodsOverlap,
  pickCommissionRule,
  pickTaxRule,
  priceRangesOverlap,
} from './settings-rules';

const HSN_PREFIX_REGEX = /^[0-9]{2,8}$/;

const ruleInclude = {
  category: { select: { id: true, name: true, path: true } },
  brand: { select: { id: true, name: true } },
  seller: { select: { id: true, displayName: true, legalName: true } },
} satisfies Prisma.CommissionRuleInclude;

export type CommissionRuleRow = Prisma.CommissionRuleGetPayload<{
  include: typeof ruleInclude;
}>;

/** "2027-04-01" → the start of that day in India; a full date-time is taken as it is. */
const instant = (value: string) =>
  value.length <= 10 ? istDayStart(value) : new Date(value);

const sentFields = (dto: object) =>
  Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));

/**
 * Platform settings (permission settings.manage): commission rules, GST rates by HSN and price
 * slab, and the GST TCS / TDS 194-O rates. Every table keeps its history with effective dates —
 * a rule that has started is never edited, it is ended and replaced, so past orders can always be
 * explained. Rule matching lives in ./settings-rules.ts.
 */
@Injectable()
export class AdminSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  // ------------------------------------------------------- commission rules

  listCommissionRules(query: CommissionRuleQueryDto) {
    const now = new Date();
    const where: Prisma.CommissionRuleWhereInput = {
      scope: query.scope,
      sellerId: query.sellerId,
      brandId: query.brandId,
      categoryId: query.categoryId,
    };
    if (query.state === 'ACTIVE')
      Object.assign(where, {
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      });
    else if (query.state === 'UPCOMING') where.effectiveFrom = { gt: now };
    else if (query.state === 'ENDED') where.effectiveTo = { lte: now };
    return paginate<CommissionRuleRow>(
      this.prisma.commissionRule,
      {
        where,
        include: ruleInclude,
        orderBy: [
          { scope: 'asc' },
          { priority: 'desc' },
          { effectiveFrom: 'desc' },
        ],
      },
      { page: query.page, per_page: query.limit ?? 50 },
    );
  }

  async createCommissionRule(
    admin: AdminContext,
    dto: CreateCommissionRuleDto,
  ) {
    const target = await this.ruleTarget(dto);
    const from = dto.effectiveFrom ? instant(dto.effectiveFrom) : new Date();
    const to = dto.effectiveTo ? instant(dto.effectiveTo) : null;
    const candidate = {
      scope: dto.scope,
      ...target,
      minSellingPrice: dto.minSellingPrice ?? null,
      maxSellingPrice: dto.maxSellingPrice ?? null,
      priority: dto.priority ?? 0,
      effectiveFrom: from,
      effectiveTo: to,
    };
    await this.assertRuleValid(candidate);

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.commissionRule.create({
        data: {
          ...candidate,
          commissionPercent: dto.commissionPercent,
          fixedFee: dto.fixedFee ?? 0,
          createdById: admin.userId,
        },
        include: ruleInclude,
      });
      await this.audit.record(
        admin,
        {
          action: 'COMMISSION_RULE_CREATED',
          entityType: 'commission_rule',
          entityId: row.id,
          changes: sentFields(dto),
        },
        tx,
      );
      return row;
    });
  }

  async updateCommissionRule(
    admin: AdminContext,
    id: string,
    dto: UpdateCommissionRuleDto,
  ) {
    const rule = await this.findCommissionRule(id);
    if (rule.effectiveFrom <= new Date())
      throw new AppError('RULE_ALREADY_STARTED');

    const next = {
      scope: rule.scope,
      categoryId: rule.categoryId,
      brandId: rule.brandId,
      sellerId: rule.sellerId,
      minSellingPrice:
        dto.minSellingPrice !== undefined
          ? dto.minSellingPrice
          : rule.minSellingPrice,
      maxSellingPrice:
        dto.maxSellingPrice !== undefined
          ? dto.maxSellingPrice
          : rule.maxSellingPrice,
      priority: dto.priority ?? rule.priority,
      effectiveFrom: dto.effectiveFrom
        ? instant(dto.effectiveFrom)
        : rule.effectiveFrom,
      effectiveTo:
        dto.effectiveTo === undefined
          ? rule.effectiveTo
          : dto.effectiveTo
            ? instant(dto.effectiveTo)
            : null,
    };
    await this.assertRuleValid(next, id);

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.commissionRule.update({
        where: { id },
        data: {
          minSellingPrice: next.minSellingPrice,
          maxSellingPrice: next.maxSellingPrice,
          priority: next.priority,
          effectiveFrom: next.effectiveFrom,
          effectiveTo: next.effectiveTo,
          commissionPercent: dto.commissionPercent,
          fixedFee: dto.fixedFee,
        },
        include: ruleInclude,
      });
      await this.audit.record(
        admin,
        {
          action: 'COMMISSION_RULE_UPDATED',
          entityType: 'commission_rule',
          entityId: id,
          changes: sentFields(dto),
        },
        tx,
      );
      return row;
    });
  }

  /** Stops a running rule (at `effectiveTo`, default now). A rule that has not started is deleted instead. */
  async endCommissionRule(admin: AdminContext, id: string, dto: EndRuleDto) {
    const rule = await this.findCommissionRule(id);
    const now = new Date();
    if (rule.effectiveTo && rule.effectiveTo <= now)
      throw new AppError('RULE_ALREADY_ENDED');
    const end = dto.effectiveTo ? instant(dto.effectiveTo) : now;
    if (end <= rule.effectiveFrom)
      throw new AppError('DATE_RANGE_INVALID', { field: 'effectiveTo' });

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.commissionRule.update({
        where: { id },
        data: { effectiveTo: end },
        include: ruleInclude,
      });
      await this.audit.record(
        admin,
        {
          action: 'COMMISSION_RULE_ENDED',
          entityType: 'commission_rule',
          entityId: id,
          changes: { effectiveTo: end },
        },
        tx,
      );
      return row;
    });
  }

  async deleteCommissionRule(admin: AdminContext, id: string) {
    const rule = await this.findCommissionRule(id);
    if (rule.effectiveFrom <= new Date())
      throw new AppError('RULE_ALREADY_STARTED');
    await this.prisma.$transaction(async (tx) => {
      await tx.commissionRule.delete({ where: { id } });
      await this.audit.record(
        admin,
        {
          action: 'COMMISSION_RULE_DELETED',
          entityType: 'commission_rule',
          entityId: id,
          changes: {
            scope: rule.scope,
            commissionPercent: rule.commissionPercent,
          },
        },
        tx,
      );
    });
    return { id };
  }

  /** Which rule a sale would use, and the commission on it. */
  async previewCommission(query: CommissionPreviewQueryDto) {
    const at = query.at ? instant(query.at) : new Date();
    const categoryChain = query.categoryId
      ? await this.categoryChain(query.categoryId)
      : [];
    const rules = await this.prisma.commissionRule.findMany({
      where: {
        effectiveFrom: { lte: at },
        AND: [
          { OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }] },
          {
            OR: [
              { scope: CommissionScope.DEFAULT },
              ...(categoryChain.length
                ? [
                    {
                      scope: CommissionScope.CATEGORY,
                      categoryId: { in: categoryChain },
                    },
                  ]
                : []),
              ...(query.brandId
                ? [{ scope: CommissionScope.BRAND, brandId: query.brandId }]
                : []),
              ...(query.sellerId
                ? [{ scope: CommissionScope.SELLER, sellerId: query.sellerId }]
                : []),
            ],
          },
        ],
      },
      include: ruleInclude,
    });
    const rule = pickCommissionRule(rules, {
      sellerId: query.sellerId,
      brandId: query.brandId,
      categoryChain,
      sellingPrice: query.sellingPrice,
      at,
    });
    return {
      sellingPrice: paiseToAmount(toPaise(query.sellingPrice)),
      at,
      rule,
      commission: rule
        ? paiseToAmount(commissionPaise(rule, query.sellingPrice))
        : null,
    };
  }

  // --------------------------------------------------------------- GST rules

  listTaxRules(query: TaxRuleQueryDto) {
    return paginate(
      this.prisma.taxRule,
      {
        where: query.hsnPrefix
          ? { hsnPrefix: { startsWith: query.hsnPrefix.trim() } }
          : {},
        orderBy: [
          { hsnPrefix: 'asc' },
          { effectiveFrom: 'desc' },
          { minUnitPrice: 'asc' },
        ],
      },
      { page: query.page, per_page: query.limit ?? 50 },
    );
  }

  async createTaxRule(admin: AdminContext, dto: CreateTaxRuleDto) {
    const hsnPrefix = dto.hsnPrefix.trim();
    if (!HSN_PREFIX_REGEX.test(hsnPrefix))
      throw new AppError('HSN_PREFIX_INVALID', { field: 'hsnPrefix' });
    this.assertPriceRange(dto.minUnitPrice, dto.maxUnitPrice, 'maxUnitPrice');
    const from = dateOnly(dto.effectiveFrom);
    const to = dto.effectiveTo ? dateOnly(dto.effectiveTo) : null;
    if (to && to < from)
      throw new AppError('DATE_RANGE_INVALID', { field: 'effectiveTo' });

    const same = await this.prisma.taxRule.findMany({ where: { hsnPrefix } });
    const clash = same.find(
      (r) =>
        priceRangesOverlap(
          { min: r.minUnitPrice, max: r.maxUnitPrice },
          { min: dto.minUnitPrice ?? null, max: dto.maxUnitPrice ?? null },
        ) &&
        dateRangesOverlap(
          { from: r.effectiveFrom, to: r.effectiveTo },
          { from, to },
        ),
    );
    if (clash)
      throw new AppError('TAX_RULE_OVERLAP', {
        params: { hsn: hsnPrefix },
        details: { ruleId: clash.id },
      });

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.taxRule.create({
        data: {
          hsnPrefix,
          minUnitPrice: dto.minUnitPrice ?? null,
          maxUnitPrice: dto.maxUnitPrice ?? null,
          gstRatePercent: dto.gstRatePercent,
          effectiveFrom: from,
          effectiveTo: to,
          note: dto.note?.trim() || null,
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'TAX_RULE_CREATED',
          entityType: 'tax_rule',
          entityId: row.id,
          changes: sentFields(dto),
        },
        tx,
      );
      return row;
    });
  }

  /** Last day it applies (default today). */
  async endTaxRule(admin: AdminContext, id: string, dto: EndRuleDto) {
    const rule = await this.prisma.taxRule.findUnique({ where: { id } });
    if (!rule) throw new AppError('TAX_RULE_NOT_FOUND');
    const today = istToday();
    if (rule.effectiveTo && rule.effectiveTo < today)
      throw new AppError('RULE_ALREADY_ENDED');
    const end = dto.effectiveTo ? dateOnly(dto.effectiveTo) : today;
    if (end < rule.effectiveFrom)
      throw new AppError('DATE_RANGE_INVALID', { field: 'effectiveTo' });
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.taxRule.update({
        where: { id },
        data: { effectiveTo: end },
      });
      await this.audit.record(
        admin,
        {
          action: 'TAX_RULE_ENDED',
          entityType: 'tax_rule',
          entityId: id,
          changes: { effectiveTo: end },
        },
        tx,
      );
      return row;
    });
  }

  async deleteTaxRule(admin: AdminContext, id: string) {
    const rule = await this.prisma.taxRule.findUnique({ where: { id } });
    if (!rule) throw new AppError('TAX_RULE_NOT_FOUND');
    if (rule.effectiveFrom <= istToday())
      throw new AppError('RULE_ALREADY_STARTED');
    await this.prisma.$transaction(async (tx) => {
      await tx.taxRule.delete({ where: { id } });
      await this.audit.record(
        admin,
        {
          action: 'TAX_RULE_DELETED',
          entityType: 'tax_rule',
          entityId: id,
          changes: {
            hsnPrefix: rule.hsnPrefix,
            gstRatePercent: rule.gstRatePercent,
          },
        },
        tx,
      );
    });
    return { id };
  }

  /** The GST rate an HSN code and unit price get on a day. */
  async previewTax(query: TaxPreviewQueryDto) {
    const hsn = query.hsnCode.trim();
    const day = query.on ? dateOnly(query.on) : istToday();
    const prefixes = Array.from({ length: hsn.length - 1 }, (_, i) =>
      hsn.slice(0, i + 2),
    );
    const rules = await this.prisma.taxRule.findMany({
      where: { hsnPrefix: { in: prefixes } },
    });
    const rule = pickTaxRule(rules, hsn, query.unitPrice, day);
    return {
      hsnCode: hsn,
      unitPrice: paiseToAmount(toPaise(query.unitPrice)),
      on: day,
      rule,
      gstRatePercent: rule ? rule.gstRatePercent : null,
    };
  }

  // --------------------------------------------------------- TCS / TDS rates

  listStatutoryRates(query: StatutoryRateQueryDto) {
    return this.prisma.statutoryRate.findMany({
      where: { code: query.code },
      orderBy: [{ code: 'asc' }, { effectiveFrom: 'desc' }],
    });
  }

  /** The previous open rate of the same code ends the day before the new one starts. */
  async createStatutoryRate(admin: AdminContext, dto: CreateStatutoryRateDto) {
    const from = dateOnly(dto.effectiveFrom);
    const latest = await this.prisma.statutoryRate.findFirst({
      where: { code: dto.code },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (latest && from <= latest.effectiveFrom)
      throw new AppError('STATUTORY_RATE_NOT_LATEST', {
        params: {
          rate: STATUTORY_RATE_LABEL[dto.code],
          date: displayDate(latest.effectiveFrom),
        },
        field: 'effectiveFrom',
      });

    return this.prisma.$transaction(async (tx) => {
      if (latest && (!latest.effectiveTo || latest.effectiveTo >= from))
        await tx.statutoryRate.update({
          where: { id: latest.id },
          data: { effectiveTo: addDays(from, -1) },
        });
      const row = await tx.statutoryRate.create({
        data: {
          code: dto.code,
          ratePercent: dto.ratePercent,
          effectiveFrom: from,
          note: dto.note?.trim() || null,
        },
      });
      await this.audit.record(
        admin,
        {
          action: 'STATUTORY_RATE_CREATED',
          entityType: 'statutory_rate',
          entityId: row.id,
          changes: sentFields(dto),
        },
        tx,
      );
      return row;
    });
  }

  /** Only a rate that has not started; the rate before it runs on again. */
  async deleteStatutoryRate(admin: AdminContext, id: string) {
    const rate = await this.prisma.statutoryRate.findUnique({ where: { id } });
    if (!rate) throw new AppError('STATUTORY_RATE_NOT_FOUND');
    if (rate.effectiveFrom <= istToday())
      throw new AppError('RULE_ALREADY_STARTED');
    await this.prisma.$transaction(async (tx) => {
      await tx.statutoryRate.delete({ where: { id } });
      await tx.statutoryRate.updateMany({
        where: {
          code: rate.code as StatutoryRateCode,
          effectiveTo: addDays(rate.effectiveFrom, -1),
        },
        data: { effectiveTo: null },
      });
      await this.audit.record(
        admin,
        {
          action: 'STATUTORY_RATE_DELETED',
          entityType: 'statutory_rate',
          entityId: id,
          changes: { code: rate.code, ratePercent: rate.ratePercent },
        },
        tx,
      );
    });
    return { id };
  }

  // ------------------------------------------------------ same-day delivery

  async sameDayDelivery() {
    return { isEnabled: await isSameDayOn(this.prisma) };
  }

  /**
   * Hides same-day (quick) delivery from sellers and shoppers, or brings it back. Warehouse
   * approvals, pincodes, fees and limits are kept; orders already placed go on as promised.
   */
  async switchSameDayDelivery(admin: AdminContext, isEnabled: boolean) {
    const deliveryType = DeliveryType.SAME_DAY;
    await this.prisma.$transaction(async (tx) => {
      await tx.deliverySetting.upsert({
        where: { deliveryType },
        update: { isEnabled },
        create: { deliveryType, isEnabled },
      });
      await this.audit.record(
        admin,
        {
          action: 'SAME_DAY_DELIVERY_SWITCHED',
          entityType: 'delivery_settings',
          changes: { isEnabled },
        },
        tx,
      );
    });
    return { isEnabled };
  }

  // ----------------------------------------------------------------- helpers

  private async findCommissionRule(id: string) {
    const rule = await this.prisma.commissionRule.findUnique({ where: { id } });
    if (!rule) throw new AppError('COMMISSION_RULE_NOT_FOUND');
    return rule;
  }

  /** Exactly the id column of the scope, and it must exist. */
  private async ruleTarget(dto: CreateCommissionRuleDto) {
    const wanted = SCOPE_TARGET[dto.scope];
    const ids = {
      categoryId: dto.categoryId ?? null,
      brandId: dto.brandId ?? null,
      sellerId: dto.sellerId ?? null,
    };
    const label = {
      categoryId: 'category',
      brandId: 'brand',
      sellerId: 'seller',
    };
    for (const key of Object.keys(ids) as (keyof typeof ids)[]) {
      if (key !== wanted && ids[key])
        throw new AppError('COMMISSION_TARGET_NOT_ALLOWED', {
          params: {
            scope: wanted ? `one ${label[wanted]}` : 'all products',
            target: label[key],
          },
          field: key,
        });
    }
    if (!wanted) return ids;
    const id = ids[wanted];
    if (!id)
      throw new AppError('COMMISSION_TARGET_REQUIRED', {
        params: { target: label[wanted] },
        field: wanted,
      });
    const exists =
      wanted === 'categoryId'
        ? await this.prisma.category.findUnique({
            where: { id },
            select: { id: true },
          })
        : wanted === 'brandId'
          ? await this.prisma.brand.findUnique({
              where: { id },
              select: { id: true },
            })
          : await this.prisma.seller.findFirst({
              where: { id, deletedAt: null },
              select: { id: true },
            });
    if (!exists)
      throw new AppError(
        wanted === 'categoryId'
          ? 'CATEGORY_NOT_FOUND'
          : wanted === 'brandId'
            ? 'BRAND_NOT_FOUND'
            : 'SELLER_NOT_FOUND',
        { field: wanted },
      );
    return ids;
  }

  /**
   * Price and date ranges make sense, and no other rule of the same target and priority covers
   * an overlapping price range and period (the winner would be ambiguous).
   */
  private async assertRuleValid(
    rule: {
      scope: CommissionScope;
      categoryId: string | null;
      brandId: string | null;
      sellerId: string | null;
      minSellingPrice: Prisma.Decimal | number | null;
      maxSellingPrice: Prisma.Decimal | number | null;
      priority: number;
      effectiveFrom: Date;
      effectiveTo: Date | null;
    },
    exceptId?: string,
  ) {
    this.assertPriceRange(
      rule.minSellingPrice,
      rule.maxSellingPrice,
      'maxSellingPrice',
    );
    if (rule.effectiveTo && rule.effectiveTo <= rule.effectiveFrom)
      throw new AppError('DATE_RANGE_INVALID', { field: 'effectiveTo' });
    const siblings = await this.prisma.commissionRule.findMany({
      where: {
        scope: rule.scope,
        categoryId: rule.categoryId,
        brandId: rule.brandId,
        sellerId: rule.sellerId,
        priority: rule.priority,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    const clash = siblings.find(
      (s) =>
        priceRangesOverlap(
          { min: s.minSellingPrice, max: s.maxSellingPrice },
          { min: rule.minSellingPrice, max: rule.maxSellingPrice },
        ) &&
        periodsOverlap(
          { from: s.effectiveFrom, to: s.effectiveTo },
          { from: rule.effectiveFrom, to: rule.effectiveTo },
        ),
    );
    if (clash)
      throw new AppError('COMMISSION_RULE_OVERLAP', {
        details: { ruleId: clash.id },
      });
  }

  private assertPriceRange(
    min: Prisma.Decimal | number | null | undefined,
    max: Prisma.Decimal | number | null | undefined,
    field: string,
  ) {
    if (min != null && max != null && toPaise(min) > toPaise(max))
      throw new AppError('PRICE_RANGE_INVALID', { field });
  }

  /** The category and its parents, the category first. */
  private async categoryChain(categoryId: string): Promise<string[]> {
    const chain: string[] = [];
    let next: string | null = categoryId;
    for (let depth = 0; next && depth < 5; depth++) {
      const row: { id: string; parentId: string | null } | null =
        await this.prisma.category.findUnique({
          where: { id: next },
          select: { id: true, parentId: true },
        });
      if (!row) {
        if (depth === 0)
          throw new AppError('CATEGORY_NOT_FOUND', { field: 'categoryId' });
        break;
      }
      chain.push(row.id);
      next = row.parentId;
    }
    return chain;
  }
}
