import { ApiProperty } from '@nestjs/swagger';
import { UserGender } from '@prisma/client';
import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import {
  GENDER_CODE,
  GENDER_LABEL,
  formatDateOfBirth,
  profilePhotoPath,
} from './user.mapper';

/** The only country the user app serves. */
export const USER_COUNTRY_CODE = '+91';

/** A users row as the user app reads it. */
export class UserResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  @Transform(({ obj }) => obj.name ?? '')
  name: string;

  @Expose()
  email: string | null;

  @Expose()
  phone: string;

  @Expose()
  @Transform(() => USER_COUNTRY_CODE)
  countryCode: string;

  /** e.g. /user/profile/me/photo?v=…, relative to the API base URL; null until a photo is added. */
  @Expose()
  @Transform(({ obj }) => profilePhotoPath(obj.photoKey ?? null))
  photoUrl: string | null;

  /** Legacy numeric code: 1 male, 2 female, 3 other. */
  @Expose()
  @Transform(({ obj }) =>
    obj.gender ? GENDER_CODE[obj.gender as UserGender] : null,
  )
  gender: number | null;

  @ApiProperty({ enum: UserGender, nullable: true })
  @Expose()
  @Transform(({ obj }) => obj.gender)
  genderKey: UserGender | null;

  @Expose()
  @Transform(({ obj }) =>
    obj.gender ? GENDER_LABEL[obj.gender as UserGender] : null,
  )
  genderLabel: string | null;

  /** DD-MM-YYYY. */
  @Expose()
  @Transform(({ obj }) => formatDateOfBirth(obj.dateOfBirth))
  dateOfBirth: string | null;

  @Expose()
  alternatePhone: string | null;

  @Expose()
  phoneVerifiedAt: Date | null;

  @Expose()
  emailVerifiedAt: Date | null;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}
