import { Injectable } from '@nestjs/common';
import { DiscountFunding, Prisma } from '@prisma/client';
import { PaginationMeta } from '@/common/utils/response-builder';
import { PrismaService } from '@/database/prisma.service';
import { istDateRange } from '@/modules/admin/orders/order-rules';

/**
 * What coupons cost and brought in, from the records of the orders themselves. Only orders that
 * were confirmed count (an unpaid order that expired never cost anything); what was cancelled or
 * returned later is in the reversed amounts. Dates are Indian days of the order.
 */

export interface ReportFilter {
  from?: string;
  to?: string;
  couponId?: string;
  fundedBy?: DiscountFunding;
}

/** Amounts in rupees. net = gross − reversed. */
export interface ReportAmounts {
  uses: number;
  orders: number;
  customers: number;
  eligibleSales: number;
  grossDiscount: number;
  shippingDiscount: number;
  sellerFunded: number;
  platformFunded: number;
  otherFunded: number;
  reversed: number;
  reversedSellerFunded: number;
  reversedPlatformFunded: number;
  netDiscount: number;
  /** The funders' parts add up to the gross discount, and their reversals to the reversed amount. */
  isBalanced: boolean;
}

export interface CouponReportRow extends ReportAmounts {
  couponId: string;
  code: string;
  title: string;
  fundedBy: DiscountFunding;
  isActive: boolean;
  totalBudget: number | null;
  /** null = the coupon has no budget. All of its time, not only these dates. */
  remainingBudget: number | null;
}

export interface SellerReportRow {
  couponId: string;
  code: string;
  title: string;
  orders: number;
  units: number;
  /** Selling prices of this seller's items that got the coupon. */
  sales: number;
  customerDiscount: number;
  sellerFunded: number;
  platformFunded: number;
  reversedSellerFunded: number;
  netSellerFunded: number;
}

type Raw = Record<string, unknown>;
const num = (row: Raw, key: string) => Number(row[key] ?? 0);
/** Sums come back as numeric text; rounding removes nothing but float noise. */
const money = (row: Raw, key: string) => Math.round(num(row, key) * 100) / 100;

/** Columns without a time zone hold UTC, so the bounds are written that way too. */
const utc = (date: Date) =>
  Prisma.sql`${date.toISOString().slice(0, 23).replace('T', ' ')}::timestamp`;

const CONFIRMED = Prisma.sql`(r.status = 'REDEEMED' OR r.released_from = 'REDEEMED')`;

