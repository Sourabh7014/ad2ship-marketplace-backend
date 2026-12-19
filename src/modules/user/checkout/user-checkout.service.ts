import { attachCollections } from '@/modules/checkout/coupon-collections';
import { Injectable } from '@nestjs/common';
import { CheckoutSource, DeliveryType } from '@prisma/client';
import { AppError } from '@/common/messages/app-error';
import { isUuid, toUpperEnumInput } from '@/common/utils/ids';
import { PrismaService } from '@/database/prisma.service';
import { CheckoutConfigService } from '@/modules/checkout/checkout-config.service';
import { CheckoutTokenService } from '@/modules/checkout/checkout-token.service';
import { CheckoutService } from '@/modules/checkout/checkout.service';
import { CouponAttemptsService } from '@/modules/checkout/coupon-attempts.service';
import {
  CouponFinderService,
  usable,
} from '@/modules/checkout/coupon-finder.service';
import { couponScope } from '@/modules/checkout/coupon-offer';
import { CouponValue, Quoter } from '@/modules/checkout/coupon-quote';
import {
  COUPON_REASON_TEXT,
  CouponReason,
  CouponRow,
  couponInclude,
} from '@/modules/checkout/coupon-rules';
import { istToday } from '@/modules/seller/products/catalog-rules';
import { MAX_QUANTITY_PER_ITEM, rupees } from '../shopping/shop-rules';
import {
  ApplyCartCouponDto,
  CartCouponQueryDto,
  CheckoutCouponsQueryDto,
  CheckoutPreviewDto,
} from './checkout.dto';
import { checkoutView } from './checkout.view';

/** Why it cannot be chosen; null when it can. */
const refusal = ({
  result,
  breaksMinimum,
}: CouponValue): CouponReason | null =>
  !result.ok ? result.reason : breaksMinimum ? 'BELOW_DELIVERY_MINIMUM' : null;

const couponView = (coupon: CouponRow, value: CouponValue) => {
  const { result } = value;
  const reason = refusal(value);
  return {
    ...coupon,
    ...couponScope(coupon),
    isApplicable: reason === null,
    discount: result.ok ? rupees(result.discount + result.shippingDiscount) : 0,
    savings: rupees(value.savings),
    deliveryFeeChange: rupees(value.deliveryFeeChange),
    reason,
    message: reason && COUPON_REASON_TEXT[reason],
    missingAmount:
      !result.ok && result.missing !== undefined
        ? rupees(result.missing)
        : null,
  };
};

