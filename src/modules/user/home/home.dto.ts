import { DeliveryType, HomePlatform } from '@prisma/client';
import {
  EnumField,
  FlagField,
  IntField,
  PincodeField,
  TextField,
} from '@/common/validation/fields';

/** ?deliveryType &pincode of every homepage route. */
export class DeliveryQueryDto {
  /** STANDARD (default) or SAME_DAY, the app's Quick Drop. */
  @EnumField(DeliveryType, 'Delivery type', { optional: true })
  deliveryType?: DeliveryType;

  /**
   * Where to deliver. Without it nothing is promised: `delivery.status` is UNKNOWN, and SAME_DAY
   * shows no products.
   */
  @PincodeField({ optional: true })
  pincode?: string;
}

/** GET /user/home/app */
export class AppHomeQueryDto extends DeliveryQueryDto {
  /** A key from `data.tabs`. Default ALL; one that no longer exists shows ALL as well. */
  @TextField('Tab', 30, { optional: true })
  tab?: string;
}

/** GET /user/home/web */
export class WebHomeQueryDto extends DeliveryQueryDto {}

/** GET /user/home/sections/:key/products — the homepage's own query, plus paging. */
export class SectionProductsQueryDto extends AppHomeQueryDto {
  /** Whose homepage the section is on. */
  @EnumField(HomePlatform, 'Platform')
  platform!: HomePlatform;

  @IntField('Page', { optional: true, min: 1, max: 1000 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}

/** GET /user/collections/:ref/products */
export class CollectionProductsQueryDto extends DeliveryQueryDto {
  /** true: only products that can be bought now. Default: these first, then the others. */
  @FlagField('In stock', { optional: true })
  inStock?: boolean;

  @IntField('Page', { optional: true, min: 1, max: 1000 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 50 })
  limit?: number;
}
