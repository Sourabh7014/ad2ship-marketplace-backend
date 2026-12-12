import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OtpChannel, OtpPurpose } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AppError } from '@/common/messages/app-error';
import { OtpSender } from './otp-sender.service';

export const OTP_TTL_SECONDS = 10 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_SEND_WINDOW_MINUTES = 15;
export const OTP_SEND_LIMIT = 5;

/** Who a code is for: codes of one destination + purpose never satisfy another. */
export interface OtpTarget {
  /** A 10-digit phone, or a lower-case email address. */
  destination: string;
  purpose: OtpPurpose;
  /**
   * Keeps another panel's codes apart, e.g. "admin": an admin and a customer with the same phone
   * never share codes, attempts or the request limit. Stored as "<namespace>:<destination>";
   * the code is still delivered to the plain destination.
   */
  namespace?: string;
}

/**
 * One-time codes: customer-app login, email verification and mobile number change, and admin
 * login (namespace "admin").
 * Codes are stored as HMACs, expire after 10 minutes, allow 5 wrong tries, and at most
 * 5 can be requested per destination + purpose per 15 minutes. Only the newest code is valid.
 */
@Injectable()
export class UserOtpService {
  private readonly key: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: OtpSender,
    config: ConfigService,
  ) {
    this.key = config.getOrThrow<string>('JWT_SECRET');
  }

  get devMode(): boolean {
    return this.sender.devMode;
  }

  /**
   * Creates a code and delivers it (SMS to a phone, email to an email address).
   * Returns the code only so development mode can show it; never send it in production.
   */
  async issue(channel: OtpChannel, target: OtpTarget): Promise<string> {
    const { purpose } = target;
    const destination = this.storedDestination(target);
    const since = new Date(Date.now() - OTP_SEND_WINDOW_MINUTES * 60_000);
    const recent = await this.prisma.otp.count({
      where: { destination, purpose, createdAt: { gt: since } },
    });
    if (recent >= OTP_SEND_LIMIT)
      throw new AppError('OTP_SEND_LIMIT', {
        params: { minutes: OTP_SEND_WINDOW_MINUTES },
      });

    const code = this.sender.newCode();
    await this.prisma.$transaction([
      // Only the newest code is valid.
      this.prisma.otp.updateMany({
        where: { destination, purpose, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      this.prisma.otp.create({
        data: {
          channel,
          destination,
          purpose,
          codeHash: this.hash(destination, code),
          expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000),
        },
      }),
    ]);
    await this.sender.deliver(channel, target.destination, code);
    return code;
  }

  /** Checks a code and uses it up, so it works once. Wrong codes count towards the attempt limit. */
  async verify(target: OtpTarget, code: string): Promise<void> {
    const { purpose } = target;
    const destination = this.storedDestination(target);
    const row = await this.prisma.otp.findFirst({
      where: { destination, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt <= new Date()) throw new AppError('OTP_INVALID');
    if (row.attempts >= OTP_MAX_ATTEMPTS)
      throw new AppError('OTP_ATTEMPTS_EXCEEDED');

    if (!this.matches(row.codeHash, destination, code)) {
      await this.prisma.otp.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 } },
      });
      throw new AppError(
        row.attempts + 1 >= OTP_MAX_ATTEMPTS
          ? 'OTP_ATTEMPTS_EXCEEDED'
          : 'OTP_INVALID',
        { field: 'otp' },
      );
    }

    // Consume exactly once, even if two requests race with the same code.
    const { count } = await this.prisma.otp.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (count === 0) throw new AppError('OTP_INVALID', { field: 'otp' });
  }

  // -------------------------------------------------------------------------

  /** otps.destination (VarChar(160)): the plain destination, or "<namespace>:<destination>". */
  private storedDestination(target: OtpTarget): string {
    return target.namespace
      ? `${target.namespace}:${target.destination}`
      : target.destination;
  }

  private hash(destination: string, code: string): string {
    return createHmac('sha256', this.key)
      .update(`${destination}:${code}`)
      .digest('hex');
  }

  private matches(stored: string, destination: string, code: string): boolean {
    const a = Buffer.from(stored, 'hex');
    const b = Buffer.from(this.hash(destination, code), 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
