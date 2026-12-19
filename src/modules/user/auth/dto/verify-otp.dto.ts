import { OtpField } from '@/common/validation/fields';
import { SendOtpDto } from './send-otp.dto';

export class VerifyOtpDto extends SendOtpDto {
  @OtpField()
  otp!: string;
}
