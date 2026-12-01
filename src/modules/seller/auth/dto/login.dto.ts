import { EmailField, PasswordField } from '@/common/validation/fields';

export class SellerLoginDto {
  @EmailField()
  email!: string;

  @PasswordField('Password')
  password!: string;
}
