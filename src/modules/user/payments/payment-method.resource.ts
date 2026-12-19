import { ApiProperty } from '@nestjs/swagger';
import { CardNetwork, CardType, PaymentGateway } from '@prisma/client';
import { Expose, Transform } from 'class-transformer';
import { BaseResource } from '@/common/resources/base.resource';
import { isCardExpired } from './card-expiry';

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** A user_saved_cards row. The gateway token stays on the server. */
export class SavedCardResource extends BaseResource {
  @Expose()
  id: string;

  @ApiProperty({ enum: PaymentGateway })
  @Expose()
  gateway: PaymentGateway;

  @ApiProperty({ enum: CardNetwork })
  @Expose()
  network: CardNetwork;

  @ApiProperty({ enum: CardType, nullable: true })
  @Expose()
  cardType: CardType | null;

  @Expose()
  issuer: string | null;

  @Expose()
  last4: string;

  /** "•••• 4242", ready to show. */
  @Expose()
  @Transform(({ obj }) => `•••• ${obj.last4}`)
  maskedNumber: string;

  @Expose()
  expiryMonth: number;

  @Expose()
  expiryYear: number;

  /** "08/29", like the card. */
  @Expose()
  @Transform(
    ({ obj }) =>
      `${twoDigits(obj.expiryMonth)}/${twoDigits(obj.expiryYear % 100)}`,
  )
  expiry: string;

  @Expose()
  @Transform(({ obj }) => isCardExpired(obj.expiryMonth, obj.expiryYear))
  isExpired: boolean;

  @Expose()
  cardholderName: string | null;

  @Expose()
  nickname: string | null;

  @Expose()
  isDefault: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}

/** A user_upi_ids row as UserUpiService returns it (UpiIdView, UPI ID decrypted). */
export class UpiIdResource extends BaseResource {
  @Expose()
  id: string;

  /** Decrypted by UserUpiService; vpaEncrypted / vpaHash never leave the server. */
  @Expose()
  upiId: string;

  @Expose()
  nickname: string | null;

  @Expose()
  isDefault: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;
}
