import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { parseDateOfBirth } from '../customer.mapper';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

/** Returns rows; the controller shapes them with ./profile.resource.ts. */
@Injectable()
export class UserProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      include: {
        _count: { select: { addresses: { where: { deletedAt: null } } } },
      },
    });
    if (!customer) throw new AppError('SESSION_INVALID');
    return customer;
  }

  async updateProfile(customerId: string, dto: UpdateProfileDto) {
    const data: Prisma.CustomerUpdateInput = {};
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
        const taken = await this.prisma.customer.findFirst({
          where: { email: dto.email, id: { not: customerId } },
          select: { id: true },
        });
        if (taken)
          throw new AppError('CUSTOMER_EMAIL_IN_USE', { field: 'email' });
      }
      const current = await this.prisma.customer.findUnique({
        where: { id: customerId },
        select: { email: true },
      });
      if (current?.email !== dto.email) {
        data.email = dto.email;
        data.emailVerifiedAt = null; // a new address has to be verified again
      }
    }

    await this.prisma.customer.update({ where: { id: customerId }, data });
    return this.getProfile(customerId);
  }

  /**
   * Closes the account: hides it and its addresses and ends every login.
   * Logging in again with the same number re-opens it.
   */
  async deleteAccount(customerId: string, dto: DeleteAccountDto) {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.customer.update({
        where: { id: customerId },
        data: { deletedAt: now },
      }),
      this.prisma.customerAddress.updateMany({
        where: { customerId, deletedAt: null },
        data: { deletedAt: now, isDefault: false },
      }),
      this.prisma.refreshToken.updateMany({
        where: { customerId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    return { deletedAt: now, reason: dto.reason ?? null };
  }
}
