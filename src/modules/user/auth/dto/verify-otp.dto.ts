import { Transform } from 'class-transformer';
import { IsNotEmpty, Matches } from 'class-validator';
import { SendOtpDto } from './send-otp.dto';

export class VerifyOtpDto extends SendOtpDto {
  @Transform(({ value }) =>
    typeof value === 'number' ? String(value) : value?.toString().trim(),
  )
  @IsNotEmpty({ message: 'OTP is required.' })
  @Matches(/^[0-9]{6}$/, { message: 'Enter the 6-digit OTP.' })
  otp!: string;
}
