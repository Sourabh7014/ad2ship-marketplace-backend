import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { CustomerResource } from '../customer.resource';

/** GET / POST / PATCH / PUT profile — a customers row loaded with `_count.addresses`. */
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
