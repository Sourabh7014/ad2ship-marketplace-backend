import {
  IntersectionType,
  OmitType,
  PartialType,
  PickType,
} from '@nestjs/swagger';
import {
  ChoiceField,
  DecimalField,
  IdListField,
  IntField,
  NestedListField,
  TextField,
} from '@/common/validation/fields';
import { CreateCouponDto, UpdateCouponDto } from '@/modules/admin/coupons/dto';
import { CheckoutItemDto } from '@/modules/user/checkout/checkout.dto';
import { MAX_CART_ITEMS } from '@/modules/user/shopping/shop-rules';

export class SellerCouponDto extends PickType(CreateCouponDto, [
  'code',
  'title',
  'description',
  'discountValue',
  'maxDiscount',
  'minOrderValue',
  'dailyBudget',
  'startsAt',
  'endsAt',
  'usageLimit',
  'usageLimitPerCustomer',
  'firstOrderOnly',
  'restoreOnCancel',
  'isListed',
  'buyQuantity',
  'rewardQuantity',
  'repeatLimit',
  'productIds',
  'variantIds',
  'listingIds',
  'collectionIds',
  'excludedProductIds',
  'excludedListingIds',
] as const) {
  @ChoiceField(['PERCENT', 'FIXED', 'BUY_X_GET_Y'], 'Discount type')
  discountType!: 'PERCENT' | 'FIXED' | 'BUY_X_GET_Y';
  /** Maximum lifetime seller commitment in rupees. */
  @DecimalField('Total budget', { min: 1, max: 1_000_000_000 })
  totalBudget!: number;
  /** ALL includes all own listings except exclusions. SELECTED requires a nonempty inclusion group. */
  @ChoiceField(['ALL', 'SELECTED'], 'Target mode') targetMode!:
    'ALL' | 'SELECTED';
  @IdListField('Brands', 'Brand', 200, { optional: true }) brandIds?: string[];
  @IdListField('Categories', 'Category', 200, { optional: true })
  categoryIds?: string[];
}
// PATCH keeps omitted fields, while an explicit null removes an optional cap.
const clearable = [
  'description',
  'dailyBudget',
  'endsAt',
  'usageLimit',
  'usageLimitPerCustomer',
  'minOrderValue',
  'maxDiscount',
] as const;
export class EditSellerCouponDto extends IntersectionType(
  PartialType(OmitType(SellerCouponDto, clearable)),
  PickType(UpdateCouponDto, clearable),
) {
  @IntField('Version', { min: 1 }) version!: number;
}
export class CouponVersionDto {
  @IntField('Version', { min: 1 }) version!: number;
}
export class SubmitCouponDto extends CouponVersionDto {
  /** Must match the reviewed total budget. */
  @DecimalField('Maximum commitment', { min: 1, max: 1_000_000_000 })
  maxCommitment!: number;
}
export class CouponDecisionDto extends CouponVersionDto {
  @TextField('Reason', 500, { min: 1 }) reason!: string;
}
export class CouponTargetQueryDto {
  @ChoiceField(['LISTING', 'COLLECTION'], 'Option type') kind!:
    'LISTING' | 'COLLECTION';
  @TextField('Search', 100, { optional: true }) q?: string;
  @IntField('Page', { optional: true, min: 1 }) page?: number;
}
export class CouponPreviewItemsDto {
  @NestedListField(() => CheckoutItemDto, 'Items', MAX_CART_ITEMS)
  items!: CheckoutItemDto[];
}
