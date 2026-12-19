import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CheckoutPricingRule, DeliveryType, TaxRule } from '@prisma/client';
import type { Db } from './checkout.query';
import type { LimitsByType } from './pricing';

/** What checkout needs from the settings. Money rules come from the database only. */
export interface CheckoutConfig {
  /** null: no rule covers this moment, so nothing can be ordered. */
  rule: CheckoutPricingRule | null;
  limits: LimitsByType;
  /** false: an admin switched same-day delivery off, so it is neither offered nor accepted. */
  sameDayOn: boolean;
  /** GST rules that can match these HSN codes; pickTaxRule() chooses. */
  taxRules: TaxRule[];
}

const positive = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

@Injectable()
export class CheckoutConfigService {
  /** CHECKOUT_PREVIEW_MINUTES: how long a preview can be turned into an order. */
  readonly previewMinutes: number;
  /** ORDER_IDEMPOTENCY_HOURS: how long a repeated request gets its first answer back. */
  readonly idempotencyHours: number;

  constructor(config: ConfigService) {
    this.previewMinutes = positive(
      config.get<string>('CHECKOUT_PREVIEW_MINUTES'),
      15,
    );
    this.idempotencyHours = positive(
      config.get<string>('ORDER_IDEMPOTENCY_HOURS'),
      72,
    );
  }

  async load(db: Db, hsnCodes: string[], now: Date): Promise<CheckoutConfig> {
    const prefixes = new Set(
      hsnCodes.flatMap((hsn) =>
        Array.from({ length: Math.max(0, hsn.length - 1) }, (_, i) =>
          hsn.slice(0, i + 2),
        ),
      ),
    );
    const rule = await this.ruleAt(db, now);
    const settings = await db.deliverySetting.findMany();
    const taxRules = await db.taxRule.findMany({
      where: { hsnPrefix: { in: [...prefixes] } },
    });
    const limits: LimitsByType = {};
    for (const type of Object.values(DeliveryType)) {
      const row = settings.find((s) => s.deliveryType === type);
      if (row) limits[type] = row;
    }
    const sameDay = settings.find(
      (s) => s.deliveryType === DeliveryType.SAME_DAY,
    );
    return { rule, limits, sameDayOn: sameDay?.isEnabled ?? true, taxRules };
  }

  /** The database allows only one at a time (exclusion constraint). */
  ruleAt(db: Db, at: Date) {
    return db.checkoutPricingRule.findFirst({
      where: {
        effectiveFrom: { lte: at },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
  }
}

export { PrepaidGateway } from '@/modules/payments/prepaid-gateway';
