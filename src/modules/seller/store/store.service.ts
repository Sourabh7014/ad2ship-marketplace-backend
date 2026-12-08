import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/database/prisma.service';
import { UpdateStoreSettingsDto } from './dto/update-store-settings.dto';

/** The panel sends 0 = ON, 1 = OFF (see StoreSettingsResource). */
const fromFlag = (flag: number | undefined): boolean | undefined =>
  flag === undefined ? undefined : flag === 0;

/** Returns the seller_settings row; the controller shapes it with StoreSettingsResource. */
@Injectable()
export class SellerStoreService {
  constructor(private readonly prisma: PrismaService) {}

  getSettings(sellerId: bigint) {
    return this.prisma.sellerSetting.upsert({
      where: { sellerId },
      create: { sellerId },
      update: {},
    });
  }

  updateSettings(sellerId: bigint, dto: UpdateStoreSettingsDto) {
    const data = {
      newOrderAlerts: fromFlag(dto.new_order_alerts),
      dispatchSlaReminders: fromFlag(dto.dispatch_sla_reminders),
      settlementPayoutConfirmations: fromFlag(
        dto.settlement_payout_confirmations,
      ),
    };
    return this.prisma.sellerSetting.upsert({
      where: { sellerId },
      create: { sellerId, ...data },
      update: data,
    });
  }
}
