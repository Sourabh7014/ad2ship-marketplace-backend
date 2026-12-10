import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CustomerResource } from '../customer.resource';

/**
 * A users row loaded with `_count.addresses`: GET / PATCH profile/me (and the older profile
 * routes), the photo upload, and verify-otp with method EMAIL or NEW_MOBILE.
 */
export class CustomerProfileResource extends CustomerResource {
  @Expose()
  @Transform(({ obj }) => obj._count?.addresses ?? 0)
  savedAddressesCount: number;
}

/** DELETE profile / account. */
export class DeletedAccountResource extends BaseResource {
  @Expose()
  deletedAt: Date;

  @Expose()
  reason: string | null;
}
