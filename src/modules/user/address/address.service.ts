import { Injectable } from '@nestjs/common';
import { AddressLabel, UserAddress, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { stateCodeFromName } from '@/common/utils/india';
import { CreateAddressDto, UpdateAddressDto } from './dto/create-address.dto';

type Tx = Prisma.TransactionClient;

/**
 * User delivery addresses. One default per user (partial unique index in the
 * baseline migration), so the old default is always cleared before a new one is set.
 * Deleting is soft (orders keep pointing at their address).
 * Returns rows; the controller shapes them with AddressResource.
 */
@Injectable()
export class UserAddressService {
  constructor(private readonly prisma: PrismaService) {}

  list(userId: string) {
    return this.prisma.userAddress.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  get(userId: string, id: string) {
    return this.findOwn(this.prisma, userId, id);
  }

  create(userId: string, dto: CreateAddressDto) {
    assertGeoPair(dto.latitude, dto.longitude);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.userAddress.count({
        where: { userId, deletedAt: null },
      });
      const isDefault = existing === 0 || dto.isDefault === true;
      if (isDefault) await this.clearDefault(tx, userId);
      return tx.userAddress.create({
        data: {
          userId,
          label: dto.addressType ?? AddressLabel.HOME,
          name: dto.name,
          phone: dto.phone,
          addressLine1: dto.addressLine1,
          addressLine2: dto.addressLine2 || null,
          landmark: dto.landmark || null,
          city: dto.city,
          state: dto.state,
          stateCode: stateCodeFromName(dto.state),
          pincode: dto.pincode,
          country: 'IN',
          latitude: dto.latitude ?? null,
          longitude: dto.longitude ?? null,
          isDefault,
        },
      });
    });
  }

  update(userId: string, id: string, dto: UpdateAddressDto) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      const latitude =
        dto.latitude !== undefined ? dto.latitude : current.latitude;
      const longitude =
        dto.longitude !== undefined ? dto.longitude : current.longitude;
      assertGeoPair(latitude, longitude);

      if (dto.isDefault === true && !current.isDefault)
        await this.clearDefault(tx, userId);
      return tx.userAddress.update({
        where: { id: current.id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.phone !== undefined && { phone: dto.phone }),
          ...(dto.pincode !== undefined && { pincode: dto.pincode }),
          ...(dto.addressLine1 !== undefined && {
            addressLine1: dto.addressLine1,
          }),
          ...(dto.addressLine2 !== undefined && {
            addressLine2: dto.addressLine2 || null,
          }),
          ...(dto.landmark !== undefined && { landmark: dto.landmark || null }),
          ...(dto.city !== undefined && { city: dto.city }),
          ...(dto.state !== undefined && {
            state: dto.state,
            stateCode: stateCodeFromName(dto.state),
          }),
          ...(dto.addressType !== undefined && { label: dto.addressType }),
          ...(dto.latitude !== undefined && { latitude: dto.latitude }),
          ...(dto.longitude !== undefined && { longitude: dto.longitude }),
          ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
        },
      });
    });
  }

  /** Soft delete. If it was the default, the most recent remaining address becomes the default. */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      await tx.userAddress.update({
        where: { id: current.id },
        data: { deletedAt: new Date(), isDefault: false },
      });
      if (current.isDefault) {
        const next = await tx.userAddress.findFirst({
          where: { userId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
        });
        if (next)
          await tx.userAddress.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
      }
      return current;
    });
  }

  setDefault(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      if (current.isDefault) return current;
      await this.clearDefault(tx, userId);
      return tx.userAddress.update({
        where: { id: current.id },
        data: { isDefault: true },
      });
    });
  }

  // -------------------------------------------------------------------------

  private async findOwn(
    db: Tx | PrismaService,
    userId: string,
    id: string,
  ): Promise<UserAddress> {
    const row = await db.userAddress.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!row) throw new AppError('ADDRESS_NOT_FOUND');
    return row;
  }

  private clearDefault(tx: Tx, userId: string) {
    return tx.userAddress.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
  }
}

function assertGeoPair(
  lat: number | Prisma.Decimal | null | undefined,
  lng: number | Prisma.Decimal | null | undefined,
) {
  if (
    (lat === undefined || lat === null) !== (lng === undefined || lng === null)
  )
    throw new AppError('LOCATION_INCOMPLETE', { field: 'latitude' });
}