@Injectable()
export class CouponReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** One row per coupon that was used, and the totals of all of them. */
  async coupons(filter: ReportFilter, page = 1, limit = 20) {
    const where = this.where(filter);
    const [rows, totals] = await Promise.all([
      this.prisma.$queryRaw<Raw[]>`
        ${this.parts(where)}
        SELECT c.id::text AS coupon_id, c.code, c.title, c.funded_by::text AS funded_by, c.is_active,
               c.total_budget::text AS total_budget,
               (c.total_budget - COALESCE(b.reserved + b.confirmed - b.reversed, 0))::text AS remaining_budget,
               s.*, COUNT(*) OVER () AS total_rows
        FROM (SELECT coupon_id AS cid, ${SUMS} FROM used GROUP BY coupon_id) s
        JOIN coupons c ON c.id = s.cid
        LEFT JOIN coupon_budgets b ON b.coupon_id = c.id AND b.key = 'TOTAL'
        ORDER BY s.gross DESC, c.code
        LIMIT ${limit}::int OFFSET ${(page - 1) * limit}::int`,
      this.prisma.$queryRaw<Raw[]>`
        ${this.parts(where)}
        SELECT ${SUMS} FROM used`,
    ]);
    const total = rows.length
      ? num(rows[0], 'total_rows')
      : await this.countCoupons(where);
    return {
      totals: amounts(totals[0] ?? {}),
      data: rows.map((r): CouponReportRow => ({
        couponId: String(r.coupon_id),
        code: String(r.code),
        title: String(r.title),
        fundedBy: r.funded_by as DiscountFunding,
        isActive: r.is_active === true,
        totalBudget: r.total_budget === null ? null : money(r, 'total_budget'),
        remainingBudget:
          r.remaining_budget === null ? null : money(r, 'remaining_budget'),
        ...amounts(r),
      })),
      meta: pages(total, page, limit),
    };
  }

  /** One row per Indian day. */
  async days(filter: ReportFilter) {
    const rows = await this.prisma.$queryRaw<Raw[]>`
      ${this.parts(this.where(filter))}
      SELECT to_char(day, 'YYYY-MM-DD') AS day, ${SUMS}
      FROM used GROUP BY used.day ORDER BY used.day DESC LIMIT 366`;
    return rows.map((r) => ({ day: String(r.day), ...amounts(r) }));
  }

  /** A seller's own part of the campaigns it paid for. Nothing about other sellers. */
  async seller(
    sellerId: string,
    filter: Pick<ReportFilter, 'from' | 'to' | 'couponId'>,
    page = 1,
    limit = 20,
  ) {
    const rows = await this.prisma.$queryRaw<Raw[]>`
      WITH own AS (
        SELECT a.coupon_id, a.order_id, oi.quantity,
               oi.unit_selling_price * oi.quantity AS sales, a.amount AS discount,
               COALESCE((SELECT SUM(x.amount) FROM order_discount_contributions x
                         WHERE x.allocation_id = a.id AND x.funder_type = 'SELLER'), 0) AS seller_part,
               COALESCE((SELECT SUM(x.amount) FROM order_discount_contributions x
                         WHERE x.allocation_id = a.id AND x.funder_type = 'PLATFORM'), 0) AS platform_part,
               COALESCE((SELECT SUM(x.reversed_amount) FROM order_discount_contributions x
                         WHERE x.allocation_id = a.id AND x.funder_type = 'SELLER'), 0) AS seller_back
        FROM order_discount_allocations a
        JOIN order_items oi ON oi.id = a.order_item_id AND oi.seller_id = ${sellerId}::uuid
        JOIN coupon_redemptions r ON r.order_id = a.order_id
        WHERE ${this.where(filter)}
      )
      SELECT c.id::text AS coupon_id, c.code, c.title, COUNT(DISTINCT own.order_id) AS orders,
             SUM(own.quantity) AS units, SUM(own.sales)::text AS sales,
             SUM(own.discount)::text AS discount, SUM(own.seller_part)::text AS seller_part,
             SUM(own.platform_part)::text AS platform_part, SUM(own.seller_back)::text AS seller_back,
             COUNT(*) OVER () AS total_rows
      FROM own JOIN coupons c ON c.id = own.coupon_id
      GROUP BY c.id HAVING SUM(own.seller_part) > 0
      ORDER BY SUM(own.seller_part) DESC, c.code
      LIMIT ${limit}::int OFFSET ${(page - 1) * limit}::int`;
    return {
      data: rows.map((r): SellerReportRow => ({
        couponId: String(r.coupon_id),
        code: String(r.code),
        title: String(r.title),
        orders: num(r, 'orders'),
        units: num(r, 'units'),
        sales: money(r, 'sales'),
        customerDiscount: money(r, 'discount'),
        sellerFunded: money(r, 'seller_part'),
        platformFunded: money(r, 'platform_part'),
        reversedSellerFunded: money(r, 'seller_back'),
        netSellerFunded:
          Math.round((num(r, 'seller_part') - num(r, 'seller_back')) * 100) /
          100,
      })),
      meta: pages(rows.length ? num(rows[0], 'total_rows') : 0, page, limit),
    };
  }

  // ----------------------------------------------------------------- helpers

  private where(filter: ReportFilter): Prisma.Sql {
    const range = istDateRange(filter.from, filter.to);
    const parts = [CONFIRMED];
    if (range?.gte) parts.push(Prisma.sql`r.created_at >= ${utc(range.gte)}`);
    if (range?.lt) parts.push(Prisma.sql`r.created_at < ${utc(range.lt)}`);
    if (filter.couponId)
      parts.push(Prisma.sql`r.coupon_id = ${filter.couponId}::uuid`);
    if (filter.fundedBy)
      parts.push(
        Prisma.sql`r.coupon_id IN (SELECT id FROM coupons WHERE funded_by::text = ${filter.fundedBy})`,
      );
    return Prisma.join(parts, ' AND ');
  }

  /** Each redemption with its funders' parts, summed once so nothing is counted twice. */
  private parts(where: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`
      WITH used AS (
        SELECT r.coupon_id, r.user_id, r.order_id, r.discount_amount, r.shipping_discount,
               r.reversed_amount, COALESCE(r.eligible_amount, 0) AS eligible_amount,
               (r.created_at + interval '330 minutes')::date AS day,
               COALESCE(p.seller, 0) AS seller, COALESCE(p.platform, 0) AS platform,
               COALESCE(p.other, 0) AS other, COALESCE(p.seller_back, 0) AS seller_back,
               COALESCE(p.platform_back, 0) AS platform_back, COALESCE(p.all_back, 0) AS all_back
        FROM coupon_redemptions r
        LEFT JOIN LATERAL (
          SELECT SUM(x.amount) FILTER (WHERE x.funder_type = 'SELLER') AS seller,
                 SUM(x.amount) FILTER (WHERE x.funder_type = 'PLATFORM') AS platform,
                 SUM(x.amount) FILTER (WHERE x.funder_type IN ('BRAND', 'BANK')) AS other,
                 SUM(x.reversed_amount) FILTER (WHERE x.funder_type = 'SELLER') AS seller_back,
                 SUM(x.reversed_amount) FILTER (WHERE x.funder_type = 'PLATFORM') AS platform_back,
                 SUM(x.reversed_amount) AS all_back
          FROM order_discount_allocations a
          JOIN order_discount_contributions x ON x.allocation_id = a.id
          WHERE a.order_id = r.order_id
        ) p ON TRUE
        WHERE ${where}
      )`;
  }

  private async countCoupons(where: Prisma.Sql): Promise<number> {
    const [row] = await this.prisma.$queryRaw<Raw[]>`
      SELECT COUNT(DISTINCT r.coupon_id) AS n FROM coupon_redemptions r WHERE ${where}`;
    return num(row ?? {}, 'n');
  }
}

