import { Injectable } from '@nestjs/common';
import { SellerSetting } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';

/** 0 = ON, 1 = OFF — the seller panel's wire format (same convention as `status`). */
type Flag = 0 | 1;

export interface StoreSettingsMap {
  new_order_alerts: Flag;
  dispatch_sla_reminders: Flag;
  settlement_payout_confirmations: Flag;
}

const toFlag = (enabled: boolean): Flag => (enabled ? 0 : 1);
const fromFlag = (flag: number | undefined): boolean | undefined =>
  flag === undefined ? undefined : flag === 0;

@Injectable()
export class SellerStoreService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(sellerId: bigint) {
    const row = await this.prisma.sellerSetting.upsert({
      where: { sellerId },
      create: { sellerId },
      update: {},
    });
    return { settings: this.toResponse(row) };
  }

  async updateSettings(sellerId: bigint, dto: UpdateStoreSettingsDto) {
    const data = {
      newOrderAlerts: fromFlag(dto.new_order_alerts),
      dispatchSlaReminders: fromFlag(dto.dispatch_sla_reminders),
      settlementPayoutConfirmations: fromFlag(
        dto.settlement_payout_confirmations,
      ),
    };
    const row = await this.prisma.sellerSetting.upsert({
      where: { sellerId },
      create: { sellerId, ...data },
      update: data,
    });
    return { settings: this.toResponse(row) };
  }

  private toResponse(row: SellerSetting): StoreSettingsMap {
    return {
      new_order_alerts: toFlag(row.newOrderAlerts),
      dispatch_sla_reminders: toFlag(row.dispatchSlaReminders),
      settlement_payout_confirmations: toFlag(
        row.settlementPayoutConfirmations,
      ),
    };
  }
}
