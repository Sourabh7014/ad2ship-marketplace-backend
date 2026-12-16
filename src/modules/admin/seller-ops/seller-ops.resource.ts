import { CatalogStatus, SellerAccountStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import {
  CATALOG_STATUS_LABEL,
  SELLER_ACCOUNT_STATUS_LABEL,
} from '@/common/messages/labels';
import { BaseResource } from '@/common/resources/base.resource';
import { ListingResource } from '@/modules/seller/listings/listings.resource';
import { sellerStatus } from '@/modules/seller/products/catalog-rules';
import { AdminSellerListItemResource } from '../seller-review/seller-review.resource';

/** A seller row after an account status change, with the account status label. */
export class AdminSellerAccountResource extends AdminSellerListItemResource {
  @Expose()
  @Transform(
    ({ obj }) =>
      SELLER_ACCOUNT_STATUS_LABEL[obj.accountStatus as SellerAccountStatus],
  )
  accountStatusLabel: string;
}

/** A seller's listing as admins see it: product images open with the admin token. */
export class AdminListingResource extends ListingResource {
  @Expose()
  @Transform(({ obj }) => {
    const p = obj.productVariant?.catalogProduct;
    if (!p) return null;
    const image = p.media?.[0];
    return {
      id: p.id,
      title: p.title,
      baseColour: p.baseColour,
      brandId: p.brand?.id ?? null,
      brandName: p.brand?.name ?? null,
      catalogStatus: sellerStatus(p.catalogStatus as CatalogStatus),
      catalogStatusLabel:
        CATALOG_STATUS_LABEL[p.catalogStatus as CatalogStatus],
      mainImageUrl: image
        ? `/admin/catalog/products/${p.id}/media/${image.id}/file`
        : null,
    };
  })
  product: Record<string, unknown> | null;
}

/** A product with the seller's listings of it: one per size, in size order. */
export class AdminListedProductResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Type(() => AdminListingResource)
  listings: AdminListingResource[];
}