const SUMS = Prisma.sql`
  COUNT(*) AS uses, COUNT(DISTINCT used.order_id) AS orders,
  COUNT(DISTINCT used.user_id) AS customers,
  COALESCE(SUM(used.eligible_amount), 0)::text AS eligible,
  COALESCE(SUM(used.discount_amount), 0) AS gross,
  COALESCE(SUM(used.shipping_discount), 0)::text AS shipping,
  COALESCE(SUM(used.seller), 0)::text AS seller, COALESCE(SUM(used.platform), 0)::text AS platform,
  COALESCE(SUM(used.other), 0)::text AS other,
  COALESCE(SUM(used.reversed_amount), 0)::text AS reversed,
  COALESCE(SUM(used.seller_back), 0)::text AS seller_back,
  COALESCE(SUM(used.platform_back), 0)::text AS platform_back,
  COALESCE(BOOL_AND(used.discount_amount = used.seller + used.platform + used.other
    AND used.reversed_amount = used.all_back), TRUE) AS balanced`;

const amounts = (r: Raw): ReportAmounts => ({
  uses: num(r, 'uses'),
  orders: num(r, 'orders'),
  customers: num(r, 'customers'),
  eligibleSales: money(r, 'eligible'),
  grossDiscount: money(r, 'gross'),
  shippingDiscount: money(r, 'shipping'),
  sellerFunded: money(r, 'seller'),
  platformFunded: money(r, 'platform'),
  otherFunded: money(r, 'other'),
  reversed: money(r, 'reversed'),
  reversedSellerFunded: money(r, 'seller_back'),
  reversedPlatformFunded: money(r, 'platform_back'),
  netDiscount: Math.round((num(r, 'gross') - num(r, 'reversed')) * 100) / 100,
  isBalanced: r.balanced !== false,
});

const pages = (total: number, page: number, limit: number): PaginationMeta => ({
  total_pages: Math.ceil(total / limit),
  total_items: total,
  current_page: page,
  per_page: limit,
});

/**
 * CSV for spreadsheets. A text that starts like a formula gets a quote in front, so opening the
 * file never runs anything.
 */
export function toCsv(
  columns: { key: string; title: string }[],
  rows: object[],
): string {
  const cell = (value: unknown) => {
    if (typeof value === 'number' || typeof value === 'boolean')
      return String(value);
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [
    columns.map((c) => cell(c.title)).join(','),
    ...rows.map((row) =>
      columns.map((c) => cell((row as Raw)[c.key])).join(','),
    ),
  ].join('\r\n');
}
