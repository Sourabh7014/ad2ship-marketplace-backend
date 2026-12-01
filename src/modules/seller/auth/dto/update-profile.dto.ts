import { MobileField, TextField } from '@/common/validation/fields';

export class UpdateProfileDto {
  @TextField('Full name', 120, { optional: true })
  name?: string;

  @MobileField('Mobile number', { optional: true })
  phone?: string;

  @TextField('Display name', 120, { optional: true })
  displayName?: string;
}
