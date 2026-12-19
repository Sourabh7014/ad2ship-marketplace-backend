import { IdField, IntField } from '@/common/validation/fields';
import { DeliveryQueryDto } from '../home/home.dto';

/** GET /user/recommendations — with SAME_DAY (needs a pincode) only what can be delivered today. */
export class RecommendationsQueryDto extends DeliveryQueryDto {
  @IntField('Page', { optional: true, min: 1, max: 1000 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}

/** GET /user/recently-viewed */
export class RecentlyViewedQueryDto extends RecommendationsQueryDto {
  /** The product whose page is open: it was just viewed, so it would always come first. */
  @IdField('Product', { optional: true })
  excludeProductId?: string;
}
