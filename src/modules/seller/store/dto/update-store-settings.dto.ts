import { IntField } from '@/common/validation/fields';

/**
 * Wire format kept from the seller panel: 0 = ON, 1 = OFF (same convention as `status`).
 * Send only the switches that change; "0" / "1" strings are accepted too.
 */
export class UpdateStoreSettingsDto {
  @IntField('New order alerts', { optional: true, min: 0, max: 1 })
  new_order_alerts?: number;

  @IntField('Dispatch SLA reminders', { optional: true, min: 0, max: 1 })
  dispatch_sla_reminders?: number;

  @IntField('Settlement payout confirmations', {
    optional: true,
    min: 0,
    max: 1,
  })
  settlement_payout_confirmations?: number;
}