@Injectable()
export class UserCheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkout: CheckoutService,
    private readonly tokens: CheckoutTokenService,
    private readonly config: CheckoutConfigService,
    private readonly finder: CouponFinderService,
    private readonly attempts: CouponAttemptsService,
  ) {}

  /** Nothing is reserved. Only a checkout that can be ordered gets a token. */
  async preview(userId: string, dto: CheckoutPreviewDto) {
    if (dto.couponCode) await this.attempts.assertAllowed(userId);
    const calc = await this.checkout.calculate(this.prisma, userId, dto);
    if (calc.coupon && !calc.coupon.row)
      await this.attempts.unknownCode(userId);
    if (calc.issues.length) return checkoutView(calc, null);
    const expiresAt = new Date(
      calc.now.getTime() + this.config.previewMinutes * 60_000,
    );
    return checkoutView(calc, {
      value: this.tokens.issue(calc.seal, expiresAt),
      expiresAt,
    });
  }

  /**
   * Every public coupon that fits the items, each judged alone: only one can be used. The one that
   * saves the most comes first and is recommended.
   */
  async coupons(userId: string, query: CheckoutCouponsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const now = new Date();
    const basket = await this.checkout.basket(
      this.prisma,
      userId,
      {
        source: query.source,
        cartItemIds: query.cartItemIds,
        items: query.items?.map(quantityPair),
        deliveryType: query.deliveryType,
        deliverySelections: query.deliverySelections?.map(deliveryPair),
        paymentMethod: query.paymentMethod,
      },
      now,
    );
    const { rows, total } = await this.finder.rank(
      this.prisma,
      userId,
      basket,
      page * limit,
    );
    const start = (page - 1) * limit;
    return {
      data: rows.slice(start).map(({ coupon, ...value }, i) => ({
        ...couponView(coupon, value),
        isRecommended: start + i === 0 && usable(value),
      })),
      meta: {
        total_pages: Math.ceil(total / limit),
        total_items: total,
        current_page: page,
        per_page: limit,
      },
    };
  }

  // ------------------------------------------------------------ cart coupon

  /** The coupon chosen for the cart and what it does for it now; null when none is chosen. */
  async cartCoupon(userId: string, query: CartCouponQueryDto) {
    const chosen = await this.prisma.cartCoupon.findFirst({
      where: { cart: { userId } },
      select: { createdAt: true, coupon: { select: { code: true } } },
    });
    if (!chosen) return null;
    const { coupon, value } = await this.judge(
      userId,
      chosen.coupon.code,
      query,
    );
    // Deleting a coupon deletes the choice, so the row is there.
    return { ...couponView(coupon!, value), chosenAt: chosen.createdAt };
  }

  /** The choice is only written once the new coupon applies, so a failed try keeps the old one. */
  async applyCartCoupon(userId: string, dto: ApplyCartCouponDto) {
    await this.attempts.assertAllowed(userId);
    const code = dto.code.toUpperCase();
    const { coupon, value } = await this.judge(userId, code, dto);
    if (!coupon) await this.attempts.unknownCode(userId);
    const reason = refusal(value);
    if (!coupon || reason) {
      const current = await this.prisma.cartCoupon.findFirst({
        where: { cart: { userId } },
        select: { coupon: { select: { code: true } } },
      });
      throw new AppError('COUPON_NOT_APPLICABLE', {
        field: 'code',
        details: {
          reason,
          message: reason && COUPON_REASON_TEXT[reason],
          missingAmount:
            !value.result.ok && value.result.missing !== undefined
              ? rupees(value.result.missing)
              : null,
          currentCode: current?.coupon.code ?? null,
        },
      });
    }
    const { id: cartId } = await this.prisma.cart.findUniqueOrThrow({
      where: { userId },
      select: { id: true },
    });
    const chosenAt = new Date();
    await this.prisma.cartCoupon.upsert({
      where: { cartId },
      create: { cartId, couponId: coupon.id, createdAt: chosenAt },
      update: { couponId: coupon.id, createdAt: chosenAt },
    });
    return { ...couponView(coupon, value), chosenAt };
  }

  async removeCartCoupon(userId: string): Promise<void> {
    await this.prisma.cartCoupon.deleteMany({ where: { cart: { userId } } });
  }

  private async judge(userId: string, code: string, query: CartCouponQueryDto) {
    const now = new Date();
    const basket = await this.checkout.basket(
      this.prisma,
      userId,
      {
        source: CheckoutSource.CART,
        cartItemIds: query.cartItemIds,
        deliveryType: query.deliveryType,
        deliverySelections: query.deliverySelections?.map(deliveryPair),
        paymentMethod: query.paymentMethod,
      },
      now,
    );
    const coupon = await this.prisma.coupon.findUnique({
      where: { code },
      include: couponInclude(
        istToday(now),
        basket.lines.map((l) => l.sellerId),
      ),
    });
    if (!coupon)
      return {
        coupon: null,
        value: {
          result: { ok: false, reason: 'NOT_FOUND' },
          savings: 0,
          deliveryFeeChange: 0,
          breaksMinimum: false,
        } satisfies CouponValue as CouponValue,
      };
    await attachCollections(this.prisma, [coupon], basket.lines);
    const usageOf = await this.finder.usage(this.prisma, userId, [coupon]);
    return {
      coupon,
      value: new Quoter(basket).value(coupon, usageOf(coupon)),
    };
  }
}

const badPair = (field: string) =>
  new AppError('CHECKOUT_INPUT_INVALID', {
    params: {
      detail:
        field === 'items'
          ? `Send items as listingId:quantity, with 1 to ${MAX_QUANTITY_PER_ITEM} units each.`
          : 'Send delivery choices as listingId:STANDARD or listingId:SAME_DAY.',
    },
    field,
  });

/** "id:value" → [id, value]. */
function pair(text: string, field: string): [string, string] {
  const [id, value, ...rest] = text.split(':');
  if (!isUuid(id) || !value || rest.length) throw badPair(field);
  return [id.toLowerCase(), value];
}

function quantityPair(text: string) {
  const [listingId, value] = pair(text, 'items');
  const quantity = Number(value);
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_QUANTITY_PER_ITEM
  )
    throw badPair('items');
  return { listingId, quantity };
}

function deliveryPair(text: string) {
  const [listingId, value] = pair(text, 'deliverySelections');
  const deliveryType = toUpperEnumInput({ value });
  if (!Object.values<unknown>(DeliveryType).includes(deliveryType))
    throw badPair('deliverySelections');
  return { listingId, deliveryType: deliveryType as DeliveryType };
}
