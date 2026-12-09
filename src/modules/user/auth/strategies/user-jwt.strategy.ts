import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { UserStatus } from '@prisma/client';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '@/database/prisma.service';
import {
  AuthenticatedUser,
  USER_JWT_AUDIENCE,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { AppError } from '@/common/messages/app-error';
import { isUuid } from '@/common/utils/ids';
import { hashToken } from '../auth.service';

interface UserJwtPayload {
  sub: string;
  phone?: string;
}

const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

/**
 * User-app tokens only (audience "ad2ship-user"). Bearer header only — no cookie
 * fallback, so a cross-site request can never ride on a browser cookie.
 * Every request checks the session row, so logout and account deletion take effect at once.
 */
@Injectable()
export class UserJwtStrategy extends PassportStrategy(Strategy, 'user-jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: extractBearer,
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      audience: USER_JWT_AUDIENCE,
      issuer: JWT_ISSUER,
      passReqToCallback: true,
    });
  }

  async validate(
    req: Request,
    payload: UserJwtPayload,
  ): Promise<AuthenticatedUser> {
    if (!isUuid(payload?.sub)) throw new AppError('SESSION_INVALID');
    const token = extractBearer(req);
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
    if (user.status === UserStatus.BLOCKED) throw new AppError('USER_BLOCKED');

    return {
      id: user.id.toString(),
      phone: user.phone,
      name: user.name,
      email: user.email,
      sessionId: session.id.toString(),
    };
  }
}
