import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import { Request } from 'express';
import { ExtractJwt } from 'passport-jwt';
import { PrismaService } from '@/database/prisma.service';
import { authFailure } from '@/common/auth/auth-errors';
import {
  AuthenticatedCustomer,
  CUSTOMER_JWT_AUDIENCE,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { isUuid } from '@/common/utils/ids';
import { hashToken } from './auth.service';

export interface CustomerJwtPayload {
  sub: string;
  phone?: string;
}

/** Bearer header only — no cookie fallback, so a cross-site request can never ride on a browser cookie. */
export const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

/**
 * Who is logged in, from a customer-app token (audience "ad2ship-customer").
 * Every request checks the session row, so logout and account deletion take effect at once.
 * UserJwtAuthGuard uses resolve(); the OTP routes, which also serve logged-out login, use authenticate().
 */
@Injectable()
export class UserSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** For a route without the guard: checks the token itself, then its session. */
  async authenticate(req: Request): Promise<AuthenticatedCustomer> {
    const token = extractBearer(req);
    if (!token) throw new AppError('AUTH_REQUIRED');
    let payload: CustomerJwtPayload;
    try {
      payload = this.jwt.verify<CustomerJwtPayload>(token, {
        audience: CUSTOMER_JWT_AUDIENCE,
        issuer: JWT_ISSUER,
      });
    } catch (err) {
      throw authFailure(undefined, err);
    }
    return this.resolve(payload, token);
  }

  /** The session behind a token whose signature and expiry have already been checked. */
  async resolve(
    payload: CustomerJwtPayload,
    token: string | null,
  ): Promise<AuthenticatedCustomer> {
    if (!isUuid(payload?.sub)) throw new AppError('SESSION_INVALID');
    if (!token) throw new AppError('AUTH_REQUIRED');

    const session = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    const user = session?.user;
    if (
      !session ||
      !user ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    )
      throw new AppError('SESSION_EXPIRED');
    if (user.deletedAt) throw new AppError('SESSION_INVALID');
    if (user.status === UserStatus.BLOCKED)
      throw new AppError('CUSTOMER_BLOCKED');

    return {
      id: user.id.toString(),
      phone: user.phone,
      name: user.name,
      email: user.email,
      sessionId: session.id.toString(),
    };
  }
}
