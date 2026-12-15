import { ApiSchema } from '@nestjs/swagger';
import { EmailField, MobileField, TextField } from '@/common/validation/fields';

@ApiSchema({ name: 'SellerUpdateProfileDto' })
export class UpdateProfileDto {
  @TextField('Full name', 120, { optional: true })
  name?: string;

  /** Your own mobile. The store owner's change also updates the store contact number. */
  @MobileField('Mobile number', { optional: true })
  phone?: string;

  @TextField('Display name', 120, { optional: true })
  displayName?: string;

  /** Store contact email (owner only). Login email does not change. */
  @EmailField('Store email', { optional: true })
  email?: string;
}
