import { Injectable } from '@nestjs/common';
import { AddressLabel, CustomerAddress, Prisma } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { stateCodeFromName } from '@/common/utils/india';
import { CreateAddressDto, UpdateAddressDto } from './dto/create-address.dto';

type Tx = Prisma.TransactionClient;

/**
 * Customer delivery addresses. One default per customer (partial unique index in the
 * baseline migration), so the old default is always cleared before a new one is set.
 * Deleting is soft (orders keep pointing at their address).
 */
@Injectable()
export class UserAddressService {
  constructor(private readonly prisma: PrismaService) {}

  async list(customerId: bigint) {
    const rows = await this.prisma.customerAddress.findMany({
      where: { customerId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toAddressResponse);
  }

  async get(customerId: bigint, id: bigint) {
    return toAddressResponse(await this.findOwn(this.prisma, customerId, id));
  }

  async create(customerId: bigint, dto: CreateAddressDto) {
    assertGeoPair(dto.latitude, dto.longitude);
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAddress.count({
        where: { customerId, deletedAt: null },
      });
      const isDefault = existing === 0 || dto.isDefault === true;
      if (isDefault) await this.clearDefault(tx, customerId);
      return tx.customerAddress.create({
        data: {
          customerId,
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
    return {
      message: successText('ADDRESS_ADDED'),
      data: toAddressResponse(row),
    };
  }

  async update(customerId: bigint, id: bigint, dto: UpdateAddressDto) {
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, customerId, id);
      const latitude =
        dto.latitude !== undefined ? dto.latitude : current.latitude;
      const longitude =
        dto.longitude !== undefined ? dto.longitude : current.longitude;
      assertGeoPair(latitude, longitude);

      if (dto.isDefault === true && !current.isDefault)
        await this.clearDefault(tx, customerId);
      return tx.customerAddress.update({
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
    return {
      message: successText('ADDRESS_UPDATED'),
      data: toAddressResponse(row),
    };
  }

  /** Soft delete. If it was the default, the most recent remaining address becomes the default. */
  async remove(customerId: bigint, id: bigint) {
    await this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, customerId, id);
      await tx.customerAddress.update({
        where: { id: current.id },
        data: { deletedAt: new Date(), isDefault: false },
      });
      if (current.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { customerId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
        });
        if (next)
          await tx.customerAddress.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
      }
    });
    return {
      message: successText('ADDRESS_DELETED'),
      data: { id: id.toString() },
    };
  }

  async setDefault(customerId: bigint, id: bigint) {
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, customerId, id);
      if (current.isDefault) return current;
      await this.clearDefault(tx, customerId);
      return tx.customerAddress.update({
        where: { id: current.id },
        data: { isDefault: true },
      });
    });
    return {
      message: successText('DEFAULT_ADDRESS_SET'),
      data: toAddressResponse(row),
    };
  }

  // -------------------------------------------------------------------------

  private async findOwn(
    db: Tx | PrismaService,
    customerId: bigint,
    id: bigint,
  ): Promise<CustomerAddress> {
    const row = await db.customerAddress.findFirst({
      where: { id, customerId, deletedAt: null },
    });
    if (!row) throw new AppError('ADDRESS_NOT_FOUND');
    return row;
  }

  private clearDefault(tx: Tx, customerId: bigint) {
    return tx.customerAddress.updateMany({
      where: { customerId, isDefault: true },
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

export function toAddressResponse(a: CustomerAddress) {
  return {
    id: a.id.toString(),
    customerId: a.customerId.toString(),
    /** Old name for customerId, kept for existing app builds. */
    userId: a.customerId.toString(),
    name: a.name,
    phone: a.phone,
    pincode: a.pincode,
    addressLine1: a.addressLine1,
    addressLine2: a.addressLine2,
    landmark: a.landmark,
    city: a.city,
    state: a.state,
    stateCode: a.stateCode,
    country: a.country,
    addressType: a.label,
    latitude: a.latitude === null ? null : Number(a.latitude),
    longitude: a.longitude === null ? null : Number(a.longitude),
    isDefault: a.isDefault,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}
