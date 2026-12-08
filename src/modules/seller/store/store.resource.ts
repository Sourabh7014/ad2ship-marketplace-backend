import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';

/** 0 = ON, 1 = OFF — the seller panel's wire format (same convention as `status`). */
export type Flag = 0 | 1;

const toFlag = (enabled: boolean): Flag => (enabled ? 0 : 1);

/** A seller_settings row as the seller panel's notification switches. */
export class StoreSettingsResource extends BaseResource {
  @Expose()
  @Transform(({ obj }) => toFlag(obj.newOrderAlerts))
  new_order_alerts: Flag;

  @Expose()
  @Transform(({ obj }) => toFlag(obj.dispatchSlaReminders))
  dispatch_sla_reminders: Flag;

  @Expose()
  @Transform(({ obj }) => toFlag(obj.settlementPayoutConfirmations))
  settlement_payout_confirmations: Flag;
}
