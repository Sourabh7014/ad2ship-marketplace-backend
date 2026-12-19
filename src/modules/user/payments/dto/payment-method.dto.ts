import {
  ApiHideProperty,
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';
import { CardNetwork, CardType, PaymentGateway } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmpty,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { toUpperEnumInput } from '@/common/utils/ids';
import { EnumField, IntField, TextField } from '@/common/validation/fields';

/** multipart/form-data sends "true" / "1" as text. */
const toBoolean = ({ value }: { value: unknown }) =>
  value === 'true' || value === '1' || value === 1
    ? true
    : value === 'false' || value === '0' || value === 0
      ? false
      : value;

/** The names gateways use ("American Express", "Diners Club", "MasterCard") → CardNetwork. */
const NETWORK_ALIASES: Record<string, CardNetwork> = {
  AMERICAN_EXPRESS: CardNetwork.AMEX,
  DINERS_CLUB: CardNetwork.DINERS,
  MASTER_CARD: CardNetwork.MASTERCARD,
};

const toCardNetwork = ({ value }: { value: unknown }) => {
  const upper = toUpperEnumInput({ value });
  return typeof upper === 'string' ? (NETWORK_ALIASES[upper] ?? upper) : upper;
};

/** "29", 29, "2029" or 2029 → 2029. */
const toFullYear = ({ value }: { value: unknown }) => {
  if (value === '' || value === null || value === undefined) return undefined;
  const year = typeof value === 'string' ? Number(value.trim()) : value;
  return typeof year === 'number' && year >= 0 && year < 100
    ? 2000 + year
    : year;
};

/** 4242 or "4242"; a number loses leading zeros, so 42 → "0042". */
const toLast4 = ({ value }: { value: unknown }) =>
  typeof value === 'number'
    ? String(value).padStart(4, '0')
    : typeof value === 'string'
      ? value.trim()
      : value;

/** Lower-case, no spaces: "Asha@OkHdfcBank " → "asha@okhdfcbank". */
const toVpa = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/\s+/g, '').toLowerCase() : value;

/** name@handle — the handle is the app / bank (okhdfcbank, ybl, paytm, kotak811). */
export const UPI_ID_REGEX = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.]{1,63}$/;

// ------------------------------------------------------------------- cards

/**
 * Body of POST /user/payments/cards. The app first tokenises the card on the payment
 * gateway's secure page; we keep that token and what the app shows (network, last 4 digits,
 * expiry). The full card number and the CVV are refused outright, so they are never stored.
 */
export class CreateCardDto {
  @EnumField(PaymentGateway, 'Payment gateway')
  gateway!: PaymentGateway;

  /** The token the gateway returned for this card, e.g. Razorpay's "token_…". */
  @ApiProperty({ writeOnly: true, example: 'token_from_gateway' })
  @TextField('Card token', 120)
  gatewayToken!: string;

  @ApiProperty({ enum: CardNetwork })
  @Transform(toCardNetwork)
  @IsNotEmpty({ message: 'Card network is required.' })
  @IsEnum(CardNetwork, { message: 'Select a valid card network.' })
  network!: CardNetwork;

  @EnumField(CardType, 'Card type', { optional: true })
  cardType?: CardType;

  /** Issuing bank, e.g. "HDFC Bank". */
  @TextField('Bank name', 80, { optional: true })
  issuer?: string;

  @ApiProperty({ type: String, pattern: '^[0-9]{4}$', example: '4242' })
  @Transform(toLast4)
  @IsNotEmpty({ message: 'Last 4 digits of the card are required.' })
  @Matches(/^[0-9]{4}$/, { message: 'Enter the last 4 digits of the card.' })
  last4!: string;

  @IntField('Expiry month', { min: 1, max: 12 })
  expiryMonth!: number;

  @ApiProperty({ type: 'integer', minimum: 2000, maximum: 2099, example: 2030 })
  @Transform(toFullYear)
  @IsNotEmpty({ message: 'Expiry year is required.' })
  @IsInt({ message: 'Enter a valid expiry year, for example 29 or 2029.' })
  @Min(2000, { message: 'Enter a valid expiry year, for example 29 or 2029.' })
  @Max(2099, { message: 'Enter a valid expiry year, for example 29 or 2029.' })
  expiryYear!: number;

  @TextField('Cardholder name', 120, { optional: true, min: 2 })
  cardholderName?: string;

  @TextField('Card nickname', 40, { optional: true })
  nickname?: string;

  @ApiPropertyOptional({ type: Boolean })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'Default card must be true or false.' })
  isDefault?: boolean;

  // Never accepted — sending them fails validation instead of being quietly dropped.
  @ApiHideProperty()
  @IsEmpty({ message: 'The CVV is never saved. Remove it from the request.' })
  cvv?: unknown;

  @ApiHideProperty()
  @IsEmpty({ message: 'The CVV is never saved. Remove it from the request.' })
  cvc?: unknown;

  @ApiHideProperty()
  @IsEmpty({
    message:
      'The full card number is never saved. Send the card token from the secure payment page instead.',
  })
  cardNumber?: unknown;
}

/**
 * Body of PATCH /user/payments/cards/:id — send only what changes.
 * The card itself (token, number, expiry) cannot change: remove it and add the new card.
 */
export class UpdateCardDto {
  @TextField('Cardholder name', 120, { optional: true, min: 2 })
  cardholderName?: string;

  @TextField('Card nickname', 40, { optional: true })
  nickname?: string;

  @ApiPropertyOptional({ type: Boolean })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'Default card must be true or false.' })
  isDefault?: boolean;
}

// --------------------------------------------------------------------- UPI

/** Body of POST /user/payments/upi. */
export class CreateUpiDto {
  @ApiProperty({
    type: String,
    pattern: UPI_ID_REGEX.source,
    maxLength: 100,
    example: 'shopper@bank',
  })
  @Transform(toVpa)
  @IsNotEmpty({ message: 'UPI ID is required.' })
  @MaxLength(100, { message: 'UPI ID can be at most 100 characters.' })
  @Matches(UPI_ID_REGEX, {
    message: 'Enter a valid UPI ID, for example name@bank.',
  })
  upiId!: string;

  @TextField('UPI nickname', 40, { optional: true })
  nickname?: string;

  @ApiPropertyOptional({ type: Boolean })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'Default UPI ID must be true or false.' })
  isDefault?: boolean;
}

/** Body of PATCH /user/payments/upi/:id — send only what changes. */
export class UpdateUpiDto {
  @ApiPropertyOptional({
    type: String,
    pattern: UPI_ID_REGEX.source,
    maxLength: 100,
    example: 'shopper@bank',
  })
  @Transform(toVpa)
  @IsOptional()
  @MaxLength(100, { message: 'UPI ID can be at most 100 characters.' })
  @Matches(UPI_ID_REGEX, {
    message: 'Enter a valid UPI ID, for example name@bank.',
  })
  upiId?: string;

  @TextField('UPI nickname', 40, { optional: true })
  nickname?: string;

  @ApiPropertyOptional({ type: Boolean })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean({ message: 'Default UPI ID must be true or false.' })
  isDefault?: boolean;
}
