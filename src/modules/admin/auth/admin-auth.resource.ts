import { Expose } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** A platform admin: the principal built by toAdminPrincipal() (also request.user). */
export class AdminProfileResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  email: string;

  @Expose()
  role: string;

  @Expose()
  roles: string[];

  @Expose()
  permissions: string[];
}
