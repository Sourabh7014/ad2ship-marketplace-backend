import { IdField, IntField, TextField } from '@/common/validation/fields';

/** ?adminId &entityType &entityId &action &page &limit */
export class AuditLogQueryDto {
  @IdField('Admin', { optional: true })
  adminId?: string;

  /** category, brand, user, admin, admin_role, seller, payout, refund … */
  @TextField('Record type', 40, { optional: true })
  entityType?: string;

  @IdField('Record', { optional: true })
  entityId?: string;

  /** e.g. CUSTOMER_BLOCKED */
  @TextField('Action', 60, { optional: true })
  action?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}
