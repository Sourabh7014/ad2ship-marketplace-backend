import { ApiProperty } from '@nestjs/swagger';
import {
  BooleanField,
  ChoiceField,
  DecimalField,
  IdField,
  IntField,
  TextField,
} from '@/common/validation/fields';

export class DemoRuleDto {
  @IntField('Rule', { optional: true, min: 1 }) id?: number;
  @TextField('Rule name', 90, { min: 1 }) name!: string;
  @IdField('Seller', { optional: true }) sellerId?: string;
  @DecimalField('Commission', { min: 0, max: 100, decimals: 2 })
  commissionPercent!: number;
  @DecimalField('Fee per unit', { min: 0, max: 99999999, decimals: 2 })
  fixedFee!: number;
  @DecimalField('Tax on fees', { min: 0, max: 100, decimals: 2 })
  feeTaxPercent!: number;
  @IntField('Hold period', { min: 0, max: 365 }) holdDays!: number;
  @BooleanField('Active') active!: boolean;
  @TextField('Revision', 64) revision!: string;
}
export class DemoRuleArchiveDto {
  @IntField('Rule', { min: 1 }) id!: number;
  @TextField('Revision', 64) revision!: string;
}
export class DemoSettlementActionDto {
  @ChoiceField(['RELEASE', 'PAYOUT', 'RETURN'], 'Action') action!:
    'RELEASE' | 'PAYOUT' | 'RETURN';
  @TextField('Account revision', 64) revision!: string;
  @IdField('Order item', { optional: true }) itemId?: string;
  @IntField('Return quantity', { optional: true, min: 1, max: 32767 })
  units?: number;
  @TextField('Reason', 240, { optional: true, min: 3 }) reason?: string;
}

export class DemoRuleResource {
  id: number;
  name: string;
  sellerId: string | null;
  sellerName: string | null;
  commissionPercent: number;
  fixedFee: number;
  feeTaxPercent: number;
  holdDays: number;
  active: boolean;
}
export class DemoEntryResource {
  id: string;
  @ApiProperty({ enum: ['SALE', 'RELEASE', 'RETURN', 'PAYOUT'] }) kind: string;
  amount: number;
  gross: number;
  commission: number;
  fee: number;
  feeTax: number;
  tcs: number;
  tds: number;
  note: string;
  units: number;
  remaining: number;
  pending: boolean;
  createdAt: Date;
  eligibleAt: Date | null;
  itemId: string | null;
  title: string | null;
  orderNumber: string | null;
}
export class DemoAccountResource {
  sellerId: string;
  sellerName: string;
  bankReady: boolean;
  revision: string;
  pending: number;
  available: number;
  paid: number;
  reversed: number;
  recovery: number;
  entries: DemoEntryResource[];
}
export class DemoSettlementsResource {
  enabled: boolean;
  revision: string;
  rules: DemoRuleResource[];
  accounts: DemoAccountResource[];
}
