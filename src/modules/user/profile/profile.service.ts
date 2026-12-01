import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { parseDateOfBirth, toCustomerResponse } from '../customer.mapper';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UserProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(customerId: bigint) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      include: {
        _count: { select: { addresses: { where: { deletedAt: null } } } },
      },
    });
    if (!customer) throw new AppError('SESSION_INVALID');
    return {
      ...toCustomerResponse(customer),
      savedAddressesCount: customer._count.addresses,
    };
  }

  async updateProfile(customerId: bigint, dto: UpdateProfileDto) {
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
    const profile = await this.getProfile(customerId);
    return { message: successText('PROFILE_UPDATED'), data: profile };
  }

  /**
   * Closes the account: hides it and its addresses and ends every login.
   * Logging in again with the same number re-opens it.
   */
  async deleteAccount(customerId: bigint, dto: DeleteAccountDto) {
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
    return {
      message: successText('CUSTOMER_ACCOUNT_DELETED'),
      data: { deletedAt: now, reason: dto.reason ?? null },
    };
  }
}
