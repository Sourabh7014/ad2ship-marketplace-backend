import { IsIn, IsInt, IsOptional } from 'class-validator';

export class UpdateStoreSettingsDto {
  @IsOptional()
  @IsInt()
  @IsIn([0, 1])
  new_order_alerts?: number;

  @IsOptional()
  @IsInt()
  @IsIn([0, 1])
  dispatch_sla_reminders?: number;

  @IsOptional()
  @IsInt()
  @IsIn([0, 1])
  settlement_payout_confirmations?: number;
}

