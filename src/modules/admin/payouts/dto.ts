import { LedgerEntryType, PayoutStatus } from '@prisma/client';
import {
  ChoiceField,
  DateField,
  DecimalField,
  EnumField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

/** ?status &sellerId &page &limit */
export class PayoutListQueryDto {
  @EnumField(PayoutStatus, 'Payout status', { optional: true })
  status?: PayoutStatus;

  @IdField('Seller', { optional: true })
  sellerId?: string;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** Pays out everything the seller can be paid now, to its verified primary bank account. */
export class CreatePayoutDto {
  @IdField('Seller')
  sellerId!: string;

  @TextField('Note', 500, { optional: true })
  note?: string;
}

export class MarkPayoutPaidDto {
  /** Bank reference of the transfer. */
  @TextField('UTR number', 40)
  utrNumber!: string;

  /** Default: now. */
  @DateField('Paid on', { optional: true })
  paidAt?: string;
}

export class PayoutReasonDto {
  @TextField('Reason', 500)
  reason!: string;
}

/** ?entryType &page &limit */
export class LedgerQueryDto {
  @EnumField(LedgerEntryType, 'Entry type', { optional: true })
  entryType?: LedgerEntryType;

  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** A manual credit (money owed to the seller) or debit (money the seller owes). */
export class LedgerAdjustmentDto {
  @ChoiceField(['CREDIT', 'DEBIT'], 'Direction')
  direction!: 'CREDIT' | 'DEBIT';

  @DecimalField('Amount', { min: 0.01, max: 10000000, decimals: 2 })
  amount!: number;

  /** The seller sees it on the statement. */
  @TextField('Note', 500)
  note!: string;
}
