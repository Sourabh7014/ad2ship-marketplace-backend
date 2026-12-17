import { CouponAgreementStatus } from '@prisma/client';
import {
  DateField,
  DecimalField,
  EnumField,
  IntField,
  TextField,
} from '@/common/validation/fields';

/** ?page &limit */
export class CampaignPageQueryDto {
  @IntField('Page', { optional: true, min: 1 })
  page?: number;

  @IntField('Page size', { optional: true, min: 1, max: 100 })
  limit?: number;
}

/** ?status &page &limit */
export class CampaignListQueryDto extends CampaignPageQueryDto {
  @EnumField(CouponAgreementStatus, 'Status', { optional: true })
  status?: CouponAgreementStatus;
}

/** ?from &to (Indian dates, both included) &page &limit */
export class CampaignReportQueryDto extends CampaignPageQueryDto {
  @DateField('From date', { optional: true })
  from?: string;

  @DateField('To date', { optional: true })
  to?: string;
}

export class AcceptCampaignDto {
  /** The most this seller pays for the campaign, in rupees. Its items leave it when it is spent. */
  @DecimalField('Largest commitment', { min: 1, max: 1_000_000_000 })
  maxCommitment!: number;

  /** termsHash of the campaign that was shown. */
  @TextField('Terms', 64, { min: 64 })
  termsHash!: string;
}

export class LeaveCampaignDto {
  @TextField('Reason', 500, { optional: true })
  reason?: string;
}
