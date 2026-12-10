import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OtpChannel, OtpPurpose, User, UserStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '@/database/prisma.service';
import { AuthenticatedCustomer } from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { successText } from '@/common/messages/catalog';
import { MessageResult } from '@/common/utils/response-builder';
import { CUSTOMER_COUNTRY_CODE } from '../customer.resource';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { OTP_TTL_SECONDS, UserOtpService } from './otp.service';

const COUNTRY_CODE = CUSTOMER_COUNTRY_CODE;

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

/** An OTP that was sent (shaped by OtpSentResource, which adds countryCode / fullPhone). */
export interface OtpSent {
  phone: string;
  isNewUser: boolean;
  expiresInSeconds: number;
  otp?: string;
}

/** A customer login (shaped by OtpLoginResource; `token` is also sent as `auth_token`). */
export interface CustomerSession {
  isNewUser: boolean;
  token: string;
  user: User;
}

/** SHA-256 of a bearer token — sessions are looked up by hash, the token itself is never stored. */
export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/**
 * Customer app login: one OTP flow for both sign-up and login (phone is the identity).
 * The OTP rules (expiry, wrong tries, request limit) are UserOtpService's. Each login is a
 * session row (refresh_tokens) that logout revokes. Returns rows; the controller shapes them
 * with resources.
 */
@Injectable()
export class UserAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly otp: UserOtpService,
  ) {}

  async sendOtp(
    dto: Pick<SendOtpDto, 'phone'>,
  ): Promise<MessageResult<OtpSent>> {
    const phone = dto.phone;
    await this.otp.issue(OtpChannel.SMS, {
      destination: phone,
      purpose: OtpPurpose.LOGIN,
    });

    const existing = await this.prisma.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    return {
      message: successText('OTP_SENT', { phone: `${COUNTRY_CODE} ${phone}` }),
      data: {
        phone,
        isNewUser: !existing,
        expiresInSeconds: OTP_TTL_SECONDS,
        // Development only, so app / web developers can log in without SMS.
        // ...(this.otp.devMode ? { otp: code } : {}),
      },
    };
  }

  async verifyOtp(
    dto: Pick<VerifyOtpDto, 'phone' | 'otp'>,
    meta: ClientMeta,
  ): Promise<MessageResult<CustomerSession>> {
    const phone = dto.phone;
    await this.otp.verify(
      { destination: phone, purpose: OtpPurpose.LOGIN },
      dto.otp,
    );

    const now = new Date();
    const existing = await this.prisma.user.findUnique({
      where: { phone },
    });
    if (existing?.status === UserStatus.BLOCKED)
      throw new AppError('CUSTOMER_BLOCKED');
    const isNewUser = !existing;
    // A deleted account is re-opened by logging in again with the same number.
    const user = existing
      ? await this.prisma.user.update({
          where: { id: existing.id },
          data: {
            deletedAt: null,
            lastLoginAt: now,
            phoneVerifiedAt: existing.phoneVerifiedAt ?? now,
          },
        })
      : await this.prisma.user.create({
          data: { phone, phoneVerifiedAt: now, lastLoginAt: now },
        });

    const token = this.jwt.sign({ sub: user.id.toString(), phone });
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        userAgent: meta.userAgent?.slice(0, 500),
        ipAddress: meta.ip?.slice(0, 45),
        expiresAt: new Date(exp * 1000),
      },
    });

    return {
      message: successText(isNewUser ? 'CUSTOMER_REGISTERED' : 'LOGGED_IN'),
      data: { isNewUser, token, user },
    };
  }

  me(customer: AuthenticatedCustomer) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: customer.id },
    });
  }

  async logout(customer: AuthenticatedCustomer): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { id: customer.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
