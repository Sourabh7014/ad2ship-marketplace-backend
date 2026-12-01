import { BankAccountType } from '@prisma/client';
import {
  AccountNumberField,
  EnumField,
  IfscField,
  TextField,
} from '@/common/validation/fields';

export class KycAccountDto {
  @TextField('Account holder name', 200)
  beneficiaryName!: string;

  @TextField('Bank name', 120)
  bankName!: string;

  /** 9–18 digits; stored encrypted, only the last 4 digits are ever returned. */
  @AccountNumberField()
  accountNumber!: string;

  @IfscField()
  ifscCode!: string;

  @EnumField(BankAccountType, 'Account type', { optional: true })
  accountType?: BankAccountType;
}
