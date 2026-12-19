import { ApiProperty } from '@nestjs/swagger';
import { LedgerDirection, LedgerEntryType, PayoutStatus } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  LEDGER_DIRECTION_LABEL,
  LEDGER_ENTRY_TYPE_LABEL,
  PAYOUT_STATUS_LABEL,
} from '@/common/messages/labels';
import { AuditLogResource } from '../audit/audit.resource';
import { AdminSellerRefResource } from '../catalog/catalog.resource';

/** One seller_ledger_entries row. */
export class AdminLedgerEntryResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: LedgerEntryType })
  @Expose()
  entryType: LedgerEntryType;

  @Expose()
  @Transform(
    ({ obj }) => LEDGER_ENTRY_TYPE_LABEL[obj.entryType as LedgerEntryType],
  )
  entryTypeLabel: string;

  @ApiProperty({ enum: LedgerDirection })
  @Expose()
  direction: LedgerDirection;

  @Expose()
  @Transform(
    ({ obj }) => LEDGER_DIRECTION_LABEL[obj.direction as LedgerDirection],
  )
  directionLabel: string;

  @Expose()
  amount: number;

  @Expose()
  orderItemId: string | null;

  @Expose()
  returnRequestId: string | null;

  @Expose()
  payoutId: string | null;

  /** When a credit can be paid out (after the return window). */
  @Expose()
  eligibleAt: Date | null;

  @Expose()
  note: string | null;

  /** Admin who added it by hand, if any. */
  @Expose()
  createdById: string | null;

  @Expose()
  createdAt: Date;
}

export class AdminPayoutResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Type(() => AdminSellerRefResource)
  seller: AdminSellerRefResource;

  /** Last 4 digits of the account only. */
  @Expose()
  bankAccount: Record<string, unknown>;

  @Expose()
  amount: number;

  @ApiProperty({ enum: PayoutStatus })
  @Expose()
  status: PayoutStatus;

  @Expose()
  @Transform(({ obj }) => PAYOUT_STATUS_LABEL[obj.status as PayoutStatus])
  statusLabel: string;

  @Expose()
  periodFrom: Date;

  @Expose()
  periodTo: Date;

  @Expose()
  utrNumber: string | null;

  @Expose()
  failureReason: string | null;

  @Expose()
  initiatedAt: Date | null;

  @Expose()
  paidAt: Date | null;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** GET payouts/:id */
export class AdminPayoutDetailResource extends AdminPayoutResource {
  @Expose()
  @Type(() => AdminLedgerEntryResource)
  ledgerEntries: AdminLedgerEntryResource[];

  /** Who created, sent, held, paid or failed it — newest first. */
  @Expose()
  @Type(() => AuditLogResource)
  history: AuditLogResource[];
}
