import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { UserResource } from '../user.resource';

/** GET / POST / PATCH / PUT profile — a users row loaded with `_count.addresses`. */
export class UserProfileResource extends UserResource {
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
