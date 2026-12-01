import { PasswordField } from '@/common/validation/fields';

export class ChangePasswordDto {
  @PasswordField('Current password')
  oldPassword!: string;

  @PasswordField('New password', { min: 8 })
  newPassword!: string;
}

export class CheckOldPasswordDto {
  @PasswordField('Current password')
  password!: string;
}
