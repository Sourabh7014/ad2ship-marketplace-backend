import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { CustomerStatus } from '@prisma/client';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '@/database/prisma.service';
import {
  AuthenticatedCustomer,
  CUSTOMER_JWT_AUDIENCE,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { hashToken } from '../auth.service';

interface CustomerJwtPayload {
  sub: string;
  phone?: string;
}

const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

/**
 * Customer-app tokens only (audience "ad2ship-customer"). Bearer header only — no cookie
 * fallback, so a cross-site request can never ride on a browser cookie.
 * Every request checks the session row, so logout and account deletion take effect at once.
 */
@Injectable()
export class UserJwtStrategy extends PassportStrategy(
  Strategy,
  'customer-jwt',
) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: extractBearer,
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      audience: CUSTOMER_JWT_AUDIENCE,
      issuer: JWT_ISSUER,
      passReqToCallback: true,
    });
  }

  async validate(
    req: Request,
    payload: CustomerJwtPayload,
  ): Promise<AuthenticatedCustomer> {
    if (!payload?.sub || !/^[0-9]+$/.test(payload.sub))
      throw new AppError('SESSION_INVALID');
    const token = extractBearer(req);
    if (!token) throw new AppError('AUTH_REQUIRED');

    const session = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { customer: true },
    });
    const customer = session?.customer;
    if (
      !session ||
      !customer ||
      session.customerId !== BigInt(payload.sub) ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    )
      throw new AppError('SESSION_EXPIRED');
    if (customer.deletedAt) throw new AppError('SESSION_INVALID');
    if (customer.status === CustomerStatus.BLOCKED)
      throw new AppError('CUSTOMER_BLOCKED');

    return {
      id: customer.id.toString(),
      phone: customer.phone,
      name: customer.name,
      email: customer.email,
      sessionId: session.id.toString(),
    };
  }
}
