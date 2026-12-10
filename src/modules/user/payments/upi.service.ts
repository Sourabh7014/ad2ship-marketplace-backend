import { Injectable } from '@nestjs/common';
import { Prisma, UserUpiId } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { FieldEncryptionService } from '@/common/crypto/field-encryption.service';
import { AppError } from '@/common/messages/app-error';
import { CreateUpiDto, UpdateUpiDto } from './dto/payment-method.dto';

type Tx = Prisma.TransactionClient;

/** A user_upi_ids row with its UPI ID decrypted — what UpiIdResource shapes. */
export type UpiIdView = UserUpiId & { upiId: string };

export const MAX_UPI_IDS = 10;

/**
 * UPI IDs saved for checkout. Stored encrypted (AES-256-GCM, FieldEncryptionService) and found
 * by an HMAC blind index (vpaHash), like seller bank account numbers — so "already saved" works
 * without decrypting anything. The DTO lower-cases the UPI ID before it gets here.
 * The owner gets the UPI ID back decrypted (UpiIdView).
 *
 * One default per user (partial unique index in the migration); the first one becomes the default.
 * Deleting is soft (deletedAt): a removed UPI ID is hidden everywhere here, does not count towards
 * MAX_UPI_IDS, and can be added again (the vpaHash unique index only covers rows not deleted).
 *
 * TODO when a gateway is wired: check the UPI ID exists (and fetch the account holder's name)
 * before saving — that is what the app's "Verify" button needs.
 */
@Injectable()
export class UserUpiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: FieldEncryptionService,
  ) {}

  async list(userId: string): Promise<UpiIdView[]> {
    const rows = await this.prisma.userUpiId.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => this.toView(row));
  }

  async get(userId: string, id: string): Promise<UpiIdView> {
    return this.toView(await this.findOwn(this.prisma, userId, id));
  }

  async create(userId: string, dto: CreateUpiDto): Promise<UpiIdView> {
    const vpaHash = this.encryption.blindIndex(dto.upiId);
    const row = await this.prisma.$transaction(async (tx) => {
      await this.assertNotSaved(tx, userId, vpaHash);

      const existing = await tx.userUpiId.count({
        where: { userId, deletedAt: null },
      });
      if (existing >= MAX_UPI_IDS)
        throw new AppError('UPI_LIMIT_REACHED', {
          params: { max: MAX_UPI_IDS },
        });

      const isDefault = existing === 0 || dto.isDefault === true;
      if (isDefault) await this.clearDefault(tx, userId);
      return tx.userUpiId.create({
        data: {
          userId,
          vpaEncrypted: this.encryption.encrypt(dto.upiId),
          vpaHash,
          nickname: dto.nickname || null,
          isDefault,
        },
      });
    });
    return this.toView(row);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateUpiDto,
  ): Promise<UpiIdView> {
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      const vpaHash =
        dto.upiId !== undefined
          ? this.encryption.blindIndex(dto.upiId)
          : undefined;
      const vpaChanges = vpaHash !== undefined && vpaHash !== current.vpaHash;
      if (vpaChanges) await this.assertNotSaved(tx, userId, vpaHash);
      if (dto.isDefault === true && !current.isDefault)
        await this.clearDefault(tx, userId);
      return tx.userUpiId.update({
        where: { id: current.id },
        data: {
          ...(vpaChanges && {
            vpaEncrypted: this.encryption.encrypt(dto.upiId!),
            vpaHash,
          }),
          ...(dto.nickname !== undefined && { nickname: dto.nickname || null }),
          ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
        },
      });
    });
    return this.toView(row);
  }

  /** Soft delete. If it was the default, the most recent remaining UPI ID becomes the default. */
  remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      await tx.userUpiId.update({
        where: { id: current.id },
        data: { deletedAt: new Date(), isDefault: false },
      });
      if (current.isDefault) {
        const next = await tx.userUpiId.findFirst({
          where: { userId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
        });
        if (next)
          await tx.userUpiId.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
      }
      return current;
    });
  }

  async setDefault(userId: string, id: string): Promise<UpiIdView> {
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      if (current.isDefault) return current;
      await this.clearDefault(tx, userId);
      return tx.userUpiId.update({
        where: { id: current.id },
        data: { isDefault: true },
      });
    });
    return this.toView(row);
  }

  // -------------------------------------------------------------------------

  private toView(row: UserUpiId): UpiIdView {
    return { ...row, upiId: this.encryption.decrypt(row.vpaEncrypted) };
  }

  private async findOwn(
    db: Tx | PrismaService,
    userId: string,
    id: string,
  ): Promise<UserUpiId> {
    const row = await db.userUpiId.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!row) throw new AppError('UPI_NOT_FOUND');
    return row;
  }

  private async assertNotSaved(tx: Tx, userId: string, vpaHash: string) {
    const taken = await tx.userUpiId.findFirst({
      where: { userId, vpaHash, deletedAt: null },
      select: { id: true },
    });
    if (taken) throw new AppError('UPI_ALREADY_SAVED', { field: 'upiId' });
  }

  private clearDefault(tx: Tx, userId: string) {
    return tx.userUpiId.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
  }
}
