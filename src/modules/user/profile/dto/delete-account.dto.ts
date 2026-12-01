import { TextField } from '@/common/validation/fields';

export class DeleteAccountDto {
  @TextField('Reason', 500, { optional: true })
  reason?: string;
}
