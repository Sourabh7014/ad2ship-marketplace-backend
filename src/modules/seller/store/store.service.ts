import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/database/prisma.service';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';

export interface StoreSettingsMap {
  new_order_alerts: number;
  dispatch_sla_reminders: number;
  settlement_payout_confirmations: number;
}

@Injectable()
export class SellerStoreService {
  constructor(private readonly prisma: PrismaService) { }

  private formatSettings(row: {
    newOrderAlerts: number;
    dispatchSlaReminders: number;
    settlementPayoutConfirmations: number;
  }): StoreSettingsMap {
    return {
      new_order_alerts: row.newOrderAlerts === 1 ? 1 : 0,
      dispatch_sla_reminders: row.dispatchSlaReminders === 1 ? 1 : 0,
      settlement_payout_confirmations:
        row.settlementPayoutConfirmations === 1 ? 1 : 0,
    };
  }

  async getSettings(sellerIdStr: string) {
    const sellerId = BigInt(sellerIdStr);
    const row = await this.prisma.sellerSetting.upsert({
      where: { sellerId },
      create: { sellerId },
      update: {},
    });

    return {
      status: true,
      data: {
        settings: this.formatSettings(row),
      },
    };
  }

  async updateSettings(sellerIdStr: string, dto: UpdateStoreSettingsDto) {
    const sellerId = BigInt(sellerIdStr);
    const data: {
      newOrderAlerts?: number;
      dispatchSlaReminders?: number;
      settlementPayoutConfirmations?: number;
    } = {};

    if (dto.new_order_alerts !== undefined) {
      data.newOrderAlerts = dto.new_order_alerts === 1 ? 1 : 0;
    }
    if (dto.dispatch_sla_reminders !== undefined) {
      data.dispatchSlaReminders = dto.dispatch_sla_reminders === 1 ? 1 : 0;
    }
    if (dto.settlement_payout_confirmations !== undefined) {
      data.settlementPayoutConfirmations =
        dto.settlement_payout_confirmations === 1 ? 1 : 0;
    }

    const row = await this.prisma.sellerSetting.upsert({
      where: { sellerId },
      create: { sellerId, ...data },
      update: data,
    });

    return {
      status: true,
      data: {
        settings: this.formatSettings(row),
      },
    };
  }
}
