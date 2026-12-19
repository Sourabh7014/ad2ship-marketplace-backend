import { Injectable } from '@nestjs/common';
import {
  CheckoutPricingRule,
  DeliveryType,
  FunderType,
  Prisma,
} from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { paginate } from '@/common/utils/paginate';
import { PrismaService } from '@/database/prisma.service';
import { CheckoutConfigService } from '@/modules/checkout/checkout-config.service';
import { allocate } from '@/modules/checkout/money';
import {
  codProblem,
  deliveryFeeOf,
  priceCheckout,
} from '@/modules/checkout/pricing';
import { toPaise } from '@/modules/seller/products/catalog-rules';
import type { AdminContext } from '../admin-access';
import { AdminAuditService } from '../audit/admin-audit.service';
import { istDayStart } from '../orders/order-rules';
import { periodsOverlap } from '../settings/settings-rules';
import {
  CheckoutRulePreviewDto,
  CheckoutRuleQueryDto,
  CreateCheckoutRuleDto,
  EndCheckoutRuleDto,
  UpdateCheckoutRuleDto,
} from './dto';

/** "2027-04-01" → the start of that day in India; a full date-time is taken as it is. */
const instant = (value: string) =>
  value.length <= 10 ? istDayStart(value) : new Date(value);

const sent = (dto: object) =>
  Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));

/** Called off before it started: it never applied and collides with nothing. */
const isEmpty = (r: { effectiveFrom: Date; effectiveTo: Date | null }) =>
  !!r.effectiveTo && r.effectiveTo <= r.effectiveFrom;

/** The database's own check, for two admins who save at the same moment. */
const isOverlap = (error: unknown) =>
  error instanceof Error && /exclusion constraint/.test(error.message);

/**
 * Checkout pricing rules: one applies at a time. Like commission rules, a rule that has started
 * is never edited: it is ended and replaced, so every order can be explained later.
 */
