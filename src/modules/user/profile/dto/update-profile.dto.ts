import { ApiPropertyOptional } from '@nestjs/swagger';
import { UserGender } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { IntField, TextField } from '@/common/validation/fields';
import { normalizeIndianMobile } from '@/common/utils/india';
import { parseGenderInput } from '../../customer.mapper';

/** "" → null so a field can be cleared from a form. */
const blankToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** Send only what changes. "" or null clears an optional field. */
export class UpdateProfileDto {
  @TextField('Name', 120, { optional: true, min: 2 })
  name?: string;

  @Transform(({ value }) => {
    const v = blankToNull(value);
    return typeof v === 'string' ? v.trim().toLowerCase() : v;
  })
  @IsOptional()
  @ApiPropertyOptional({
    type: String,
    format: 'email',
    maxLength: 160,
    nullable: true,
  })
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(160, { message: 'Email address can be at most 160 characters.' })
  email?: string | null;

  /** 1 / 2 / 3, or "male" / "female" / "other" (any case). */
  @Transform(parseGenderInput)
  @IsOptional()
  @ApiPropertyOptional({ enum: UserGender, nullable: true })
  @IsEnum(UserGender, { message: 'Select a valid gender.' })
  gender?: UserGender | null;

  /** DD-MM-YYYY (e.g. 15-05-1998); YYYY-MM-DD also works. Or send date / month / year. */
  @Transform(({ value }) => blankToNull(value))
  @IsOptional()
  @ApiPropertyOptional({ type: String, example: '15-05-1998', nullable: true })
  @IsString({ message: 'Date of birth must be text, for example 15-05-1998.' })
  dateOfBirth?: string | null;

  @IntField('Day', { optional: true, min: 1, max: 31 })
  date?: number;

  @IntField('Month', { optional: true, min: 1, max: 12 })
  month?: number;

  @IntField('Year', { optional: true, min: 1900, max: 2100 })
  year?: number;

  @Transform(({ value }) => {
    const v = blankToNull(typeof value === 'number' ? String(value) : value);
    return typeof v === 'string' ? (normalizeIndianMobile(v) ?? v.trim()) : v;
  })
  @IsOptional()
  @ApiPropertyOptional({
    type: String,
    pattern: '^[6-9][0-9]{9}$',
    nullable: true,
  })
  @Matches(/^[6-9][0-9]{9}$/, {
    message: 'Enter a valid 10-digit alternate mobile number.',
  })
  alternatePhone?: string | null;
}
