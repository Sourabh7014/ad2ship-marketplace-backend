import { Injectable } from '@nestjs/common';
import { Prisma, UserSavedCard } from '@prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { isCardExpired } from './card-expiry';
import { CreateCardDto, UpdateCardDto } from './dto/payment-method.dto';

type Tx = Prisma.TransactionClient;

export const MAX_SAVED_CARDS = 10;

/**
 * Cards saved for 1-tap checkout. Only the gateway token and display details are stored
 * (see CreateCardDto). One default per user (partial unique index in the migration), so the
 * old default is always cleared before a new one is set; the first card becomes the default.
 * Deleting is a hard delete. Returns rows; the controller shapes them with SavedCardResource.
 *
 * TODO when a gateway is wired: read network / last 4 / expiry from the gateway's token
 * instead of trusting the app, and delete the token at the gateway when a card is removed.
 */
@Injectable()
export class UserCardService {
  constructor(private readonly prisma: PrismaService) {}

  list(userId: string) {
    return this.prisma.userSavedCard.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  get(userId: string, id: string) {
    return this.findOwn(this.prisma, userId, id);
  }

  async create(userId: string, dto: CreateCardDto) {
    if (isCardExpired(dto.expiryMonth, dto.expiryYear))
      throw new AppError('CARD_EXPIRED', { field: 'expiryYear' });

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.userSavedCard.findFirst({
        where: { userId, gateway: dto.gateway, gatewayToken: dto.gatewayToken },
        select: { id: true },
      });
      if (duplicate) throw new AppError('CARD_ALREADY_SAVED');

      const existing = await tx.userSavedCard.count({ where: { userId } });
      if (existing >= MAX_SAVED_CARDS)
        throw new AppError('CARD_LIMIT_REACHED', {
          params: { max: MAX_SAVED_CARDS },
        });

      const isDefault = existing === 0 || dto.isDefault === true;
      if (isDefault) await this.clearDefault(tx, userId);
      return tx.userSavedCard.create({
        data: {
          userId,
          gateway: dto.gateway,
          gatewayToken: dto.gatewayToken,
          network: dto.network,
          cardType: dto.cardType ?? null,
          issuer: dto.issuer || null,
          last4: dto.last4,
          expiryMonth: dto.expiryMonth,
          expiryYear: dto.expiryYear,
          cardholderName: dto.cardholderName || null,
          nickname: dto.nickname || null,
          isDefault,
        },
      });
    });
  }

  update(userId: string, id: string, dto: UpdateCardDto) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      if (dto.isDefault === true && !current.isDefault)
        await this.clearDefault(tx, userId);
      return tx.userSavedCard.update({
        where: { id: current.id },
        data: {
          ...(dto.cardholderName !== undefined && {
            cardholderName: dto.cardholderName || null,
          }),
          ...(dto.nickname !== undefined && { nickname: dto.nickname || null }),
          ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
        },
      });
    });
  }

  /** If it was the default, the most recent remaining card becomes the default. */
  remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.findOwn(tx, userId, id);
      await tx.userSavedCard.delete({ where: { id: current.id } });
      if (current.isDefault) {
        const next = await tx.userSavedCard.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
        });
        if (next)
          await tx.userSavedCard.update({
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
      return tx.userSavedCard.update({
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
  ): Promise<UserSavedCard> {
    const row = await db.userSavedCard.findFirst({ where: { id, userId } });
    if (!row) throw new AppError('CARD_NOT_FOUND');
    return row;
  }

  private clearDefault(tx: Tx, userId: string) {
    return tx.userSavedCard.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
  }
}
