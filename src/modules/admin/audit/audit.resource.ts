import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** One admin_audit_logs row with the admin who did it. */
export class AuditLogResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  action: string;

  @Expose()
  entityType: string;

  @Expose()
  entityId: string | null;

  @Expose()
  reason: string | null;

  @Expose()
  changes: Record<string, unknown> | null;

  /** null when the admin account no longer exists. */
  @Expose()
  @Transform(({ obj }) =>
    obj.admin
      ? { id: obj.admin.id, name: obj.admin.name, email: obj.admin.email }
      : null,
  )
  admin: { id: string; name: string; email: string } | null;

  @Expose()
  createdAt: Date;
}
