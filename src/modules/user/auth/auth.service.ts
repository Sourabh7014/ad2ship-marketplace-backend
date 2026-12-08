import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  Customer,
  CustomerStatus,
  OtpChannel,
  OtpPurpose,
} from '@prisma/client';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { MessageResult } from '@/common/utils/response-builder';
import { CUSTOMER_COUNTRY_CODE } from '../customer.resource';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { OtpSender } from './otp-sender.service';

export const OTP_TTL_SECONDS = 10 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_SEND_WINDOW_MINUTES = 15;
export const OTP_SEND_LIMIT = 5;
const COUNTRY_CODE = CUSTOMER_COUNTRY_CODE;

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

/** A customer login (shaped by OtpLoginResource; `token` is also sent as `auth_token`). */
export interface CustomerSession {
  countryCode: string;
  isNewUser: boolean;
  token: string;
  user: Customer;
}

/** SHA-256 of a bearer token — sessions are looked up by hash, the token itself is never stored. */
export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/**
 * Customer app login: one OTP flow for both sign-up and login (phone is the identity).
 * OTPs are stored as HMACs, expire after 10 minutes, allow 5 wrong tries, and at most
 * 5 can be requested per phone per 15 minutes. Each login is a session row (refresh_tokens)
 * that logout revokes. Returns rows; the controller shapes them with resources.
 */
@Injectable()
export class UserAuthService {
  private readonly otpKey: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly otp: OtpSender,
    config: ConfigService,
  ) {
    this.otpKey = config.getOrThrow<string>('JWT_SECRET');
  }

  async sendOtp(dto: SendOtpDto) {
    const phone = dto.phone;
    const since = new Date(Date.now() - OTP_SEND_WINDOW_MINUTES * 60_000);
    const recent = await this.prisma.otpCode.count({
      where: {
        destination: phone,
        purpose: OtpPurpose.LOGIN,
        createdAt: { gt: since },
      },
    });
    if (recent >= OTP_SEND_LIMIT)
      throw new AppError('OTP_SEND_LIMIT', {
        params: { minutes: OTP_SEND_WINDOW_MINUTES },
      });

    const code = this.otp.newCode();
    await this.prisma.$transaction([
      // Only the newest code is valid.
      this.prisma.otpCode.updateMany({
        where: {
          destination: phone,
          purpose: OtpPurpose.LOGIN,
          consumedAt: null,
        },
        data: { consumedAt: new Date() },
      }),
      this.prisma.otpCode.create({
        data: {
          channel: OtpChannel.SMS,
          destination: phone,
          purpose: OtpPurpose.LOGIN,
          codeHash: this.hashOtp(phone, code),
          expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000),
        },
      }),
    ]);
    await this.otp.deliver(phone, code);

    const existing = await this.prisma.customer.findUnique({
      where: { phone },
      select: { id: true },
    });
    return {
      message: successText('OTP_SENT', { phone: `${COUNTRY_CODE} ${phone}` }),
      data: {
        countryCode: COUNTRY_CODE,
        phone,
        fullPhone: `${COUNTRY_CODE}${phone}`,
        isNewUser: !existing,
        expiresInSeconds: OTP_TTL_SECONDS,
        // Development only, so app / web developers can log in without SMS.
        ...(this.otp.devMode ? { otp: code } : {}),
      },
    };
  }

  resendOtp(dto: SendOtpDto) {
    return this.sendOtp(dto);
  }

  async verifyOtp(
    dto: VerifyOtpDto,
    meta: ClientMeta,
  ): Promise<MessageResult<CustomerSession>> {
    const phone = dto.phone;
    const row = await this.prisma.otpCode.findFirst({
      where: {
        destination: phone,
        purpose: OtpPurpose.LOGIN,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt <= new Date()) throw new AppError('OTP_INVALID');
    if (row.attempts >= OTP_MAX_ATTEMPTS)
      throw new AppError('OTP_ATTEMPTS_EXCEEDED');

    if (!this.otpMatches(row.codeHash, phone, dto.otp)) {
      await this.prisma.otpCode.update({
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
    const { count } = await this.prisma.otpCode.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (count === 0) throw new AppError('OTP_INVALID', { field: 'otp' });

    const now = new Date();
    const existing = await this.prisma.customer.findUnique({
      where: { phone },
    });
    if (existing?.status === CustomerStatus.BLOCKED)
      throw new AppError('CUSTOMER_BLOCKED');
    const isNewUser = !existing;
    // A deleted account is re-opened by logging in again with the same number.
    const customer = existing
      ? await this.prisma.customer.update({
          where: { id: existing.id },
          data: {
            deletedAt: null,
            lastLoginAt: now,
            phoneVerifiedAt: existing.phoneVerifiedAt ?? now,
          },
        })
      : await this.prisma.customer.create({
          data: { phone, phoneVerifiedAt: now, lastLoginAt: now },
        });

    const token = this.jwt.sign({ sub: customer.id.toString(), phone });
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    await this.prisma.refreshToken.create({
      data: {
        customerId: customer.id,
        tokenHash: hashToken(token),
        userAgent: meta.userAgent?.slice(0, 500),
        ipAddress: meta.ip?.slice(0, 45),
        expiresAt: new Date(exp * 1000),
      },
    });

    return {
      message: successText(isNewUser ? 'CUSTOMER_REGISTERED' : 'LOGGED_IN'),
      data: { countryCode: COUNTRY_CODE, isNewUser, token, user: customer },
    };
  }

  me(customer: AuthenticatedCustomer) {
    return this.prisma.customer.findUniqueOrThrow({
      where: { id: BigInt(customer.id) },
    });
  }

  async logout(customer: AuthenticatedCustomer): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { id: BigInt(customer.sessionId), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // -------------------------------------------------------------------------

  private hashOtp(phone: string, code: string): string {
    return createHmac('sha256', this.otpKey)
      .update(`${phone}:${code}`)
      .digest('hex');
  }

  private otpMatches(stored: string, phone: string, code: string): boolean {
    const a = Buffer.from(stored, 'hex');
    const b = Buffer.from(this.hashOtp(phone, code), 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
