import { Injectable, StreamableFile } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { UploadedFileLike } from '@/common/storage/file-type';
import { ProfilePhotoStorageService } from '@/common/storage/profile-photo-storage.service';
import { parseDateOfBirth } from '../customer.mapper';
import { findCustomerProfile } from '../customer.query';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

/** Returns rows; the controller shapes them with ./profile.resource.ts. */
@Injectable()
export class UserProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: ProfilePhotoStorageService,
  ) {}

  getProfile(userId: string) {
    return findCustomerProfile(this.prisma, userId);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.gender !== undefined) data.gender = dto.gender;
    if (dto.alternatePhone !== undefined)
      data.alternatePhone = dto.alternatePhone;

    const dob = parseDateOfBirth(dto);
    if (dob === 'invalid')
      throw new AppError('DATE_OF_BIRTH_INVALID', { field: 'dateOfBirth' });
    if (dob !== undefined) data.dateOfBirth = dob;

    if (dto.email !== undefined) {
      if (dto.email) {
        const taken = await this.prisma.user.findFirst({
          where: { email: dto.email, id: { not: userId } },
          select: { id: true },
        });
        if (taken)
          throw new AppError('CUSTOMER_EMAIL_IN_USE', { field: 'email' });
      }
      const current = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      if (current?.email !== dto.email) {
        data.email = dto.email;
        data.emailVerifiedAt = null; // a new address has to be verified again
      }
    }

    await this.prisma.user.update({ where: { id: userId }, data });
    return this.getProfile(userId);
  }

  /**
   * Saves a new photo in place of the current one, whose file is then deleted — unless both
   * got the same name (same user, same millisecond): then the upload replaced it in place.
   */
  async updatePhoto(userId: string, file: UploadedFileLike | undefined) {
    const { photoKey: oldKey } = await this.getProfile(userId);
    const photoKey = await this.photos.save(userId, file);
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { photoKey },
      });
    } catch (err) {
      await this.photos.remove(photoKey);
      throw err;
    }
    if (oldKey && oldKey !== photoKey) await this.photos.remove(oldKey);
    return this.getProfile(userId);
  }

  /** The customer's own photo, streamed to them. */
  async getPhoto(userId: string): Promise<StreamableFile> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { photoKey: true },
    });
    if (!user?.photoKey) throw new AppError('PHOTO_NOT_FOUND');
    const { stream, mime } = await this.photos.open(user.photoKey);
    return new StreamableFile(stream, { type: mime, disposition: 'inline' });
  }

  /**
   * Closes the account: hides it, its addresses and its UPI IDs, deletes its saved cards,
   * forgets the products it viewed and ends every login. Logging in again with the same number re-opens it.
   */
  async deleteAccount(userId: string, dto: DeleteAccountDto) {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { deletedAt: now },
      }),
      this.prisma.userAddress.updateMany({
        where: { userId, deletedAt: null },
        data: { deletedAt: now, isDefault: false },
      }),
      this.prisma.userSavedCard.deleteMany({ where: { userId } }),
      this.prisma.productView.deleteMany({ where: { userId } }),
      this.prisma.userUpiId.updateMany({
        where: { userId, deletedAt: null },
        data: { deletedAt: now, isDefault: false },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    return { deletedAt: now, reason: dto.reason ?? null };
  }
}