@Injectable()
export class CheckoutRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly config: CheckoutConfigService,
  ) {}

  list(query: CheckoutRuleQueryDto) {
    const now = new Date();
    const open = [{ effectiveTo: null }, { effectiveTo: { gt: now } }];
    // A rule that was called off before it started has ended, whatever its dates say.
    const start = this.prisma.checkoutPricingRule.fields.effectiveFrom;
    const where: Prisma.CheckoutPricingRuleWhereInput =
      query.state === 'ACTIVE'
        ? { effectiveFrom: { lte: now }, OR: open }
        : query.state === 'UPCOMING'
          ? {
              effectiveFrom: { gt: now },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }],
            }
          : query.state === 'ENDED'
            ? {
                OR: [
                  { effectiveTo: { lte: now } },
                  { effectiveTo: { lte: start } },
                ],
              }
            : {};
    return paginate<CheckoutPricingRule>(
      this.prisma.checkoutPricingRule,
      { where, orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }] },
      { page: query.page, per_page: query.limit ?? 50 },
    );
  }

  async create(admin: AdminContext, dto: CreateCheckoutRuleDto) {
    const { effectiveFrom, effectiveTo, ...fields } = dto;
    const period = {
      effectiveFrom: effectiveFrom ? instant(effectiveFrom) : new Date(),
      effectiveTo: effectiveTo ? instant(effectiveTo) : null,
    };
    await this.assertValid({ ...fields, ...period });
    return this.save(admin, 'CHECKOUT_RULE_CREATED', sent(dto), (tx) =>
      tx.checkoutPricingRule.create({
        data: { ...fields, ...period, createdById: admin.userId },
      }),
    );
  }

  async update(admin: AdminContext, id: string, dto: UpdateCheckoutRuleDto) {
    const rule = await this.find(id);
    if (rule.effectiveFrom <= new Date())
      throw new AppError('RULE_ALREADY_STARTED');
    const { effectiveFrom, effectiveTo, ...fields } = dto;
    const period = {
      effectiveFrom: effectiveFrom
        ? instant(effectiveFrom)
        : rule.effectiveFrom,
      effectiveTo:
        effectiveTo === undefined
          ? rule.effectiveTo
          : effectiveTo && instant(effectiveTo),
    };
    await this.assertValid(
      {
        codMinOrderValue:
          fields.codMinOrderValue === undefined
            ? rule.codMinOrderValue
            : fields.codMinOrderValue,
        codMaxOrderValue:
          fields.codMaxOrderValue === undefined
            ? rule.codMaxOrderValue
            : fields.codMaxOrderValue,
        effectiveFrom: period.effectiveFrom,
        effectiveTo: period.effectiveTo || null,
      },
      id,
    );
    return this.save(admin, 'CHECKOUT_RULE_UPDATED', sent(dto), (tx) =>
      tx.checkoutPricingRule.update({
        where: { id },
        data: {
          ...fields,
          effectiveFrom: period.effectiveFrom,
          effectiveTo: period.effectiveTo || null,
        },
      }),
    );
  }

  /**
   * Stops a running rule at `effectiveTo` (default now). One that has not started is called off:
   * it stays in the list with an empty period and never applies.
   */
  async end(admin: AdminContext, id: string, dto: EndCheckoutRuleDto) {
    const rule = await this.find(id);
    const now = new Date();
    if (isEmpty(rule) || (rule.effectiveTo && rule.effectiveTo <= now))
      throw new AppError('RULE_ALREADY_ENDED');
    const started = rule.effectiveFrom <= now;
    const effectiveTo = dto.effectiveTo
      ? instant(dto.effectiveTo)
      : started
        ? now
        : rule.effectiveFrom;
    // Never into the past: orders were placed under this rule until now.
    if (effectiveTo < (started ? now : rule.effectiveFrom))
      throw new AppError('DATE_RANGE_INVALID', { field: 'effectiveTo' });
    if (effectiveTo > rule.effectiveFrom)
      await this.assertValid({ ...rule, effectiveTo }, id);
    return this.save(admin, 'CHECKOUT_RULE_ENDED', { effectiveTo }, (tx) =>
      tx.checkoutPricingRule.update({ where: { id }, data: { effectiveTo } }),
    );
  }

  /** What a rule charges for a made-up order, with today's delivery limits. Nothing is saved. */
  async preview(dto: CheckoutRulePreviewDto) {
    const at = dto.at ? instant(dto.at) : new Date();
    const rule = dto.ruleId
      ? await this.find(dto.ruleId)
      : await this.config.ruleAt(this.prisma, at);
    if (!rule) throw new AppError('CHECKOUT_RULE_NOT_FOUND');
    const { limits } = await this.config.load(this.prisma, [], at);

    const all = [
      {
        type: DeliveryType.STANDARD,
        field: 'standardItemsTotal',
        value: toPaise(dto.standardItemsTotal ?? 0),
      },
      {
        type: DeliveryType.SAME_DAY,
        field: 'sameDayItemsTotal',
        value: toPaise(dto.sameDayItemsTotal ?? 0),
      },
    ];
    const items = all.filter((i) => i.value > 0);
    const unpriced = items.find((i) => deliveryFeeOf(rule, i.type) === null);
    if (!items.length || unpriced)
      throw new AppError('CHECKOUT_INPUT_INVALID', {
        params: {
          detail: unpriced
            ? 'This rule has no fee for that delivery type.'
            : 'Enter the value of the items.',
        },
        field: unpriced?.field ?? 'standardItemsTotal',
      });

    const p = priceCheckout({
      units: items.map(({ type, value }, shipment) => ({
        shipment,
        deliveryType: type,
        quantity: 1,
        mrp: value,
        price: value,
        gstPercent: dto.gstPercent,
        sameState: dto.isSameState ?? true,
      })),
      rule,
      limits,
      coupon: dto.couponDiscount
        ? {
            parts: allocate(
              Math.min(
                toPaise(dto.couponDiscount),
                items.reduce((n, i) => n + i.value, 0),
              ),
              items.map((i) => i.value),
            ).map((amount) => [
              { type: dto.couponFundedBy ?? FunderType.PLATFORM, amount },
            ]),
            shipping: {},
          }
        : null,
      paymentMethod: dto.paymentMethod,
    });
    return {
      rule,
      charges: p.charges.map((c) => ({
        deliveryType: c.deliveryType,
        orderValue: c.orderValue / 100,
        fee: c.fee / 100,
        isFree: c.fee === 0,
        freeDeliveryAbove: c.freeAbove === null ? null : c.freeAbove / 100,
        minOrderValue: c.minimum === null ? null : c.minimum / 100,
        isBelowMinimum: c.belowMinimum,
      })),
      itemsTotal: p.itemsTotal / 100,
      couponDiscount: p.couponDiscount / 100,
      shippingFee: p.shippingFee / 100,
      codFee: p.codFee / 100,
      taxableValue: p.tax.taxable / 100,
      taxTotal: p.tax.gst / 100,
      grandTotal: p.grandTotal / 100,
      codProblem: codProblem(rule, p.grandTotal - p.codFee),
    };
  }

  // ----------------------------------------------------------------- helpers

  private async find(id: string) {
    const rule = await this.prisma.checkoutPricingRule.findUnique({
      where: { id },
    });
    if (!rule) throw new AppError('CHECKOUT_RULE_NOT_FOUND');
    return rule;
  }

  private async assertValid(
    rule: {
      codMinOrderValue?: Prisma.Decimal | number | null;
      codMaxOrderValue?: Prisma.Decimal | number | null;
      effectiveFrom: Date;
      effectiveTo: Date | null;
    },
    exceptId?: string,
  ) {
    const { codMinOrderValue: min, codMaxOrderValue: max } = rule;
    if (min != null && max != null && toPaise(min) > toPaise(max))
      throw new AppError('PRICE_RANGE_INVALID', { field: 'codMaxOrderValue' });
    if (isEmpty(rule))
      throw new AppError('DATE_RANGE_INVALID', { field: 'effectiveTo' });
    const others = await this.prisma.checkoutPricingRule.findMany({
      where: exceptId ? { id: { not: exceptId } } : {},
      select: { id: true, effectiveFrom: true, effectiveTo: true },
    });
    const clash = others.find(
      (o) =>
        !isEmpty(o) &&
        periodsOverlap(
          { from: o.effectiveFrom, to: o.effectiveTo },
          { from: rule.effectiveFrom, to: rule.effectiveTo },
        ),
    );
    if (clash)
      throw new AppError('CHECKOUT_RULE_OVERLAP', {
        field: 'effectiveFrom',
        details: { ruleId: clash.id },
      });
  }

  private async save(
    admin: AdminContext,
    action: string,
    changes: Record<string, unknown>,
    write: (tx: Prisma.TransactionClient) => Promise<CheckoutPricingRule>,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await write(tx);
        await this.audit.record(
          admin,
          {
            action,
            entityType: 'checkout_pricing_rule',
            entityId: row.id,
            changes,
          },
          tx,
        );
        return row;
      });
    } catch (error) {
      if (isOverlap(error)) throw new AppError('CHECKOUT_RULE_OVERLAP');
      throw error;
    }
  }
}
