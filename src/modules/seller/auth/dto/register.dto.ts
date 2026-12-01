import {
  EmailField,
  MobileField,
  PasswordField,
  TextField,
} from '@/common/validation/fields';

export class SellerRegisterDto {
  @TextField('Full name', 120)
  name!: string;

  @EmailField()
  email!: string;

  /** "+91 98765 43210" and "09876543210" are stored as 10 digits. */
  @MobileField()
  phone!: string;

  @PasswordField('Password', { min: 8 })
  password!: string;

  @TextField('Legal business name', 200, { optional: true })
  legalName?: string;

  @TextField('Display name', 120, { optional: true })
  displayName?: string;
}
