import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard, PassportStrategy } from '@nestjs/passport';
import { AccountType, UserStatus } from '@prisma/client';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '@/database/prisma.service';
import {
  ADMIN_JWT_AUDIENCE,
  AuthenticatedAdminUser,
  JWT_ISSUER,
} from '@/common/auth/jwt.constants';
import { authFailure } from '@/common/auth/auth-errors';
import { AppError } from '@/common/messages/app-error';
import { adminUserInclude, toAdminPrincipal } from './admin-principal';

/** Admin-panel tokens only (audience "ad2ship-admin"); the user must be active PLATFORM staff. */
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
    if (!payload?.sub || !/^[0-9]+$/.test(payload.sub))
      throw new AppError('SESSION_INVALID');
    const user = await this.prisma.user.findUnique({
      where: { id: BigInt(payload.sub) },
      include: adminUserInclude,
    });
    if (
      !user ||
      user.deletedAt ||
      user.status !== UserStatus.ACTIVE ||
      user.accountType !== AccountType.PLATFORM
    ) {
      throw new AppError('ACCOUNT_INACTIVE');
    }
    return toAdminPrincipal(user);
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
