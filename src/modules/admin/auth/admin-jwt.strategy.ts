import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard, PassportStrategy } from '@nestjs/passport';
import { UserStatus } from '@prisma/client';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '@/database/prisma.service';
import {
  ADMIN_JWT_AUDIENCE,
  AuthenticatedAdminUser,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { authFailure } from '@/common/auth/auth-errors';
import { AppError } from '@/common/messages/app-error';
import { isUuid } from '@/common/utils/ids';
import { hashToken } from '@/modules/user/auth/auth.service';
import { adminInclude, toAdminPrincipal } from './admin-principal';

/** Bearer header only, like the customer app. */
const extractBearer = ExtractJwt.fromAuthHeaderAsBearerToken();

/**
 * Admin-panel tokens only (audience "ad2ship-admin"); `sub` is an active admins.id and the token
 * must belong to a session (refresh_tokens.admin_id) that is not revoked or expired — so logout,
 * refresh and turning an admin off take effect on the next request.
 */
@Injectable()
export class AdminJwtStrategy extends PassportStrategy(Strategy, 'admin-jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: extractBearer,
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      audience: ADMIN_JWT_AUDIENCE,
      issuer: JWT_ISSUER,
      passReqToCallback: true,
    });
  }

  async validate(
    req: Request,
    payload: { sub?: string },
  ): Promise<AuthenticatedAdminUser> {
    if (!isUuid(payload?.sub)) throw new AppError('SESSION_INVALID');
    const token = extractBearer(req);
    if (!token) throw new AppError('AUTH_REQUIRED');

    const session = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { admin: { include: adminInclude } },
    });
    if (
      !session ||
      session.adminId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    )
      throw new AppError('SESSION_EXPIRED');

    const admin = session.admin;
    if (
      !admin ||
      admin.softDelete ||
      admin.deletedAt ||
      admin.status !== UserStatus.ACTIVE
    ) {
      throw new AppError('ACCOUNT_INACTIVE');
    }
    return { ...toAdminPrincipal(admin), sessionId: session.id };
  }
}

@Injectable()
export class AdminJwtAuthGuard extends AuthGuard('admin-jwt') {
  /** Missing / expired / tampered token → a clear "please log in" message instead of a bare 401. */
  handleRequest<TUser>(err: unknown, user: TUser, info: unknown): TUser {
    if (err || !user) throw authFailure(err, info);
    return user;
  }
}
