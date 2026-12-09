import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard, PassportStrategy } from '@nestjs/passport';
import { UserStatus } from '@prisma/client';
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
import { adminInclude, toAdminPrincipal } from './admin-principal';

/** Admin-panel tokens only (audience "ad2ship-admin"); `sub` is an active admins.id. */
@Injectable()
export class AdminJwtStrategy extends PassportStrategy(Strategy, 'admin-jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      audience: ADMIN_JWT_AUDIENCE,
      issuer: JWT_ISSUER,
    });
  }

  async validate(payload: { sub?: string }): Promise<AuthenticatedAdminUser> {
    if (!isUuid(payload?.sub)) throw new AppError('SESSION_INVALID');
    const admin = await this.prisma.admin.findUnique({
      where: { id: payload.sub },
      include: adminInclude,
    });
    if (
      !admin ||
      admin.softDelete ||
      admin.deletedAt ||
      admin.status !== UserStatus.ACTIVE
    ) {
      throw new AppError('ACCOUNT_INACTIVE');
    }
    return toAdminPrincipal(admin);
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
